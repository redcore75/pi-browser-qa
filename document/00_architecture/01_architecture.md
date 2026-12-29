# Architecture

English | [한국어](01_architecture.ko.md)

- Type · Project
- Status · Draft · Last updated 2026-12-30
- Audience · Developers and agents who read or change the extension code

## 1. Layout

| File | Responsibility |
|---|---|
| `extensions/core.ts` | The run state, limits, evidence IDs, origin comparison, and `clean()`. Does not depend on Pi |
| `extensions/config.ts` | Settings validation. Does not depend on Pi |
| `extensions/plan.ts` | The test plan, regression items, and a new run. Does not depend on Pi |
| `extensions/store.ts` | Saves and reads runs in `.browser-qa`. Does not depend on Pi |
| `extensions/report.ts` | The text of the Markdown report. Does not depend on Pi |
| `extensions/index.ts` | Puts the parts below together. Tests pass in replacements for the real Chrome here |
| `extensions/session.ts` | The one QA run of this Pi session: state, lock, start, and finish. Commands, events, and tools share it |
| `extensions/commands.ts` | The `/bqa-*` commands and the approval dialog |
| `extensions/events.ts` | Pi events: blocks other tools during QA, continues, pauses, and recovers after compaction |
| `extensions/start-tools.ts` | `browser_qa_start` and `browser_qa_resume` |
| `extensions/page.ts` | `browser_qa_page`: observing, operating, and screenshots |
| `extensions/tab-control.ts` | Opens the dedicated tab, checks the tab and origin before each operation, and answers site dialogs |
| `extensions/diagnostics.ts` | Collects console and network samples |
| `extensions/record.ts` | `browser_qa_record` |
| `extensions/shared.ts` | The harness tools in use (`required`), and the rules given to the model |
| `extensions/chrome.ts` | Finds and launches the dedicated test Chrome (or Edge or Chromium). Does not depend on Pi |
| `extensions/cdp.ts` | One direct connection to Chrome, used by `dialogs.ts` and `tabs.ts`. Does not depend on Pi |
| `extensions/dialogs.ts` | Answers the site's alert, confirm, prompt, and leave-page dialogs on the controlled tab. Does not depend on Pi |
| `extensions/doctor.ts` | Checks the test environment step by step for `/bqa-doctor`. Does not depend on Pi |
| `extensions/tabs.ts` | Closes tabs that earlier runs used, and checks whether a tab is in the test Chrome. Does not depend on Pi |
| `extensions/wsl.ts` | On WSL, launches Chrome on Windows and relays the connection to it. The launch itself is shared with `chrome.ts`. Does not depend on Pi |
| `extensions/harness.ts` | Starts the harness daemon so that it sees only the test Chrome, and connects without the saved browser profile. Does not depend on Pi |
| `extensions/tab-mark.ts` | The icon and title mark on the controlled tab. Does not depend on Pi |
| `extensions/lang.ts` | Picks the output language |
| `skills/browser-qa/SKILL.md` | QA rules the model follows |

The only runtime dependencies are typebox, which Pi provides, and the host API. The model plays or browses by choosing the next UI action and checking its result.

### 1.1 Naming rules

Every identifier starts with the namespace `browser-qa`, and separators follow the convention for that kind of name. The role comes after the namespace. Only the commands people type use the short form `bqa`.

| Kind | Format | Names |
|---|---|---|
| Package | `pi-` + namespace (Pi package convention) | `pi-browser-qa` |
| Skill | kebab-case | `browser-qa` (`skills/browser-qa/SKILL.md`) |
| Commands | `/bqa-<verb>` (`bqa` = browser-qa) | setup, start, resume, status, plan, pause, stop, report, doctor |
| Model tools | `browser_qa_<target>` | `browser_qa_page` (operate and observe the page), `browser_qa_record` (record results), `browser_qa_start` (start from a plain-language request), `browser_qa_resume` (continue a paused run) |
| Message customType | `browser-qa-<purpose>` | `browser-qa-checkpoint`, `browser-qa-recovery` |
| Run records and default settings | The namespace itself | `.browser-qa/`, `browser-qa.json` |
| Example settings | `<target>.json` | `generic`, `google-search` |
| Tests | `<source file>.test.ts` | `chrome.test.ts`, `dialogs.test.ts`, and so on. `core.test.ts` also covers `config.ts`, `plan.ts`, `store.ts`, and `report.ts`; tests that need the assembled extension share the mock Pi and harness in `tests/fixtures/extension.ts` |

