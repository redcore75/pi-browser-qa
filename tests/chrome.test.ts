import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { createServer as createHttp } from 'node:http'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  browsers,
  ensureChrome,
  portTaken,
  profileUrl,
  quietProfile,
  usableUrl,
  type ChromeDeps,
} from '../extensions/chrome.ts'

function fake(over: Partial<ChromeDeps> = {}) {
  const launched: { exe: string; args: string[] }[] = []
  let clock = 0
  const deps: ChromeDeps = {
    platform: 'darwin',
    env: {},
    home: '/home/qa',
    isReady: async () => launched.length > 0,
    isTaken: async () => false,
    testChrome: async () => false,
    wsl: async () => assert.fail('not on WSL'),
    isExecutable: async () => true,
    quiet: async () => {},
    launch: async (exe, args) => {
      launched.push({ exe, args })
    },
    sleep: async (ms) => {
      clock += ms
    },
    now: () => clock,
    ...over,
  }
  return { deps, launched }
}

delete process.env.BROWSER_QA_LANG
test('browsers cover macOS, Linux and Windows, Chrome first, each with its own test profile', () => {
  const mac = browsers('darwin', {}, '/home/qa')
  assert.deepEqual(mac[0], {
    exe: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    dir: '/home/qa/.chrome-pi-test',
  })
  assert.ok(mac.some((b) => b.exe.endsWith('/Microsoft Edge') && b.dir === '/home/qa/.edge-pi-test'))
  const linux = browsers('linux', { PATH: '/usr/bin:/opt/bin' }, '/home/qa')
  assert.equal(linux[0].exe, '/usr/bin/google-chrome')
  assert.ok(linux.some((b) => b.exe === '/opt/bin/google-chrome-stable'))
  // snap 으로 설치한 Chromium 은 홈의 숨은 폴더에 쓸 수 없다.
  assert.equal(linux.find((b) => b.exe === '/snap/bin/chromium')?.dir, '/home/qa/snap/chromium/common/pi-test')
  assert.equal(linux.find((b) => b.exe === '/usr/bin/chromium')?.dir, '/home/qa/.chromium-pi-test')
  const windows = browsers('win32', { LOCALAPPDATA: 'C:\\L', 'PROGRAMFILES(X86)': 'C:\\P' }, 'C:\\U')
  assert.deepEqual(windows[0], {
    exe: 'C:\\P\\Google\\Chrome\\Application\\chrome.exe',
    dir: 'C:\\U\\.chrome-pi-test',
  })
  assert.ok(windows.some((b) => b.exe === 'C:\\P\\Microsoft\\Edge\\Application\\msedge.exe'))
})
test('a reachable Chrome is reused', async () => {
  const f = fake({ isReady: async () => true })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('extra harness ports are probed before launching', async () => {
  const f = fake({ env: { BU_CDP_PORTS: '9333, x' }, isReady: async (port) => port === 9333 })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('an explicit endpoint is never second-guessed', async () => {
  const f = fake({ env: { BU_CDP_WS: 'ws://127.0.0.1:1/x' }, isReady: async () => false })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('a closed Chrome is launched once with the test profile, on loopback only', async () => {
  const f = fake()
  assert.equal(await ensureChrome(f.deps), 'launched')
  assert.equal(f.launched.length, 1)
  assert.ok(f.launched[0].args.includes('--remote-debugging-address=127.0.0.1'))
  assert.ok(f.launched[0].args.includes('--remote-debugging-port=9222'))
  assert.ok(f.launched[0].args.includes('--user-data-dir=' + '/home/qa/.chrome-pi-test'))
})
test('missing Chrome, missing display and no answer are reported', async () => {
  const none = fake({ isExecutable: async () => false })
  await assert.rejects(ensureChrome(none.deps), /No Chrome.*was found/)
  const headless = fake({ platform: 'linux', env: { PATH: '/usr/bin' } })
  await assert.rejects(ensureChrome(headless.deps), /DISPLAY/)
  assert.equal(headless.launched.length, 0)
  const silent = fake({ isReady: async () => false })
  await assert.rejects(ensureChrome(silent.deps), /does not respond/)
  assert.equal(silent.launched.length, 1)
})

test('the test profile is set not to show password popups before Chrome is launched', async () => {
  const order: string[] = []
  const f = fake({ quiet: async (dir) => void order.push('quiet ' + dir) })
  const launch = f.deps.launch
  f.deps.launch = async (exe, args) => {
    order.push('launch')
    await launch(exe, args)
  }
  await ensureChrome(f.deps)
  assert.deepEqual(order, ['quiet ' + '/home/qa/.chrome-pi-test', 'launch'])

  const running = fake({ isReady: async () => true, quiet: async () => assert.fail('a running Chrome is not touched') })
  assert.equal(await ensureChrome(running.deps), 'existing')
  const broken = fake({
    quiet: async () => {
      throw Error('EACCES')
    },
  })
  assert.equal(await ensureChrome(broken.deps), 'launched')
})
test('popup settings are merged into the profile; a file that cannot be read is left alone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-qa-profile-'))
  const file = join(dir, 'Default', 'Preferences')
  try {
    await quietProfile(dir)
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).profile.password_manager_leak_detection, false)
    writeFileSync(file, JSON.stringify({ keep: 1, profile: { name: 'QA', password_manager_leak_detection: true } }))
    await quietProfile(dir)
    const p = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(p.keep, 1)
    assert.deepEqual(p.profile, { name: 'QA', password_manager_leak_detection: false })
    assert.equal(p.credentials_enable_service, false)
    assert.equal(p.credentials_enable_autosignin, false)
    assert.equal(p.translate.enabled, false)
    writeFileSync(file, '{broken')
    await assert.rejects(quietProfile(dir))
    assert.equal(readFileSync(file, 'utf8'), '{broken')
    assert.ok(!existsSync(file + '.browser-qa'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('when port 9222 is held, Chrome picks a free port instead of asking the user to clear it', async () => {
  const f = fake({ isReady: async () => false, isTaken: async () => true })
  f.deps.testChrome = async () => f.launched.length > 0
  assert.equal(await ensureChrome(f.deps), 'launched')
  assert.ok(f.launched[0].args.includes('--remote-debugging-port=0'))
  assert.ok(f.launched[0].args.includes('--remote-debugging-address=127.0.0.1'))
})
test('a test Chrome already open on a free port is reused', async () => {
  const f = fake({ testChrome: async () => true, isTaken: async () => true, isReady: async () => false })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('the next browser and its own profile are used when Chrome is not installed', async () => {
  const f = fake({ isExecutable: async (path) => path.includes('Edge') })
  assert.equal(await ensureChrome(f.deps), 'launched')
  assert.ok(f.launched[0].args.includes('--user-data-dir=/home/qa/.edge-pi-test'))
})
test('WSL uses Chrome on Windows, never a Linux browser', async () => {
  const env = { PATH: '/usr/bin', DISPLAY: ':0', WSL_DISTRO_NAME: 'Ubuntu' }
  let asked = 0
  const wsl = async () => (asked++, 'launched' as const)
  const f = fake({ platform: 'linux', env, wsl, isReady: async () => false })
  assert.equal(await ensureChrome(f.deps), 'launched')
  assert.equal(asked, 1)
  assert.equal(f.launched.length, 0)
  const open = fake({ platform: 'linux', env, wsl, isReady: async () => true })
  assert.equal(await ensureChrome(open.deps), 'existing')
  assert.equal(asked, 1)
})
test('on WSL only a browser that runs on Windows counts as reachable', () => {
  const at = (agent: string) => ({ webSocketDebuggerUrl: 'ws://127.0.0.1:9222/x', 'User-Agent': agent })
  assert.equal(usableUrl(at('Mozilla/5.0 (X11; Linux x86_64)'), true), undefined)
  assert.equal(usableUrl(at('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), true), 'ws://127.0.0.1:9222/x')
  assert.equal(usableUrl(at('Mozilla/5.0 (X11; Linux x86_64)'), false), 'ws://127.0.0.1:9222/x')
  assert.equal(usableUrl({}, false), undefined)
})
test('the port file counts only while the Chrome that wrote it is the one answering', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'browser-qa-port-'))
  const server = createHttp((_q, r) => {
    const { port } = server.address() as { port: number }
    const webSocketDebuggerUrl = `ws://127.0.0.1:${port}/devtools/browser/mine`
    // 이 테스트를 WSL 에서 돌려도 같도록 Windows 의 브라우저로 답한다.
    r.end(JSON.stringify({ webSocketDebuggerUrl, 'User-Agent': 'Windows NT 10.0' }))
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const file = join(dir, 'DevToolsActivePort')
  try {
    assert.equal(await profileUrl(dir), undefined)
    writeFileSync(file, port + '\n/devtools/browser/mine')
    assert.equal(await profileUrl(dir), `ws://127.0.0.1:${port}/devtools/browser/mine`)
    writeFileSync(file, port + '\n/devtools/browser/someone-else')
    assert.equal(await profileUrl(dir), undefined)
    writeFileSync(file, '99999999\n/devtools/browser/mine')
    assert.equal(await profileUrl(dir), undefined)
  } finally {
    await new Promise((done) => server.close(done))
    rmSync(dir, { recursive: true, force: true })
  }
})
test('a Chrome that is still starting is waited for, not reported as a held port', async () => {
  let asked = 0
  const f = fake({ isReady: async () => ++asked > 2, isTaken: async () => true })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('a held port is seen even if it does not speak HTTP', async () => {
  const server = createServer(() => {})
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const taken = await portTaken(port)
  await new Promise((done) => server.close(done))
  assert.equal(taken, true)
  assert.equal(await portTaken(port), false)
})
