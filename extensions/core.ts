import { mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'

export type Mode = 'game' | 'web'
const regression = '회귀: 이전 실행의 fail · blocked 항목 위주'
export const profiles = {
  game: {
    beginner: '신규 이용자: 설명, 튜토리얼, 첫 목표와 진입 장벽',
    economic: '경제형: 자원 생산·소비·성장 흐름',
    aggressive: '전투형: 허용된 테스트 대상과 전투·보상',
    casual: '라이트: 짧은 접속, 대기, 재접속',
    explorer: '탐험형: 콘텐츠 접근성, 이동, 발견',
    regression,
  },
  web: {
    visitor: '첫 방문자: 첫 화면, 안내, 주요 메뉴',
    task: '작업 수행: 목표 기능을 처음부터 끝까지',
    navigator: '탐색: 링크 · 메뉴 · 뒤로 가기의 일관성',
    regression,
  },
} as const
const defaultProfile: Record<Mode, string> = { game: 'beginner', web: 'visitor' }
export type Profile = keyof typeof profiles.game | keyof typeof profiles.web
export const profileGoal = (mode: Mode, p: string) => (profiles[mode] as Record<string, string>)[p] ?? ''
export type Genre = 'auto' | 'slg' | 'rpg' | 'idle' | 'puzzle' | 'card' | 'management' | 'unknown'
export type Result = 'pending' | 'pass' | 'fail' | 'blocked' | 'skipped'
export interface Config {
  mode: Mode
  name: string
  url: string
  genre: Genre
  profile: Profile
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
  genre: Genre
  genreEvidence: string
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
  carried: Goal[]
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
    throw Error('HTTP(S) URL만 허용하며 인증정보는 URL에 넣지 마세요.')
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
  if (!Number.isInteger(n) || n < min || n > max) throw Error('설정 숫자 범위 오류')
  return n
}
const OBJECTIVE_EXPECTED = '목표 문구에 맞는 결과를 화면에서 확인한다'
function goal(x: unknown): Goal {
  if (typeof x === 'string') return { title: clean(x, 200), expected: OBJECTIVE_EXPECTED }
  const o = x as Record<string, unknown> | null
  if (!o || typeof o.title !== 'string' || !o.title.trim())
    throw Error('objectives 항목은 문자열 또는 {title, expected}')
  return { title: clean(o.title, 200), expected: clean(o.expected ?? OBJECTIVE_EXPECTED, 300) }
}
const genres: Genre[] = ['auto', 'slg', 'rpg', 'idle', 'puzzle', 'card', 'management', 'unknown']
export function config(raw: Record<string, unknown>): Config {
  const u = validUrl(String(raw.url ?? ''))
  if (u.search || u.hash) throw Error('설정 URL에서 query/hash를 제거하세요.')
  const mode = String(raw.mode ?? 'game') as Mode
  if (mode !== 'game' && mode !== 'web') throw Error('mode는 game 또는 web')
  const genre = String(raw.genre ?? 'auto') as Genre
  const profile = String(raw.profile ?? defaultProfile[mode]) as Profile
  if (!genres.includes(genre) || !Object.hasOwn(profiles[mode], profile))
    throw Error('지원하지 않는 장르 또는 ' + mode + ' 프로필')
  if (mode === 'web' && genre !== 'auto') throw Error('genre는 game 모드에서만 지정')
  if (raw.objectives !== undefined && !Array.isArray(raw.objectives)) throw Error('objectives는 배열이어야 합니다')
  return {
    mode,
    name: clean(raw.name ?? u.hostname, 100),
    url: u.href,
    genre,
    profile,
    durationMinutes: integer(raw.durationMinutes, 30, 1, 1440),
    maxActions: integer(raw.maxActions, 120, 1, 2000),
    maxRounds: integer(raw.maxRounds, 12, 1, 100),
    maxFailures: integer(raw.maxFailures, 3, 1, 10),
    objectives: ((raw.objectives as unknown[]) ?? []).slice(0, 12).map(goal),
  }
}
export function detectGenre(text: string): { genre: Genre; evidence: string } {
  const words: Record<string, string[]> = {
    slg: ['건설', '병력', '정찰', 'building', 'troop', 'scout'],
    rpg: ['장비', '퀘스트', '경험치', 'equipment', 'quest', 'xp'],
    idle: ['방치', '오프라인 보상', '자동 생산', 'idle', 'offline reward'],
    puzzle: ['퍼즐', '스테이지', '정답', 'puzzle', 'match', 'level'],
    card: ['카드', '덱', '턴', 'card', 'deck', 'turn'],
    management: ['직원', '매출', '공장', 'employee', 'revenue', 'factory'],
  }
  const lower = text.toLowerCase()
  const ranked = Object.entries(words)
    .map(([g, w]) => ({ genre: g as Genre, hits: w.filter((x) => lower.includes(x)) }))
    .sort((a, b) => b.hits.length - a.hits.length)
  const top = ranked[0]
  return top.hits.length >= 2 && top.hits.length > ranked[1].hits.length
    ? { genre: top.genre, evidence: 'UI 키워드: ' + top.hits.join(', ') }
    : { genre: 'unknown', evidence: 'UI 근거 부족 또는 장르 중복; 추가 관찰 필요' }
}
const g = (title: string, expected: string): Goal => ({ title, expected })
const basePlan = [
  g('접속/화면 로딩', '설정 URL 에서 게임 첫 화면이 오류 화면 없이 표시된다'),
  g('첫 목표와 조작 안내', '첫 화면에 다음에 할 행동을 알려주는 안내나 버튼이 있다'),
  g('핵심 플레이 루프', '주요 행동을 한 번 하면 화면 상태가 그 행동에 맞게 바뀐다'),
  g('진행 및 보상 확인', '행동 결과로 자원 · 보상 · 진행도 표시가 바뀐다'),
  g('UI 오류 확인', '조작하는 동안 콘솔 error · 4xx/5xx 응답 · 깨지거나 겹친 UI 가 없다'),
]
const webPlan = [
  g('페이지 로딩', '설정 URL 에서 첫 화면이 오류 화면 없이 표시된다'),
  g('주요 탐색', '메뉴 · 링크로 주요 화면에 이동하고 원래 화면으로 돌아올 수 있다'),
  g('핵심 기능 흐름', '대표 기능 하나를 처음부터 끝까지 하면 결과 화면이나 완료 안내가 표시된다'),
  g('입력 검증', '필수값을 비우거나 형식이 틀린 값을 넣으면 제출되지 않고 오류 안내가 표시된다'),
  g('UI 오류 확인', '조작하는 동안 콘솔 error · 4xx/5xx 응답 · 깨지거나 겹친 UI 가 없다'),
]
const genrePlan: Partial<Record<Genre, Goal[]>> = {
  slg: [
    g('건설 및 자원 변화', '건설을 시작하면 자원이 차감되고 건설 진행이 표시된다'),
    g('병력 생산 및 정찰/전투', '병력 생산 · 정찰 · 전투 중 하나를 시작하면 결과나 진행 상태가 표시된다'),
    g('대기 콘텐츠', '대기 중에 할 수 있는 다른 행동이 화면에 있다'),
  ],
  rpg: [
    g('퀘스트 및 성장', '퀘스트를 진행하면 목록 · 경험치 · 레벨 중 하나가 바뀐다'),
    g('장비와 전투', '장비를 바꾸거나 전투를 하면 능력치나 전투 결과가 표시된다'),
  ],
  idle: [g('대기 보상 및 재접속', '대기 뒤 보상 수령 UI 가 나타나고 수령하면 자원이 바뀐다')],
  puzzle: [g('문제 해결 및 실패/재시도', '실패하면 재시도할 수 있고, 성공하면 다음 단계로 넘어간다')],
  card: [g('턴 진행 및 승패', '턴을 넘기면 상대 행동이 진행되고, 끝나면 승패가 표시된다')],
  management: [g('생산/소비 흐름', '생산하면 재고나 자원이 늘고, 소비하면 줄어든다')],
}
export function plan(mode: Mode, genre: Genre, objectives: Goal[], carried: Goal[] = []): Case[] {
  const seen = new Set<string>()
  const base = mode === 'web' ? webPlan : [...basePlan, ...(genrePlan[genre] ?? [])]
  return [...base, ...objectives, ...carried]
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
    .map((x) => (x.title.startsWith('회귀: ') ? x : g('회귀: ' + x.title, x.expected || OBJECTIVE_EXPECTED)))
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
  s.config.mode ??= 'game'
  s.refs ??= []
  s.carried ??= []
  for (const c of s.cases) {
    c.expected ??= ''
    c.actual ??= ''
  }
  for (const b of s.bugs) b.reproduced ??= 0
  return s
}
export function newState(c: Config, prev: State | null = null): State {
  const carried =
    c.profile === 'regression' && prev && sameOrigin(prev.config.url, c.url) ? regressionSeeds(normalize(prev)) : []
  return {
    id: randomUUID(),
    config: c,
    status: 'ready',
    reason: '설정 완료',
    startedAt: null,
    deadline: null,
    updatedAt: new Date().toISOString(),
    targetId: null,
    genre: c.mode === 'web' ? 'unknown' : c.genre,
    genreEvidence: c.mode === 'web' ? '웹 모드: 장르 없음' : c.genre === 'auto' ? '' : '사용자 지정',
    cases: plan(c.mode, c.genre, c.objectives, carried),
    bugs: [],
    actions: 0,
    failures: 0,
    rounds: 0,
    compactions: 0,
    note: '',
    observations: [],
    signals: [],
    refs: [],
    carried,
  }
}
export function budget(s: State, now = Date.now()): string | null {
  if (s.deadline !== null && now >= s.deadline) return '시간 제한'
  if (s.actions >= s.config.maxActions) return 'QA 단계 한도'
  if (s.failures >= s.config.maxFailures) return '연속 실패 한도'
  if (s.rounds >= s.config.maxRounds) return '자동 재개 한도'
  return null
}
export function summary(s: State) {
  return {
    run: s.id,
    status: s.status,
    reason: s.reason,
    url: s.config.url,
    profile: s.config.profile,
    mode: s.config.mode,
    profileGoal: profileGoal(s.config.mode, s.config.profile),
    genre: s.genre,
    genreEvidence: s.genreEvidence,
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
      s.config.mode === 'web' ? '# 웹 QA 보고서' : '# 웹게임 QA 보고서',
      '',
      (s.config.mode === 'web' ? '대상: ' : '게임: ') + s.config.name,
      'URL: ' + s.config.url,
      '프로필: ' + s.config.profile,
      ...(s.config.mode === 'web' ? [] : ['장르: ' + s.genre + ' (' + s.genreEvidence + ')']),
      '상태: ' + s.status + ' / ' + s.reason,
      '단계 수: ' + s.actions + ' / 압축: ' + s.compactions,
      '',
      '## 테스트 결과',
      ...s.cases.flatMap((c) => [
        '- ' + c.id + ' [' + c.result + '] ' + c.title + ' — ' + (c.evidence || '미검증'),
        ...(c.expected ? ['  - 기준: ' + c.expected] : []),
        ...(c.actual ? ['  - 실제: ' + c.actual] : []),
      ]),
      '',
      '## 발견 사항 (모델 관찰; 재현 확인 0회는 사람의 재현 필요)',
      ...s.bugs.flatMap((b) => [
        '',
        '### ' + b.id + ' ' + b.title + ' (' + b.severity + ')',
        '재현: ' + b.steps,
        '기대: ' + b.expected,
        '실제: ' + b.actual,
        '증거: ' + b.evidence,
        '재현 확인: ' + b.reproduced + '회',
      ]),
      '',
      '## 자동 진단 신호 (표본; 중복 가능)',
      ...s.signals.map((v) => '- ' + v.kind + ': ' + v.value + ' × ' + v.count),
      '',
      '## 관찰 메모',
      ...s.observations.map((v) => '- ' + v),
      '',
      '## 한계',
      '미실행 항목은 통과로 간주하지 않음. 콘솔/네트워크 표본은 서버 전체 상태를 보장하지 않음. 점수는 임의 생성하지 않음.',
      '최근 상태: ' + s.note,
    ]
    const p = join(this.dir(s), 'report.md')
    writeFileSync(p, lines.join('\n') + '\n', { mode: 0o600 })
    return p
  }
}
export function evidenceId(text: string) {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}
