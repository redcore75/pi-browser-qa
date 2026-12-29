import { execFile, spawn } from 'node:child_process'
import { access, constants, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { promisify } from 'node:util'
import { browsers, launchDetached, profileUrl, quietProfile } from './chrome.ts'
import { t } from './lang.ts'

const PORT_FILE = 'DevToolsActivePort'
const WAIT_MS = 30000
const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'

export interface WslDeps {
  /** 중계 포트를 적어 둘 WSL 쪽 테스트용 디렉터리. 하네스 데몬이 이곳을 본다. */
  dir: string
  /** Windows 사용자의 홈과 설치 경로 환경 변수 */
  windows: () => Promise<{ home: string; env: Record<string, string | undefined> }>
  toLinux: (path: string) => Promise<string>
  isExecutable: (path: string) => Promise<boolean>
  quiet: (dir: string) => Promise<void>
  /** Windows 의 포트로 이어지는 WSL 의 포트 */
  relay: (port: number) => Promise<number>
  /** 적어 둔 주소에서 그 Chrome 이 답하는지 */
  answers: (dir: string) => Promise<boolean>
  launch: (exe: string, args: string[]) => Promise<void>
  sleep: (ms: number) => Promise<void>
  now: () => number
}

interface Pipe {
  input: Writable
  output: Readable
  end: () => void
}
/**
 * WSL 의 127.0.0.1 에서 받은 연결을 Windows 의 127.0.0.1 로 넘긴다.
 * 기본 NAT 망에서는 WSL 이 Windows 의 127.0.0.1 에 닿지 못한다. 포트를 외부에 열거나 관리자 권한을 쓰지 않으려고
 * Windows 쪽 연결은 Windows 프로그램이 맡고 표준 입출력으로 주고받는다.
 */
export function createRelay(open: (port: number) => Pipe) {
  let target = 0
  let ready: Promise<number> | null = null
  const server = createServer((socket) => {
    // Pi 가 끝나는 것을 막지 않는다.
    socket.unref()
    socket.on('error', () => {})
    // 포트가 열렸는지만 보고 끊는 연결에는 프로그램을 띄우지 않는다.
    socket.once('data', (first) => {
      socket.pause()
      const pipe = open(target)
      const end = () => {
        pipe.end()
        socket.destroy()
      }
      for (const s of [pipe.input, pipe.output]) s.on('error', end)
      pipe.output.on('close', end)
      socket.on('close', end)
      pipe.input.write(first)
      socket.pipe(pipe.input)
      pipe.output.pipe(socket)
    })
  })
  server.unref()
  return {
    /** 넘길 곳을 바꾼다. 받는 포트는 처음 정한 그대로다. */
    to(port: number): Promise<number> {
      target = port
      ready ??= new Promise((done, fail) => {
        server.once('error', fail)
        server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port))
      })
      return ready
    },
    address: () => (server.address() as AddressInfo | null)?.address,
    close: () => void server.close(),
  }
}
const viaPowerShell = (port: number): Pipe => {
  const code = [
    "$ErrorActionPreference='Stop'",
    `$c=New-Object Net.Sockets.TcpClient('127.0.0.1',${port})`,
    '$c.NoDelay=$true',
    '$n=$c.GetStream()',
    '$a=[Console]::OpenStandardInput().CopyToAsync($n)',
    '$b=$n.CopyToAsync([Console]::OpenStandardOutput())',
    '[void][Threading.Tasks.Task]::WaitAny($a,$b)',
    '[Environment]::Exit(0)',
  ].join(';')
  const child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', code], {
    cwd: '/mnt/c',
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  child.on('error', () => child.stdout.destroy())
  child.unref()
  for (const s of [child.stdin, child.stdout]) (s as unknown as { unref?: () => void }).unref?.()
  return { input: child.stdin, output: child.stdout, end: () => void child.kill() }
}

