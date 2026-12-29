import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromePaths, ensureChrome, portFile, portTaken, quietProfile, type ChromeDeps } from '../extensions/chrome.ts'

function fake(over: Partial<ChromeDeps> = {}) {
  const launched: { exe: string; args: string[] }[] = []
  let clock = 0
  const deps: ChromeDeps = {
    platform: 'darwin',
    env: {},
    home: '/home/qa',
    isReady: async () => launched.length > 0,
    isTaken: async () => false,
    everydayPort: async () => undefined,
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
test('chrome paths cover macOS, Linux and Windows', () => {
  assert.equal(chromePaths('darwin', {}, '/home/qa')[0], '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  assert.ok(chromePaths('linux', { PATH: '/usr/bin:/opt/bin' }, '/home/qa').includes('/opt/bin/google-chrome-stable'))
  assert.deepEqual(chromePaths('win32', { LOCALAPPDATA: 'C:\\L' }, 'C:\\U'), [
    'C:\\L\\Google\\Chrome\\Application\\chrome.exe',
  ])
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
  assert.ok(f.launched[0].args.includes('--user-data-dir=' + join('/home/qa', '.chrome-pi-test')))
})
test('missing Chrome, missing display and no answer are reported', async () => {
  const none = fake({ isExecutable: async () => false })
  await assert.rejects(ensureChrome(none.deps), /Chrome was not found/)
  const headless = fake({ platform: 'linux', env: { PATH: '/usr/bin' } })
  await assert.rejects(ensureChrome(headless.deps), /DISPLAY/)
  assert.equal(headless.launched.length, 0)
  const silent = fake({ isReady: async () => false })
  await assert.rejects(ensureChrome(silent.deps), /9222/)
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
  assert.deepEqual(order, ['quiet ' + join('/home/qa', '.chrome-pi-test'), 'launch'])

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

test('a port held by something else stops at once with what to do, without launching', async () => {
  const toggle = fake({ isReady: async () => false, isTaken: async () => true, everydayPort: async () => 9222 })
  await assert.rejects(ensureChrome(toggle.deps), /chrome:\/\/inspect\/#remote-debugging/)
  assert.equal(toggle.launched.length, 0)
  const other = fake({ isReady: async () => false, isTaken: async () => true, everydayPort: async () => 9333 })
  await assert.rejects(
    ensureChrome(other.deps),
    (e: Error) => /9222.*in use/.test(e.message) && !/inspect/.test(e.message),
  )
  assert.equal(other.launched.length, 0)
  assert.ok(other.deps.now() < 5000)
})
test('a Chrome that is still starting is waited for, not reported as a held port', async () => {
  let asked = 0
  const f = fake({ isReady: async () => ++asked > 2, isTaken: async () => true })
  assert.equal(await ensureChrome(f.deps), 'existing')
  assert.equal(f.launched.length, 0)
})
test('a held port is seen even if it does not speak HTTP; the port file is per platform', async () => {
  const server = createServer(() => {})
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const taken = await portTaken(port)
  await new Promise((done) => server.close(done))
  assert.equal(taken, true)
  assert.equal(await portTaken(port), false)
  assert.equal(
    portFile('darwin', {}, '/home/qa'),
    '/home/qa/Library/Application Support/Google/Chrome/DevToolsActivePort',
  )
  assert.equal(portFile('linux', {}, '/home/qa'), '/home/qa/.config/google-chrome/DevToolsActivePort')
  assert.equal(
    portFile('win32', { LOCALAPPDATA: 'C:\\L' }, 'C:\\U'),
    'C:\\L\\Google\\Chrome\\User Data\\DevToolsActivePort',
  )
})