The harness uses `/browser-<verb>` commands and `browser_<action>` tools. Pi 1.12.0 and pi-browser-harness 0.19.2 have no names starting with `bqa`, `browser-qa`, or `browser_qa`, so nothing collides. Follow these rules when adding a name.

### 1.2 Test plan

Targets are not split by kind. Web games use the same plan, tools, and safety checks as websites.

- There are five basic items: page loading, main navigation, core feature flow, input validation, and UI errors. If the target lacks a feature, its item is marked skipped with a reason.
- Put target-specific checks in the `objectives` setting. They follow the basic items.
- With `regression: true`, items that failed in the previous run come after those ([§2.1](#21-recording-rules)).

### 1.3 Output language

- English is the default. With `BROWSER_QA_LANG=ko`, text people read (dialogs, notices, command descriptions, basic test items, reports) is Korean. Both versions sit side by side in the code as `t('English', '한국어')`.
- Text for the model (rules, tool results, SKILL.md) is always English. The model is told to write its records in the chosen language.
- Text already saved, such as case titles and reasons, stays in the language it was saved in.

## 2. Tools

When QA starts, the current tool list is saved and the model sees only the two tools below. The original list is restored when QA ends.

| Tool | Operations |
|---|---|
| `browser_qa_page` | open, observe, click, type, select, check, key, scroll, drag, screenshot, diagnostics |
| `browser_qa_record` | status, case, bug, repro, note, pause, finish |

| Operation | Harness tool | Limits |
|---|---|---|
| type | `browser_focus` → `browser_execute_js` (field check) → `browser_type` | ref required, 200 characters, control characters removed |
| select | `browser_select_option` (label) | ref required, native `<select>` only. Open custom dropdowns with click |
| check | `browser_set_checked` | ref required |
| drag | `browser_drag_and_drop` | Four CSS-pixel coordinates, five intermediate steps |
| key | `browser_press_key` | Enter, Escape, Tab, Space, arrow keys, or one alphanumeric character |

- type checks the focused field with a fixed, read-only expression. It refuses to type if the field has `type=password`, an autocomplete value containing password, one-time-code, or cc-, or a name or id containing passw, pwd, otp, cvc, cvv, cardnum, card-number, or ccnum. This is a heuristic and can miss credential fields with other names.
- For a login, the model's instructions are to type the test ID or email the user gave, then pause for the password.
- `browser_execute_js` is used only for that expression and the fixed tab-mark expressions below. The model has no way to pass its own.
- After each tab and origin check, the controlled tab gets a QA icon and a `[QA]` title prefix. The mark changes only the icon links and the title in the page, and a failure to mark does not fail the operation.
- The mark is removed when the model finishes or records the last pending item. A pause by the model keeps it, so that the user can find the tab to log in to. Tools cannot be called from commands or events, so after a pause or any other ending (user stop, limits, errors) the page removes the mark by itself 5 minutes after the last operation.
- If the site's security policy blocks the icon, only the title is marked. The console error this causes is left out of diagnostics.
- Typed text is not written to `state.json` or `events.jsonl`; events keep only the op and ref. The harness repeats the typed value in its result text, so it does remain in the Pi session history.

### 2.1 Recording rules

| Record | Accepted when |
|---|---|
| case pass or fail | The evidence contains an observation ID or a `screenshots/` path from this run |
| case blocked or skipped | A reason is given |
| bug | All required fields and the evidence above are present. A bug with the same title (ignoring spacing and case) is refused, with a pointer to repro |
| repro | A bug ID and the evidence above are present. Raises the reproduction count by one |

- Evidence references are observation IDs from observe and paths of saved screenshots. Each run keeps the latest 300 in `refs` in `state.json`. Whether a reference really matches what was on screen is not checked.
- Every case has a pass criterion (`expected`). Basic items use the criteria defined in code; `objectives` use the one you give or a default sentence.
- Each change to a case result adds a `case` event to `events.jsonl` with from, to, evidence, and actual, so overwritten results can still be traced.
- Running `/bqa-setup` with `regression: true` brings in failed and blocked cases and bugs from the previous run if it had the same origin. They become items prefixed `Regression:` (`회귀:` in Korean), up to 12.

### 2.2 Diagnostics collection

- The site's dialogs are answered at once, without the user: alert is accepted; confirm, prompt, and leave-page are dismissed, unless the action was called with `dialog: "accept"`, which covers one dialog and ends when the next operation starts. The type, text, and answer are added to the result and to `events.jsonl`. An open dialog freezes the page, so the harness's click does not return, and its own dialog tool waits for that click. The extension therefore keeps a separate CDP connection, attached only to the controlled tab after the tab and origin check, and closes it on pause or finish. If it cannot connect, QA goes on without it. When a tab is opened with `browser_new_tab`, a dialog shown while its first page loads can appear before the connection and is not handled.
- After click, type, select, check, key, scroll, and drag, console messages (error and warn) and network requests are read automatically. If there are new errors or failed responses, their count is added to the action's result text. A failed collection does not count as a failed action.
- The window runs from the previous collection to now, between 1 and 15 seconds. An error that appears late after an action is caught by the next collection.
- Console signals keep the level and the first 120 characters of the message. Network signals keep the status, method, and host + path. Query and hash are dropped, and everything goes through `clean()`.
- The harness result fields are `records[].level` and `text` for the console, and `requests[].url`, `method`, `status`, `failed`, and `durationMs` for the network. These were confirmed in the pi-browser-harness 0.19.2 source.

### 2.3 Starting from a plain-language request

Outside a QA run, the model can see `browser_qa_start`. When the user gives an address and asks for a test, the model extracts the address and goals and calls it.

- QA starts only after the user approves a dialog showing the address and goals. Where no dialog can be shown, the request is refused. This is what stops a misread address or a call prompted by text on a page.
- On approval, the settings are held in memory and the response ends. Saving the settings and starting happen on `agent_settled`; from there it works like `/bqa-start`. Tool calls in between are blocked. If the user aborts, the request is dropped.
- If goals are given, only those are tested; otherwise the five basic items are. `/bqa-setup` still adds goals to the basic items.
- When the user says to continue, or that a login is done, the model calls `browser_qa_resume`. The paused run goes on in its saved tab with its results and limits. There is no second dialog, because the address and goals were already approved. If the harness reports that the tab is gone or belongs to another session, a new tab is opened in the same run; results are kept, but the site may ask for a login again. Other errors do not replace the tab.
- If a paused run on the same origin can still continue, `browser_qa_start` does not start; it points the model to `browser_qa_resume` and lists the remaining goals, so that a request for a different test is not taken as a resume. A new run needs `restart: true`. This is because a new run opens a new tab, and a site that keeps its login per tab would ask for it again.
- Whether the model picks these tools depends on the model. If it does not, `/bqa-start <URL> [what to test]` does the same without the model: same dialog, same plan rule, and no change to the saved run if declined.

### 2.4 Automatic Chrome launch

- Every operating system uses the same method. After the user confirms, starting QA looks for a test Chrome that is already open, using the address that Chrome itself wrote to `DevToolsActivePort` in the test profile, and only if that Chrome is the one answering. If there is none, a browser is launched with a test profile and port 0, so that it picks a free port, and given up to 30 seconds. On failure the run stays ready.
- The first one installed is used: Chrome (`~/.chrome-pi-test`), Edge (`~/.edge-pi-test`), Chromium (`~/.chromium-pi-test`; the snap package uses `~/snap/chromium/common/pi-test` because it cannot write to hidden folders).
- A Chrome that merely answers on port 9222 is not used, because it may be an everyday Chrome or another tool's. To use another Chrome, name it with `BU_CDP_WS` or `BU_CDP_PORTS`.
- `/bqa-doctor` checks the whole path without visiting a site: the test Chrome, its debugging connection, the harness daemon, whether the daemon is in the test Chrome, and a click on a built-in page. It reports the first step that fails and leaves Chrome open.
- On WSL, Chrome on Windows is always used, launched with the Windows test profile and a free port. A browser running inside WSL is neither launched nor used, even if it answers on port 9222. Under WSL's default NAT network, WSL cannot reach `127.0.0.1` on Windows, so the extension listens on a loopback port in WSL and passes each connection to Windows through a PowerShell process. This needs no administrator rights, port forwarding, or firewall change. The relay's address is written to `~/.chrome-pi-test/DevToolsActivePort` in WSL, where the daemon finds it. The relay ends with Pi and is set up again by the next start or resume.
- On WSL, when the model calls `browser_setup` outside QA, the same preparation runs first. Without it the harness finds no browser, and the model may try to solve that through the shell. If Chrome on Windows cannot be used, the call is blocked with the reason.
- Without a screen on Linux (`DISPLAY`), nothing is launched.
- Run time is counted from when Chrome is ready. The launched Chrome is detached from Pi and is not closed when QA ends.
- Before launching, Chrome's own popups are turned off in the test profile's `Default/Preferences`: the leaked-password warning, offers to save passwords, addresses, and cards, automatic sign-in, and translation. They are outside the page, so they do not appear in screenshots and cannot be closed over CDP, and the password warning blocks input to the page. Other settings are kept. A Chrome that is already running is not changed, because it overwrites this file when it closes. If this fails, Chrome is launched anyway.
- If `BU_CDP_WS` is set, nothing is checked or launched. Resuming launches Chrome in the same way if none is running.
- The harness makes a blank tab when it connects. The first `open` uses that tab; a new one is opened only if the current tab is not a blank tab of this harness session.
- Once the new tab is open, the tab used by the previous run is closed, or, when a tab is lost in the same run, the earlier one. The tab of a finished run stays until then so that the user can look at it. Only tab IDs recorded by this extension are closed, and only while they are still on the tested origin. This uses a direct CDP connection, because a harness in a new Pi session does not close tabs of an earlier one. If it fails, it is tried again at the next `open`.
- If the harness returns `not_connected` on the first `open`, `browser_setup` is called once and opening the tab is retried. The model does not see this.
- The harness's saved browser profile is not used, and the harness does not ask for one. The harness skips both for a browser on another machine, so on the first page operation of a session `BU_CDP_WS` is set to the same Chrome written as `[::ffff:7f00:1]`, and put back when the operation ends. The harness's daemon makes the real connection and does not use this address; it is started first so that it does not inherit it. The saved selection itself is not changed.
- Every time it connects, the harness daemon looks at the `DevToolsActivePort` files of the user's browsers before port 9222, so it could pick the everyday Chrome. The extension therefore starts the daemon itself with `CHROME_USER_DATA_DIR` set to the test profile, and with `HOME` (`LOCALAPPDATA` on Windows) pointing there so that the everyday browsers are not found. The address is not passed directly, because it changes when Chrome restarts and the daemon would stay on the old one.
- A daemon that is already running is shared by Pi sessions and is left alone. Before opening the site, the extension checks that the harness's tab is in the test Chrome; if it is not, the run pauses and tells the user to stop the daemon. If this cannot be checked, QA continues.
- This relies on harness 0.19.2 internals (`src/daemon/spawn.ts`, its loopback check, and its port file search). If the profile cannot be bypassed, or the harness was already connected with a profile in this session, the harness behaves as usual; if it then fails on the profile, the run pauses and tells the user to clear the selection.

## 3. Run limits

| Setting | Default | Meaning |
|---|---|---|
| `durationMinutes` | 30 | Total time from the start, including paused time |
| `maxActions` | 120 | Browser calls plus QA record calls |
| `maxRounds` | 12 | How many times the agent is continued automatically when it stops |
| `maxFailures` | 3 | Consecutive browser failures |

Time is checked at the boundary of each step. A running model or tool is not killed, and an unresponsive model is not restarted. If the agent stops without any new result, the run is paused.

## 4. Storage format

When an older `state.json` is read, new fields (`refs`, `regression`, `expected` and `actual` on cases, `reproduced` on bugs) are filled with empty values.

```text
.browser-qa/
  current.json
  active.lock            # exists only while running
  runs/<uuid>/
    state.json           # written atomically
    events.jsonl         # observation IDs, actions, diagnostics, case changes, bugs, repros, state events
    report.md            # interim and final report
    screenshots/         # optional evidence
```

## 5. Working with small contexts

| Item | Limit |
|---|---|
| snapshot | 160 nodes, 7,000 characters |
| screenshot | JPEG, 1100px target, 5MB maximum |
| Console and network diagnostics | Sample since the last collection, up to 15 seconds |

Compaction is Pi's default. Afterwards, the checkpoint on disk is put back into the context.

## 6. Safety scope

- Only the exact origin of the configured URL, including the port, is allowed. Navigation caused by a click is detected before the next action; Chrome's network access itself is not blocked.
- This is not a security sandbox that judges what an action means within that origin. Prevent payments, account changes, and harm to others in the test environment.
- It is designed not to record the full raw DOM, response bodies, or credentials. Pattern masking is not complete, and the Pi session keeps the conversation and tool results separately.
- type can cause lasting submissions such as posts, messages, or orders. Only the model's instructions (allowed only when a goal asks for it) prevent this, so run against a test environment, not production data.
- Screenshots may contain sensitive information. Review them before sharing.

## 7. Not implemented

High-precision Canvas input, real-time action, multi-touch, complex input such as long presses and key combinations, file upload, automatic scheduling of long waits, load testing, large-scale repeated actions, automatic per-game regression comparison, and concurrent testing with several accounts.
