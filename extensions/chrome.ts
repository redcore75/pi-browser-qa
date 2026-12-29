import { spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { t } from './lang.ts'

type Env = Record<string, string | undefined>
export interface ChromeDeps {
  platform: string
  env: Env
  home: string
  isReady: (port: number) => Promise<boolean>
  isExecutable: (path: string) => Promise<boolean>
  launch: (exe: string, args: string[]) => Promise<void>
  sleep: (ms: number) => Promise<void>
  now: () => number
}
const PORT = 9222
const PROFILE = '.chrome-pi-test'
const WAIT_MS = 15000

export function chromePaths(platform: string, env: Env, home: string): string[] {
  if (platform === 'darwin')
    return ['/Applications', posix.join(home, 'Applications')].map((d) =>
      posix.join(d, 'Google Chrome.app/Contents/MacOS/Google Chrome'),
    )
  if (platform === 'win32')
    return [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
      .filter((d): d is string => !!d)
      .map((d) => win32.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'))
  const dirs = (env.PATH ?? '').split(':').filter(Boolean)
  return ['google-chrome', 'google-chrome-stable'].flatMap((n) => dirs.map((d) => posix.join(d, n)))
}

/** 하네스가 찾아보는 포트. 9222 가 먼저다. */
const ports = (env: Env) => [
  ...new Set([
    PORT,
    ...(env.BU_CDP_PORTS ?? '')
      .split(',')
      .map((p) => Number(p.trim()))
      .filter((p) => Number.isInteger(p) && p > 0 && p < 65536),
  ]),
]
const wsUrlAt = async (port: number): Promise<string | undefined> => {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })
    const url = ((await r.json()) as { webSocketDebuggerUrl?: unknown }).webSocketDebuggerUrl
    return r.ok && typeof url === 'string' ? url : undefined
  } catch {
    return undefined
  }
}
/** 지금 연결할 수 있는 Chrome 의 주소. 사용자가 지정한 주소가 있으면 그것이다. */
export async function chromeUrl(env: Env = process.env): Promise<string | undefined> {
  if (env.BU_CDP_WS?.trim()) return env.BU_CDP_WS.trim()
  for (const port of ports(env)) {
    const url = await wsUrlAt(port)
    if (url) return url
  }
}

const system = (): ChromeDeps => ({
  platform: process.platform,
  env: process.env,
  home: homedir(),
  isReady: async (port) => !!(await wsUrlAt(port)),
  isExecutable: (path) =>
    access(path, constants.X_OK).then(
      () => true,
      () => false,
    ),
  // Pi 가 끝나도 Chrome 은 남도록 분리해서 띄운다.
  launch: (exe, args) =>
    new Promise((done, fail) => {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore' })
      child.once('spawn', () => done())
      child.on('error', fail)
      child.unref()
    }),
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  now: Date.now,
})

/** 연결할 Chrome 이 없을 때만 테스트 전용 프로필로 띄우고, 디버깅 포트가 응답할 때까지 기다린다. */
export async function ensureChrome(d: ChromeDeps = system()): Promise<'existing' | 'launched'> {
  // 사용자가 연결 대상을 직접 지정했으면 하네스에 맡긴다.
  if (d.env.BU_CDP_WS?.trim()) return 'existing'
  for (const port of ports(d.env)) if (await d.isReady(port)) return 'existing'

  if (d.platform === 'linux' && !d.env.DISPLAY && !d.env.WAYLAND_DISPLAY)
    throw Error(
      t(
        'Cannot launch Chrome without a screen (DISPLAY). See section 2 of the operation runbook.',
        '화면(DISPLAY)이 없어 Chrome을 띄울 수 없습니다. 운영 런북 §2의 Chrome 연결을 확인하세요.',
      ),
    )
  let exe: string | undefined
  for (const path of chromePaths(d.platform, d.env, d.home))
    if (await d.isExecutable(path)) {
      exe = path
      break
    }
  if (!exe)
    throw Error(
      t(
        'Chrome was not found. Install it, or launch it yourself as in section 2 of the operation runbook, then start again.',
        'Chrome을 찾지 못했습니다. 설치하거나 운영 런북 §2대로 직접 띄운 뒤 다시 시작하세요.',
      ),
    )
  try {
    await d.launch(exe, [
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=' + PORT,
      '--user-data-dir=' + join(d.home, PROFILE),
      '--no-first-run',
      'about:blank',
    ])
  } catch (e) {
    throw Error(t('Could not launch Chrome: ', 'Chrome 실행 실패: ') + (e as Error).message)
  }
  const until = d.now() + WAIT_MS
  while (d.now() < until) {
    await d.sleep(300)
    if (await d.isReady(PORT)) return 'launched'
  }
  throw Error(
    t(
      'Chrome was launched but port ' +
        PORT +
        ' does not respond. If a test Chrome window is already open, close it and start again.',
      'Chrome을 띄웠지만 ' + PORT + ' 포트가 응답하지 않습니다. 테스트용 Chrome 창이 이미 있으면 닫고 다시 시작하세요.',
    ),
  )
}
