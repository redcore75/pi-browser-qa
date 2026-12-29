import { spawn } from 'node:child_process'
import { access, constants, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { t } from './lang.ts'

export type Env = Record<string, string | undefined>
/** 이미 떠 있던 Chrome 인지, 이번에 띄웠는지 */
export type ChromeState = 'existing' | 'launched'
export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
/** 브라우저를 띄우는 데 필요한 것. WSL 에서도 같이 쓴다. */
export interface Launcher {
  isExecutable: (path: string) => Promise<boolean>
  /** 띄우기 전에 프로필을 준비한다. 인자는 브라우저 데이터 디렉터리다. */
  quiet: (dir: string) => Promise<void>
  launch: (exe: string, args: string[]) => Promise<void>
  sleep: (ms: number) => Promise<void>
  now: () => number
}
export interface ChromeDeps extends Launcher {
  platform: string
  env: Env
  home: string
  isReady: (port: number) => Promise<boolean>
  /** 빈 포트로 띄워 둔 테스트용 Chrome 이 응답하는지 */
  testChrome: () => Promise<boolean>
  /** WSL 에서 Windows 의 Chrome 을 찾거나 띄운다. */
  wsl: () => Promise<ChromeState>
}
const WAIT_MS = 30000
const PORT_FILE = 'DevToolsActivePort'
export const CHROME_DIR = '.chrome-pi-test'

export interface Browser {
  exe: string
  /** 테스트 전용 데이터 디렉터리. 브라우저끼리 프로필 형식이 달라 따로 둔다. */
  dir: string
}
/** 띄울 수 있는 브라우저. Chrome 이 먼저이고 Edge, Chromium 순이다. */
export function browsers(platform: string, env: Env, home: string): Browser[] {
  const path = platform === 'win32' ? win32 : posix
  const [chrome, edge, chromium] = [CHROME_DIR, '.edge-pi-test', '.chromium-pi-test'].map((n) => path.join(home, n))
  const all = (dir: string, exes: string[]) => exes.map((exe) => ({ exe, dir }))
  if (platform === 'darwin') {
    const app = (name: string) =>
      ['/Applications', posix.join(home, 'Applications')].map((d) => posix.join(d, name + '.app/Contents/MacOS', name))
    return [
      ...all(chrome, app('Google Chrome')),
      ...all(edge, app('Microsoft Edge')),
      ...all(chromium, app('Chromium')),
    ]
  }
  if (platform === 'win32') {
    const inside = (...rest: string[]) =>
      [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA]
        .filter((d): d is string => !!d)
        .map((d) => win32.join(d, ...rest))
    return [
      ...all(chrome, inside('Google', 'Chrome', 'Application', 'chrome.exe')),
      ...all(edge, inside('Microsoft', 'Edge', 'Application', 'msedge.exe')),
      ...all(chromium, inside('Chromium', 'Application', 'chrome.exe')),
    ]
  }
  const dirs = (env.PATH ?? '').split(':').filter(Boolean)
  const named = (...names: string[]) => names.flatMap((n) => dirs.map((d) => posix.join(d, n)))
  return [
    ...all(chrome, named('google-chrome', 'google-chrome-stable')),
    ...all(edge, named('microsoft-edge', 'microsoft-edge-stable')),
    // snap 으로 설치한 Chromium 은 홈의 숨은 폴더에 쓸 수 없다. Ubuntu 의 chromium-browser 도 이것을 부른다.
    { exe: '/snap/bin/chromium', dir: posix.join(home, 'snap/chromium/common/pi-test') },
    ...all(chromium, named('chromium', 'chromium-browser')),
  ]
}

/** 사용자가 BU_CDP_PORTS 로 직접 지정한 포트. 9222 에 떠 있다는 이유만으로는 쓰지 않는다. */
const ports = (env: Env) =>
  (env.BU_CDP_PORTS ?? '')
    .split(',')
    .map((p) => Number(p.trim()))
    .filter((p) => Number.isInteger(p) && p > 0 && p < 65536)
export const isWsl = (platform: string = process.platform, env: Env = process.env): boolean =>
  platform === 'linux' && !!(env.WSL_DISTRO_NAME || env.WSL_INTEROP)
/** /json/version 의 답에서 쓸 주소. WSL 에서는 Windows 의 브라우저만 쓰고, WSL 안에 떠 있는 것은 쓰지 않는다. */
export function usableUrl(version: Record<string, unknown>, wsl: boolean): string | undefined {
  const url = version.webSocketDebuggerUrl
  if (typeof url !== 'string' || (wsl && !/Windows NT/.test(String(version['User-Agent'])))) return undefined
  return url
}
const wsUrlAt = async (port: number, timeoutMs = 1500): Promise<string | undefined> => {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(timeoutMs) })
    return r.ok ? usableUrl((await r.json()) as Record<string, unknown>, isWsl()) : undefined
  } catch {
    return undefined
  }
}
/** 빈 포트로 띄운 Chrome 은 고른 포트와 주소를 데이터 디렉터리의 DevToolsActivePort 에 적는다. */
export async function readPortFile(dir: string): Promise<{ port: number; path: string } | undefined> {
  const raw = await readFile(join(dir, PORT_FILE), 'utf8').catch(() => '')
  const [port, path] = raw.split('\n').map((s) => s.trim())
  return path && Number(port) > 0 && Number(port) < 65536 ? { port: Number(port), path } : undefined
}
export async function writePortFile(dir: string, port: number, path: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await writeFile(join(dir, PORT_FILE), port + '\n' + path, { mode: 0o600 })
}
/** 파일은 Chrome 이 끝나도 남으므로, 그 포트에서 답하는 것이 파일을 쓴 Chrome 인지 확인한다. */
export async function profileUrl(dir: string): Promise<string | undefined> {
  const file = await readPortFile(dir)
  if (!file) return undefined
  // WSL 의 중계는 Windows 프로그램을 띄우느라 첫 응답이 늦을 수 있다.
  const url = await wsUrlAt(file.port, 5000)
  return url?.endsWith(file.path) ? url : undefined
}
const testDirs = () => [...new Set(browsers(process.platform, process.env, homedir()).map((b) => b.dir))]
async function runningTest(): Promise<{ dir: string; url: string } | undefined> {
  for (const dir of testDirs()) {
    const url = await profileUrl(dir)
    if (url) return { dir, url }
  }
}
/** 하네스의 데몬이 봐야 할 데이터 디렉터리. 사용자가 지정한 포트의 Chrome 은 파일을 남기지 않으므로 기본값을 준다. */
export const testDir = async (): Promise<string> => (await runningTest())?.dir ?? testDirs()[0]
/** 지금 연결할 수 있는 Chrome 의 주소. 사용자가 지정한 주소가 있으면 그것이다. */
export async function chromeUrl(env: Env = process.env): Promise<string | undefined> {
  if (env.BU_CDP_WS?.trim()) return env.BU_CDP_WS.trim()
  const test = await runningTest()
  if (test) return test.url
  for (const port of ports(env)) {
    const url = await wsUrlAt(port)
    if (url) return url
  }
}

