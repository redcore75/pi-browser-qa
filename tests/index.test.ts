import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WatchDialogs } from '../extensions/dialogs.ts'
import type { OldTab } from '../extensions/tabs.ts'
import { createExtension } from '../extensions/index.ts'
import { Store } from '../extensions/store.ts'
import { MARK_ID, markTab, unmarkTab } from '../extensions/tab-mark.ts'
delete process.env.BROWSER_QA_LANG
const names = [
  'browser_new_tab',
  'browser_navigate',
  'browser_current_tab',
  'browser_switch_tab',
  'browser_snapshot',
  'browser_click',
  'browser_press_key',
  'browser_scroll',
  'browser_screenshot',
  'browser_console',
  'browser_network_requests',
  'browser_focus',
  'browser_execute_js',
  'browser_type',
  'browser_select_option',
  'browser_set_checked',
  'browser_drag_and_drop',
  'browser_setup',
]
function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'browser-qa-index-'))
  const store = new Store(join(cwd, '.browser-qa'))
  const events: Record<string, Function> = {},
    commands: Record<string, any> = {},
    tools: Record<string, any> = {}
  let active = ['read', 'bash', ...names],
    url = 'https://game.test/',
    prompts: string[] = [],
    calls: string[] = [],
    args: Record<string, any> = {},
    field = 'ok',
    chrome: () => Promise<'existing' | 'launched'> = async () => 'existing',
    connected = true,
    bypass: () => Promise<(() => void) | null> = async () => null,
    watch: WatchDialogs = async () => null,
    closeOld: (tabs: OldTab[]) => Promise<boolean> = async () => true,
    inChrome: (id: string) => Promise<boolean | undefined> = async () => true,
    wsl = false
  const notices: string[] = []
  const pi: any = {
    on: (n: string, f: Function) => (events[n] = f),
    registerCommand: (n: string, d: any) => (commands[n] = d),
    registerTool: (d: any) => (tools[d.name] = d),
    getAllTools: () => [...names, ...Object.keys(tools)].map((name) => ({ name })),
    getActiveTools: () => active.slice(),
    setActiveTools: (a: string[]) => (active = a),
    sendUserMessage: (s: string) => prompts.push(s),
  }
  createExtension(pi, {
    chrome: () => chrome(),
    bypass: () => bypass(),
    watch: (...a) => watch(...a),
    closeOld: (tabs) => closeOld(tabs),
    inChrome: (id) => inChrome(id),
    wsl: () => wsl,
  })
  const ctx: any = {
    cwd,
    isIdle: () => true,
    hasUI: false,
    ui: { notify: (m: string) => notices.push(m) },
    executeTool: async (n: string, _a: any) => {
      calls.push(n)
      args[n] = _a
      if (n === 'browser_setup') connected = true
      if (!connected)
        return {
          isError: true,
          result: { content: [{ type: 'text', text: n + ' failed (not_connected): Browser harness not initialized' }] },
        }
      const d =
        n === 'browser_current_tab'
          ? { owned: true, targetId: 'test-tab', url }
          : n === 'browser_new_tab'
            ? { targetId: 'test-tab' }
            : n === 'browser_console'
              ? { records: [{ level: 'error', text: 'TypeError: reward is undefined' }] }
              : n === 'browser_network_requests'
                ? { requests: [{ url: 'https://game.test/api/reward?token=s3cr3t', method: 'POST', status: 500 }] }
                : {}
      return {
        isError: false,
        result: {
          details: d,
          content: [
            {
              type: 'text',
              text:
                n === 'browser_snapshot' ? '건설 병력 정찰' : n === 'browser_execute_js' ? JSON.stringify(field) : '',
            },
          ],
        },
      }
    },
  }
  const command = async (n: string, a = '') => commands[n].handler(a, ctx)
  const tool = async (n: string, p: any) => tools[n].execute('id', p, undefined, undefined, ctx)
  const text = (r: any) => r.content[0].text as string
  events.session_start({}, ctx)
  return {
    cwd,
    store,
    events,
    commands,
    tools,
    ctx,
    command,
    tool,
    prompts,
    calls,
    args,
    setField: (k: string) => (field = k),
    setChrome: (c: typeof chrome) => (chrome = c),
    setBypass: (b: typeof bypass) => (bypass = b),
    setWatch: (w: WatchDialogs) => (watch = w),
    setCloseOld: (c: typeof closeOld) => (closeOld = c),
    setWsl: () => (wsl = true),
    setInChrome: (c: typeof inChrome) => (inChrome = c),
    disconnect: () => (connected = false),
    notices,
    text,
    active: () => active,
    setUrl: (u: string) => (url = u),
    cleanup: () => rmSync(cwd, { recursive: true, force: true }),
  }
}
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
async function running() {
  const f = fixture()
  await f.command('bqa-setup', 'https://game.test/')
  await f.command('bqa-start')
  await f.tool('browser_qa_page', { op: 'open' })
  const obs = f.text(await f.tool('browser_qa_page', { op: 'observe' })).match(/Observation ID: (\w+)/)![1]
  return { f, obs }
}
const events = (f: any) =>
  readFileSync(join(f.store.dir(f.store.load()!), 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
test('pass/fail need a reference from this run; blocked needs only a reason', async () => {
  const { f, obs } = await running()
  try {
    assert.match(
      f.text(await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: '화면에서 확인함' })),
      /QA record error/,
    )
    assert.equal(f.store.load()?.cases[0].result, 'pending')
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: obs, actual: '첫 화면 표시' })
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'fail', evidence: obs })
    await f.tool('browser_qa_record', { op: 'case', id: 'Q2', result: 'blocked', evidence: '로그인 필요' })
    const s = f.store.load()!
    assert.equal(s.cases[0].result, 'fail')
    assert.equal(s.cases[1].result, 'blocked')
    const changes = events(f).filter((e) => e.kind === 'case')
    assert.deepEqual(
      changes.map((e) => [e.id, e.from, e.to]),
      [
        ['Q1', 'pending', 'pass'],
        ['Q1', 'pass', 'fail'],
        ['Q2', 'pending', 'blocked'],
      ],
    )
    assert.equal(changes[0].actual, '첫 화면 표시')
  } finally {
    f.cleanup()
  }
})
test('screenshot path counts as a reference', async () => {
  const f = fixture()
  try {
    f.ctx.executeTool = ((orig) => async (n: string, a: any) =>
      n === 'browser_screenshot'
        ? {
            isError: false,
            result: { details: {}, content: [{ type: 'image', mimeType: 'image/jpeg', data: 'AAAA' }] },
          }
        : orig(n, a))(f.ctx.executeTool)
    await f.command('bqa-setup', 'https://game.test/')
    await f.command('bqa-start')
    await f.tool('browser_qa_page', { op: 'open' })
    const shot = f.text(await f.tool('browser_qa_page', { op: 'screenshot' })).match(/screenshots\/\S+/)![0]
    await f.tool('browser_qa_record', { op: 'case', id: 'Q1', result: 'pass', evidence: shot })
    assert.equal(f.store.load()?.cases[0].result, 'pass')
  } finally {
    f.cleanup()
  }
})
test('bugs need a reference, duplicates are refused, repro counts confirmations', async () => {
  const { f, obs } = await running()
  try {
    const bug = {
      op: 'bug',
      title: '보상 미지급',
      severity: 'high',
      steps: '수령 클릭',
      expected: '지급',
      actual: '없음',
    }
    assert.match(f.text(await f.tool('browser_qa_record', { ...bug, evidence: '봤음' })), /QA record error/)
    await f.tool('browser_qa_record', { ...bug, evidence: obs })
    assert.match(f.text(await f.tool('browser_qa_record', { ...bug, title: ' 보상  미지급 ', evidence: obs })), /B1/)
    assert.equal(f.store.load()?.bugs.length, 1)
    assert.match(
      f.text(await f.tool('browser_qa_record', { op: 'repro', id: 'B1', evidence: '다시 봄' })),
      /QA record error/,
    )
    await f.tool('browser_qa_record', { op: 'repro', id: 'B1', evidence: obs })
    assert.equal(f.store.load()?.bugs[0].reproduced, 1)
  } finally {
    f.cleanup()
  }
})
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
const ask = {
  url: 'https://game.test/',
  goals: [{ title: '날씨 검색', expected: '관련 결과가 표시된다' }],
}
function withConfirm(answer: boolean) {
  const f = fixture()
  const asked: string[] = []
  f.ctx.hasUI = true
  f.ctx.ui.confirm = async (_t: string, m: string) => {
    asked.push(m)
    return answer
  }
  return { f, asked }
}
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

