import { chromeUrl } from './chrome.ts'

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
export interface Socket {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', f: (e: any) => void): void
  send(data: string): void
  close(): void
}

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
    let socket: Socket | null = null,
      session = '',
      alive = true,
      next = 1
    const waiting = new Map<number, (m: any) => void>()
    const stop = () => {
      if (!alive) return
      alive = false
      clearTimeout(timer)
      try {
        socket?.close()
      } catch {}
      done(null)
    }
    const timer = setTimeout(stop, timeoutMs)
    const send = (method: string, params: object, then: (m: any) => void) => {
      const id = next++
      waiting.set(id, then)
      try {
        socket!.send(JSON.stringify({ id, method, params, ...(session && { sessionId: session }) }))
      } catch {
        stop()
      }
    }
    try {
      socket = open()
    } catch {
      return stop()
    }
    socket.addEventListener('close', stop)
    socket.addEventListener('error', stop)
    socket.addEventListener('open', () =>
      send('Target.attachToTarget', { targetId, flatten: true }, (r) => {
        if (typeof r.result?.sessionId !== 'string') return stop()
        session = r.result.sessionId
        send('Page.enable', {}, (e) => {
          if (e.error) return stop()
          clearTimeout(timer)
          done({ targetId, alive: () => alive, close: stop })
        })
      }),
    )
    socket.addEventListener('message', (e) => {
      if (!alive) return
      let m: any
      try {
        m = JSON.parse(String(e.data))
      } catch {
        return
      }
      if (m.id !== undefined) {
        const then = waiting.get(m.id)
        waiting.delete(m.id)
        then?.(m)
      } else if (m.method === 'Target.detachedFromTarget' && m.params?.sessionId === session) stop()
      else if (m.method === 'Page.javascriptDialogOpening' && m.sessionId === session) {
        const type = String(m.params?.type ?? 'alert')
        const accepted = decide(type)
        send('Page.handleJavaScriptDialog', { accept: accepted }, (r) => {
          if (!r.error) handled({ type, message: String(m.params?.message ?? ''), accepted })
        })
      }
    })
  })
}

/** 확장이 직접 연결할 주소. 하네스가 연결하는 동안에는 IPv4-mapped 형태로 바뀌어 있다(harness.ts). */
export const cdpUrl = async () => (await chromeUrl())?.replace('//[::ffff:7f00:1]', '//127.0.0.1')

export const watchDialogs: WatchDialogs = async (targetId, decide, handled) => {
  const url = await cdpUrl()
  return url ? connectDialogs(() => new WebSocket(url), targetId, decide, handled) : null
}