/**
 * 테스트 전용 프로필에서 Chrome 자체 창(유출된 비밀번호 경고, 비밀번호 · 주소 · 카드 저장, 번역)을 끈다.
 * 이런 창은 페이지 밖에 있어 화면 캡처에 보이지 않고 CDP 로 닫을 수도 없는데, 경고 창은 페이지 입력을 막는다.
 * Chrome 은 끝날 때 설정 파일을 덮어쓰므로 실행 전에만 의미가 있다. 읽을 수 없는 파일은 건드리지 않는다.
 */
export async function quietProfile(dir: string): Promise<void> {
  const file = join(dir, 'Default', 'Preferences')
  const raw = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return '{}'
    throw e
  })
  const p = JSON.parse(raw)
  p.credentials_enable_service = false
  p.credentials_enable_autosignin = false
  p.profile = { ...p.profile, password_manager_leak_detection: false }
  p.autofill = { ...p.autofill, profile_enabled: false, credit_card_enabled: false }
  p.translate = { ...p.translate, enabled: false }
  await mkdir(join(dir, 'Default'), { recursive: true, mode: 0o700 })
  await writeFile(file + '.browser-qa', JSON.stringify(p), { mode: 0o600 })
  await rename(file + '.browser-qa', file)
}

export const launcher: Launcher = {
  isExecutable: (path) =>
    access(path, constants.X_OK).then(
      () => true,
      () => false,
    ),
  quiet: quietProfile,
  // Pi 가 끝나도 Chrome 은 남도록 분리해서 띄운다.
  launch: (exe, args) =>
    new Promise((done, fail) => {
      const child = spawn(exe, args, { detached: true, stdio: 'ignore' })
      child.once('spawn', () => done())
      child.on('error', fail)
      child.unref()
    }),
  sleep,
  now: Date.now,
}

