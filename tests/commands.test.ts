import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture, running, withConfirm } from './fixtures/extension.ts'

test('setup accepts an old config file and says which settings it ignored', async () => {
  const f = fixture()
  try {
    writeFileSync(
      join(f.cwd, 'old.json'),
      JSON.stringify({ url: 'https://game.test/', mode: 'game', profile: 'casual' }),
    )
    await f.command('bqa-setup', 'old.json')
    assert.equal(f.store.load()?.status, 'ready')
    assert.match(f.notices.at(-1)!, /mode, profile/)
    await f.command('bqa-start')
    assert.match(f.prompts[0], /^Web QA/)
    assert.match(f.prompts[0], /other users/)
  } finally {
    f.cleanup()
  }
})
test('dialogs and notices follow the chosen language; model instructions stay English', async () => {
  const { f, asked } = withConfirm(true)
  try {
    await f.tool('browser_qa_start', { url: 'https://game.test/' })
    assert.doesNotMatch(asked[0], /[가-힣]/)
    await f.events.agent_settled({ aborted: true }, f.ctx)
    process.env.BROWSER_QA_LANG = 'ko'
    await f.command('bqa-setup', 'https://game.test/')
    assert.match(f.notices.at(-1)!, /설정 완료/)
    await f.command('bqa-start')
    assert.match(asked[1], /맞습니까/)
    assert.match(f.prompts[0], /^Web QA/)
    assert.match(f.prompts[0], /in Korean/)
  } finally {
    delete process.env.BROWSER_QA_LANG
    f.cleanup()
  }
})
test('one line with a URL and a request starts QA without the model choosing a tool', async () => {
  const { f, asked } = withConfirm(true)
  try {
    await f.command(
      'bqa-start',
      'https://shop.test/  search for shoes and open the first result\n check the cart page ',
    )
    assert.equal(asked.length, 1)
    assert.match(asked[0], /https:\/\/shop\.test\//)
    assert.match(asked[0], /search for shoes/)
    const s = f.store.load()!
    assert.equal(s.status, 'running')
    assert.deepEqual(
      s.cases.map((c) => c.title),
      ['search for shoes and open the first result', 'check the cart page'],
    )
    assert.equal(f.prompts.length, 1)
    await f.command('bqa-start', 'https://other.test/ x')
    assert.match(f.notices.at(-1)!, /already running/)
    assert.equal(f.store.load()?.id, s.id)
  } finally {
    f.cleanup()
  }
})
test('one line with only a URL runs the basic checks; a refusal keeps the earlier run', async () => {
  const yes = withConfirm(true)
  const no = withConfirm(false)
  try {
    await yes.f.command('bqa-start', 'https://shop.test/')
    assert.equal(yes.f.store.load()?.cases.length, 5)
    await no.f.command('bqa-setup', 'https://game.test/')
    const id = no.f.store.load()!.id
    await no.f.command('bqa-start', 'https://shop.test/ search')
    assert.equal(no.f.store.load()?.id, id)
    assert.equal(no.f.store.load()?.status, 'ready')
    assert.equal(no.f.prompts.length, 0)
    for (const [arg, message] of [
      ['search for shoes', /starts with a URL/],
      ['https://shop.test/?q=1 search', /query/],
      ['https://shop.test/ ' + 'x'.repeat(201), /200/],
      ['https://shop.test/ ' + 'x\n'.repeat(13), /12/],
    ] as const) {
      await no.f.command('bqa-start', arg)
      assert.match(no.f.notices.at(-1)!, message)
    }
    assert.equal(no.asked.length, 1)
  } finally {
    yes.f.cleanup()
    no.f.cleanup()
  }
})