/** browser_execute_js 로 넘어간 식을 차례로 모은다. */
function scripts(f: ReturnType<typeof fixture>) {
  const seen: string[] = []
  const orig = f.ctx.executeTool
  f.ctx.executeTool = async (n: string, a: any) => {
    if (n === 'browser_execute_js') seen.push(a.expression)
    return orig(n, a)
  }
  return seen
}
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
test('recording the last pending item unmarks the tab', async () => {
  const { f } = await running()
  try {
    const seen = scripts(f)
    const ids = f.store.load()!.cases.map((c) => c.id)
    for (const id of ids) {
      assert.deepEqual(seen, [])
      await f.tool('browser_qa_record', { op: 'case', id, result: 'skipped', evidence: 'x' })
    }
    assert.deepEqual(seen, [unmarkTab])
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

/** 로그인이 필요해 모델이 멈춘 실행. */
async function pausedForLogin() {
  const { f, asked } = withConfirm(true)
  await f.tool('browser_qa_start', ask)
  await f.events.agent_settled({ aborted: false }, f.ctx)
  await f.tool('browser_qa_page', { op: 'open' })
  const seen = scripts(f)
  const out = f.text(await f.tool('browser_qa_record', { op: 'pause', note: 'login needed' }))
  await f.events.agent_settled({ aborted: false }, f.ctx)
  return { f, asked, seen, out }
}
test('a pause keeps the tab marked and tells the model how to continue', async () => {
  const { f, seen, out } = await pausedForLogin()
  try {
    assert.equal(f.store.load()?.status, 'paused')
    assert.deepEqual(seen, [])
    assert.match(out, /browser_qa_resume/)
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