/**
 * 설치된 첫 브라우저를 테스트용 프로필로 띄우고 디버깅 포트가 응답할 때까지 기다린다.
 * 모든 운영체제가 이 함수를 쓴다. 정해진 포트를 쓰면 다른 프로그램과 부딪히거나 엉뚱한 Chrome 에
 * 연결될 수 있어, 포트는 브라우저가 고르게 한다.
 */
export async function launchTest(
  list: Browser[],
  d: Launcher,
  ready: () => Promise<boolean>,
  say: { missing: string; failed: string; silent: string },
): Promise<void> {
  let found: Browser | undefined
  for (const b of list)
    if (await d.isExecutable(b.exe)) {
      found = b
      break
    }
  if (!found) throw Error(say.missing)
  // 창을 끄지 못해도 QA 는 할 수 있다.
  await d.quiet(found.dir).catch(() => {})
  try {
    await d.launch(found.exe, [
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--user-data-dir=' + found.dir,
      '--no-first-run',
      'about:blank',
    ])
  } catch (e) {
    throw Error(say.failed + (e as Error).message)
  }
  const until = d.now() + WAIT_MS
  while (d.now() < until) {
    await d.sleep(300)
    if (await ready()) return
  }
  throw Error(say.silent)
}

const system = (): ChromeDeps => ({
  platform: process.platform,
  env: process.env,
  home: homedir(),
  isReady: async (port) => !!(await wsUrlAt(port)),
  testChrome: async () => !!(await runningTest()),
  // wsl.ts 가 이 파일을 쓰므로 필요할 때 읽는다.
  wsl: async () => (await import('./wsl.ts')).wslChrome(),
  ...launcher,
})

/**
 * 연결할 Chrome 이 없을 때만 테스트 전용 프로필로 띄우고, 그 Chrome 이 적은 주소로만 연결한다.
 */
export async function ensureChrome(d: ChromeDeps = system()): Promise<ChromeState> {
  // 사용자가 연결 대상을 직접 지정했으면 하네스에 맡긴다.
  if (d.env.BU_CDP_WS?.trim()) return 'existing'
  if (await d.testChrome()) return 'existing'
  for (const port of ports(d.env)) if (await d.isReady(port)) return 'existing'

  // WSL 안에 화면이 있어도 Linux 브라우저를 띄우지 않는다.
  if (isWsl(d.platform, d.env)) return d.wsl()
  if (d.platform === 'linux' && !d.env.DISPLAY && !d.env.WAYLAND_DISPLAY)
    throw Error(
      t(
        'Cannot launch Chrome without a screen (DISPLAY). See section 2 of the operation runbook.',
        '화면(DISPLAY)이 없어 Chrome을 띄울 수 없습니다. 운영 런북 §2의 Chrome 연결을 확인하세요.',
      ),
    )
  await launchTest(browsers(d.platform, d.env, d.home), d, d.testChrome, {
    missing: t(
      'No Chrome, Edge, or Chromium was found. Install one, or launch it yourself as in section 2 of the operation runbook, then start again.',
      'Chrome · Edge · Chromium 을 찾지 못했습니다. 설치하거나 운영 런북 §2대로 직접 띄운 뒤 다시 시작하세요.',
    ),
    failed: t('Could not launch Chrome: ', 'Chrome 실행 실패: '),
    silent: t(
      'Chrome was launched but its debugging port does not respond. If a test Chrome window is already open, close it and start again.',
      'Chrome을 띄웠지만 디버깅 포트가 응답하지 않습니다. 테스트용 Chrome 창이 이미 있으면 닫고 다시 시작하세요.',
    ),
  })
  return 'launched'
}
