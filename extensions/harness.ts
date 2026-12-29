import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromeUrl, testDir } from './chrome.ts'

/** 저장된 프로필 없이 연결하게 하고, 되돌리는 함수를 준다. 인자는 하네스 확장 파일의 경로다. */
export type BypassProfile = (harness: string | undefined) => Promise<(() => void) | null>
export interface BypassDeps {
  env: Record<string, string | undefined>
  wsUrl: () => Promise<string | undefined>
  /** 하네스의 데몬을 띄운다. 인자는 하네스 확장 파일의 경로다. */
  ensureDaemon: (harness: string) => Promise<boolean>
}
type Env = Record<string, string | undefined>
/**
 * 하네스의 데몬은 연결할 때마다 이 사용자의 브라우저가 남긴 DevToolsActivePort 를 9222 보다 먼저 본다.
 * 그대로 띄우면 평소 쓰는 Chrome 에 연결될 수 있으므로 테스트용 디렉터리만 보이게 한다.
 * 주소를 직접 주지 않는 이유는, Chrome 을 다시 켜면 주소가 바뀌는데 데몬은 옛 주소에 묶이기 때문이다.
 */
export const daemonEnv = (platform: string, env: Env, dir: string): Env => ({
  ...env,
  CHROME_USER_DATA_DIR: dir,
  [platform === 'win32' ? 'LOCALAPPDATA' : 'HOME']: dir,
})
type Start = (command: string, args: string[], env: Env) => void
const detached: Start = (command, args, env) => {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, env })
  // 띄우지 못하면 아래에서 시간이 지나 실패로 처리된다.
  child.on('error', () => {})
  child.unref()
}
/** 데몬이 없으면 띄운다. 떠 있는 데몬은 다른 Pi 세션이 쓰고 있을 수 있어 건드리지 않는다. */
export async function startDaemon(m: any, dir: string, start: Start = detached): Promise<boolean> {
  if (typeof m.isDaemonRunning !== 'function' || typeof m.daemonSpawnCommand !== 'function')
    return (await m.ensureDaemon()) === true
  if (await m.isDaemonRunning()) return true
  const spec = m.daemonSpawnCommand()
  if (!spec) return false
  start(spec.command, spec.args, daemonEnv(process.platform, process.env, dir))
  const until = Date.now() + 10_000
  while (Date.now() < until) {
    if (await m.isDaemonRunning()) return true
    await new Promise((done) => setTimeout(done, 200))
  }
  return false
}

const system: BypassDeps = {
  env: process.env,
  wsUrl: () => chromeUrl(),
  ensureDaemon: async (harness) => {
    const m = await import(pathToFileURL(join(dirname(harness), 'daemon', 'spawn.ts')).href)
    return startDaemon(m, await testDir())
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
