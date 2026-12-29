import { mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { t } from './lang.ts'

export type Result = 'pending' | 'pass' | 'fail' | 'blocked' | 'skipped'
export interface Config {
  name: string
  url: string
  regression: boolean
  durationMinutes: number
  maxActions: number
  maxRounds: number
  maxFailures: number
  objectives: Goal[]
}
export interface Goal {
  title: string
  expected: string
}
export interface Case {
  id: string
  title: string
  expected: string
  result: Result
  evidence: string
  actual: string
}
export interface Bug {
  id: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  title: string
  steps: string
  expected: string
  actual: string
  evidence: string
  at: string
  reproduced: number
}
export interface State {
  id: string
  config: Config
  status: 'ready' | 'running' | 'paused' | 'completed'
  reason: string
  startedAt: number | null
  deadline: number | null
  updatedAt: string
  targetId: string | null
  /** 더는 쓰지 않지만 아직 닫지 않은 탭 */
  oldTabs?: { id: string; url: string }[]
  cases: Case[]
  bugs: Bug[]
  actions: number
  failures: number
  rounds: number
  compactions: number
  note: string
  observations: string[]
  signals: { kind: string; value: string; count: number }[]
  refs: string[]
}
export const clean = (x: unknown, max = 500): string =>
  String(x ?? '')
    .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]*/gi, '$1?[redacted]')
    .replace(
      /(bearer\s+|(?:password|api[_-]?key|access[_-]?token|authorization|cookie)\s*[:=]\s*)[^\s,;]+/gi,
      '$1[redacted]',
    )
    .replace(/[\x00-\x08\x0b-\x1f]/g, '')
    .slice(0, max)
export function validUrl(input: string): URL {
  const u = new URL(input)
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password)
    throw Error(
      t(
        'Only HTTP(S) URLs are allowed, without credentials in the URL.',
        'HTTP(S) URL만 허용하며 인증정보는 URL에 넣지 마세요.',
      ),
    )
  return u
}
export function sameOrigin(a: string, b: string): boolean {
  try {
    return validUrl(a).origin === validUrl(b).origin
  } catch {
    return false
  }
}
const integer = (v: unknown, d: number, min: number, max: number) => {
  const n = v === undefined ? d : Number(v)
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error(t('A number in the settings is out of range', '설정 숫자 범위 오류'))
  return n
}
const objectiveExpected = () =>
  t('The screen shows a result that matches the goal', '목표 문구에 맞는 결과를 화면에서 확인한다')
