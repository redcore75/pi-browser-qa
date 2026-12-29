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
export function closeTabs(tabs: OldTab[], open?: () => Socket, timeoutMs = 3000): Promise<boolean> {
  return new Promise(async (done) => {
    let socket: Socket | null = null
    const end = (ok: boolean) => {
      clearTimeout(timer)
      try {
        socket?.close()
      } catch {}
      done(ok)
    }
    const timer = setTimeout(() => end(false), timeoutMs)
    try {
      if (!open) {
        const url = await cdpUrl()
        if (!url) return end(false)
        open = () => new WebSocket(url)
      }
      socket = open()
      let left = 0
      socket.addEventListener('close', () => end(false))
      socket.addEventListener('error', () => end(false))
      socket.addEventListener('open', () => socket!.send(JSON.stringify({ id: 1, method: 'Target.getTargets' })))
      socket.addEventListener('message', (e) => {
        try {
          const m = JSON.parse(String(e.data))
          if (m.id === 1) {
            const live: { targetId: string; url: string }[] = m.result.targetInfos
            const close = live.filter((x) => tabs.some((o) => o.id === x.targetId && sameOrigin(o.url, x.url)))
            left = close.length
            if (!left) return end(true)
            close.forEach((x, i) =>
              socket!.send(
                JSON.stringify({ id: i + 2, method: 'Target.closeTarget', params: { targetId: x.targetId } }),
              ),
            )
          } else if (m.id && --left === 0) end(true)
        } catch {
          end(false)
        }
      })
    } catch {
      end(false)
    }
  })
}
