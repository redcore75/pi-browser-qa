import { chromeUrl } from './chrome.ts'

export interface Socket {
  addEventListener(type: 'open' | 'message' | 'close' | 'error', f: (e: any) => void): void
  send(data: string): void
  close(): void
}
export interface Cdp {
  /** 명령을 보내고 답이 오면 then 을 부른다. 답에는 result 나 error 가 있다. */
  send: (method: string, params: object, then: (reply: any) => void, sessionId?: string) => void
  readonly alive: () => boolean
  readonly close: () => void
}

/** 확장이 직접 연결할 주소. 하네스가 연결하는 동안에는 IPv4-mapped 형태로 바뀌어 있다(harness.ts). */
export const cdpUrl = async () => (await chromeUrl())?.replace('//[::ffff:7f00:1]', '//127.0.0.1')

/** Chrome 과 주고받는 연결 하나. 끊기거나 보내지 못하거나 닫으면 closed 를 한 번 부른다. */
export function connectCdp(
  socket: Socket,
  on: { open: (cdp: Cdp) => void; closed: () => void; event?: (m: any) => void },
): Cdp {
  let alive = true,
    next = 1
  const waiting = new Map<number, (reply: any) => void>()
  const close = () => {
    if (!alive) return
    alive = false
    try {
      socket.close()
    } catch {}
    on.closed()
  }
  const cdp: Cdp = {
    alive: () => alive,
    close,
    send(method, params, then, sessionId) {
      const id = next++
      waiting.set(id, then)
      try {
        socket.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }))
      } catch {
        close()
      }
    },
  }
  socket.addEventListener('close', close)
  socket.addEventListener('error', close)
  socket.addEventListener('open', () => on.open(cdp))
  socket.addEventListener('message', (e) => {
    if (!alive) return
    let m: any
    try {
      m = JSON.parse(String(e.data))
    } catch {
      return
    }
    if (m.id === undefined) return on.event?.(m)
    const then = waiting.get(m.id)
    waiting.delete(m.id)
    then?.(m)
  })
  return cdp
}
