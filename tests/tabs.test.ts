import test from 'node:test'
import assert from 'node:assert/strict'
import { closeTabs } from '../extensions/tabs.ts'
import type { Socket } from '../extensions/dialogs.ts'

function fake(targets: object[] | null) {
  const sent: any[] = []
  const on: Record<string, (e: any) => void> = {}
  let closed = 0
  const socket: Socket = {
    addEventListener: (type, f) => {
      on[type] = f
      if (type === 'open') queueMicrotask(() => f({}))
    },
    send: (raw) => {
      const m = JSON.parse(raw)
      sent.push(m)
      if (!targets) return
      const result = m.method === 'Target.getTargets' ? { targetInfos: targets } : { success: true }
      queueMicrotask(() => on.message({ data: JSON.stringify({ id: m.id, result }) }))
    },
    close: () => void closed++,
  }
  return {
    socket,
    ids: () => sent.filter((m) => m.method === 'Target.closeTarget').map((m) => m.params.targetId),
    closed: () => closed,
  }
}
const url = 'https://shop.test/'
test('only recorded tabs still on the tested site are closed', async () => {
  const f = fake([
    { targetId: 'old', type: 'page', url: 'https://shop.test/cart?x=1' },
    { targetId: 'moved', type: 'page', url: 'https://mail.test/' },
    { targetId: 'user', type: 'page', url },
  ])
  const done = await closeTabs(
    [
      { id: 'old', url },
      { id: 'moved', url },
      { id: 'gone', url },
    ],
    () => f.socket,
  )
  assert.equal(done, true)
  assert.deepEqual(f.ids(), ['old'])
  assert.equal(f.closed(), 1)
})
test('it reports failure so that the tabs are tried again later', async () => {
  const silent = fake(null)
  assert.equal(await closeTabs([{ id: 'old', url }], () => silent.socket, 10), false)
  assert.equal(silent.closed(), 1)
  assert.equal(
    await closeTabs([{ id: 'old', url }], () => {
      throw Error('refused')
    }),
    false,
  )
})
test('finding Chrome slowly does not leave a connection open', async () => {
  const f = fake(null)
  let opened = 0
  const slow = async () => {
    await new Promise((r) => setTimeout(r, 40))
    opened++
    return f.socket
  }
  await closeTabs([{ id: 'old', url }], slow, 10)
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(opened, 1)
  assert.equal(f.closed(), 1)
  assert.equal(await closeTabs([{ id: 'old', url }], async () => null), false)
})
