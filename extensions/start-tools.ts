import { Type } from 'typebox'
import { approve } from './commands.ts'
import { config } from './config.ts'
import { clean, sameOrigin } from './core.ts'
import type { Session } from './session.ts'
import { textResult } from './shared.ts'

/** 문장 요청으로 QA 를 시작하거나 이어 가는 모델용 도구. QA 중이 아닐 때 보인다. */
export function registerStartTools(q: Session) {
  const { pi } = q
  pi.registerTool({
    name: 'browser_qa_start',
    label: 'Browser QA start',
    description:
      'Start a recorded QA run on a website or web game when the user asks to test, check or QA a URL. Pass the URL from the user message and one goal per thing to verify. The user confirms, then QA starts after this response. Do not call it for ordinary browsing or questions.',
    promptSnippet: 'Start website QA (testing with recorded results and a report) from a user request',
    promptGuidelines: [
      'When the user gives a URL and asks to test, check, or QA it, call browser_qa_start instead of operating the page with other browser_* tools. If there is no URL, ask for it first.',
      'QA launches the test browser itself. Never launch or close browsers, or change ports or the firewall, through the shell for it.',
      'To continue a paused run, for example after the user logged in, call browser_qa_resume, not browser_qa_start.',
    ],
    exposure: 'model-only',
    executionMode: 'sequential',
    parameters: Type.Object({
      url: Type.String({ maxLength: 500, description: 'Start URL without query or hash' }),
      goals: Type.Optional(
        Type.Array(
          Type.Object({
            title: Type.String({ maxLength: 200, description: 'What to do, in the user language' }),
            expected: Type.String({ maxLength: 300, description: 'Visible result that means pass' }),
          }),
          { maxItems: 12, description: 'Only what the user asked for. Omit to run the basic checks.' },
        ),
      ),
      restart: Type.Optional(
        Type.Boolean({
          description: 'Drop the paused run on this site and open a new tab. Only when the user wants a new test',
        }),
      ),
    }),
    async execute(_id, p, _signal, _up, ctx) {
      try {
        if (q.lock) throw Error('QA is already running')
        const c = config({ url: p.url, objectives: p.goals })
        const old = q.store.load()
        // 새 실행은 새 탭을 열어 그 탭의 로그인을 잃는다. 이어 갈 수 있는 실행이 있으면 먼저 재개로 돌린다.
        if (!p.restart && old?.targetId && !q.blocker(old) && sameOrigin(c.url, old.config.url))
          return textResult(
            'Not started, and the goals in this call were not saved: a paused run on this site can continue in its own tab, where the user may have logged in. Its remaining goals: ' +
              old.cases
                .filter((x) => x.result === 'pending')
                .map((x) => x.title)
                .join('; ') +
              '. If the user wants to continue that run, call browser_qa_resume. If the user asked for a different test, call browser_qa_start again with the new goals and restart: true.',
          )
        if (!ctx.hasUI)
          throw Error('Cannot show a confirmation dialog. The user must start with /bqa-setup and /bqa-start')
        if (!(await approve(ctx, c)))
          return textResult('The user declined. Do not call this again; ask what to change.')
        q.requested = c
        return { ...textResult('Approved. QA starts when this response ends.'), terminate: true }
      } catch (e) {
        return textResult('QA start error: ' + clean((e as Error).message, 300))
      }
    },
  })
  pi.registerTool({
    name: 'browser_qa_resume',
    label: 'Browser QA resume',
    description:
      'Continue the paused QA run in the same browser tab, with its results and limits. Call it when the user says to continue or that the login or other requested step is done. QA continues after this response.',
    promptSnippet: 'Continue a paused website QA run in the same tab',
    exposure: 'model-only',
    executionMode: 'sequential',
    parameters: Type.Object({}),
    async execute() {
      try {
        if (q.lock) throw Error('QA is already running')
        const why = q.blocker(q.store.load())
        if (why) throw Error(why + '. Tell the user; a new run needs browser_qa_start')
        q.requested = 'resume'
        return { ...textResult('QA continues in the same tab when this response ends.'), terminate: true }
      } catch (e) {
        return textResult('QA resume error: ' + clean((e as Error).message, 300))
      }
    },
  })
}
