import { createHash } from 'node:crypto'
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
export function evidenceId(text: string) {
  return createHash('sha256').update(text).digest('hex').slice(0, 12)
}
