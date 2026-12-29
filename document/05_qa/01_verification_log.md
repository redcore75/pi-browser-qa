# Verification log

English | [한국어](01_verification_log.ko.md)

- Type · Project
- Status · Draft · Last updated 2026-12-30
- Audience · Anyone checking what has been verified and what has not

Each entry describes what was run at that time and its result. Do not reuse it as verification of later changes.

## 1. Unverified

QA as a whole is not guaranteed until the following are confirmed. Keep a first run to 5–15 minutes.

- Automatic Chrome launch and harness connection on macOS, on a Linux desktop or server with its own installed Chrome, and inside a full Pi session on any system
- Whether QA opens its tab in the test Chrome, without the profile page or prompt, when a profile is saved in the harness
- Whether Chrome's own popups, such as the password warning, stay away in the automatically launched test Chrome
- Whether site dialogs are closed at once in a real Chrome, including one opened by a click
- Automatic launch of Edge and of Chromium (including snap)
- Whether a real Chrome run uses the harness's blank tab and closes the previous run's tab, including after restarting Pi
- X11 and Chrome CDP connection on the user's Ubuntu server
- Whether a real model picks `browser_qa_start` for a plain-language request and extracts the address and goals correctly
- Whether a real model calls `browser_qa_resume` after the user says the login is done, and the login is still there in that tab
- Calls to a real model (only a mock model has been used so far)
- Long tests on a real game, and the accuracy of graphical input
- Recovery of browser ownership after a real automatic compaction
- Whether type's credential and payment field check is right on real sites, and whether drag works in Canvas games
- Whether small models actually follow the evidence reference rules
- Whether the tab mark (icon and title) shows and is removed as intended in a real Chrome, including sites that block the icon

## 2. 2026-12-30 Splitting index.test.ts

Windows 10 and Ubuntu in WSL 2, Node 24.24.0. Change: the 41 tests in `index.test.ts` are moved to seven files named after the source file they cover, and their shared helpers to `tests/fixtures/extension.ts`. The body of every test is unchanged, and no extension code was changed.

| Check | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 98 unit tests (the same number as before), document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 98 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |

## 3. 2026-12-30 Refactoring the remaining duplicates

Windows 10 and Ubuntu in WSL 2, Node 24.24.0. Change: the three copies of the direct Chrome connection are now one (`cdp.ts`); `core.ts` is split into state, settings, plan, storage, and report; `browser_qa_record` has one function per kind of record; `createExtension` takes its replacements by name; small repeated checks are shared. Behavior and messages are meant to be the same. In the tests only the import lines and the one `createExtension` call changed.

| Check | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 98 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 98 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |
| `closeTabs`, `hasTab`, and `connectDialogs` over a real WebSocket to a mock Chrome server, run by a script | Passed on Windows: normal use, a refused connection, no answer, and a lost connection |

The direct Chrome connection was not run against a real Chrome after this change.

## 4. 2026-12-30 Splitting index.ts

Windows 10 and Ubuntu in WSL 2, Node 24.24.0. Change: the 1,166 lines of `index.ts` are split into ten files by role. Behavior and messages are meant to be the same, and no test was changed.

| Check | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 98 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 98 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |
| Strings, numbers, and patterns in the code compared with the original | No message, limit, or pattern was lost or changed |

The code that launches and connects to Chrome was not changed, so it was not run again with a real browser.

## 5. 2026-12-30 One place for launching Chrome

Windows 10 and Ubuntu in WSL 2, Node 24.24.0. Change: the launch code that `chrome.ts` and `wsl.ts` each had is now shared. Behavior and messages are meant to be the same, and no test was changed.

| Check | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 98 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 98 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |
| The five `/bqa-doctor` steps with a real browser, run by a script outside Pi: first launch, already open, after closing | Passed on Windows, WSL, and Linux, with the browsers listed in the next entry. macOS was not run |

## 6. 2026-12-29 Same method on every system, checked with a real Chrome

Windows 10 and Ubuntu in WSL 2, Node 24.24.0, harness 0.19.2. Problem: setting up the test Chrome was unreliable, and it had only been tested with fake Chromes. Changes: every system launches Chrome with port 0 and finds it by the test profile; a Chrome that only answers on port 9222 is no longer used; `/bqa-doctor` checks the whole path.

