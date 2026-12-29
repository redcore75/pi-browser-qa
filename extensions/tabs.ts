import { sameOrigin } from './core.ts'
import { cdpUrl, type Socket } from './dialogs.ts'

export interface OldTab {
  id: string
  /** 그 탭에서 테스트한 주소 */
  url: string
}

/**
 * 이전 실행이 쓰던 탭을 닫는다. 새 Pi 세션의 하네스는 이전 세션의 탭을 닫아 주지 않으므로 직접 연결한다.
 * 확장이 기록해 둔 탭만, 그것도 아직 테스트한 사이트에 있을 때만 닫는다. 사용자가 다른 곳으로 옮겨 쓰는 탭은 남긴다.
 * 끝까지 처리했으면 true. false 면 나중에 다시 시도한다.
 */
export async function closeTabs(
  tabs: OldTab[],
  open: () => Socket | Promise<Socket | null> = connect,
  timeoutMs = 3000,
): Promise<boolean> {
  let socket: Socket | null
  try {
    socket = await open()
  } catch {
    return false
  }
  // 제한 시간은 연결을 만든 뒤부터 잰다. 먼저 재면 늦게 만들어진 연결이 닫히지 않고 남는다.
  return socket ? closeOver(socket, tabs, timeoutMs) : false
}
/** 연결된 테스트용 Chrome 에 그 탭이 있는지. 확인할 수 없으면 undefined. */
export async function hasTab(
  id: string,
  open: () => Socket | Promise<Socket | null> = connect,
  timeoutMs = 3000,
): Promise<boolean | undefined> {
  const socket = await Promise.resolve()
    .then(open)
    .catch(() => null)
  if (!socket) return undefined
  return new Promise((done) => {
    const end = (found?: boolean) => {
      clearTimeout(timer)
      done(found)
      try {
        socket.close()
      } catch {}
    }
    const timer = setTimeout(end, timeoutMs)
    socket.addEventListener('close', () => end())
    socket.addEventListener('error', () => end())
    socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Target.getTargets' })))
    socket.addEventListener('message', (e) => {
      try {
        const m = JSON.parse(String(e.data))
        if (m.id === 1) end(m.result.targetInfos.some((x: { targetId: string }) => x.targetId === id))
      } catch {
        end()
      }
    })
  })
}
const connect = async () => {
  const url = await cdpUrl()
  return url ? new WebSocket(url) : null
}
function closeOver(socket: Socket, tabs: OldTab[], timeoutMs: number): Promise<boolean> {
  return new Promise((done) => {
    let left = 0
    const end = (ok: boolean) => {
      clearTimeout(timer)
      done(ok)
      try {
        socket.close()
      } catch {}
    }
    const timer = setTimeout(() => end(false), timeoutMs)
    socket.addEventListener('close', () => {
      clearTimeout(timer)
      done(false)
    })
    socket.addEventListener('error', () => end(false))
    socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Target.getTargets' })))
    socket.addEventListener('message', (e) => {
      try {
        const m = JSON.parse(String(e.data))
        if (m.id === 1) {
          const live: { targetId: string; url: string }[] = m.result.targetInfos
          const close = live.filter((x) => tabs.some((o) => o.id === x.targetId && sameOrigin(o.url, x.url)))
          left = close.length
          if (!left) return end(true)
          close.forEach((x, i) =>
            socket.send(JSON.stringify({ id: i + 2, method: 'Target.closeTarget', params: { targetId: x.targetId } })),
          )
        } else if (m.id && --left === 0) end(true)
      } catch {
        end(false)
      }
    })
  })
}