function goal(x: unknown): Goal {
  if (typeof x === 'string') return { title: clean(x, 200), expected: objectiveExpected() }
  const o = x as Record<string, unknown> | null
  if (!o || typeof o.title !== 'string' || !o.title.trim())
    throw Error(
      t(
        'Each objectives item must be a string or {title, expected}',
        'objectives 항목은 문자열 또는 {title, expected}',
      ),
    )
  return { title: clean(o.title, 200), expected: clean(o.expected ?? objectiveExpected(), 300) }
}
const REMOVED = ['mode', 'genre', 'profile']
/** 예전 설정 파일에 남아 있지만 더는 쓰지 않는 항목. */
export const ignoredKeys = (raw: Record<string, unknown>) => REMOVED.filter((k) => k in raw)
export function config(raw: Record<string, unknown>): Config {
  const u = validUrl(String(raw.url ?? ''))
  if (u.search || u.hash)
    throw Error(t('Remove the query/hash from the URL in the settings.', '설정 URL에서 query/hash를 제거하세요.'))
  if (raw.regression !== undefined && typeof raw.regression !== 'boolean')
    throw Error(t('regression must be true or false', 'regression은 true 또는 false'))
  if (raw.objectives !== undefined && !Array.isArray(raw.objectives))
    throw Error(t('objectives must be an array', 'objectives는 배열이어야 합니다'))
  return {
    name: clean(raw.name ?? u.hostname, 100),
    url: u.href,
    regression: raw.regression === true,
    durationMinutes: integer(raw.durationMinutes, 30, 1, 1440),
    maxActions: integer(raw.maxActions, 120, 1, 2000),
    maxRounds: integer(raw.maxRounds, 12, 1, 100),
    maxFailures: integer(raw.maxFailures, 3, 1, 10),
    objectives: ((raw.objectives as unknown[]) ?? []).slice(0, 12).map(goal),
  }
}
const g = (title: string, expected: string): Goal => ({ title, expected })
const basePlan = () => [
  g(
    t('Page loading', '페이지 로딩'),
    t(
      'The first screen appears at the configured URL without an error page',
      '설정 URL 에서 첫 화면이 오류 화면 없이 표시된다',
    ),
  ),
  g(
    t('Main navigation', '주요 탐색'),
    t(
      'Menus, links, or buttons lead to the main screens and back again',
      '메뉴 · 링크 · 버튼으로 주요 화면에 이동하고 원래 화면으로 돌아올 수 있다',
    ),
  ),
  g(
    t('Core feature flow', '핵심 기능 흐름'),
    t(
      'Completing one main feature (in a game, the main play) shows the matching result on screen',
      '대표 기능(게임이면 주요 플레이) 하나를 끝까지 하면 그에 맞는 결과가 화면에 표시된다',
    ),
  ),
  g(
    t('Input validation', '입력 검증'),
    t(
      'Empty required fields or badly formatted values show an error message. Mark skipped if there are no input fields',
      '필수값을 비우거나 형식이 틀린 값을 넣으면 오류 안내가 표시된다. 입력칸이 없으면 skipped',
    ),
  ),
  g(
    t('UI errors', 'UI 오류 확인'),
    t(
      'No console errors, 4xx/5xx responses, or broken or overlapping UI while operating the page',
      '조작하는 동안 콘솔 error · 4xx/5xx 응답 · 깨지거나 겹친 UI 가 없다',
    ),
  ),
]
/** basic 이 false 면 기본 항목 없이 목표만 테스트한다. */
export function plan(objectives: Goal[], carried: Goal[] = [], basic = true): Case[] {
  const seen = new Set<string>()
  return [...(basic ? basePlan() : []), ...objectives, ...carried]
    .filter((x) => !seen.has(x.title) && seen.add(x.title))
    .map((x, i) => ({
      id: 'Q' + (i + 1),
      title: x.title,
      expected: x.expected,
      result: 'pending',
      evidence: '',
      actual: '',
    }))
}
/** 이전 실행의 fail · blocked 케이스와 버그를 회귀 항목으로 만든다. */
export function regressionSeeds(prev: State): Goal[] {
  return [
    ...prev.cases.filter((c) => c.result === 'fail' || c.result === 'blocked').map((c) => g(c.title, c.expected)),
    ...prev.bugs.map((b) => g(b.title, b.expected)),
  ]
    .map((x) =>
      /^(Regression|회귀): /.test(x.title)
        ? x
        : g(t('Regression: ', '회귀: ') + x.title, x.expected || objectiveExpected()),
    )
    .slice(0, 12)
}
const REFS = 300
/** 이번 실행에서 만든 증거(관찰 ID · 스크린샷 경로)를 기억한다. */
export function remember(s: State, ref: string) {
  if (s.refs.includes(ref)) return
  s.refs.push(ref)
  if (s.refs.length > REFS) s.refs.splice(0, s.refs.length - REFS)
}
export const hasRef = (s: State, text: string) => s.refs.some((r) => text.includes(r))
/** 요청 URL 을 host + path 로 줄인다. query · hash 는 버린다. */
export function pathOf(url: string) {
  try {
    const u = new URL(url)
    return clean(u.host + u.pathname, 200)
  } catch {
    return clean(url.split(/[?#]/)[0], 200)
  }
}
/** 이전 형식의 체크포인트에 새 필드를 채운다. */
export function normalize(s: State): State {
  s.config.regression ??= false
  s.refs ??= []
  for (const c of s.cases) {
    c.expected ??= ''
    c.actual ??= ''
  }
  for (const b of s.bugs) b.reproduced ??= 0
  return s
}
export function newState(c: Config, prev: State | null = null, basic = true): State {
  const carried = c.regression && prev && sameOrigin(prev.config.url, c.url) ? regressionSeeds(normalize(prev)) : []
  return {
    id: randomUUID(),
    config: c,
    status: 'ready',
    reason: t('Settings saved', '설정 완료'),
    startedAt: null,
    deadline: null,
    updatedAt: new Date().toISOString(),
    targetId: null,
    cases: plan(c.objectives, carried, basic),
    bugs: [],
    actions: 0,
    failures: 0,
    rounds: 0,
    compactions: 0,
    note: '',
    observations: [],
    signals: [],
    refs: [],
  }
}
export function budget(s: State, now = Date.now()): string | null {
  if (s.deadline !== null && now >= s.deadline) return t('Time limit reached', '시간 제한')
  if (s.actions >= s.config.maxActions) return t('QA action limit reached', 'QA 단계 한도')
  if (s.failures >= s.config.maxFailures) return t('Consecutive failure limit reached', '연속 실패 한도')
  if (s.rounds >= s.config.maxRounds) return t('Automatic continuation limit reached', '자동 재개 한도')
  return null
}
export function summary(s: State) {
  return {
    run: s.id,
    status: s.status,
    reason: s.reason,
    url: s.config.url,
    actions: s.actions,
    rounds: s.rounds,
    failures: s.failures,
    deadline: s.deadline ? new Date(s.deadline).toISOString() : null,
    cases: s.cases.map(({ id, title, result }) => ({ id, title, result })),
    bugCount: s.bugs.length,
    note: s.note,
    observations: s.observations.slice(-3),
  }
}
export class Store {
  public root: string
  constructor(root: string) {
    this.root = root
  }
  get pointer() {
    return join(this.root, 'current.json')
  }
  dir(s: State) {
    if (!/^[0-9a-f-]{36}$/.test(s.id)) throw Error('Invalid run id')
    return join(this.root, 'runs', s.id)
  }
  load(): State | null {
    if (!existsSync(this.pointer)) return null
    const id = JSON.parse(readFileSync(this.pointer, 'utf8')).id
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw Error('Invalid run id')
    return normalize(JSON.parse(readFileSync(join(this.root, 'runs', id, 'state.json'), 'utf8')))
  }
  atomic(path: string, data: unknown) {
    const tmp = path + '.' + randomUUID() + '.tmp'
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, path)
  }
  save(s: State, select = false) {
    s.updatedAt = new Date().toISOString()
    mkdirSync(this.dir(s), { recursive: true, mode: 0o700 })
    this.atomic(join(this.dir(s), 'state.json'), s)
    if (select) this.atomic(this.pointer, { id: s.id })
  }
  event(s: State, kind: string, data: Record<string, unknown> = {}) {
    mkdirSync(this.dir(s), { recursive: true, mode: 0o700 })
    appendFileSync(
      join(this.dir(s), 'events.jsonl'),
      JSON.stringify({ at: new Date().toISOString(), kind, ...data }) + '\n',
      { mode: 0o600 },
    )
  }
  signal(s: State, kind: string, value: string) {
    value = clean(value, 200)
    const old = s.signals.find((x) => x.kind === kind && x.value === value)
    if (old) old.count++
    else if (s.signals.length < 100) s.signals.push({ kind, value, count: 1 })
  }
  report(s: State) {
    const lines = [
      t('# Web QA report', '# 웹 QA 보고서'),
      '',
      t('Target: ', '대상: ') + s.config.name,
      'URL: ' + s.config.url,
      t('Status: ', '상태: ') + s.status + ' / ' + s.reason,
      t('Actions: ', '단계 수: ') + s.actions + t(' / Compactions: ', ' / 압축: ') + s.compactions,
      '',
      t('## Test results', '## 테스트 결과'),
      ...s.cases.flatMap((c) => [
        '- ' + c.id + ' [' + c.result + '] ' + c.title + ' — ' + (c.evidence || t('not verified', '미검증')),
        ...(c.expected ? [t('  - Criterion: ', '  - 기준: ') + c.expected] : []),
        ...(c.actual ? [t('  - Actual: ', '  - 실제: ') + c.actual] : []),
      ]),
      '',
      t(
        '## Findings (observed by the model; those reproduced 0 times need a person to reproduce them)',
        '## 발견 사항 (모델 관찰; 재현 확인 0회는 사람의 재현 필요)',
      ),
      ...s.bugs.flatMap((b) => [
        '',
        '### ' + b.id + ' ' + b.title + ' (' + b.severity + ')',
        t('Steps: ', '재현: ') + b.steps,
        t('Expected: ', '기대: ') + b.expected,
        t('Actual: ', '실제: ') + b.actual,
        t('Evidence: ', '증거: ') + b.evidence,
        t('Times reproduced: ', '재현 확인: ') + b.reproduced + t('', '회'),
      ]),
      '',
      t('## Automatic diagnostic signals (sample; may contain duplicates)', '## 자동 진단 신호 (표본; 중복 가능)'),
      ...s.signals.map((v) => '- ' + v.kind + ': ' + v.value + ' × ' + v.count),
      '',
      t('## Observation notes', '## 관찰 메모'),
      ...s.observations.map((v) => '- ' + v),
      '',
      t('## Limits', '## 한계'),
      t(
        'Items that were not run are not counted as passed. Console and network samples do not guarantee the state of the whole server. No scores are made up.',
        '미실행 항목은 통과로 간주하지 않음. 콘솔/네트워크 표본은 서버 전체 상태를 보장하지 않음. 점수는 임의 생성하지 않음.',
      ),
      t('Latest note: ', '최근 상태: ') + s.note,
    ]
    const p = join(this.dir(s), 'report.md')
    writeFileSync(p, lines.join('\n') + '\n', { mode: 0o600 })
    return p
  }
}
export function evidenceId(text: string) {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}