| System | Browser | Result of all five `/bqa-doctor` steps |
|---|---|---|
| Windows 10 | Chrome 159, while another Chrome held port 9222 | Passed |
| WSL 2 (NAT) | Chrome 159 on Windows | Passed |
| Linux (Ubuntu in WSL, its WSL variables removed) | Playwright's Chromium 153 | Passed |
| macOS | | Not run |

Each was run three times in a row: first launch, already open, and after closing Chrome. The steps were run by a script with the real harness daemon, outside Pi, so the `/bqa-doctor` command itself and a full QA run were not covered.

| Command | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 98 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 98 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |

The changed launch tests were confirmed to fail on the previous code. The Windows command in the runbook that stops the daemon was run and worked.

## 7. 2026-12-29 Chrome on Windows from WSL

Run on Windows 10 and on Ubuntu in WSL 2 (NAT network) with Node 24.24.0 and 22.22.1. Problem: in a real run on WSL, the model called `browser_setup` without starting QA. The harness found no browser, so the model launched a Chromium inside WSL, closed the user's Chrome, and opened port 9222 on Windows to the network. The previous change only told the user to launch Chrome on Windows, which cannot be reached under NAT. Changes: Chrome on Windows is launched and reached through a relay; browsers inside WSL are ignored; `browser_setup` outside QA gets the same preparation; the model is told not to launch browsers or change ports through the shell.

| Command | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 97 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 97 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness. Does not cover the WSL behavior |

The new tests were confirmed to fail before the implementation. In addition, a fake Chrome running on Windows was launched from WSL and reached through the relay by the real harness 0.19.2 daemon, and again after it was closed and launched on another port. The real Chrome was not launched.

## 8. 2026-12-29 No debugging setup by the user

Run on Windows 10 and on Ubuntu in WSL 2 with Node 24.24.0. Problem: on every operating system, setting up Chrome's debugging mode was what got in the way. QA did not start if port 9222 was held, and the harness could connect to the everyday Chrome. Changes: if 9222 is held, Chrome picks a free port; the daemon is started so that it sees only the test profile; QA pauses before opening the site if the harness is in another Chrome; Edge and Chromium are used if Chrome is missing; WSL never launches a Linux browser.

| Command | Result |
|---|---|
| `npm run check` | Passed on Ubuntu (WSL). Formatting, types, 88 unit tests, document links |
| `npm run typecheck`, `npm test` | Passed on Windows, 88 unit tests |
| `npm run test:rpc` | Passed on Ubuntu (WSL). Real Pi 1.12.0 with a mock model and mock harness |

The new tests were confirmed to fail before the implementation. In addition, the real harness 0.19.2 daemon was run once on each system against two fake Chromes, an everyday one and a test one. Started as before, it connected to the everyday one; started by the extension, it connected to the test one, and again after that one restarted on another port. No real Chrome or Edge was launched, nothing was run on macOS, and the commands that stop the daemon in the runbook were not run.

## 9. 2026-12-29 Tab cleanup

Run on macOS with Node 25.2.1. Problem: each run left the harness's blank tab next to the test tab, and tabs of earlier runs were never closed, so they piled up. Changes: the harness's blank tab is used for the test; once the new tab is open, the previous run's tab is closed. Added the harness tool `browser_navigate`.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 79 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness. Does not cover using the blank tab or closing tabs |

The four new tests were confirmed to fail before the implementation. A review then found that a connection could stay open if finding Chrome took over 3 seconds and Chrome then did not answer; it was fixed, with a test that failed before the fix. Closing tabs was tested only with a fake socket.

## 10. 2026-12-29 Popups that block the page, and a held port 9222

Run on macOS with Node 25.2.1. Problem: in a real run, Chrome's change-password warning blocked all input to the page. It does not appear in screenshots, so the model wrongly recorded two site bugs. Changes: Chrome's own popups are turned off in the test profile before the automatic launch; the model rules say to pause in this situation instead of recording a bug. The site's own dialogs are now answered automatically over a separate connection to the controlled tab. If port 9222 is held by something that does not answer as Chrome, starting stops with what to do instead of launching a second Chrome.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 74 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness |

