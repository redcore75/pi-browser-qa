import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WatchDialogs } from '../../extensions/dialogs.ts'
import type { OldTab } from '../../extensions/tabs.ts'
import { createExtension } from '../../extensions/index.ts'
import { Store } from '../../extensions/store.ts'

// 출력 언어를 확인하는 테스트만 이 값을 따로 정한다.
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
export function fixture() {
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
export async function running() {
  const f = fixture()
  await f.command('bqa-setup', 'https://game.test/')
  await f.command('bqa-start')
  await f.tool('browser_qa_page', { op: 'open' })
  const obs = f.text(await f.tool('browser_qa_page', { op: 'observe' })).match(/Observation ID: (\w+)/)![1]
  return { f, obs }
}
export const events = (f: any) =>
  readFileSync(join(f.store.dir(f.store.load()!), 'events.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
export const ask = {
  url: 'https://game.test/',
  goals: [{ title: '날씨 검색', expected: '관련 결과가 표시된다' }],
}
export function withConfirm(answer: boolean) {
  const f = fixture()
  const asked: string[] = []
  f.ctx.hasUI = true
  f.ctx.ui.confirm = async (_t: string, m: string) => {
    asked.push(m)
    return answer
  }
  return { f, asked }
}
/** browser_execute_js 로 넘어간 식을 차례로 모은다. */
export function scripts(f: ReturnType<typeof fixture>) {
  const seen: string[] = []
  const orig = f.ctx.executeTool
  f.ctx.executeTool = async (n: string, a: any) => {
    if (n === 'browser_execute_js') seen.push(a.expression)
    return orig(n, a)
  }
  return seen
}
/** 로그인이 필요해 모델이 멈춘 실행. */
export async function pausedForLogin() {
  const { f, asked } = withConfirm(true)
  await f.tool('browser_qa_start', ask)
  await f.events.agent_settled({ aborted: false }, f.ctx)
  await f.tool('browser_qa_page', { op: 'open' })
  const seen = scripts(f)
  const out = f.text(await f.tool('browser_qa_record', { op: 'pause', note: 'login needed' }))
  await f.events.agent_settled({ aborted: false }, f.ctx)
  return { f, asked, seen, out }
}
