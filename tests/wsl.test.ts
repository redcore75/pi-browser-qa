import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isWsl } from '../extensions/chrome.ts'
import { createRelay, wslChrome, type WslDeps } from '../extensions/wsl.ts'

const CHROME = 'C:\\P\\Google\\Chrome\\Application\\chrome.exe'
const EDGE = 'C:\\P\\Microsoft\\Edge\\Application\\msedge.exe'
/** Windows 의 파일을 임시 폴더로 흉내 낸다. */
function fake(over: Partial<WslDeps> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'browser-qa-wsl-'))
  const launched: { exe: string; args: string[] }[] = []
  const relayed: number[] = []
  let clock = 0
  const linux = (path: string) => join(root, path.replace(/^C:/, '').replaceAll('\\', '/'))
  const portFile = (dir: string, port: number, id: string) => {
    mkdirSync(linux('C:\\U\\' + dir), { recursive: true })
    writeFileSync(join(linux('C:\\U\\' + dir), 'DevToolsActivePort'), port + '\n/devtools/browser/' + id)
  }
  const deps: WslDeps = {
    dir: join(root, 'linux-home', '.chrome-pi-test'),
    windows: async () => ({ home: 'C:\\U', env: { PROGRAMFILES: 'C:\\P' } }),
    toLinux: async (path) => linux(path),
    isExecutable: async (path) => path === linux(CHROME),
    quiet: async () => {},
    relay: async (port) => {
      relayed.push(port)
      return 40000
    },
    answers: async () => relayed.at(-1) === 5001,
    launch: async (exe, args) => {
      launched.push({ exe, args })
      portFile('.chrome-pi-test', 5001, 'new')
    },
    sleep: async (ms) => void (clock += ms),
    now: () => clock,
    ...over,
  }
  return { deps, launched, relayed, portFile, linux, cleanup: () => rmSync(root, { recursive: true, force: true }) }
}
test('WSL is recognized only on Linux', () => {
  assert.equal(isWsl('linux', { WSL_DISTRO_NAME: 'Ubuntu' }), true)
  assert.equal(isWsl('linux', {}), false)
  assert.equal(isWsl('win32', { WSL_DISTRO_NAME: 'Ubuntu' }), false)
})
test('Chrome on Windows is launched with a Windows test profile and a free port, and its address is noted in WSL', async () => {
  const f = fake()
  try {
    assert.equal(await wslChrome(f.deps), 'launched')
    assert.equal(f.launched[0].exe, f.linux(CHROME))
    assert.ok(f.launched[0].args.includes('--user-data-dir=C:\\U\\.chrome-pi-test'))
    assert.ok(f.launched[0].args.includes('--remote-debugging-port=0'))
    assert.ok(f.launched[0].args.includes('--remote-debugging-address=127.0.0.1'))
    // 하네스 데몬은 이 파일로 중계 포트를 찾는다.
    assert.equal(readFileSync(join(f.deps.dir, 'DevToolsActivePort'), 'utf8'), '40000\n/devtools/browser/new')
  } finally {
    f.cleanup()
  }
})
test('a test Chrome already open on Windows is reused', async () => {
  const f = fake()
  try {
    f.portFile('.chrome-pi-test', 5001, 'open')
    assert.equal(await wslChrome(f.deps), 'existing')
    assert.equal(f.launched.length, 0)
    assert.deepEqual(f.relayed, [5001])
  } finally {
    f.cleanup()
  }
})
test('an address left by a closed Chrome is not used; Chrome is launched', async () => {
  const f = fake()
  try {
    f.portFile('.chrome-pi-test', 4999, 'closed')
    assert.equal(await wslChrome(f.deps), 'launched')
    assert.equal(f.relayed.at(-1), 5001)
  } finally {
    f.cleanup()
  }
})
test('Edge on Windows is used when Chrome is not installed there', async () => {
  const f = fake()
  try {
    f.deps.isExecutable = async (path) => path === f.linux(EDGE)
    f.deps.launch = async (exe, args) => {
      f.launched.push({ exe, args })
      f.portFile('.edge-pi-test', 5001, 'edge')
    }
    assert.equal(await wslChrome(f.deps), 'launched')
    assert.ok(f.launched[0].args.includes('--user-data-dir=C:\\U\\.edge-pi-test'))
  } finally {
    f.cleanup()
  }
})
test('no Windows access, no browser and no answer are reported without falling back to Linux', async () => {
  const off = fake({
    windows: async () => {
      throw Error('exec format error')
    },
  })
  const none = fake({ isExecutable: async () => false })
  const silent = fake({ answers: async () => false })
  try {
    await assert.rejects(wslChrome(off.deps), /Windows programs/)
    await assert.rejects(wslChrome(none.deps), /on Windows/)
    await assert.rejects(wslChrome(silent.deps), /does not respond/)
    assert.equal(silent.launched.length, 1)
  } finally {
    for (const f of [off, none, silent]) f.cleanup()
  }
})
test('the relay listens on loopback only, passes data both ways, and starts nothing for a bare port check', async () => {
  const targets: number[] = []
  const echo = createServer((s) => s.pipe(s))
  await new Promise<void>((done) => echo.listen(0, '127.0.0.1', done))
  const relay = createRelay((port) => {
    targets.push(port)
    const s = connect({ host: '127.0.0.1', port })
    return { input: s, output: s, end: () => s.destroy() }
  })
  try {
    const { port: target } = echo.address() as { port: number }
    const port = await relay.to(target)
    assert.equal(relay.address(), '127.0.0.1')
    await new Promise<void>((done) => {
      const probe = connect({ host: '127.0.0.1', port }, () => {
        probe.destroy()
        setTimeout(done, 50)
      })
    })
    assert.equal(targets.length, 0)
    const back = await new Promise<string>((done) => {
      const s = connect({ host: '127.0.0.1', port }, () => s.write('hello'))
      s.once('data', (d) => {
        done(String(d))
        s.destroy()
      })
    })
    assert.equal(back, 'hello')
    assert.deepEqual(targets, [target])
    // Chrome 을 다시 띄워도 데몬이 보는 포트는 그대로다.
    assert.equal(await relay.to(target + 1), port)
  } finally {
    relay.close()
    echo.close()
  }
})
