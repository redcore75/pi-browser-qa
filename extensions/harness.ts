import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromeUrl } from './chrome.ts'

export interface BypassDeps {
  env: Record<string, string | undefined>
  wsUrl: () => Promise<string | undefined>
  /** 하네스의 데몬을 띄운다. 인자는 하네스 확장 파일의 경로다. */
  ensureDaemon: (harness: string) => Promise<boolean>
}
const system: BypassDeps = {
  env: process.env,
  wsUrl: () => chromeUrl(),
  ensureDaemon: async (harness) => {
    const m = await import(pathToFileURL(join(dirname(harness), 'daemon', 'spawn.ts')).href)
    return (await m.ensureDaemon()) === true
  },
}

/** 같은 Chrome 을 가리키지만 하네스가 이 PC 의 브라우저로 보지 않는 주소(IPv4-mapped IPv6)로 바꾼다. */
export function notLoopback(url: string): string {
  const u = new URL(url)
  if (u.hostname !== 'localhost' && !/^127(\.\d{1,3}){3}$/.test(u.hostname)) return url
  const auth = '//' + u.host
  return u.href.replace(auth, '//[::ffff:7f00:1]' + (u.port && ':' + u.port))
}

/**
 * 하네스는 저장된 프로필이 있으면 평소 쓰는 Chrome 에 창을 열고, 없으면 고르라고 묻는다.
 * 다른 PC 의 브라우저에 연결할 때는 둘 다 하지 않으므로, 연결하는 동안만 그렇게 보이는 주소를 준다.
 * 실제 접속은 데몬이 하며 이 주소를 쓰지 않는다. 데몬이 물려받지 않도록 먼저 띄운다.
 * 되돌리는 함수를 돌려주고, 할 수 없으면 아무것도 바꾸지 않고 null 을 돌려준다.
 */
export async function bypassProfile(harness: string | undefined, d: BypassDeps = system): Promise<(() => void) | null> {
  if (!harness) return null
  try {
    const url = await d.wsUrl()
    if (!url) return null
    const address = notLoopback(url)
    if (!(await d.ensureDaemon(harness))) return null
    const before = d.env.BU_CDP_WS
    d.env.BU_CDP_WS = address
    return () => {
      if (before === undefined) delete d.env.BU_CDP_WS
      else d.env.BU_CDP_WS = before
    }
  } catch {
    return null
  }
}
