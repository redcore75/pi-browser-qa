import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, running } from './fixtures/extension.ts'

test('QA lifecycle, browser adapter, compaction, pause/resume and report', async () => {
  const f = fixture()
  try {
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    assert.equal(f.store.load()?.status, 'running')
    assert.ok(f.prompts[0].includes('browser_qa_page'))
    assert.ok(!f.active().includes('bash'))
    assert.equal((await f.events.tool_call({ toolName: 'bash' })).block, true)
    await f.tool('browser_qa_page', { op: 'open' })
    const obs = f.text(await f.tool('browser_qa_page', { op: 'observe' })).match(/Observation ID: (\w+)/)![1]
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: '관찰 ' + obs })
    f.events.session_before_compact()
    f.events.session_compact()
    assert.equal(f.store.load()?.compactions, 1)
    assert.match(f.events.context({ messages: [] }).messages[0].content, /Q1/)
    assert.equal(f.events.agent_before_settle({ outcome: 'completed', entries: [] }).continue, true)
    await f.command('bqa-pause')
    assert.equal(f.store.load()?.status, 'paused')
    assert.ok(f.active().includes('bash'))
    await f.command('bqa-resume')
    assert.equal(f.store.load()?.status, 'running')
    assert.equal(f.store.load()?.cases[0].result, 'pass')
    f.setUrl('https://external.test/')
    await f.tool('browser_qa_page', { op: 'observe' })
    assert.equal(f.store.load()?.status, 'paused')
    f.events.agent_settled({}, f.ctx)
    assert.ok(!existsSync(join(f.store.root, 'active.lock')))
    await f.command('bqa-stop')
    assert.equal(f.store.load()?.status, 'completed')
    assert.ok(existsSync(join(f.store.dir(f.store.load()!), 'report.md')))
  } finally {
    f.cleanup()
  }
})
test('regression setup carries previous failures of the same origin', async () => {
  const { f, obs } = await running()
  try {
    await f.tool('browser_qa_record', { op: 'case', id: 'Q3', result: 'fail', evidence: obs })
    await f.command('bqa-stop')
    writeFileSync(join(f.cwd, 'reg.json'), JSON.stringify({ url: 'https://game.test/', regression: true }))
    await f.command('bqa-setup', 'reg.json')
    const s = f.store.load()!
    assert.ok(s.cases.some((c) => c.title === 'Regression: Core feature flow'))
  } finally {
    f.cleanup()
  }
})
test('start brings Chrome up first and stays ready when that fails', async () => {
  const f = fixture()
  try {
    await f.command('bqa-setup', 'https://game.test/')
    f.setChrome(async () => {
      throw Error('Chrome을 찾지 못했습니다')
    })
    await f.command('bqa-start')
    assert.equal(f.store.load()?.status, 'ready')
    assert.equal(f.prompts.length, 0)
    assert.match(f.notices.at(-1)!, /Chrome을 찾지 못했습니다/)
    assert.ok(!existsSync(join(f.cwd, '.browser-qa', 'active.lock')))
    f.setChrome(async () => 'launched')
    await f.command('bqa-start')
    assert.equal(f.store.load()?.status, 'running')
    assert.ok(f.notices.some((n) => n.includes('test Chrome')))
  } finally {
    f.cleanup()
  }
})
test('a pause while Chrome is starting cancels the start', async () => {
  const f = fixture()
  try {
    await f.command('bqa-setup', 'https://game.test/')
    f.setChrome(async () => {
      await f.command('bqa-pause')
      return 'launched'
    })
    await f.command('bqa-start')
    assert.equal(f.store.load()?.status, 'paused')
    assert.equal(f.prompts.length, 0)
    assert.ok(f.active().includes('bash'))
  } finally {
    f.cleanup()
  }
})
test('the rules let the model fill the test ID but not the password', async () => {
  const { f } = await running()
  try {
    assert.match(f.prompts[0], /type the test ID or email/)
    assert.match(f.prompts[0], /Never type a password/)
    assert.doesNotMatch(f.prompts[0], /enter logins/)
  } finally {
    f.cleanup()
  }
})
