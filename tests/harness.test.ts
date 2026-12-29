import test from 'node:test'
import assert from 'node:assert/strict'
import { bypassProfile, daemonEnv, notLoopback, startDaemon, type BypassDeps } from '../extensions/harness.ts'

const deps = (over: Partial<BypassDeps> = {}) => {
  const env: Record<string, string | undefined> = {}
  const seen: (string | undefined)[] = []
  const d: BypassDeps = {
    env,
    wsUrl: async () => 'ws://127.0.0.1:9222/devtools/browser/a',
    ensureDaemon: async () => {
      seen.push(env.BU_CDP_WS)
      return true
    },
    ...over,
  }
  return { d, env, seen }
}
test('a loopback address is written so that the harness does not treat it as local', () => {
  for (const host of ['127.0.0.1', 'localhost'])
    assert.equal(notLoopback(`ws://${host}:9222/devtools/browser/a`), 'ws://[::ffff:7f00:1]:9222/devtools/browser/a')
  assert.equal(notLoopback('ws://10.0.0.5:9222/x'), 'ws://10.0.0.5:9222/x')
})
test('the address is set only while connecting, after the daemon is up', async () => {
  const { d, env, seen } = deps()
  const restore = await bypassProfile('/h/src/index.ts', d)
  assert.deepEqual(seen, [undefined])
  assert.equal(env.BU_CDP_WS, 'ws://[::ffff:7f00:1]:9222/devtools/browser/a')
  restore!()
  assert.ok(!('BU_CDP_WS' in env))
})
test("the user's own address is put back", async () => {
  const { d, env } = deps()
  env.BU_CDP_WS = 'ws://localhost:9333/devtools/browser/b'
  const restore = await bypassProfile('/h/src/index.ts', { ...d, wsUrl: async () => env.BU_CDP_WS })
  assert.match(env.BU_CDP_WS!, /ffff.*9333/)
  restore!()
  assert.equal(env.BU_CDP_WS, 'ws://localhost:9333/devtools/browser/b')
})
test('nothing changes when the address, the harness, or the daemon is not available', async () => {
  const cases: [string | undefined, Partial<BypassDeps>][] = [
    [undefined, {}],
    ['/h/src/index.ts', { wsUrl: async () => undefined }],
    ['/h/src/index.ts', { ensureDaemon: async () => false }],
    [
      '/h/src/index.ts',
      {
        ensureDaemon: async () => {
          throw Error('no such file')
        },
      },
    ],
  ]
  for (const [path, over] of cases) {
    const { d, env } = deps(over)
    assert.equal(await bypassProfile(path, d), null)
    assert.ok(!('BU_CDP_WS' in env))
  }
})
test('the daemon sees only the test profile, not the everyday browsers of this user', () => {
  const env = { HOME: '/home/qa', LOCALAPPDATA: 'C:\\L', PATH: '/usr/bin', BU_CDP_PORTS: '9333' }
  const linux = daemonEnv('linux', env, '/home/qa/.chrome-pi-test')
  assert.equal(linux.CHROME_USER_DATA_DIR, '/home/qa/.chrome-pi-test')
  assert.equal(linux.HOME, '/home/qa/.chrome-pi-test')
  assert.equal(linux.PATH, '/usr/bin')
  assert.equal(linux.BU_CDP_PORTS, '9333')
  const windows = daemonEnv('win32', env, 'C:\\U\\.chrome-pi-test')
  assert.equal(windows.LOCALAPPDATA, 'C:\\U\\.chrome-pi-test')
  assert.equal(windows.CHROME_USER_DATA_DIR, 'C:\\U\\.chrome-pi-test')
  assert.equal(windows.HOME, '/home/qa')
  assert.equal(env.HOME, '/home/qa')
})
test('a running daemon is kept; otherwise one is started with its own environment', async () => {
  const started: any[] = []
  let running = true
  const harness = {
    isDaemonRunning: async () => running,
    daemonSpawnCommand: () => ({ command: 'node', args: ['main.ts'] }),
    ensureDaemon: async () => assert.fail('the harness would start it with the user environment'),
  }
  const start = (command: string, args: string[], env: any) => {
    started.push({ command, args, env })
    running = true
  }
  assert.equal(await startDaemon(harness, '/t', start), true)
  assert.equal(started.length, 0)
  running = false
  assert.equal(await startDaemon(harness, '/t', start), true)
  assert.equal(started[0].command, 'node')
  assert.equal(started[0].env.CHROME_USER_DATA_DIR, '/t')
  // 하네스 내부가 다르면 하네스의 방식에 맡긴다.
  assert.equal(await startDaemon({ ensureDaemon: async () => true }, '/t', start), true)
  assert.equal(started.length, 1)
})
