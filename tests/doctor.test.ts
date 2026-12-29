import test from 'node:test'
import assert from 'node:assert/strict'
import { doctor, type DoctorDeps } from '../extensions/doctor.ts'

delete process.env.BROWSER_QA_LANG
function fake(over: Partial<DoctorDeps> = {}) {
  const calls: string[] = []
  const deps: DoctorDeps = {
    chrome: async () => 'launched',
    browser: async () => 'Chrome/159.0',
    daemon: async () => ({
      call: async (method, params) => {
        calls.push(method)
        if (method === 'Target.createTarget') return { targetId: 'T' }
        if (method === 'Target.attachToTarget') return { sessionId: 'S' }
        if (method === 'Runtime.evaluate')
          return { result: { value: String(params?.expression).includes('title') ? 'clicked' : '40,30' } }
        return {}
      },
      close: () => void calls.push('close'),
    }),
    inChrome: async () => true,
    sleep: async () => {},
    ...over,
  }
  return { deps, calls }
}
test('every step is reported when the environment works, and the check tab is closed', async () => {
  const f = fake()
  const r = await doctor(f.deps)
  assert.equal(r.ok, true)
  assert.equal(r.text.match(/^\[ok\]/gm)?.length, 5)
  assert.match(r.text, /Chrome\/159\.0/)
  assert.ok(f.calls.includes('Input.dispatchMouseEvent'))
  assert.deepEqual(f.calls.slice(-2), ['Target.closeTarget', 'close'])
})
test('it stops at the first step that fails and says why', async () => {
  const no = fake({
    chrome: async () => {
      throw Error('Chrome is not installed')
    },
  })
  const r = await doctor(no.deps)
  assert.equal(r.ok, false)
  assert.match(r.text, /^\[fail\] .*Chrome is not installed/m)
  assert.doesNotMatch(r.text, /\[ok\]/)
  assert.equal(no.calls.length, 0)

  const silent = await doctor(fake({ browser: async () => undefined }).deps)
  assert.equal(silent.text.match(/^\[ok\]/gm)?.length, 1)
  assert.match(silent.text, /^\[fail\]/m)
})
test('a harness in another Chrome is reported with how to fix it, and its tab is closed', async () => {
  const f = fake({ inChrome: async () => false })
  const r = await doctor(f.deps)
  assert.equal(r.ok, false)
  assert.match(r.text, /another Chrome.*daemon/)
  assert.ok(!f.calls.includes('Input.dispatchMouseEvent'))
  assert.ok(f.calls.includes('Target.closeTarget'))
})
test('a page that opens but does not react to a click is a failure', async () => {
  const f = fake()
  const daemon = f.deps.daemon
  f.deps.daemon = async () => {
    const c = await daemon()
    return {
      ...c,
      call: async (m, p) =>
        m === 'Runtime.evaluate' && String(p?.expression).includes('title')
          ? { result: { value: 'ready' } }
          : c.call(m, p),
    }
  }
  const r = await doctor(f.deps)
  assert.equal(r.ok, false)
  assert.equal(r.text.match(/^\[ok\]/gm)?.length, 4)
})
