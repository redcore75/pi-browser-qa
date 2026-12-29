import { cdpUrl, connectCdp, type Socket } from './cdp.ts'

export interface Dialog {
  type: string
  message: string
  accepted: boolean
}
export interface Watcher {
  readonly targetId: string
  readonly alive: () => boolean
  readonly close: () => void
}
export type WatchDialogs = (
  targetId: string,
  /** 창을 수락할지 정한다. 창이 뜨는 즉시 불린다. */
  decide: (type: string) => boolean,
  handled: (d: Dialog) => void,
) => Promise<Watcher | null>

/**
 * 사이트의 alert · confirm · prompt · beforeunload 창에 바로 답한다.
 * 창이 떠 있으면 페이지가 멈춰 하네스의 클릭이 돌아오지 않고, 하네스의 창 닫기 도구는 그 클릭이 끝나야 실행된다.
 * 그래서 전용 탭 하나에만 따로 연결한다. 연결할 수 없으면 null 이고, QA 는 이 기능 없이 계속한다.
 */
export function connectDialogs(
  open: () => Socket,
  targetId: string,
  decide: (type: string) => boolean,
  handled: (d: Dialog) => void,
  timeoutMs = 3000,
): Promise<Watcher | null> {
  return new Promise((done) => {
    let socket: Socket,
      session = ''
    try {
      socket = open()
    } catch {
      return done(null)
    }
    const timer = setTimeout(() => cdp.close(), timeoutMs)
    const cdp = connectCdp(socket, {
      closed: () => {
        clearTimeout(timer)
        done(null)
      },
      open: ({ send, alive, close }) =>
        send('Target.attachToTarget', { targetId, flatten: true }, (r) => {
          if (typeof r.result?.sessionId !== 'string') return close()
          session = r.result.sessionId
          const ready = (e: any) => {
            if (e.error) return close()
            clearTimeout(timer)
            done({ targetId, alive, close })
          }
          send('Page.enable', {}, ready, session)
        }),
      event: (m) => {
        if (m.method === 'Target.detachedFromTarget' && m.params?.sessionId === session) return cdp.close()
        if (m.method !== 'Page.javascriptDialogOpening' || m.sessionId !== session) return
        const type = String(m.params?.type ?? 'alert')
        const accepted = decide(type)
        const answered = (r: any) => {
          if (!r.error) handled({ type, message: String(m.params?.message ?? ''), accepted })
        }
        cdp.send('Page.handleJavaScriptDialog', { accept: accepted }, answered, session)
      },
    })
  })
}

export const watchDialogs: WatchDialogs = async (targetId, decide, handled) => {
  const url = await cdpUrl()
  return url ? connectDialogs(() => new WebSocket(url), targetId, decide, handled) : null
}
