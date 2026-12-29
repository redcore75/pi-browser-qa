import { randomUUID } from 'node:crypto'
import { objectiveExpected } from './config.ts'
import { normalize, sameOrigin, type Case, type Config, type Goal, type State } from './core.ts'
import { t } from './lang.ts'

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
