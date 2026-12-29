import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  config,
  newState,
  detectGenre,
  plan,
  budget,
  Store,
  sameOrigin,
  clean,
  hasRef,
  remember,
  regressionSeeds,
  pathOf,
} from '../extensions/core.ts'
test('URL validation and exact origin', () => {
  assert.throws(() => config({ url: 'file:///etc/passwd' }))
  assert.throws(() => config({ url: 'https://u:p@example.com' }))
  assert.throws(() => config({ url: 'https://example.com/?token=foo' }))
  assert.equal(sameOrigin('https://a.test/game', 'https://a.test/other'), true)
  assert.equal(sameOrigin('https://a.test:123', 'https://a.test'), false)
})
test('bounded config and profile', () => {
  assert.throws(() => config({ url: 'https://a.test', maxActions: 0 }))
  assert.throws(() => config({ url: 'https://a.test', profile: 'bad' }))
  assert.equal(config({ url: 'https://a.test', profile: 'economic' }).profile, 'economic')
})
test('discovery uses evidence, uncertain stays unknown', () => {
  assert.equal(detectGenre('건설 병력 정찰').genre, 'slg')
  assert.equal(detectGenre('hello').genre, 'unknown')
  assert.equal(detectGenre('건설 병력 장비 퀘스트').genre, 'unknown')
})
test('plan starts unverified', () => {
  const p = plan('game', 'slg', [{ title: '추가 목표', expected: '추가 목표 확인' }])
  assert.ok(p.some((c) => c.title.includes('병력')))
  assert.ok(p.every((c) => c.result === 'pending'))
  assert.equal(new Set(p.map((c) => c.id)).size, p.length)
})
test('budget', () => {
  const s = newState(config({ url: 'https://a.test', maxActions: 2 }))
  s.deadline = 1000
  assert.equal(budget(s, 500), null)
  assert.equal(budget(s, 1000), '시간 제한')
  s.actions = 2
  assert.equal(budget(s, 500), 'QA 단계 한도')
})
test('persistent checkpoint, independent profile run, report', () => {
  const d = mkdtempSync(join(tmpdir(), 'browser-qa-core-'))
  try {
    const st = new Store(d)
    const s = newState(config({ url: 'https://a.test' }))
    st.save(s, true)
    s.cases[0].result = 'pass'
    s.cases[0].evidence = 'observed'
    s.compactions = 1
    st.save(s)
    assert.deepEqual(st.load(), s)
    assert.match(readFileSync(st.report(s), 'utf8'), /\[pending\]/)
    const other = newState(config({ url: 'https://a.test', profile: 'casual' }))
    st.save(other, true)
    assert.equal(st.load()?.config.profile, 'casual')
    assert.ok(readFileSync(join(st.dir(s), 'state.json'), 'utf8').includes('observed'))
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
test('basic redaction', () => {
  assert.ok(!clean('password=abc').includes('abc'))
  assert.ok(!clean('https://a.test/?secret=abc').includes('abc'))
})
test('cases carry expected criteria; objectives accept string or object', () => {
  const c = config({
    url: 'https://a.test',
    objectives: ['첫 전투', { title: '상점 열기', expected: '상점 창이 열린다' }],
  })
  const p = plan('game', 'unknown', c.objectives)
  assert.ok(p.every((x) => x.expected.length > 0))
  assert.equal(p.find((x) => x.title === '상점 열기')?.expected, '상점 창이 열린다')
  assert.ok(p.find((x) => x.title === '첫 전투')?.expected)
  assert.throws(() => config({ url: 'https://a.test', objectives: [{ expected: 'x' }] }))
})
test('evidence must cite a reference produced in this run', () => {
  const s = newState(config({ url: 'https://a.test' }))
  assert.equal(hasRef(s, '관찰 ID abc'), false)
  remember(s, '0123456789ab')
  assert.equal(hasRef(s, '관찰 0123456789ab 에서 확인'), true)
  for (let i = 0; i < 400; i++) remember(s, 'r' + i)
  assert.ok(s.refs.length <= 300)
})
test('regression seeds come from previous fail/blocked cases and bugs', () => {
  const prev = newState(config({ url: 'https://a.test' }))
  prev.cases[0].result = 'fail'
  prev.cases[1].result = 'pass'
  prev.bugs.push({
    id: 'B1',
    severity: 'high',
    title: '보상 미지급',
    steps: 's',
    expected: '보상 지급',
    actual: '없음',
    evidence: 'e',
    at: '',
    reproduced: 0,
  })
  const seeds = regressionSeeds(prev)
  assert.equal(seeds.length, 2)
  assert.ok(seeds.every((x) => x.title.startsWith('회귀: ')))
  const s = newState(config({ url: 'https://a.test', profile: 'regression' }), prev)
  assert.ok(s.cases.some((x) => x.title === '회귀: 보상 미지급' && x.expected === '보상 지급'))
  const other = newState(config({ url: 'https://other.test', profile: 'regression' }), prev)
  assert.ok(!other.cases.some((x) => x.title.startsWith('회귀: ')))
  assert.ok(!newState(config({ url: 'https://a.test' }), prev).cases.some((x) => x.title.startsWith('회귀: ')))
})
test('old checkpoints load with new fields; report shows criteria, repro, facts', () => {
  const d = mkdtempSync(join(tmpdir(), 'browser-qa-core-'))
  try {
    const st = new Store(d)
    const s: any = newState(config({ url: 'https://a.test' }))
    delete s.refs
    delete s.carried
    for (const c of s.cases) delete c.expected
    st.save(s, true)
    const back = st.load()!
    assert.deepEqual(back.refs, [])
    assert.deepEqual(back.carried, [])
    assert.ok(back.cases.every((c) => typeof c.expected === 'string'))
    back.cases[0].expected = '첫 화면 표시'
    back.bugs.push({
      id: 'B1',
      severity: 'low',
      title: 't',
      steps: 's',
      expected: 'e',
      actual: 'a',
      evidence: 'v',
      at: '',
      reproduced: 2,
    })
    const r = readFileSync(st.report(back), 'utf8')
    assert.match(r, /기준:/)
    assert.match(r, /재현 확인: 2회/)
    assert.match(r, /## 관찰 메모/)
    assert.doesNotMatch(r, /밸런스/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
test('request path drops query and hash', () => {
  assert.equal(pathOf('https://a.test/api/x?token=1#h'), 'a.test/api/x')
  assert.equal(pathOf('not a url?x=1'), 'not a url')
})
test('web mode has its own profiles and plan; game stays the default', () => {
  assert.equal(config({ url: 'https://a.test' }).mode, 'game')
  const w = config({ url: 'https://a.test', mode: 'web' })
  assert.equal(w.profile, 'visitor')
  assert.throws(() => config({ url: 'https://a.test', mode: 'web', profile: 'aggressive' }))
  assert.throws(() => config({ url: 'https://a.test', profile: 'visitor' }))
  assert.throws(() => config({ url: 'https://a.test', mode: 'app' }))
  assert.throws(() => config({ url: 'https://a.test', mode: 'web', genre: 'slg' }))
  assert.equal(config({ url: 'https://a.test', mode: 'web', profile: 'regression' }).profile, 'regression')
  const titles = plan('web', 'unknown', []).map((c) => c.title)
  assert.ok(titles.includes('입력 검증'))
  assert.ok(!titles.includes('핵심 플레이 루프'))
  const s = newState(w)
  assert.equal(s.genre, 'unknown')
  assert.ok(s.cases.every((c) => c.expected))
})
test('report title follows mode; old checkpoints default to game', () => {
  const d = mkdtempSync(join(tmpdir(), 'browser-qa-core-'))
  try {
    const st = new Store(d)
    const w = newState(config({ url: 'https://a.test', mode: 'web' }))
    st.save(w)
    const r = readFileSync(st.report(w), 'utf8')
    assert.match(r, /^# 웹 QA 보고서/)
    assert.doesNotMatch(r, /장르:/)
    const g: any = newState(config({ url: 'https://a.test' }))
    st.save(g)
    assert.match(readFileSync(st.report(g), 'utf8'), /^# 웹게임 QA 보고서/)
    delete g.config.mode
    st.save(g, true)
    assert.equal(st.load()?.config.mode, 'game')
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
