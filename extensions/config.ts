import { clean, validUrl, type Config, type Goal } from './core.ts'
import { t } from './lang.ts'

const integer = (v: unknown, d: number, min: number, max: number) => {
  const n = v === undefined ? d : Number(v)
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error(t('A number in the settings is out of range', '설정 숫자 범위 오류'))
  return n
}
export const objectiveExpected = () =>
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
