import { Type, type Static } from 'typebox'
import { clean, hasRef, summary, type Result, type State } from './core.ts'
import { t } from './lang.ts'
import type { Session } from './session.ts'
import { own, string, textResult } from './shared.ts'
import type { TabControl } from './tab-control.ts'

const parameters = Type.Object({
  op: Type.Union(['status', 'case', 'bug', 'repro', 'note', 'pause', 'finish'].map((x) => Type.Literal(x))),
  id: Type.Optional(string(30)),
  result: Type.Optional(Type.Union(['pass', 'fail', 'blocked', 'skipped'].map((x) => Type.Literal(x)))),
  title: Type.Optional(string(200)),
  severity: Type.Optional(Type.Union(['critical', 'high', 'medium', 'low'].map((x) => Type.Literal(x)))),
  steps: Type.Optional(string()),
  expected: Type.Optional(string()),
  actual: Type.Optional(string()),
  evidence: Type.Optional(string()),
  note: Type.Optional(string()),
})
type Params = Static<typeof parameters>

/** 증거에 이번 실행의 관찰 ID 나 스크린샷 경로가 없으면 거부한다. */
function cited(s: State, p: Params) {
  if (!p.evidence || !hasRef(s, p.evidence))
    throw Error(
      'Evidence needs an observation ID or a screenshots/ path from this run. Record after observe or screenshot.',
    )
}
function recordCase(q: Session, s: State, p: Params) {
  const c = s.cases.find((c) => c.id === p.id)
  if (!c || !p.result || !p.evidence?.trim()) throw Error('A case ID, a result, and real evidence are required')
  if (p.result === 'pass' || p.result === 'fail') cited(s, p)
  const from = c.result
  c.result = p.result as Result
  c.evidence = clean(p.evidence)
  c.actual = clean(p.actual ?? '')
  q.store.event(s, 'case', { id: c.id, from, to: c.result, evidence: c.evidence, actual: c.actual })
}
function recordBug(q: Session, s: State, p: Params) {
  if (!p.title || !p.severity || !p.steps || !p.expected || !p.actual || !p.evidence)
    throw Error('A required bug field is missing')
  cited(s, p)
  const key = (x: string) => x.replace(/\s+/g, ' ').trim().toLowerCase()
  const same = s.bugs.find((b) => key(b.title) === key(clean(p.title!)))
  if (same) throw Error(same.id + ' is the same bug. If you confirmed it again, record it with repro.')
  if (s.bugs.length >= 100) throw Error('Bug storage limit reached')
  s.bugs.push({
    id: 'B' + (s.bugs.length + 1),
    title: clean(p.title),
    severity: p.severity as any,
    steps: clean(p.steps),
    expected: clean(p.expected),
    actual: clean(p.actual),
    evidence: clean(p.evidence),
    at: new Date().toISOString(),
    reproduced: 0,
  })
  q.store.event(s, 'bug', { id: s.bugs.at(-1)!.id, severity: p.severity })
}
/** 같은 버그를 다시 확인한 횟수를 올린다. */
function recordRepro(q: Session, s: State, p: Params) {
  const b = s.bugs.find((b) => b.id === p.id)
  if (!b) throw Error('A bug ID is required')
  cited(s, p)
  b.reproduced++
  q.store.event(s, 'repro', { id: b.id, evidence: clean(p.evidence) })
}
function recordNote(s: State, p: Params) {
  if (!p.note) throw Error('note is required')
  s.note = clean(p.note)
  if (s.observations.length < 100 && !s.observations.includes(s.note)) s.observations.push(s.note)
}

/** 결과를 기록하고 실행을 멈추거나 끝내는 모델용 도구 */
export function registerRecord(q: Session, tab: TabControl) {
  const { pi } = q
  pi.registerTool({
    name: own[1],
    label: 'Browser QA record',
    description:
      'Record case results, bugs, bug reproduction (repro), observed-fact notes, pause or finish. pass/fail, bug and repro evidence must cite an observation ID or screenshot path from this run. Use status immediately after compaction or resuming; status returns current checkpoint.',
    defaultActive: false,
    executionMode: 'sequential',
    parameters,
    async execute(_id, p, signal, _up, ctx) {
      try {
        const s = q.active()
        const last = p.op === 'case' && p.result && s.cases.every((c) => (c.id === p.id) === (c.result === 'pending'))
        // 일시 중지에서는 사용자가 로그인할 탭을 찾도록 표시를 남긴다.
        if (p.op === 'finish' || last) {
          await tab.unmark(s, ctx, signal)
          q.active()
        }
        s.actions++
        q.save()
        if (p.op === 'case') recordCase(q, s, p)
        if (p.op === 'bug') recordBug(q, s, p)
        if (p.op === 'repro') recordRepro(q, s, p)
        if (p.op === 'note') recordNote(s, p)
        if (p.op === 'pause') q.finish('paused', p.note || t('Needs action by the user', '사용자 조치 필요'))
        if (p.op === 'finish')
          q.finish(
            s.cases.some((c) => c.result === 'pending') ? 'paused' : 'completed',
            p.note || t('Ended by the model', '모델 종료 요청'),
          )
        q.save()
        q.store.event(s, 'record', { op: p.op, id: p.id ?? null })
        return textResult(
          JSON.stringify(summary(s)) +
            (p.op === 'pause'
              ? '\nTell the user exactly what to do, in the tab titled [QA], and that to continue they enter /bqa-resume or reply that they are done. On that reply call browser_qa_resume; it continues in the same tab.'
              : ''),
        )
      } catch (e) {
        return textResult('QA record error: ' + clean((e as Error).message, 300))
      }
    },
  })
}