The new tests were confirmed to fail before the implementation. The dialog connection was tested only with a fake socket. Node 25.2.1's WebSocket was seen to send no Origin header, which Chrome would refuse. Two tests of the profile change in the next entry had stopped at the origin check and so did not test the once-per-session rule; they were corrected and pass. The setting names were found in the Chrome 159 binary, but whether the popups stay away in a real Chrome was not checked.

## 11. 2026-12-29 Wrong browser profile

Run on macOS with Node 25.2.1. Problem: with an everyday Chrome profile saved in the harness, opening the tab failed after 30 seconds each time, and the model told the user to open that profile. Changes: QA connects without the saved profile and is not asked for one; if the profile still causes a failure, the run pauses on the first one and says to clear the selection.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 65 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness. Also covered loading the daemon file through Pi and changing the address for the first operation only |

The tests for the main behavior were confirmed to fail before the implementation. A copy of the harness 0.19.2 client, with a fake connection and window opening stubbed out, was also run with a saved profile: with the normal address it tried to open that profile's window; with the changed address it created a window in the connected Chrome. Not tried with a real Chrome.

## 12. 2026-12-29 One-line start

Run on macOS with Node 25.2.1. Problem: a small model answered a test request by calling the harness's `browser_setup` directly, so no QA run started. Change: `/bqa-start <URL> [what to test]` sets up and starts without the model choosing a tool.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 58 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness. Does not cover the one-line form |

The two new tests were confirmed to fail before the implementation. Not tried on a real site or with a small model.

## 13. 2026-12-29 Lost tab and login ID

Run on macOS with Node 25.2.1. Problem: in a new Pi session the harness no longer owned the saved tab, so resuming failed three times in a row; and the model paused at the login form without typing the ID it was given. Changes: a lost tab is replaced by a new one in the same run; the rules say to type the test ID or email and pause for the password; when a paused run blocks a new request, its remaining goals are listed.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 56 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness |

The new tests were confirmed to fail before the implementation. Lost-tab errors were taken from the harness 0.19.2 source and from Chrome's protocol message; a real lost tab was not tried. Whether a model follows the ID rule was not checked.

## 14. 2026-12-29 Continuing a paused run by sentence

Run on macOS with Node 25.2.1. Problem: in real use on a game site, each reply that the login was done made the model call `browser_qa_start` again. That created three runs and three tabs, and the site asked for a login in each. Changes: added the model tool `browser_qa_resume`; `browser_qa_start` points to it when a paused run can continue; a pause by the model keeps the tab mark; the pause notice says how to continue.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 54 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness. Also covered pause → reply → same run, with no dialog |

The five new tests were confirmed to fail before the implementation. The fix has not been tried on the game site.

## 15. 2026-12-29 Mark on the controlled tab

Run on macOS with Node 25.2.1. Changes: the tab being controlled gets a QA icon and a `[QA]` title prefix; the mark is removed when the model ends the run, or by the page itself 5 minutes after the last operation.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 49 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness |

Of the 11 new tests, 9 were confirmed to fail before the implementation; the other two check that unrelated pages are left alone. The mark expressions ran only against a mock document, not in a real Chrome.

## 16. 2026-12-29 Output language

Run on macOS with Node 25.2.1. Changes: output is English by default, with Korean available through `BROWSER_QA_LANG=ko`; the model's rules, tool results, SKILL.md, and the examples are now in English.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 38 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness, English output |

The changed tests and the two new ones were confirmed to fail before the implementation. Whether a real model writes its records in the chosen language was not checked.

## 17. 2026-12-29 Starting from a plain-language request

Run on macOS with Node 25.2.1. Changes: added the model tool `browser_qa_start`; plain-language requests test only what was asked; the status and report location are shown when QA ends.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 36 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 with a mock model and mock harness. Also covered request → one confirmation → QA → recording |

The four new tests were confirmed to fail before the implementation. The mock model calls tools in a fixed order, so whether a real model picks `browser_qa_start` from a sentence was not checked.

## 18. 2026-12-29 Simpler settings

Run on macOS with Node 25.2.1. Changes: removed the `mode`, `genre`, and `profile` settings along with genre guessing and recording; unified the basic test items; made `regression` a true/false setting; reduced the examples to `generic` and `google-search`. Removed settings in older files are ignored with a notice.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 32 unit tests, document links |
| `npm run test:rpc` | Passed. Mock model and mock harness |

The changed tests were confirmed to fail before the implementation. Not run against a real site.

