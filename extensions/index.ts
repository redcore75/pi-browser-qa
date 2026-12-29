import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { ensureChrome, isWsl, type ChromeState } from './chrome.ts'
import { registerCommands } from './commands.ts'
import { watchDialogs } from './dialogs.ts'
import { registerEvents } from './events.ts'
import { bypassProfile } from './harness.ts'
import { registerPage } from './page.ts'
import { registerRecord } from './record.ts'
import { Session } from './session.ts'
import { registerStartTools } from './start-tools.ts'
import { TabControl, type TabDeps } from './tab-control.ts'
import { closeTabs, hasTab } from './tabs.ts'

/** 실제 Chrome 과 하네스에 닿는 부분. 테스트는 다른 것을 넣는다. */
export interface Deps extends TabDeps {
  chrome: () => Promise<ChromeState>
  wsl: () => boolean
}
const system: Deps = {
  chrome: ensureChrome,
  bypass: bypassProfile,
  watch: watchDialogs,
  closeOld: closeTabs,
  inChrome: hasTab,
  wsl: isWsl,
}

export default (pi: ExtensionAPI) => createExtension(pi)
/** 확장을 조립한다. */
export function createExtension(pi: ExtensionAPI, d: Deps = system) {
  const session = new Session(pi, d.chrome)
  const tab = new TabControl(session, d)
  session.onStop = () => tab.unwatch()
  registerCommands(session)
  registerEvents(session, d.bypass, d.wsl)
  registerStartTools(session)
  registerPage(session, tab)
  registerRecord(session, tab)
}
