import { join } from 'node:path'
import { budget, clean } from './core.ts'
import type { BypassProfile } from './harness.ts'
import { t } from './lang.ts'
import type { Session } from './session.ts'
import { own, required, rules } from './shared.ts'
import { Store } from './store.ts'

/** Pi 이벤트에 맞춰 실행을 지키고, 이어 가고, 멈춘다. */
export function registerEvents(q: Session, bypass: BypassProfile, wsl: () => boolean) {
  const { pi } = q
  pi.on('session_start', (_e, ctx) => {
    q.store = new Store(join(ctx.cwd, '.browser-qa'))
    q.state = q.store.load()
  })
  // QA 밖에서 browser_setup 이 끝나면 되돌릴 주소
  let setupCall: { id: string; restore: () => void } | null = null
  const setupDone = () => {
    setupCall?.restore()
    setupCall = null
  }
  /**
   * 모델이 QA 를 거치지 않고 하네스를 바로 연결할 때도 WSL 에서는 Windows 의 Chrome 을 쓰게 한다.
   * 두면 하네스가 브라우저를 찾지 못하고, 모델이 셸로 WSL 안에 브라우저를 띄우거나 Windows 의 포트를 연다.
   */
  async function prepareSetup(id: string) {
    setupDone()
    try {
      await q.chrome()
    } catch (e) {
      return {
        block: true,
        reason:
          clean((e as Error).message, 350) +
          ' Tell the user this. Do not launch a browser in WSL, close browsers, or change ports or the firewall.',
      }
    }
    const restore = await bypass(q.harnessPath())
    if (restore) setupCall = { id, restore }
  }
  pi.on('tool_result', (e) => {
    if (e.toolCallId === setupCall?.id) setupDone()
  })
  pi.on('tool_call', async (e) => {
    if (q.requested) return { block: true, reason: 'QA is about to start', terminate: true }
    if (!q.lock && e.toolName === 'browser_setup' && wsl()) return prepareSetup(e.toolCallId)
    if (!q.lock || !q.savedTools) return
    if (!q.state || q.state.status !== 'running')
      return { block: true, reason: 'QA has ended or is paused', terminate: true }
    const why = budget(q.state)
    if (why) {
      q.finish('paused', why)
      return { block: true, reason: why, terminate: true }
    }
    if (!e.parentToolCallId && !own.includes(e.toolName))
      return { block: true, reason: 'Direct tool calls are not allowed during QA' }
    if (e.parentToolCallId && !required.includes(e.toolName))
      return { block: true, reason: 'Tool is not on the QA browser allowlist' }
  })
  pi.on('session_before_compact', () => {
    if (q.lock && q.state) {
      q.save()
      q.store.event(q.state, 'before_compact')
    }
  })
  pi.on('session_compact', () => {
    if (q.lock && q.state) {
      q.state.compactions++
      q.save()
      q.store.event(q.state, 'compact')
    }
  })
  pi.on('context', (e) => {
    if (q.lock && q.state?.status === 'running' && q.state.compactions > 0)
      return {
        messages: [
          ...e.messages,
          {
            role: 'custom' as const,
            customType: 'browser-qa-recovery',
            content: 'Current checkpoint on disk (facts of the work): ' + q.context(),
            display: false,
            timestamp: Date.now(),
          },
        ],
      }
  })
  pi.on('session_compact_failed', () => {
    if (q.lock && q.state?.status === 'running')
      q.finish(
        'paused',
        t('Context compaction failed; check the cause, then resume', '컨텍스트 압축 실패; 원인 확인 후 재개'),
      )
  })
  pi.on('before_agent_start', (e) => {
    if (q.lock && q.state?.status === 'running')
      return { systemPrompt: e.systemPrompt + '\n' + rules() + '\nSaved state: ' + q.context() }
  })
  pi.on('agent_before_settle', (e) => {
    if (!q.lock || q.state?.status !== 'running') return
    if (e.outcome !== 'completed') {
      q.finish('paused', t('Agent error or abort', '에이전트 오류 또는 중단'))
      return
    }
    const why = budget(q.state)
    if (why) {
      q.finish('paused', why)
      return
    }
    if (q.state.cases.every((c) => c.result !== 'pending')) {
      q.finish(
        'completed',
        t('All planned items handled (see the report for results)', '모든 계획 항목 처리 (통과 여부는 보고서 참조)'),
      )
      return
    }
    const p = q.progress()
    if (p === q.lastProgress) {
      q.finish('paused', t('No new results; stopped to avoid an endless loop', '새 검증 결과 없음; 무한 반복 방지'))
      return
    }
    q.lastProgress = p
    q.state.rounds++
    q.save()
    if (budget(q.state)) {
      q.finish('paused', t('Automatic continuation limit reached', '자동 재개 제한'))
      return
    }
    return {
      entries: [
        ...e.entries,
        {
          type: 'custom_message' as const,
          customType: 'browser-qa-checkpoint',
          content: 'Continue QA. ' + rules() + '\n' + q.context(),
          display: false,
        },
      ],
      continue: true,
    }
  })
  pi.on('agent_settled', async (e, ctx) => {
    setupDone()
    if (q.lock) {
      if (q.state?.status === 'running')
        q.finish(
          'paused',
          e.aborted
            ? t('Aborted by the user', '사용자 중단')
            : t('The agent stopped; resume it explicitly', '실행 종료; 명시적 재개 필요'),
        )
      q.restore()
      if (q.state)
        q.notify(
          ctx,
          'QA ' +
            q.state.status +
            ': ' +
            q.state.reason +
            (q.blocker(q.state)
              ? ''
              : t(
                  '\nTo continue in the same tab: enter /bqa-resume, or reply that you are done.',
                  '\n같은 탭에서 이어서 하려면: /bqa-resume 을 입력하거나, 다 했다고 답하세요.',
                )) +
            t('\nReport: ', '\n보고서: ') +
            q.store.report(q.state),
        )
    }
    if (!q.requested) return
    const c = q.requested
    q.requested = null
    if (e.aborted) return
    try {
      if (c === 'resume') await q.start(ctx, true, true)
      else {
        q.setup(c, !c.objectives.length)
        await q.start(ctx, false, true)
      }
    } catch (err) {
      ctx.ui.notify(clean((err as Error).message, 350), 'error')
    }
  })
  pi.on('session_shutdown', () => {
    setupDone()
    q.requested = null
    if (q.lock) {
      if (q.state?.status === 'running') q.finish('paused', t('Session ended', '세션 종료'))
      q.restore()
    }
  })
}
