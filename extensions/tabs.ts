import { cdpUrl, connectCdp, type Cdp, type Socket } from './cdp.ts'
import { sameOrigin } from './core.ts'

export interface OldTab {
  id: string
  /** 그 탭에서 테스트한 주소 */
  url: string
}
type Open = () => Socket | Promise<Socket | null>
type Target = { targetId: string; url: string }
const connect: Open = async () => {
  const url = await cdpUrl()
  return url ? new WebSocket(url) : null
}
/** 잠깐 연결해 탭 목록을 받아 run 에 넘긴다. 연결할 수 없거나 답이 없으면 failed 로 끝난다. */
async function withTabs<T>(
  open: Open,
  timeoutMs: number,
  failed: T,
  run: (live: Target[], end: (v: T) => void, cdp: Cdp) => void,
): Promise<T> {
  const socket = await Promise.resolve()
    .then(open)
    .catch(() => null)
  if (!socket) return failed
  return new Promise((done) => {
    const end = (v: T) => {
      clearTimeout(timer)
      done(v)
      cdp.close()
    }
    // 제한 시간은 연결을 만든 뒤부터 잰다. 먼저 재면 늦게 만들어진 연결이 닫히지 않고 남는다.
    const timer = setTimeout(() => end(failed), timeoutMs)
    const cdp = connectCdp(socket, {
      closed: () => end(failed),
      open: (c) =>
        c.send('Target.getTargets', {}, (r) => {
          const live = r.result?.targetInfos
          if (Array.isArray(live)) run(live, end, c)
          else end(failed)
        }),
    })
  })
}

/**
 * 이전 실행이 쓰던 탭을 닫는다. 새 Pi 세션의 하네스는 이전 세션의 탭을 닫아 주지 않으므로 직접 연결한다.
 * 확장이 기록해 둔 탭만, 그것도 아직 테스트한 사이트에 있을 때만 닫는다. 사용자가 다른 곳으로 옮겨 쓰는 탭은 남긴다.
 * 끝까지 처리했으면 true. false 면 나중에 다시 시도한다.
 */
export const closeTabs = (tabs: OldTab[], open: Open = connect, timeoutMs = 3000): Promise<boolean> =>
  withTabs<boolean>(open, timeoutMs, false, (live, end, cdp) => {
    const close = live.filter((x) => tabs.some((o) => o.id === x.targetId && sameOrigin(o.url, x.url)))
    let left = close.length
    if (!left) return end(true)
    for (const { targetId } of close)
      cdp.send('Target.closeTarget', { targetId }, () => {
        if (--left === 0) end(true)
      })
  })
/** 연결된 테스트용 Chrome 에 그 탭이 있는지. 확인할 수 없으면 undefined. */
export const hasTab = (id: string, open: Open = connect, timeoutMs = 3000): Promise<boolean | undefined> =>
  withTabs<boolean | undefined>(open, timeoutMs, undefined, (live, end) => end(live.some((x) => x.targetId === id)))
