import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { ensureChrome, isWsl } from './chrome.ts'
import { registerCommands } from './commands.ts'
import { watchDialogs, type WatchDialogs } from './dialogs.ts'
import { registerEvents } from './events.ts'
import { bypassProfile, type BypassProfile } from './harness.ts'
import { registerPage } from './page.ts'
import { registerRecord } from './record.ts'
import { Session } from './session.ts'
import { registerStartTools } from './start-tools.ts'
import { TabControl } from './tab-control.ts'
import { closeTabs, hasTab, type OldTab } from './tabs.ts'

export default (pi: ExtensionAPI) => createExtension(pi)
/** 확장을 조립한다. 뒤의 인자는 테스트에서 실제 Chrome 대신 쓸 것을 넣는 자리다. */
export function createExtension(
  pi: ExtensionAPI,
  chrome: () => Promise<'existing' | 'launched'> = ensureChrome,
  bypass: BypassProfile = bypassProfile,
  watch: WatchDialogs = watchDialogs,
  closeOld: (tabs: OldTab[]) => Promise<boolean> = closeTabs,
  inChrome: (targetId: string) => Promise<boolean | undefined> = hasTab,
  wsl: () => boolean = isWsl,
) {
  const session = new Session(pi, chrome)
  const tab = new TabControl(session, { bypass, watch, closeOld, inChrome })
  session.onStop = () => tab.unwatch()
  registerCommands(session)
  registerEvents(session, bypass, wsl)
  registerStartTools(session)
  registerPage(session, tab)
  registerRecord(session, tab)
}
