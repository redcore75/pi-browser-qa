import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent'
import { clean, sameOrigin, type State } from './core.ts'
import type { Dialog, WatchDialogs, Watcher } from './dialogs.ts'
import type { BypassProfile } from './harness.ts'
import { t } from './lang.ts'
import type { Session } from './session.ts'
import type { Call } from './shared.ts'
import { markTab, unmarkTab } from './tab-mark.ts'
import type { OldTab } from './tabs.ts'

export interface TabDeps {
  bypass: BypassProfile
  watch: WatchDialogs
  closeOld: (tabs: OldTab[]) => Promise<boolean>
  inChrome: (targetId: string) => Promise<boolean | undefined>
}

/** 하네스가 보고한 현재 탭이 승인된 사이트에 있는 전용 탭인지 */
const isDedicated = (s: State, d: any): boolean =>
  !!d?.owned && d.targetId === s.targetId && sameOrigin(d.url, s.config.url)

/** QA 전용 탭 하나를 열고, 조작 전에 확인하고, 사이트가 띄운 창에 답한다. */
export class TabControl {
  // 하네스는 한 번 연결하면 프로필을 쓸지 다시 정하지 않으므로 세션에서 한 번만 하면 된다.
  private bypassed = false
  private watcher: Watcher | null = null
  // 모델에 아직 알리지 않은, 처리한 창
  private popups: Dialog[] = []
  // 모델이 다음 창 하나를 수락하기로 했는지. alert 는 고를 것이 없어 항상 수락한다.
  acceptNext = false
  private readonly q: Session
  private readonly d: TabDeps

