# Operation runbook

English | [한국어](01_runbook.ko.md)

- Type · Project
- Status · Draft (not verified on real Ubuntu, macOS, or Windows environments) · Last updated 2026-12-29
- Audience · Anyone running web QA on Ubuntu 24.04, macOS, or Windows

## 1. Installation

You need Pi 1.12.0, Node 22 or later, Chrome, a graphical session, and a model configured in Pi ([§7](#7-models)). There are two ways to install; choose one.

| Operating system | Shell | Notes |
|---|---|---|
| Linux, macOS | bash, zsh | Use the bash blocks |
| Windows (native) | PowerShell | The install commands are the same. Where blocks differ, use the PowerShell one. For the Git Bash setup Pi uses, follow `docs/windows.md` in the Pi documentation |
| Windows (WSL) | bash inside WSL | Follow the Linux steps inside WSL. Chrome on Windows is used ([§2.4](#24-windows-wsl)) |

This package and the harness have not yet been confirmed to work on any operating system. The harness's own documentation also says it was measured only on Linux (X11).

| Method | When to use it | Updating |
|---|---|---|
| A. Install directly from GitHub | The usual choice. Requires Git | One command |
| B. Download and install an archive | You do not have Git, or were given a file | Download and unpack again |

**A. Install directly from GitHub**

```bash
pi list    # if the harness is already installed, check 1.1 first
pi install npm:pi-browser-harness@0.19.2
pi install git:github.com/redcore75/pi-browser-qa
pi list
```

| Task | Command |
|---|---|
| Update to the latest `main` | `pi update git:github.com/redcore75/pi-browser-qa` |
| Pin a version | `pi install git:github.com/redcore75/pi-browser-qa@<tag or commit>` |
| Remove | `pi remove git:github.com/redcore75/pi-browser-qa` |

The files are installed in `~/.pi/agent/git/github.com/redcore75/pi-browser-qa`. Pi manages this folder, so do not edit it.

**B. Download and install an archive**

Unpack the archive into `~/workspace/pi-browser-qa` and register that folder. To keep it elsewhere, change the path. Pi reads this folder directly, so do not delete or move it after installing.

Linux and macOS:

```bash
curl -fL -o ~/Downloads/pi-browser-qa.tar.gz https://github.com/redcore75/pi-browser-qa/archive/refs/heads/main.tar.gz
mkdir -p ~/workspace/pi-browser-qa
tar -xzf ~/Downloads/pi-browser-qa.tar.gz -C ~/workspace/pi-browser-qa --strip-components=1
pi install npm:pi-browser-harness@0.19.2
pi install "$HOME/workspace/pi-browser-qa"
pi list
```

Windows PowerShell (uses `tar.exe`, included in Windows 10 1803 and later):

```powershell
Invoke-WebRequest https://github.com/redcore75/pi-browser-qa/archive/refs/heads/main.tar.gz -OutFile "$HOME\Downloads\pi-browser-qa.tar.gz"
New-Item -ItemType Directory -Force "$HOME\workspace\pi-browser-qa" | Out-Null
tar -xzf "$HOME\Downloads\pi-browser-qa.tar.gz" -C "$HOME\workspace\pi-browser-qa" --strip-components=1
pi install npm:pi-browser-harness@0.19.2
pi install "$HOME\workspace\pi-browser-qa"
pi list
```

To remove it, run `pi remove "$HOME/workspace/pi-browser-qa"`.

**For both methods**

- Installing pi-browser-qa does not install the harness. You must install both.
- Registering both A and B loads the same extension twice. Remove one before switching to the other.
- The package is not published to npm, so do not use `pi install npm:pi-browser-qa`. You do not need `npm install` just to run it.
- Do not overwrite your existing global Pi settings wholesale. Removing the package does not delete run records in your working directories.

### 1.1 Checking the harness version

This extension uses 17 tools from pi-browser-harness 0.19.2 ([Architecture §2](../00_architecture/01_architecture.md#2-tools)). Other versions have not been checked.

1. Look at the source of the pi-browser-harness entry in `pi list`. It must include the version, as in `npm:pi-browser-harness@0.19.2`. Check the global settings in `~/.pi/agent/settings.json` and, if you installed with `--local`, `.pi/settings.json` in the working directory.
2. If the version is missing (`npm:pi-browser-harness`) or different, remove the source exactly as listed and install 0.19.2.

   ```bash
   pi remove npm:pi-browser-harness          # use the source exactly as pi list shows it
   pi install npm:pi-browser-harness@0.19.2
   pi list
   ```

3. An npm source with a version is pinned, and `pi update --extensions` does not change it. Without a version, an update can move it to a different one.
4. The final check is `/bqa-start` inside Pi. If a required tool is missing, the error `Missing harness tools: …` lists the names and the run does not start. If this happens with the right version, the harness was not loaded; run `/browser-setup` and `/reload`, then check again.

### 1.2 Installing from a local folder (development)

To use the extension while changing its code, clone the repository and register that folder. If you installed it with A or B, remove that first.

```bash
git clone https://github.com/redcore75/pi-browser-qa.git
pi install ./pi-browser-qa
```

To remove it, run `pi remove ./pi-browser-qa` from the same location.

## 2. Connecting Chrome

You usually do not need to launch Chrome or set up debugging yourself. If there is no Chrome to connect to, `/bqa-start` launches one with a dedicated test profile (`~/.chrome-pi-test`), and uses Edge or Chromium if Chrome is not installed. If port 9222 is in use, it picks a free port. On WSL it launches Chrome on Windows. Use the steps below if the automatic launch fails or if you want to sign in beforehand. On a server reached over SSH, Pi needs the `DISPLAY` of an X session on that server ([§2.1](#21-linux)).

On every operating system, use a test-only data directory separate from your existing profile, and open the debugging port only on `127.0.0.1`. Since version 136, Chrome ignores remote debugging options on the default profile, so `--user-data-dir` is required. The CDP port gives control of the browser and its signed-in sessions, so never expose it to an external network.

The connection check is the same on all three: `http://127.0.0.1:9222/json/version` returns JSON containing `webSocketDebuggerUrl`.

### 2.1 Linux

Launching from a desktop terminal is the most reliable.

```bash
google-chrome --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/.chrome-pi-test" --no-first-run > "$HOME/chrome-pi.log" 2>&1 &
curl -fsS http://127.0.0.1:9222/json/version
```

If you must launch over SSH, first load the environment of your own signed-in GNOME session. Do not access another user's session or the GDM login screen.

```bash
PID=$(pgrep -u "$(whoami)" -x gnome-shell | head -1)
if [ -n "$PID" ]; then
  while IFS= read -r line; do export "$line"; done < <(
    tr '\0' '\n' < "/proc/$PID/environ" |
    grep -E '^(DISPLAY|XAUTHORITY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|DBUS_SESSION_BUS_ADDRESS)='
  )
fi
echo "DISPLAY=$DISPLAY"
xrandr --query
```

If that fails, launch Chrome from the desktop or check `DISPLAY` and `XAUTHORITY`. Without an X server, no Chrome window appears.

### 2.2 macOS

These steps assume Chrome is in `/Applications`. `open -n` starts an instance separate from the Chrome you are already using.

```bash
open -na "Google Chrome" --args --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/.chrome-pi-test" --no-first-run
curl -fsS http://127.0.0.1:9222/json/version
```

If there is no response, check whether a Chrome is already running with the same data directory. Close only that window and launch again.

### 2.3 Windows

Launch from PowerShell. If Chrome was installed for your user only, the path is `$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe`.

```powershell
& "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" `
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 `
  --user-data-dir="$env:USERPROFILE\.chrome-pi-test" --no-first-run
Invoke-RestMethod http://127.0.0.1:9222/json/version
```

If Windows Firewall asks, do not allow external network access. The port is open only on `127.0.0.1`, so connections from the same PC work without it.

### 2.4 Windows (WSL)

Run Pi inside WSL. `/bqa-start` launches Chrome on Windows with a test profile (`.chrome-pi-test` in your Windows user folder) and connects to it. Nothing needs to be set up: no Chrome in WSL, no `.wslconfig` change, no port forwarding, and no firewall rule. Sign in to the test account once in that window; the test profile keeps the sign-in.

- Do not copy your everyday Chrome profile, and refuse if the model offers to. A copy holds your signed-in sessions, and anyone who reaches its debugging port can use them.
- Do not open the port to the network. If a `portproxy` entry or a firewall rule was added for port 9222, remove it.
- WSL must be able to run Windows programs (`[interop]` in `/etc/wsl.conf`, on by default).

## 3. Running against a target

Use a separate working directory for each target. Name the working directory `browser-qa-runs/<example name>` and set `--browser-namespace` to `browser-qa-<example name>`. Linux, macOS, and WSL:

```bash
mkdir -p ~/workspace/browser-qa-runs/google-search
cd ~/workspace/browser-qa-runs/google-search
cp ~/.pi/agent/git/github.com/redcore75/pi-browser-qa/examples/google-search.json browser-qa.json
# choose the target if several Chromes are running
export BU_CDP_WS="$(curl -fsS http://127.0.0.1:9222/json/version | python3 -c 'import sys,json; print(json.load(sys.stdin)["webSocketDebuggerUrl"])')"
pi --browser-namespace browser-qa-google-search
```

On macOS, `python3` requires the Xcode Command Line Tools. If only one Chrome is running, you can omit the `BU_CDP_WS` line.

Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force "$HOME\workspace\browser-qa-runs\google-search" | Out-Null
Set-Location "$HOME\workspace\browser-qa-runs\google-search"
Copy-Item "$HOME\.pi\agent\git\github.com\redcore75\pi-browser-qa\examples\google-search.json" browser-qa.json
# choose the target if several Chromes are running
$env:BU_CDP_WS = (Invoke-RestMethod http://127.0.0.1:9222/json/version).webSocketDebuggerUrl
pi --browser-namespace browser-qa-google-search
```

The example path is where method A installs it. If you used method B, copy from `~/workspace/pi-browser-qa/examples/`. The example above is a Google search. For other targets, copy and edit `examples/generic.json`, and rename the working directory and namespace the same way. Then run these in order inside Pi.

```text
/bqa-setup browser-qa.json
/bqa-plan
/bqa-start
```

You can also ask in plain language, without a settings file. In that case only what you ask for is tested; if you do not say what to check, the basic items are tested. Check the address and goals in the dialog, then approve.

```text
Go to https://www.google.com/, search for "Seoul weather", and test that results appear
```

- If the model operates the browser directly instead of starting QA, press Escape and start with one line: `/bqa-start https://www.google.com/ search for "Seoul weather"`. It does not depend on the model. Actions outside QA have no records or limits.
- Do not put passwords in the request; goals are saved in the run records.
- The site's own dialogs (alert, confirm, prompt) are closed for you. You are asked only about popups of Chrome itself.
- If clicks do nothing, look for a Chrome popup such as "Change your password" and close it. The automatic launch turns these off, but only when it starts Chrome itself: close every test Chrome window once, then run `/bqa-start` or `/bqa-resume`. Because the test profile no longer warns about leaked passwords, use only test accounts in it.
- You do not need to free port 9222 or turn off remote debugging in your everyday Chrome. If QA pauses because the harness is connected to another Chrome, stop the daemon as in [§6](#6-recovery).
- Starting a new run closes the previous run's tab. Navigate the tab to another site if you want to keep it. Tabs you opened yourself are not closed.
- QA ignores the browser profile saved in the harness and always uses the connected test Chrome. If QA still pauses with a notice about the profile, the harness was probably connected with it earlier in the same Pi session. A page titled "pi browser harness — opening this profile…" may be left in your everyday Chrome; close it, run `/browser-profile`, choose Clear selection, then `/bqa-resume`.
- When QA ends or pauses, the status and report location are shown. If a paused run can continue, the notice also says how: `/bqa-resume`, or a reply that you are done.

- If the harness is not connected yet, QA connects it in its first step. This may open a GitHub tab to test the connection.
- Check the connection with `/browser-status`. If it does not connect automatically, run `/browser-setup` yourself. To keep Chrome in front while it is being operated, use `/browser-background off` (the setting is remembered).
- While the daemon started by QA is running, the harness finds only the test Chrome, even outside QA. To use the harness with your everyday Chrome, stop the daemon as in [§6](#6-recovery). Do not quit Chrome entirely.
- QA opens its own tab and does not operate other tabs.
- The tab being controlled shows an orange QA icon and `[QA]` before its title. After a page change the mark returns at the next operation. When QA ends it is removed right away or, if QA was paused, you stopped it yourself, or it hit a limit or error, 5 minutes after the last operation. Reloading the tab also removes it.
- If a login screen or authentication on another origin appears, QA types the test ID or email if you gave one, then pauses. Enter the password yourself in the tab marked `[QA]` and sign in, then reply that you are done or run `/bqa-resume`. QA continues in the same tab. It never types passwords, even if you give them in the request.

## 4. Settings file

| Setting | Value |
|---|---|
| `url` | Required. The address of an approved site. Query and hash are not allowed |
| `name` | Name used in the report. Defaults to the host name |
| `objectives` | List of goals to check, up to 12. Put target-specific tests here. Each is a string or `{ "title": "...", "expected": "pass criterion" }`; a string uses the default criterion |
| `regression` | If true, brings in failed and blocked cases and bugs from the previous run (same origin) as `Regression:` items. Default false |
| Run limits | [Architecture §3](../00_architecture/01_architecture.md#3-run-limits) |

Only `url` is required, so you can pass just a URL, as in `/bqa-setup https://your-site.example/`. If a screen needs a query or hash, reach it through the UI from the base URL. After changing the settings, run `/bqa-setup` again; earlier records are kept. `mode`, `genre`, and `profile` in older settings files are ignored with a notice.

Test several accounts one after another. Use a separate working directory, Chrome data directory, port, namespace, and Pi session for each account. Tabs in the same Chrome profile usually share sign-ins, but some sites keep them per tab.

### 4.1 Output language

Dialogs, notices, and reports are in English. To get them in Korean, set the environment variable when starting Pi.

```bash
BROWSER_QA_LANG=ko pi --browser-namespace browser-qa-google-search
```

In Windows PowerShell, run `$env:BROWSER_QA_LANG = "ko"` first, then start Pi.

## 5. Commands

| Command | Action |
|---|---|
| `/bqa-setup [JSON path or URL]` | Create a new run |
| `/bqa-plan` | List the test items |
| `/bqa-start` | Confirm, then run what `/bqa-setup` prepared. Launches Chrome if none is available |
| `/bqa-start <URL> [what to test]` | Set up and start in one line. Each line of the request is one goal (up to 12, 200 characters each); with only a URL, the basic items are tested |
| `/bqa-status` | Show the checkpoint |
| `/bqa-pause` | Pause |
| `/bqa-resume` | Continue with the existing budget and state |
| `/bqa-stop` | End the run and save the report |
| `/bqa-report` | Create a report of the current state |

Commands may not get through while the agent is working, so press Escape first. Then check `/bqa-status` and resume if needed. If a run has used up its time, start a new one with `/bqa-setup`.

## 6. Recovery

**Resuming** — In the same working directory, open the existing Pi session with `/resume` or `pi -c`, then run `/bqa-resume`. If Chrome was closed, the tab is gone, or this is a new Pi session, QA continues in a new tab with the earlier results, and you may have to log in again.

**Leftover lock** — If a lock remains after an abnormal exit, delete it only after confirming that its PID no longer exists and no other QA is running.

Linux, macOS, and WSL:

```bash
cat .browser-qa/active.lock
ps -p "$(cat .browser-qa/active.lock)" -o pid,args    # only a header line means there is no such process
rm .browser-qa/active.lock    # only after the check above
```

Windows PowerShell:

```powershell
Get-Content .browser-qa\active.lock
Get-Process -Id (Get-Content .browser-qa\active.lock)    # an error means there is no such process
Remove-Item .browser-qa\active.lock    # only after the check above
```

On Windows, the owner-only file permissions on run records do not apply. Keep working directories under a user profile that other users cannot read.

**Harness daemon** — All Pi sessions of the same user share one daemon, which exits 30 minutes after the last session leaves. If it is connected to the wrong Chrome, stop only the daemon. Other Pi sessions using the browser are disconnected too.

Linux, macOS, and WSL:

```bash
pkill -f 'pi-browser-harness/src/daemon/main.ts'
```

Windows PowerShell:

```powershell
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object CommandLine -Like '*pi-browser-harness*daemon*main.ts*' |
  ForEach-Object { Stop-Process -Id $_.ProcessId }
```

## 7. Models

Whichever model you select in Pi is used, local or cloud. It must support tool calling, and image input as well if it is to judge the screen from screenshots. With a cloud model, screen contents and screenshots are sent to that provider.

### 7.1 Models with a small context (example: Gemma4 32K)

In `models.json`, keep contextWindow=32768, maxTokens=4096, and reasoning=false. In `settings.json`, keep defaultThinkingLevel=off and the values below.

```json
{ "compaction": { "enabled": true, "reserveTokens": 12288, "keepRecentTokens": 6144 } }
```

It is safer not to combine this with auto-continue or other memory extensions.
