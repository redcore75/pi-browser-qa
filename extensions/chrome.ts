import { spawn } from 'node:child_process'
import { access, constants, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { t } from './lang.ts'

type Env = Record<string, string | undefined>
export interface ChromeDeps {
  platform: string
  env: Env
  home: string
  isReady: (port: number) => Promise<boolean>
  /** 응답과 상관없이 포트를 누군가 쓰고 있는지 */
  isTaken: (port: number) => Promise<boolean>
  /** 평소 쓰는 Chrome 이 chrome://inspect 의 원격 디버깅으로 연 포트 */
  everydayPort: () => Promise<number | undefined>
  isExecutable: (path: string) => Promise<boolean>
  /** 띄우기 전에 프로필을 준비한다. 인자는 Chrome 데이터 디렉터리다. */
  quiet: (dir: string) => Promise<void>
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

export const portTaken = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const s = connect({ host: '127.0.0.1', port })
    const end = (taken: boolean) => {
      s.destroy()
      done(taken)
    }
    s.setTimeout(1500, () => end(false))
    s.once('connect', () => end(true))
    s.once('error', () => end(false))
  })
/** 평소 쓰는 Chrome 이 원격 디버깅을 켜면 포트를 적어 두는 파일. 첫 줄이 포트다. */
export function portFile(platform: string, env: Env, home: string): string {
  if (platform === 'darwin') return posix.join(home, 'Library/Application Support/Google/Chrome/DevToolsActivePort')
  if (platform === 'win32')
    return win32.join(env.LOCALAPPDATA ?? home, 'Google', 'Chrome', 'User Data', 'DevToolsActivePort')
  return posix.join(home, '.config/google-chrome/DevToolsActivePort')
}

const system = (): ChromeDeps => ({
  platform: process.platform,
  env: process.env,
  home: homedir(),
  isReady: async (port) => !!(await wsUrlAt(port)),
  isTaken: portTaken,
  everydayPort: () =>
    readFile(portFile(process.platform, process.env, homedir()), 'utf8').then(
      (s) => Number(s.split('\n')[0]),
      () => undefined,
    ),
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
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  now: Date.now,
})

/** 연결할 Chrome 이 없을 때만 테스트 전용 프로필로 띄우고, 디버깅 포트가 응답할 때까지 기다린다. */
export async function ensureChrome(d: ChromeDeps = system()): Promise<'existing' | 'launched'> {
  // 사용자가 연결 대상을 직접 지정했으면 하네스에 맡긴다.
  if (d.env.BU_CDP_WS?.trim()) return 'existing'
  for (const port of ports(d.env)) if (await d.isReady(port)) return 'existing'

  if (await d.isTaken(PORT)) {
    // 막 뜨는 중인 Chrome 일 수 있어 잠시 기다린다.
    for (let i = 0; i < 6; i++) {
      await d.sleep(500)
      if (await d.isReady(PORT)) return 'existing'
    }
    // chrome://inspect 로 켠 원격 디버깅은 포트를 쓰지만 /json/version 에 답하지 않는다.
    if ((await d.everydayPort()) === PORT)
      throw Error(
        t(
          'Your everyday Chrome is using port ' +
            PORT +
            ' for remote debugging, so the test Chrome cannot start. In that Chrome, open chrome://inspect/#remote-debugging, clear the checkbox, then start again.',
          '평소 쓰는 Chrome 이 원격 디버깅으로 ' +
            PORT +
            ' 포트를 쓰고 있어 테스트용 Chrome을 띄울 수 없습니다. 그 Chrome 에서 chrome://inspect/#remote-debugging 을 열어 체크를 끈 뒤 다시 시작하세요.',
        ),
      )
    throw Error(
      t(
        'Port ' +
          PORT +
          ' is in use by something that does not answer as Chrome, so the test Chrome cannot start. Close the program using it, or a test Chrome that has stopped responding, then start again.',
        PORT +
          ' 포트를 Chrome 으로 응답하지 않는 다른 프로그램이 쓰고 있어 테스트용 Chrome을 띄울 수 없습니다. 그 프로그램이나 응답이 없는 테스트용 Chrome을 닫은 뒤 다시 시작하세요.',
      ),
    )
  }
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
  // 창을 끄지 못해도 QA 는 할 수 있다.
  await d.quiet(join(d.home, PROFILE)).catch(() => {})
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
