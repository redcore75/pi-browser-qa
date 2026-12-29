import test from 'node:test'
import assert from 'node:assert/strict'
import type { OldTab } from '../extensions/tabs.ts'
import { MARK_ID, markTab, unmarkTab } from '../extensions/tab-mark.ts'
import { fixture, running, ask, scripts } from './fixtures/extension.ts'

/** 저장된 탭으로 전환할 때 하네스가 이 오류를 낸다. */
function failSwitch(f: ReturnType<typeof fixture>, message: string) {
  const orig = f.ctx.executeTool
  f.ctx.executeTool = async (n: string, a: any) => {
    if (n !== 'browser_switch_tab') return orig(n, a)
    f.calls.push(n)
    return { isError: true, result: { content: [{ type: 'text', text: message }] } }
  }
}
test('resume opens a new tab in the same run when the saved tab is gone', async () => {
  for (const message of [
    'Tab test-tab is not owned by this harness session (namespace: pi-x).',
    'Target.attachToTarget: No target with given id found',
  ]) {
    const { f, obs } = await running()
    try {
      await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: obs })
      await f.command('bqa-pause')
      const id = f.store.load()!.id
      let launched = 0
      f.setChrome(async () => {
        launched++
        return 'launched'
      })
      failSwitch(f, message)
      f.calls.length = 0
      await f.command('bqa-resume')
      assert.equal(launched, 1)
      const out = f.text(await f.tool('browser_qa_page', { op: 'open' }))
      assert.match(out, /tab was gone.*log in again/)
      assert.ok(f.calls.includes('browser_new_tab'))
      const s = f.store.load()!
      assert.deepEqual([s.id, s.status, s.failures, s.cases[0].result], [id, 'running', 0, 'pass'])
    } finally {
      f.cleanup()
    }
  }
})
test('a temporary switch failure does not replace the tab and its login', async () => {
  const { f } = await running()
  try {
    failSwitch(f, 'CDP request timed out')
    f.calls.length = 0
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'open' })), /QA error.*timed out/)
    assert.ok(!f.calls.includes('browser_new_tab'))
    assert.equal(f.store.load()?.targetId, 'test-tab')
  } finally {
    f.cleanup()
  }
})
test('open connects the harness once when it is not connected yet', async () => {
  const f = fixture()
  try {
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    f.disconnect()
    await f.tool('browser_qa_page', { op: 'open' })
    assert.deepEqual(f.calls, [
      'browser_current_tab',
      'browser_setup',
      'browser_current_tab',
      'browser_new_tab',
      'browser_current_tab',
      'browser_execute_js',
    ])
    assert.equal(f.store.load()?.targetId, 'test-tab')
  } finally {
    f.cleanup()
  }
})
test('the controlled tab is marked on every page operation and unmarked when the model ends the run', async () => {
  const f = fixture()
  try {
    const seen = scripts(f)
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    await f.tool('browser_qa_page', { op: 'open' })
    await f.tool('browser_qa_page', { op: 'observe' })
    assert.deepEqual(seen, [markTab, markTab])
    await f.tool('browser_qa_record', { op: 'note', note: 'x' })
    assert.equal(seen.length, 2)
    await f.tool('browser_qa_record', { op: 'finish', note: 'x' })
    assert.deepEqual(seen, [markTab, markTab, unmarkTab])
    assert.equal(f.store.load()?.status, 'paused')
  } finally {
    f.cleanup()
  }
})
test('a tab outside the approved origin is neither marked nor unmarked', async () => {
  const { f } = await running()
  try {
    const seen = scripts(f)
    f.setUrl('https://external.test/')
    await f.tool('browser_qa_record', { op: 'finish', note: 'x' })
    await f.command('bqa-resume')
    await f.tool('browser_qa_page', { op: 'observe' })
    assert.deepEqual(seen, [])
  } finally {
    f.cleanup()
  }
})
test('a failed mark does not fail the operation, and its CSP error is not reported as a site error', async () => {
  const { f } = await running()
  try {
    const orig = f.ctx.executeTool
    f.ctx.executeTool = async (n: string, a: any) => {
      if (n === 'browser_execute_js') return { isError: true, result: { content: [{ type: 'text', text: 'timeout' }] } }
      const r = await orig(n, a)
      if (n === 'browser_console')
        r.result.details = {
          records: [{ level: 'error', text: `Refused to load the image 'data:image/svg+xml;id=${MARK_ID},x'` }],
        }
      return r
    }
    const out = f.text(await f.tool('browser_qa_page', { op: 'click', ref: 'e1' }))
    assert.match(out, /^Clicked/)
    assert.match(out, /console errors: 0/)
    assert.equal(f.store.load()?.failures, 0)
    assert.ok(!f.store.load()!.signals.some((x) => x.kind === 'console'))
  } finally {
    f.cleanup()
  }
})
test('a wrong browser profile selection pauses at once and tells the user how to clear it', async () => {
  for (const message of [
    'browser_setup failed (internal): Connection failed: couldn\'t open a window in "Work" automatically — open a window yourself',
    'Connection failed: the selected profile "Work" belongs to /a, but the harness is connected to /b.',
  ]) {
    const f = fixture()
    try {
      const orig = f.ctx.executeTool
      f.ctx.executeTool = async (n: string, a: any) => {
        if (n !== 'browser_new_tab') return orig(n, a)
        return { isError: true, result: { content: [{ type: 'text', text: message }] } }
      }
      await f.command('bqa-start', 'https://shop.test/ search')
      const out = f.text(await f.tool('browser_qa_page', { op: 'open' }))
      assert.match(out, /\/browser-profile/)
      assert.match(out, /Do not ask the user to open that profile/)
      assert.equal(f.store.load()?.status, 'paused')
      await f.events.agent_settled({ aborted: false }, f.ctx)
      assert.match(f.notices.at(-1)!, /\/browser-profile.*Clear selection/)
      assert.match(f.notices.at(-1)!, /\/bqa-resume/)
    } finally {
      f.cleanup()
    }
  }
})
test('the first page operation connects past the saved profile, once per session', async () => {
  const f = fixture()
  try {
    const log: string[] = []
    f.setBypass(async () => {
      log.push('set')
      return () => log.push('restored after ' + f.calls.length)
    })
    f.setUrl('https://shop.test/')
    await f.command('bqa-start', 'https://shop.test/ search')
    f.calls.length = 0
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'open' })), /Test tab ready/)
    assert.ok(f.calls.includes('browser_new_tab'))
    assert.deepEqual(log, ['set', 'restored after ' + f.calls.length])
    assert.ok(!f.calls.includes('browser_setup'))
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'observe' })), /Observation ID/)
    assert.equal(log.length, 2)
  } finally {
    f.cleanup()
  }
})
test('a failed operation puts the address back, and the next one tries again', async () => {
  const f = fixture()
  try {
    let set = 0,
      restored = 0
    f.setBypass(async () => {
      set++
      return () => restored++
    })
    const orig = f.ctx.executeTool
    f.ctx.executeTool = async () => ({ isError: true, result: { content: [{ type: 'text', text: 'boom' }] } })
    f.setUrl('https://shop.test/')
    await f.command('bqa-start', 'https://shop.test/ search')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.deepEqual([set, restored], [1, 1])
    f.ctx.executeTool = orig
    await f.tool('browser_qa_page', { op: 'open' })
    assert.deepEqual([set, restored], [2, 2])
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'observe' })), /Observation ID/)
    assert.deepEqual([set, restored], [2, 2])
  } finally {
    f.cleanup()
  }
})
test('site dialogs are answered without the user and reported to the model', async () => {
  const f = fixture()
  try {
    let decide: (type: string) => boolean = () => false
    let show: (type: string, message: string) => void = () => {}
    let alive = false,
      opened = 0
    f.setWatch(async (targetId, d, handled) => {
      assert.equal(targetId, 'test-tab')
      opened++
      alive = true
      decide = d
      show = (type, message) => handled({ type, message, accepted: d(type) })
      return { targetId, alive: () => alive, close: () => void (alive = false) }
    })
    f.setUrl('https://shop.test/')
    await f.command('bqa-start', 'https://shop.test/ search')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.equal(opened, 1)

    const orig = f.ctx.executeTool
    let pop: [string, string] | null = ['alert', 'Saved']
    f.ctx.executeTool = async (n: string, a: any) => {
      if (n === 'browser_click' && pop) show(...pop)
      return orig(n, a)
    }
    let out = f.text(await f.tool('browser_qa_page', { op: 'click', ref: 'e1' }))
    assert.match(out, /alert.*Saved.*accepted/)
    pop = ['confirm', 'Delete it?']
    out = f.text(await f.tool('browser_qa_page', { op: 'click', ref: 'e1' }))
    assert.match(out, /confirm.*Delete it\?.*dismissed/)
    assert.match(out, /dialog: "accept"/)
    out = f.text(await f.tool('browser_qa_page', { op: 'click', ref: 'e1', dialog: 'accept' }))
    assert.match(out, /Delete it\?.*accepted/)
    assert.equal(decide('confirm'), false, 'an approval covers one dialog only')
    pop = null
    await f.tool('browser_qa_page', { op: 'click', ref: 'e1', dialog: 'accept' })
    await f.tool('browser_qa_page', { op: 'click', ref: 'e1' })
    assert.equal(decide('confirm'), false, 'an unused approval ends with the next action')
    await f.tool('browser_qa_page', { op: 'click', ref: 'e1', dialog: 'accept' })
    await f.tool('browser_qa_page', { op: 'observe' })
    assert.equal(decide('confirm'), false, 'an unused approval ends with the next observe')
    assert.doesNotMatch(f.text(await f.tool('browser_qa_page', { op: 'observe' })), /Delete it/)
    assert.equal(opened, 1)

    alive = false
    await f.tool('browser_qa_page', { op: 'observe' })
    assert.equal(opened, 2)
    await f.tool('browser_qa_record', { op: 'pause', note: 'login' })
    assert.equal(alive, false, "after a pause the dialogs are the user's")
  } finally {
    f.cleanup()
  }
})
test('the blank tab made by the harness is used for the test instead of another tab', async () => {
  const f = fixture()
  try {
    f.setUrl('about:blank')
    const orig = f.ctx.executeTool
    const order: string[] = []
    f.setWatch(async (targetId) => {
      order.push('watch ' + targetId)
      return { targetId, alive: () => true, close: () => {} }
    })
    f.ctx.executeTool = async (n: string, a: any) => {
      if (n === 'browser_navigate') {
        order.push('navigate ' + a.url)
        f.setUrl(a.url)
      }
      return orig(n, a)
    }
    await f.command('bqa-start', 'https://shop.test/ search')
    assert.match(f.text(await f.tool('browser_qa_page', { op: 'open' })), /Test tab ready/)
    assert.deepEqual(order, ['watch test-tab', 'navigate https://shop.test/'])
    assert.ok(!f.calls.includes('browser_new_tab'))
    assert.equal(f.store.load()?.targetId, 'test-tab')
  } finally {
    f.cleanup()
  }
})
test('the tab of the previous run is closed once the new one is open', async () => {
  const f = fixture()
  try {
    f.setUrl('https://shop.test/')
    const asked: OldTab[][] = []
    let ok = false
    f.setCloseOld(async (tabs) => {
      asked.push(tabs)
      return ok
    })
    let id = 0
    const orig = f.ctx.executeTool
    f.ctx.executeTool = async (n: string, a: any) => {
      const r = await orig(n, a)
      if (n === 'browser_new_tab') id++
      if (n === 'browser_new_tab' || n === 'browser_current_tab') r.result.details.targetId = 'tab-' + id
      return r
    }
    await f.command('bqa-start', 'https://shop.test/ search')
    await f.tool('browser_qa_page', { op: 'open' })
    await f.tool('browser_qa_record', { op: 'finish', note: 'done' })
    await f.events.agent_settled({ aborted: false }, f.ctx)
    assert.equal(asked.length, 0, 'the finished page stays for the user to look at')

    await f.command('bqa-start', 'https://shop.test/ cart')
    assert.equal(asked.length, 0)
    await f.tool('browser_qa_page', { op: 'open' })
    assert.deepEqual(asked, [[{ id: 'tab-1', url: 'https://shop.test/' }]])
    ok = true
    await f.tool('browser_qa_page', { op: 'open' })
    assert.equal(asked.length, 2, 'a failed close is tried again')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.equal(asked.length, 2)
    assert.equal(f.store.load()?.targetId, 'tab-2')
  } finally {
    f.cleanup()
  }
})
test('a harness connected to another Chrome pauses QA before the site is opened there', async () => {
  const f = fixture()
  try {
    let bypasses = 0
    f.setBypass(async () => {
      bypasses++
      return () => {}
    })
    f.setInChrome(async () => false)
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    const r = await f.tool('browser_qa_page', { op: 'open' })
    assert.match(f.text(r), /another Chrome/)
    assert.equal(f.store.load()!.status, 'paused')
    assert.ok(!f.calls.includes('browser_new_tab') && !f.calls.includes('browser_navigate'))
    assert.ok(!f.store.load()!.targetId)
    // 데몬을 끝낸 뒤 재개하면 데몬을 다시 띄워 준다.
    await f.events.agent_settled({ aborted: false }, f.ctx)
    f.setInChrome(async () => true)
    await f.command('bqa-resume')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.equal(bypasses, 2)
    assert.equal(f.store.load()!.targetId, 'test-tab')
  } finally {
    f.cleanup()
  }
})
test('not being able to tell which Chrome is connected does not stop QA', async () => {
  const f = fixture()
  try {
    f.setInChrome(async () => undefined)
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    await f.tool('browser_qa_page', { op: 'open' })
    assert.equal(f.store.load()!.status, 'running')
  } finally {
    f.cleanup()
  }
})
