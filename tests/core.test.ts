import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config, ignoredKeys } from '../extensions/config.ts'
import { budget, clean, hasRef, pathOf, remember, sameOrigin } from '../extensions/core.ts'
import { newState, plan, regressionSeeds } from '../extensions/plan.ts'
import { Store } from '../extensions/store.ts'
delete process.env.BROWSER_QA_LANG
test('URL validation and exact origin', () => {
  assert.throws(() => config({ url: 'file:///etc/passwd' }))
  assert.throws(() => config({ url: 'https://u:p@example.com' }))
  assert.throws(() => config({ url: 'https://example.com/?token=foo' }))
  assert.equal(sameOrigin('https://a.test/game', 'https://a.test/other'), true)
  assert.equal(sameOrigin('https://a.test:123', 'https://a.test'), false)
})
test('budget', () => {
  const s = newState(config({ url: 'https://a.test', maxActions: 2 }))
  s.deadline = 1000
  assert.equal(budget(s, 500), null)
  assert.equal(budget(s, 1000), 'Time limit reached')
  s.actions = 2
  assert.equal(budget(s, 500), 'QA action limit reached')
})
test('persistent checkpoint, independent run, report', () => {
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
    const other = newState(config({ url: 'https://a.test', name: 'second' }))
    st.save(other, true)
    assert.equal(st.load()?.config.name, 'second')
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
  const p = plan(c.objectives)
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
  assert.ok(seeds.every((x) => x.title.startsWith('Regression: ')))
  const s = newState(config({ url: 'https://a.test', regression: true }), prev)
  assert.ok(s.cases.some((x) => x.title === 'Regression: 보상 미지급' && x.expected === '보상 지급'))
  const other = newState(config({ url: 'https://other.test', regression: true }), prev)
  assert.ok(!other.cases.some((x) => x.title.startsWith('Regression: ')))
  assert.ok(!newState(config({ url: 'https://a.test' }), prev).cases.some((x) => x.title.startsWith('Regression: ')))
})
test('old checkpoints load with new fields; report shows criteria, repro, facts', () => {
  const d = mkdtempSync(join(tmpdir(), 'browser-qa-core-'))
  try {
    const st = new Store(d)
    const s: any = newState(config({ url: 'https://a.test' }))
    delete s.refs
    delete s.config.regression
    Object.assign(s.config, { mode: 'game', genre: 'slg', profile: 'beginner' })
    for (const c of s.cases) delete c.expected
    st.save(s, true)
    const back = st.load()!
    assert.deepEqual(back.refs, [])
    assert.equal(back.config.regression, false)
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
    assert.match(r, /Criterion:/)
    assert.match(r, /Times reproduced: 2/)
    assert.match(r, /## Observation notes/)
    assert.doesNotMatch(r, /밸런스/)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
test('request path drops query and hash', () => {
  assert.equal(pathOf('https://a.test/api/x?token=1#h'), 'a.test/api/x')
  assert.equal(pathOf('not a url?x=1'), 'not a url')
})
test('only the url is required; limits and regression are validated', () => {
  const c = config({ url: 'https://a.test' })
  assert.equal(c.regression, false)
  assert.deepEqual(Object.keys(c).sort(), [
    'durationMinutes',
    'maxActions',
    'maxFailures',
    'maxRounds',
    'name',
    'objectives',
    'regression',
    'url',
  ])
  assert.throws(() => config({ url: 'https://a.test', maxActions: 0 }))
  assert.throws(() => config({ url: 'https://a.test', regression: 'yes' }))
})
test('removed settings are ignored and reported', () => {
  const raw = { url: 'https://a.test', mode: 'game', genre: 'slg', profile: 'beginner' }
  assert.deepEqual(config(raw), config({ url: 'https://a.test' }))
  assert.deepEqual(ignoredKeys(raw), ['mode', 'genre', 'profile'])
  assert.deepEqual(ignoredKeys({ url: 'https://a.test', objectives: [] }), [])
})
test('one plan covers every site; goals follow it and start unverified', () => {
  const p = plan([{ title: '추가 목표', expected: '추가 목표 확인' }])
  assert.equal(p.length, 6)
  assert.equal(p.at(-1)?.title, '추가 목표')
  assert.ok(p.every((c) => c.result === 'pending' && c.expected))
  assert.equal(new Set(p.map((c) => c.id)).size, p.length)
})
test('output is English by default and Korean with BROWSER_QA_LANG=ko', () => {
  const d = mkdtempSync(join(tmpdir(), 'browser-qa-core-'))
  const make = () => {
    const st = new Store(d)
    const s = newState(config({ url: 'https://a.test', objectives: ['x'] }))
    st.save(s)
    return { s, report: readFileSync(st.report(s), 'utf8') }
  }
  try {
    const en = make()
    assert.match(en.report, /^# Web QA report/)
    assert.doesNotMatch(en.report, /[가-힣]/)
    process.env.BROWSER_QA_LANG = 'ko'
    const ko = make()
    assert.match(ko.report, /^# 웹 QA 보고서/)
    assert.equal(ko.s.cases[0].title, '페이지 로딩')
    en.s.cases[0].result = 'fail'
    const again = newState(config({ url: 'https://a.test', regression: true }), en.s)
    assert.equal(again.cases.at(-1)?.title, '회귀: Page loading')
    again.cases.at(-1)!.result = 'fail'
    delete process.env.BROWSER_QA_LANG
    assert.deepEqual(
      regressionSeeds(again).map((x) => x.title),
      ['회귀: Page loading'],
    )
  } finally {
    delete process.env.BROWSER_QA_LANG
    rmSync(d, { recursive: true, force: true })
  }
})
