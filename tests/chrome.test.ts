import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { chromePaths, ensureChrome, type ChromeDeps } from '../extensions/chrome.ts'

function fake(over: Partial<ChromeDeps> = {}) {
  const launched: { exe: string; args: string[] }[] = []
  let clock = 0
  const deps: ChromeDeps = {
    platform: 'darwin',
    env: {},
    home: '/home/qa',
    isReady: async () => launched.length > 0,
    isExecutable: async () => true,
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
