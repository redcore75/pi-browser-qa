import { Type } from 'typebox'
export default function (pi: any) {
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
  for (const name of names)
    pi.registerTool({
      name,
      label: name,
      description: name,
      parameters: Type.Object({}, { additionalProperties: true }),
      async execute() {
        const details =
          name === 'browser_new_tab'
            ? (process.stderr.write(`NEW_TAB ws=${process.env.BU_CDP_WS} daemon=${process.env.MOCK_DAEMON_SAW}\n`),
              { targetId: 'fake' })
            : name === 'browser_current_tab'
              ? { targetId: 'fake', owned: true, url: 'https://example.test/' }
              : {}
        return { content: [{ type: 'text', text: name === 'browser_snapshot' ? '건설 병력 정찰' : 'ok' }], details }
      },
    })
}