## 19. 2026-12-29 Automatic Chrome launch

Run on macOS with Node 25.2.1. Changes: added `extensions/chrome.ts`; `/bqa-start` launches Chrome; the first `open` connects the harness (`browser_setup` added to `required` and to the mock tool lists).

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 34 unit tests, document links |
| `npm run test:rpc` | Passed. Mock harness (17 tools). `BU_CDP_WS` is set so that no real Chrome is launched |

With Pi 1.12.0 on macOS and a temporary settings folder, the following worked: installing from GitHub, pinning a commit, the update command, and removal; and installing and removing a folder unpacked from the GitHub archive (commit dc18729). The update was run only when already up to date. The Windows commands were not run.

The ten new tests were confirmed to fail before the implementation because the module and export did not exist. Launching Chrome and connecting the harness were checked only with mocks.

## 20. 2026-12-29 Naming cleanup

Names were aligned to the single set of rules in [Architecture §1.1](../00_architecture/01_architecture.md#11-naming-rules). Commands use the short form `bqa` to save typing. Behavior did not change.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 24 unit tests, document links |
| `npm run test:rpc` | Passed. Confirmed that the model sees only `browser_qa_page` and `browser_qa_record` |

The Pi 1.12.0 and pi-browser-harness 0.19.2 sources have no commands or tools starting with `bqa`, `browser-qa`, or `browser_qa`, so the names do not collide.

## 21. 2026-12-29 Web mode and input operations

Run on macOS with Node 25.2.1. Changes: the `mode` setting (game by default, or web); web-specific profiles, cases, and report title; type, select, check, and drag in both modes; a credential and payment field check before type; six more harness tools (`required` and the mock tool lists updated together).

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 24 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 RPC with a mock model and mock harness (16 tools) |

- Five new tests and two changed tests (plan arguments) were confirmed to fail before the implementation.
- Harness tool names, arguments, and result fields were confirmed by reading the source of the pi-browser-harness 0.19.2 npm package: `records[].level` and `text` for the console, and `requests[].url`, `method`, `status`, `failed`, and `durationMs` for the network. They match what the QA recording work ("Stronger QA records") assumed. They were not called against a real Chrome.

## 22. 2026-12-29 Stronger QA records

Run on macOS with Node 25.2.1. Changes: evidence for pass, fail, bug, and repro must cite an observation ID or screenshot path from this run; cases have a criterion (`expected`) and an outcome (`actual`); case change events; duplicate bugs refused, with `repro` added; automatic diagnostics after actions with message and path signals; regression carry-over; the report's evaluation section became observation notes.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 19 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 RPC with a mock model and mock harness. Q1 recorded as pass with observation ID evidence |

Nine of the ten new tests were confirmed to fail before the implementation. The screenshot path test passed from the start because it pins existing behavior. Diagnostic fields were checked only with the mock harness.

## 23. 2026-12-29 Structure cleanup

Run on macOS with Node 25.2.1.

| Command | Result |
|---|---|
| `npm run check` | Passed. Formatting, types, 9 unit tests, document links |
| `npm run test:rpc` | Passed. Real Pi 1.12.0 RPC with a mock model and mock harness |

## 24. Records from the first 0.1.0 build

These were carried over from when the package was first made. Only the four entries above, from "Structure cleanup" to "Naming cleanup", were run again on 2026-12-29.

- Inspected the code, documents, and types of `@earendil-works/pi-coding-agent@1.12.0` and `pi-browser-harness@0.19.2`.
- Pi API: registerTool, registerCommand, getAllTools, getActiveTools, setActiveTools, ctx.executeTool (`result.content`, `result.details`), nested tool events, session_before_compact, session_compact, session_compact_failed, context, agent_before_settle, agent_settled, session_shutdown.
- Confirmed the schemas and results of 10 harness tools in the source. screenshot returns a path, so the file is read and attached for the model.
- The harness's legacy `@mariozechner` imports load through Pi 1.12's compatibility mapping.
- Loaded the harness and this extension together in the real Pi CLI and confirmed the registered commands.
- Unpacked and installed the archive, then confirmed skill discovery, the setup and report commands, and report creation.

References: [Pi](https://github.com/earendil-works/pi), [pi-browser-harness](https://github.com/amankumarsingh77/pi-browser-harness)
