import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, pausedForLogin } from './fixtures/extension.ts'

test('no-progress stops autonomous continuation', async () => {
  const f = fixture()
  try {
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    assert.equal(f.events.agent_before_settle({ outcome: 'completed', entries: [] }), undefined)
    assert.equal(f.store.load()?.status, 'paused')
    f.events.agent_settled({}, f.ctx)
    assert.ok(f.active().includes('bash'))
  } finally {
    f.cleanup()
  }
})
test('a paused run tells the user how to continue, and does not when it cannot', async () => {
  const { f, out } = await pausedForLogin()
  try {
    assert.match(f.notices.at(-1)!, /To continue.*\/bqa-resume/)
    assert.match(out, /\/bqa-resume/)
    process.env.BROWSER_QA_LANG = 'ko'
    await f.tool('browser_qa_resume', {})
    await f.events.agent_settled({ aborted: false }, f.ctx)
    await f.events.agent_settled({ aborted: true }, f.ctx)
    assert.match(f.notices.at(-1)!, /이어서 하려면.*\/bqa-resume/)
    await f.command('bqa-resume')
    const s = f.store.load()!
    for (const c of s.cases)
      await f.tool('browser_qa_record', { op: 'case', id: c.id, result: 'skipped', evidence: 'x' })
    await f.tool('browser_qa_record', { op: 'finish' })
    await f.events.agent_settled({ aborted: false }, f.ctx)
    assert.doesNotMatch(f.notices.at(-1)!, /bqa-resume/)
  } finally {
    delete process.env.BROWSER_QA_LANG
    f.cleanup()
  }
})
test('on WSL, browser_setup outside QA also gets Chrome on Windows', async () => {
  const f = fixture()
  try {
    const log: string[] = []
    f.setChrome(async () => (log.push('chrome'), 'launched'))
    f.setBypass(async () => (log.push('address'), () => log.push('restored')))
    const event = { toolName: 'browser_setup', toolCallId: 'a' }
    assert.equal(await f.events.tool_call(event, f.ctx), undefined)
    assert.deepEqual(log, [])
    f.setWsl()
    assert.equal(await f.events.tool_call(event, f.ctx), undefined)
    assert.deepEqual(log, ['chrome', 'address'])
    f.events.tool_result({ toolName: 'read', toolCallId: 'b' }, f.ctx)
    assert.equal(log.length, 2)
    f.events.tool_result(event, f.ctx)
    assert.equal(log.at(-1), 'restored')
    f.setChrome(async () => {
      throw Error('no Chrome on Windows')
    })
    const r = await f.events.tool_call(event, f.ctx)
    assert.equal(r.block, true)
    assert.match(r.reason, /no Chrome on Windows.*Do not launch a browser in WSL/)
  } finally {
    f.cleanup()
  }
})