  constructor(q: Session, d: TabDeps) {
    this.q = q
    this.d = d
  }
  unwatch() {
    this.watcher?.close()
    this.watcher = null
    this.acceptNext = false
  }
  private async watchTab(s: State, targetId = s.targetId!) {
    if (this.watcher?.alive() && this.watcher.targetId === targetId) return
    this.unwatch()
    const w = await this.d
      .watch(
        targetId,
        (type) => {
          if (type === 'alert') return true
          const yes = this.acceptNext
          this.acceptNext = false
          return yes
        },
        (d) => {
          const shown = { ...d, message: clean(d.message, 200) }
          this.popups.push(shown)
          this.q.store.event(s, 'dialog', { ...shown })
        },
      )
      .catch(() => null)
    // 연결하는 동안 멈췄으면 창은 사용자의 것이다.
    if (w && this.q.state?.status !== 'running') w.close()
    else this.watcher = w
  }
  popupText() {
    const seen = this.popups
    this.popups = []
    return seen
      .map(
        (d) =>
          `\nThe site showed a ${d.type} dialog: ${JSON.stringify(d.message)} (${d.accepted ? 'accepted' : 'dismissed'} automatically).` +
          (d.accepted ? '' : ' If a goal needs it accepted, repeat the action with dialog: "accept".'),
      )
      .join('')
  }
  /** 저장된 프로필을 쓰지 않게 주소를 바꾼다. 되돌리는 함수를 주며, 이미 연결했으면 할 일이 없다. */
  async bypass(): Promise<(() => void) | null> {
    return this.bypassed ? null : this.d.bypass(this.q.harnessPath())
  }
  /** 바꾼 주소로 연결에 성공했다. */
  keepBypass() {
    this.bypassed = true
  }
  /** 전용 탭이 승인된 사이트에 있는지 확인한다. 조작하거나 읽기 전에 항상 부른다. */
  async verify(s: State, call: Call) {
    const r = await call('browser_current_tab', {})
    const d = r.details as any
    if (!isDedicated(s, d)) {
      this.q.finish(
        'paused',
        t(
          'The dedicated tab or allowed origin does not match. Needs a check by the user',
          '전용 탭/허용 origin 불일치. 사용자 확인 필요',
        ),
      )
      throw Error(
        'The dedicated tab or allowed origin does not match. Check whether the page left the site or needs a login.',
      )
    }
    await this.watchTab(s)
    // 페이지가 바뀌면 표시가 사라지므로 조작마다 다시 붙인다. 표시 실패는 조작 실패가 아니다.
    try {
      await call('browser_execute_js', { expression: markTab, timeoutMs: 3000 })
    } catch {}
  }
  /** 데몬은 Pi 세션끼리 함께 쓰므로 이미 다른 Chrome 에 연결돼 있을 수 있다. 그러면 일시 중지한다. */
  private async sameChrome(id: unknown) {
    if (typeof id !== 'string' || (await this.d.inChrome(id)) !== false) return
    // 데몬을 끝낸 뒤 재개하면 우리 방식으로 다시 띄운다.
    this.bypassed = false
    this.q.finish(
      'paused',
      t(
        'The harness is connected to another Chrome, not the test Chrome. Stop the harness daemon (section 6 of the operation runbook), then run /bqa-resume',
        '하네스가 테스트용이 아닌 다른 Chrome 에 연결돼 있습니다. 하네스 데몬을 끝낸 뒤(운영 런북 §6) /bqa-resume 하세요',
      ),
    )
    throw Error(
      'QA is paused: the harness is connected to another Chrome, not the test Chrome. Tell the user to stop the harness daemon as in section 6 of the operation runbook, then enter /bqa-resume.',
    )
  }
  /** 하네스가 아직 연결되지 않았으면 연결하고 한 번 더 한다. */
  private async connecting(call: Call, f: () => Promise<any>) {
    return f()
      .catch(async (e: Error) => {
        if (!e.message.includes('(not_connected)')) throw e
        await call('browser_setup', {})
        return f()
      })
      .catch((e: Error) => {
        // 하네스에 저장된 프로필이 연결된 Chrome 의 것이 아니면 몇 번을 다시 해도 실패한다.
        if (!/couldn't open a window in|the selected profile/.test(e.message)) throw e
        this.q.finish(
          'paused',
          t(
            'The saved browser profile is not in the test Chrome. Run /browser-profile and choose Clear selection. If asked for a profile again, choose Clear selection again',
            '저장된 브라우저 프로필이 테스트용 Chrome 의 것이 아닙니다. /browser-profile 에서 Clear selection 을 고르세요. 프로필을 다시 물어도 Clear selection 을 고르세요',
          ),
        )
        throw Error(
          'QA is paused: the browser profile saved in the harness is not in the test Chrome. Do not ask the user to open that profile. Tell the user to run /browser-profile, choose Clear selection, then enter /bqa-resume.',
        )
      })
  }
  /** 저장된 탭을 되찾거나 새 탭을 열고, 이전 실행의 탭을 닫는다. 모델에 알릴 결과를 돌려준다. */
  async open(s: State, call: Call): Promise<string> {
    const connected = (f: () => Promise<any>) => this.connecting(call, f)
    let lost = false
    if (s.targetId) {
      try {
        await connected(() => call('browser_switch_tab', { targetId: s.targetId }))
        await this.sameChrome(s.targetId)
      } catch (e) {
        // 탭이 닫혔거나 새 Pi 세션이면 되찾을 수 없다. 그 밖의 일시 오류로 로그인된 탭을 버리지 않는다.
        if (!/not owned by this harness session|No target with given id/.test((e as Error).message)) throw e
        lost = true
      }
    }
    if (!s.targetId || lost) {
      // 하네스는 연결하면서 빈 탭을 만든다. 그 탭이 있으면 새로 열지 않고 쓴다.
      const now = await connected(() => call('browser_current_tab', {})).catch((e: Error) => {
        if (/No tab attached|No target with given id/.test(e.message)) return null
        throw e
      })
      const cur = now?.details as any
      await this.sameChrome(cur?.targetId)
      let id = cur?.owned && /^about:blank(#|$)/.test(cur.url) ? cur.targetId : null
      if (typeof id === 'string') {
        // 여는 동안 사이트가 띄우는 창에도 답하도록 먼저 연결한다.
        await this.watchTab(s, id)
        await call('browser_navigate', { url: s.config.url })
      } else {
        id = ((await connected(() => call('browser_new_tab', { url: s.config.url }))).details as any)?.targetId
        if (typeof id !== 'string') throw Error('The harness returned no targetId')
        await this.sameChrome(id)
      }
      if (lost) s.oldTabs = this.q.retire(s)
      s.targetId = id
      this.q.save()
    }
    await this.verify(s, call)
    const old = (s.oldTabs ?? []).filter((o) => o.id !== s.targetId)
    if (old.length && (await this.d.closeOld(old).catch(() => false))) {
      s.oldTabs = []
      this.q.save()
    }
    return lost
      ? 'The earlier tab was gone, so a new tab was opened in the same run. Results are kept, but the user may have to log in again. Call observe.'
      : 'Test tab ready. Call observe.'
  }
  /** 모델이 실행을 끝낼 때 탭 표시를 지운다. 전용 탭이 아니면 건드리지 않고, 실패해도 기록은 계속한다. */
  async unmark(s: State, ctx: ExtensionToolContext, signal?: AbortSignal) {
    if (!s.targetId) return
    try {
      const d = (await ctx.executeTool('browser_current_tab', {}, { signal })).result.details as any
      if (!isDedicated(s, d)) return
      await ctx.executeTool('browser_execute_js', { expression: unmarkTab, timeoutMs: 3000 }, { signal })
    } catch {}
  }
}
