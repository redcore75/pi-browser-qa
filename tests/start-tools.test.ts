import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, running, ask, withConfirm, pausedForLogin } from './fixtures/extension.ts'

test('a sentence request starts QA after one confirmation, once the agent settles', async () => {
  const { f, asked } = withConfirm(true)
  try {
    const r = await f.tool('browser_qa_start', ask)
    assert.equal(r.terminate, true)
    assert.equal(asked.length, 1)
    assert.match(asked[0], /https:\/\/game\.test\//)
    assert.match(asked[0], /날씨 검색/)
    assert.equal(f.store.load(), null)
    assert.equal((await f.events.tool_call({ toolName: 'browser_click' })).block, true)
    await f.events.agent_settled({ aborted: false }, f.ctx)
    const s = f.store.load()!
    assert.equal(s.status, 'running')
    assert.deepEqual(
      s.cases.map((c) => c.title),
      ['날씨 검색'],
    )
    assert.equal(asked.length, 1)
    assert.equal(f.prompts.length, 1)
    assert.ok(!f.active().includes('browser_qa_start'))
  } finally {
    f.cleanup()
  }
})
test('a request without goals uses the basic plan', async () => {
  const { f } = withConfirm(true)
  try {
    await f.tool('browser_qa_start', { url: 'https://game.test/' })
    await f.events.agent_settled({ aborted: false }, f.ctx)
    assert.equal(f.store.load()?.cases.length, 5)
  } finally {
    f.cleanup()
  }
})
test('a request does not start when refused, without a UI, aborted, or invalid', async () => {
  const no = withConfirm(false)
  const headless = fixture()
  const aborted = withConfirm(true)
  try {
    assert.match(no.f.text(await no.f.tool('browser_qa_start', ask)), /declined/)
    await no.f.events.agent_settled({ aborted: false }, no.f.ctx)
    assert.equal(no.f.store.load(), null)
    assert.equal(await no.f.events.tool_call({ toolName: 'bash' }), undefined)

    assert.match(headless.text(await headless.tool('browser_qa_start', ask)), /\/bqa-start/)
    await headless.events.agent_settled({ aborted: false }, headless.ctx)
    assert.equal(headless.store.load(), null)

    await aborted.f.tool('browser_qa_start', ask)
    await aborted.f.events.agent_settled({ aborted: true }, aborted.f.ctx)
    assert.equal(aborted.f.store.load(), null)
    assert.equal(await aborted.f.events.tool_call({ toolName: 'bash' }), undefined)

    const bad = await aborted.f.tool('browser_qa_start', { url: 'https://game.test/?q=1' })
    assert.match(aborted.f.text(bad), /query/)
    assert.equal(aborted.asked.length, 1)
  } finally {
    no.f.cleanup()
    headless.cleanup()
    aborted.f.cleanup()
  }
})
test('a running QA refuses another request', async () => {
  const { f } = await running()
  try {
    f.ctx.hasUI = true
    f.ctx.ui.confirm = async () => true
    assert.match(f.text(await f.tool('browser_qa_start', ask)), /already running/)
  } finally {
    f.cleanup()
  }
})
test('a sentence continues the paused run in the same tab, without another dialog', async () => {
  const { f, asked } = await pausedForLogin()
  try {
    const before = f.store.load()!
    f.calls.length = 0
    const r = await f.tool('browser_qa_resume', {})
    assert.equal(r.terminate, true)
    assert.equal((await f.events.tool_call({ toolName: 'browser_click' })).block, true)
    await f.events.agent_settled({ aborted: false }, f.ctx)
    const s = f.store.load()!
    assert.equal(s.id, before.id)
    assert.equal(s.status, 'running')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.ok(f.calls.includes('browser_switch_tab') && !f.calls.includes('browser_new_tab'))
    assert.equal(f.store.load()?.targetId, before.targetId)
    assert.equal(asked.length, 1)
  } finally {
    f.cleanup()
  }
})
test('a new request on a site with a paused run is sent to resume unless it restarts', async () => {
  const { f, asked } = await pausedForLogin()
  try {
    const before = f.store.load()!.id
    const r = await f.tool('browser_qa_start', ask)
    assert.match(f.text(r), /browser_qa_resume/)
    assert.match(f.text(r), /날씨 검색/)
    assert.match(f.text(r), /goals in this call were not saved/)
    assert.equal(r.terminate, undefined)
    assert.equal(asked.length, 1)
    await f.tool('browser_qa_start', { ...ask, restart: true })
    await f.events.agent_settled({ aborted: false }, f.ctx)
    assert.notEqual(f.store.load()!.id, before)
    assert.equal(asked.length, 2)
  } finally {
    f.cleanup()
  }
})
test('resume is refused without a paused run, while running, after the limits, and dropped on abort', async () => {
  const none = fixture()
  const { f } = await pausedForLogin()
  try {
    assert.match(none.text(await none.tool('browser_qa_resume', {})), /No paused run/)
    await f.tool('browser_qa_resume', {})
    await f.events.agent_settled({ aborted: true }, f.ctx)
    assert.equal(f.store.load()?.status, 'paused')
    await f.tool('browser_qa_resume', {})
    await f.events.agent_settled({ aborted: false }, f.ctx)
    assert.match(f.text(await f.tool('browser_qa_resume', {})), /already running/)
    await f.command('bqa-pause')
    const s = f.store.load()!
    s.deadline = 1
    f.store.save(s)
    assert.match(f.text(await f.tool('browser_qa_resume', {})), /Time limit/)
    assert.equal((await f.tool('browser_qa_start', ask)).terminate, true)
  } finally {
    none.cleanup()
    f.cleanup()
  }
})
