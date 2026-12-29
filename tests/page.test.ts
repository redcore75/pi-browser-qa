import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { running } from './fixtures/extension.ts'

test('actions collect diagnostics automatically with message and path, without query', async () => {
  const { f } = await running()
  try {
    const out = f.text(await f.tool('browser_qa_page', { op: 'click', ref: 'e1' }))
    assert.ok(f.calls.includes('browser_console'))
    assert.match(out, /console errors: 1/)
    const sig = f.store.load()!.signals.map((x) => x.kind + ' ' + x.value)
    assert.ok(sig.some((x) => x.includes('TypeError: reward is undefined')))
    assert.ok(sig.some((x) => x.includes('500 POST game.test/api/reward')))
    assert.ok(!JSON.stringify(f.store.load()).includes('s3cr3t'))
  } finally {
    f.cleanup()
  }
})
test('type refuses sensitive fields and never stores typed text', async () => {
  const { f } = await running()
  try {
    f.setField('sensitive')
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'type', ref: 'e3', text: 'hunter2' })), /QA error/)
    assert.ok(!f.calls.includes('browser_type'))
    f.setField('ok')
    await f.tool('browser_qa_page', { op: 'type', ref: 'e3', text: '용사' })
    assert.deepEqual(f.args.browser_focus, { ref: 'e3' })
    assert.deepEqual(f.args.browser_type, { ref: 'e3', text: '용사' })
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'type', text: '용사' })), /QA error/)
    const log = readFileSync(join(f.store.dir(f.store.load()!), 'events.jsonl'), 'utf8')
    assert.ok(!log.includes('용사') && !log.includes('hunter2'))
    assert.ok(!JSON.stringify(f.store.load()).includes('용사'))
  } finally {
    f.cleanup()
  }
})
test('drag, select and check map to harness tools', async () => {
  const { f } = await running()
  try {
    await f.tool('browser_qa_page', { op: 'drag', x: 10, y: 20, toX: 300, toY: 40 })
    assert.deepEqual(f.args.browser_drag_and_drop, { startX: 10, startY: 20, endX: 300, endY: 40 })
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'drag', x: 10, y: 20 })), /QA error/)
    await f.tool('browser_qa_page', { op: 'select', ref: 'e4', option: '어려움' })
    assert.deepEqual(f.args.browser_select_option, { ref: 'e4', label: '어려움' })
    await f.tool('browser_qa_page', { op: 'check', ref: 'e5', checked: true })
    assert.deepEqual(f.args.browser_set_checked, { ref: 'e5', checked: true })
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'check', ref: 'e5' })), /QA error/)
  } finally {
    f.cleanup()
  }
})
