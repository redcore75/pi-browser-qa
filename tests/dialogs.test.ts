import test from 'node:test'
import assert from 'node:assert/strict'
import { connectDialogs, type Dialog } from '../extensions/dialogs.ts'
import type { Socket } from '../extensions/cdp.ts'

function fake(reply: (m: any) => any = (m) => (m.method === 'Target.attachToTarget' ? { sessionId: 'S1' } : {})) {
  const sent: any[] = []
  const on: Record<string, (e: any) => void> = {}
  let closed = 0
  const socket: Socket = {
    addEventListener: (type, f) => void (on[type] = f),
    send: (raw) => {
      const m = JSON.parse(raw)
      sent.push(m)
      const result = reply(m)
      if (result) queueMicrotask(() => on.message({ data: JSON.stringify({ id: m.id, ...wrap(result) }) }))
    },
    close: () => void closed++,
  }
  const wrap = (r: any) => (r.error ? r : { result: r })
  const opening = (type: string, message: string, sessionId = 'S1') =>
    on.message({
      data: JSON.stringify({ method: 'Page.javascriptDialogOpening', sessionId, params: { type, message } }),
    })
  return { socket, sent, on, opening, closed: () => closed }
}
const start = (f: ReturnType<typeof fake>, decide: (t: string) => boolean, seen: Dialog[], ms = 1000) => {
  const p = connectDialogs(
    () => f.socket,
    'tab-1',
    decide,
    (d) => seen.push(d),
    ms,
  )
  f.on.open({})
  return p
}
test('it attaches only to the dedicated tab and answers each dialog at once', async () => {
  const f = fake()
  const seen: Dialog[] = []
  const w = await start(f, (type) => type === 'alert', seen)
  assert.ok(w?.alive())
  assert.deepEqual(
    f.sent.map((m) => [m.method, m.params, m.sessionId]),
    [
      ['Target.attachToTarget', { targetId: 'tab-1', flatten: true }, undefined],
      ['Page.enable', {}, 'S1'],
    ],
  )
  f.opening('alert', 'Saved')
  f.opening('confirm', 'Delete?')
  f.opening('alert', 'another tab', 'S2')
  assert.deepEqual(
    f.sent.slice(2).map((m) => [m.method, m.params, m.sessionId]),
    [
      ['Page.handleJavaScriptDialog', { accept: true }, 'S1'],
      ['Page.handleJavaScriptDialog', { accept: false }, 'S1'],
    ],
  )
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(seen, [
    { type: 'alert', message: 'Saved', accepted: true },
    { type: 'confirm', message: 'Delete?', accepted: false },
  ])
  w!.close()
  assert.equal(f.closed(), 1)
  assert.equal(w!.alive(), false)
})
test('a dialog that Chrome did not close is not reported as handled', async () => {
  const f = fake((m) =>
    m.method === 'Target.attachToTarget'
      ? { sessionId: 'S1' }
      : m.method === 'Page.handleJavaScriptDialog'
        ? { error: { message: 'No dialog is showing' } }
        : {},
  )
  const seen: Dialog[] = []
  await start(f, () => true, seen)
  f.opening('alert', 'x')
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(seen, [])
})
test('it gives up quietly when it cannot connect or attach, and notices a lost tab', async () => {
  const refused = fake((m) => (m.method === 'Target.attachToTarget' ? { error: { message: 'No target' } } : {}))
  assert.equal(await start(refused, () => true, []), null)
  assert.equal(refused.closed(), 1)
  const silent = fake(() => null)
  assert.equal(await start(silent, () => true, [], 10), null)
  assert.equal(
    await connectDialogs(
      () => {
        throw Error('bad url')
      },
      'tab-1',
      () => true,
      () => {},
    ),
    null,
  )
  const f = fake()
  const w = await start(f, () => true, [])
  f.on.message({ data: JSON.stringify({ method: 'Target.detachedFromTarget', params: { sessionId: 'S1' } }) })
  assert.equal(w!.alive(), false)
})
