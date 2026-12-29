import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { closeSync, mkdirSync, openSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChromeState } from './chrome.ts'
import { budget, clean, summary, type Config, type State } from './core.ts'
import { t } from './lang.ts'
import { newState } from './plan.ts'
import { own, required, rules } from './shared.ts'
import type { Store } from './store.ts'

/** 이 Pi 세션의 QA 실행 하나. 명령 · 이벤트 · 도구가 함께 쓴다. */
export class Session {
  store!: Store
  state: State | null = null
  /** QA 를 시작하기 전의 도구 목록. QA 가 끝나면 되돌린다. */
  savedTools: string[] | null = null
  lock: string | null = null
  // 문장 요청으로 승인받은 설정, 또는 멈춘 실행의 재개 요청. 에이전트가 멈추면 시작한다.
  requested: Config | 'resume' | null = null
  lastProgress = ''
  /** 실행이 멈추거나 끝날 때 할 일. 탭에 붙은 연결을 끊는다. */
  onStop = () => {}
  readonly pi: ExtensionAPI
  readonly chrome: () => Promise<ChromeState>

  constructor(pi: ExtensionAPI, chrome: () => Promise<ChromeState>) {
    this.pi = pi
    this.chrome = chrome
  }
  harnessPath() {
    return this.pi.getAllTools().find((t) => t.name === 'browser_setup')?.sourceInfo?.path
  }
  /** 저장된 실행을 다시 읽는다. 실행 중이면 메모리의 상태가 최신이다. */
  current() {
    if (!this.lock) this.state = this.store.load()
    return this.state
  }
  requireIdle(ctx: ExtensionContext) {
    if (!ctx.isIdle()) throw Error(t('Run this when Pi is idle', 'Pi가 유휴 상태일 때 실행하세요'))
    if (this.lock) throw Error(t('QA is already running', '현재 QA 실행 중'))
  }
  save() {
    if (this.state) this.store.save(this.state)
  }
  release() {
    if (this.lock) {
      try {
        unlinkSync(this.lock)
      } catch {}
      this.lock = null
    }
  }
  acquire() {
    const path = join(this.store.root, 'active.lock')
    mkdirSync(this.store.root, { recursive: true, mode: 0o700 })
    try {
      const fd = openSync(path, 'wx', 0o600)
      try {
        writeFileSync(fd, String(process.pid))
      } finally {
        closeSync(fd)
      }
      this.lock = path
    } catch {
      throw Error(
        t(
          'Another QA session is running or a lock file was left behind. See lock recovery in the operation runbook (document/08_operation).',
          '다른 QA 세션이 실행 중이거나 잠금 파일이 남아 있습니다. 운영 런북(document/08_operation)의 잠금 복구 절차를 확인하세요.',
        ),
      )
    }
  }
  restore() {
    this.onStop()
    if (this.savedTools) {
      this.pi.setActiveTools(this.savedTools)
      this.savedTools = null
    }
    this.release()
  }
  finish(status: 'paused' | 'completed', why: string) {
    if (!this.state) return
    this.onStop()
    this.state.status = status
    this.state.reason = clean(why, 200)
    this.save()
    this.store.event(this.state, status, { reason: this.state.reason })
    this.store.report(this.state)
  }
  /** 멈춘 실행을 이어 갈 수 없는 이유. 이어 갈 수 있으면 null. */
  blocker(s: State | null) {
    return s?.status === 'paused' && s.cases.some((c) => c.result === 'pending')
      ? budget(s)
      : 'No paused run to continue'
  }
  active(): State {
    if (!this.state || this.state.status !== 'running')
      throw Error(
        t('No active QA run. Use /bqa-start or /bqa-resume', '활성 QA 실행 없음. /bqa-start 또는 /bqa-resume'),
      )
    const why = budget(this.state)
    if (why) {
      this.finish('paused', why)
      throw Error(why)
    }
    return this.state
  }
  progress() {
    return this.state
      ? JSON.stringify([
          this.state.cases.map((c) => c.result),
          this.state.bugs.map((b) => b.reproduced),
          this.state.note,
          this.state.observations.length,
        ])
      : ''
  }
  context() {
    return JSON.stringify(summary(this.state!))
  }
  notify(ctx: ExtensionContext, msg: string) {
    ctx.ui.notify(msg, 'info')
  }
  /** 이 실행의 탭을 닫을 목록에 넣는다. 새 탭이 열린 뒤에 닫는다. */
  retire(s: State) {
    return [...(s.oldTabs ?? []), ...(s.targetId ? [{ id: s.targetId, url: s.config.url }] : [])].slice(-20)
  }
  setup(c: Config, basic = true) {
    this.acquire()
    try {
      const prev = this.store.load()
      this.state = newState(c, prev, basic)
      if (prev) this.state.oldTabs = this.retire(prev)
      this.store.save(this.state, true)
      this.store.event(this.state, 'setup')
      return this.state
    } finally {
      this.release()
    }
  }
  /** 저장된 실행을 시작하거나 재개할 수 없으면 이유를 던진다. */
  private checkStart(s: State | null, resume: boolean): asserts s is State {
    if (!s || s.status === 'completed')
      throw Error(t('Create a new run with /bqa-setup', '/bqa-setup으로 새 실행을 구성하세요'))
    if (!resume && s.status !== 'ready')
      throw Error(t('Use /bqa-resume for an existing run', '기존 실행은 /bqa-resume 사용'))
    if (resume && s.status === 'ready') throw Error(t('Use /bqa-start for a new run', '새 실행은 /bqa-start 사용'))
    const available = new Set(this.pi.getAllTools().map((t) => t.name))
    const missing = required.filter((n) => !available.has(n))
    if (missing.length)
      throw Error(
        t('Missing harness tools: ', '하네스 도구 누락: ') +
          missing.join(', ') +
          t('; install the harness, then run /browser-setup', '; 설치 후 /browser-setup'),
      )
    if (resume && budget(s))
      throw Error(
        t(
          'The existing run has used up its limits. Create a new run with /bqa-setup.',
          '기존 실행의 예산이 종료되었습니다. /bqa-setup으로 새 실행을 만드세요.',
        ),
      )
  }
  async start(ctx: ExtensionContext, resume: boolean, confirmed = false) {
    this.requireIdle(ctx)
    this.acquire()
    try {
      this.state = this.store.load()
      this.checkStart(this.state, resume)
      if (
        !confirmed &&
        ctx.hasUI &&
        !(await ctx.ui.confirm(
          t('Start web QA', '웹 QA 시작'),
          this.state.config.url +
            t(' / Approved test account, no payments. Is this right?', ' / 승인된 테스트 계정, 결제 금지. 맞습니까?'),
        ))
      ) {
        this.release()
        return
      }
      const chromeState = await this.chrome()
      if (!this.lock)
        throw Error(t('The run was cancelled while Chrome was starting', 'Chrome 준비 중 실행이 취소되었습니다'))
      if (chromeState === 'launched') this.notify(ctx, t('Launched a test Chrome.', '테스트용 Chrome을 띄웠습니다.'))
      this.savedTools = this.pi.getActiveTools()
      this.state.status = 'running'
      this.state.reason = t('Running', '실행 중')
      this.state.failures = 0
      this.state.startedAt ??= Date.now()
      this.state.deadline ??= Date.now() + this.state.config.durationMinutes * 60000
      this.save()
      this.lastProgress = this.progress()
      this.pi.setActiveTools([...own, ...required])
      this.store.event(this.state, 'start', { resume })
      this.pi.sendUserMessage(
        rules() + '\nState: ' + this.context() + '\nFirst open or recover the dedicated tab with browser_qa_page open.',
      )
    } catch (e) {
      if (this.state?.status === 'running' && this.savedTools) this.finish('paused', t('Failed to start', '시작 실패'))
      this.restore()
      throw e
    }
  }
}