const run = promisify(execFile)
/** 사용자 이름에 한글이 있어도 깨지지 않도록 UTF-8 로 받는다. */
async function windows() {
  const code =
    '[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false;' +
    '@($env:USERPROFILE,$env:ProgramFiles,${env:ProgramFiles(x86)},$env:LOCALAPPDATA) -join "`n"'
  const { stdout } = await run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', code], {
    cwd: '/mnt/c',
    timeout: 15000,
  })
  const [home, PROGRAMFILES, x86, LOCALAPPDATA] = stdout.split(/\r?\n/).map((s) => s.trim())
  if (!home) throw Error('no USERPROFILE')
  return { home, env: { PROGRAMFILES, 'PROGRAMFILES(X86)': x86, LOCALAPPDATA } }
}
let relay: ReturnType<typeof createRelay> | null = null
const system = (): WslDeps => ({
  dir: join(homedir(), '.chrome-pi-test'),
  windows,
  toLinux: async (path) => (await run('wslpath', ['-u', path])).stdout.trim(),
  isExecutable: (path) =>
    access(path, constants.X_OK).then(
      () => true,
      () => false,
    ),
  quiet: quietProfile,
  relay: (port) => (relay ??= createRelay(viaPowerShell)).to(port),
  answers: async (dir) => !!(await profileUrl(dir)),
  launch: launchDetached,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
  now: Date.now,
})

/** WSL 에서 Windows 의 Chrome 을 테스트용으로 쓴다. 떠 있지 않으면 Windows 의 테스트용 프로필로 띄운다. */
export async function wslChrome(over: Partial<WslDeps> = {}): Promise<'existing' | 'launched'> {
  const d = { ...system(), ...over }
  const win = await d.windows().catch(() => {
    throw Error(
      t(
        'Windows programs cannot be run from this WSL, so Chrome on Windows cannot be used. Check the [interop] setting in /etc/wsl.conf, then start again.',
        '이 WSL 에서 Windows 프로그램을 실행할 수 없어 Windows 의 Chrome 을 쓸 수 없습니다. /etc/wsl.conf 의 [interop] 설정을 확인한 뒤 다시 시작하세요.',
      ),
    )
  })
  const all = await Promise.all(
    browsers('win32', win.env, win.home).map(async (b) => ({ ...b, path: await d.toLinux(b.exe) })),
  )
  const dirs = await Promise.all([...new Set(all.map((b) => b.dir))].map((dir) => d.toLinux(dir)))
  const attach = async () => {
    for (const dir of dirs) {
      const raw = await readFile(join(dir, PORT_FILE), 'utf8').catch(() => '')
      const [port, path] = raw.split('\n').map((s) => s.trim())
      if (!path || !(Number(port) > 0 && Number(port) < 65536)) continue
      const local = await d.relay(Number(port))
      await mkdir(d.dir, { recursive: true, mode: 0o700 })
      await writeFile(join(d.dir, PORT_FILE), local + '\n' + path, { mode: 0o600 })
      if (await d.answers(d.dir)) return true
    }
    return false
  }
  if (await attach()) return 'existing'

  let found: (typeof all)[number] | undefined
  for (const b of all)
    if (await d.isExecutable(b.path)) {
      found = b
      break
    }
  if (!found)
    throw Error(
      t(
        'No Chrome, Edge, or Chromium was found on Windows. Install one on Windows, then start again.',
        'Windows 에서 Chrome · Edge · Chromium 을 찾지 못했습니다. Windows 에 설치한 뒤 다시 시작하세요.',
      ),
    )
  await d
    .toLinux(found.dir)
    .then(d.quiet)
    .catch(() => {})
  try {
    await d.launch(found.path, [
      '--remote-debugging-address=127.0.0.1',
      '--remote-debugging-port=0',
      '--user-data-dir=' + found.dir,
      '--no-first-run',
      'about:blank',
    ])
  } catch (e) {
    throw Error(t('Could not launch Chrome on Windows: ', 'Windows 의 Chrome 실행 실패: ') + (e as Error).message)
  }
  const until = d.now() + WAIT_MS
  while (d.now() < until) {
    await d.sleep(300)
    if (await attach()) return 'launched'
  }
  throw Error(
    t(
      'Chrome was launched on Windows but its debugging port does not respond. If a test Chrome window is already open, close it and start again.',
      'Windows 에서 Chrome을 띄웠지만 디버깅 포트가 응답하지 않습니다. 테스트용 Chrome 창이 이미 있으면 닫고 다시 시작하세요.',
    ),
  )
}
