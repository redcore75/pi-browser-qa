# 운영 런북

[English](01_runbook.md) | 한국어

- 구분 · 프로젝트
- 상태 · 초안 (실제 Ubuntu · macOS · Windows 환경 미검증) · 최종 갱신 2026-12-29
- 대상 · Ubuntu 24.04 · macOS · Windows 에서 웹 QA 를 실행하는 사람

## 1. 설치

필요한 것: Pi 1.12.0, Node 22 이상, Chrome, 그래픽 세션, Pi 에 설정한 모델([§7](#7-모델)). 설치 방법은 둘이고 하나만 고른다.

| 운영체제 | 셸 | 비고 |
|---|---|---|
| Linux · macOS | bash · zsh | bash 블록을 쓴다 |
| Windows (네이티브) | PowerShell | 설치 명령은 같다. 블록이 나뉜 곳은 PowerShell 쪽을 쓴다. Pi 가 쓰는 Git Bash 설정은 Pi 문서 `docs/windows.md` 를 따른다 |
| Windows (WSL) | WSL 안의 bash | Linux 절차를 WSL 안에서 따른다. Chrome 은 Windows 의 것을 쓴다([§2.4](#24-windows-wsl)) |

이 패키지와 하네스의 실제 동작은 어느 운영체제에서도 아직 확인하지 않았다. 하네스 문서도 Linux(X11) 에서만 측정했다고 적고 있다.

| 방법 | 알맞은 때 | 갱신 |
|---|---|---|
| A. GitHub 에서 바로 설치 | 보통의 경우. Git 이 있어야 한다 | 명령 한 줄 |
| B. 압축 파일을 받아 설치 | Git 이 없거나 파일로 전달받았을 때 | 새로 받아 다시 푼다 |

**A. GitHub 에서 바로 설치**

```bash
pi list    # 하네스가 이미 있으면 1.1 부터 확인
pi install npm:pi-browser-harness@0.19.2
pi install git:github.com/redcore75/pi-browser-qa
pi list
```

| 할 일 | 명령 |
|---|---|
| 최신 `main` 으로 갱신 | `pi update git:github.com/redcore75/pi-browser-qa` |
| 특정 버전으로 고정 | `pi install git:github.com/redcore75/pi-browser-qa@<태그 또는 커밋>` |
| 해제 | `pi remove git:github.com/redcore75/pi-browser-qa` |

설치된 파일은 `~/.pi/agent/git/github.com/redcore75/pi-browser-qa` 에 있다. 이 폴더는 Pi 가 관리하므로 직접 고치지 않는다.

**B. 압축 파일을 받아 설치**

압축을 `~/workspace/pi-browser-qa` 에 풀고 그 폴더를 등록한다. 다른 곳에 두려면 경로를 바꿔 쓴다. Pi 는 이 폴더를 그대로 읽으므로 설치한 뒤에도 지우거나 옮기지 않는다.

Linux · macOS:

```bash
curl -fL -o ~/Downloads/pi-browser-qa.tar.gz https://github.com/redcore75/pi-browser-qa/archive/refs/heads/main.tar.gz
mkdir -p ~/workspace/pi-browser-qa
tar -xzf ~/Downloads/pi-browser-qa.tar.gz -C ~/workspace/pi-browser-qa --strip-components=1
pi install npm:pi-browser-harness@0.19.2
pi install "$HOME/workspace/pi-browser-qa"
pi list
```

Windows PowerShell (Windows 10 1803 이상에 들어 있는 `tar.exe` 를 쓴다):

```powershell
Invoke-WebRequest https://github.com/redcore75/pi-browser-qa/archive/refs/heads/main.tar.gz -OutFile "$HOME\Downloads\pi-browser-qa.tar.gz"
New-Item -ItemType Directory -Force "$HOME\workspace\pi-browser-qa" | Out-Null
tar -xzf "$HOME\Downloads\pi-browser-qa.tar.gz" -C "$HOME\workspace\pi-browser-qa" --strip-components=1
pi install npm:pi-browser-harness@0.19.2
pi install "$HOME\workspace\pi-browser-qa"
pi list
```

해제는 `pi remove "$HOME/workspace/pi-browser-qa"` 다.

**공통**

- pi-browser-qa 를 설치해도 하네스는 함께 설치되지 않는다. 둘 다 설치해야 한다.
- A 와 B 를 함께 등록하면 같은 확장이 두 번 로드된다. 방법을 바꿀 때는 먼저 해제한다.
- npm 에 공개하지 않았으므로 `pi install npm:pi-browser-qa` 는 쓰지 않는다. 실행만 할 때는 `npm install` 도 필요 없다.
- 기존 Pi 전역 설정은 통째로 덮어쓰지 않는다. 해제해도 작업 디렉터리의 실행 기록은 지워지지 않는다.

### 1.1 하네스 버전 확인

이 확장은 pi-browser-harness 0.19.2 의 도구 17개를 쓴다([표준 아키텍처 §2](../00_architecture/01_architecture.ko.md#2-도구)). 다른 버전에서는 확인하지 않았다.

1. `pi list` 에서 pi-browser-harness 항목의 소스를 본다. `npm:pi-browser-harness@0.19.2` 처럼 버전이 붙어 있어야 한다. 전역 설정 `~/.pi/agent/settings.json` 과, `--local` 로 설치했다면 작업 디렉터리의 `.pi/settings.json` 도 확인한다.
2. 버전이 없거나(`npm:pi-browser-harness`) 다르면, 목록에 나온 소스 그대로 지우고 0.19.2 로 다시 설치한다.

   ```bash
   pi remove npm:pi-browser-harness          # pi list 에 나온 소스를 그대로 쓴다
   pi install npm:pi-browser-harness@0.19.2
   pi list
   ```

3. 버전을 붙인 npm 소스는 고정되어 `pi update --extensions` 로도 바뀌지 않는다. 버전 없이 설치하면 업데이트 때 다른 버전으로 바뀔 수 있다.
4. 마지막 확인은 Pi 안의 `/bqa-start` 다. 필요한 도구가 없으면 `Missing harness tools: …`(한국어면 `하네스 도구 누락: …`) 오류에 빠진 도구 이름이 나오고 실행은 시작되지 않는다. 버전이 맞는데도 나오면 하네스가 로드되지 않은 것이므로 `/browser-setup` · `/reload` 뒤 다시 확인한다.

### 1.2 로컬 폴더로 설치 (개발용)

코드를 고치면서 쓸 때는 저장소를 받아 그 폴더를 등록한다. A · B 로 설치한 것이 있으면 먼저 해제한다.

```bash
git clone https://github.com/redcore75/pi-browser-qa.git
pi install ./pi-browser-qa
```

해제는 같은 위치에서 `pi remove ./pi-browser-qa` 다.

## 2. Chrome 연결

보통은 Chrome 을 직접 띄우거나 디버깅을 설정할 필요가 없다. `/bqa-start` 가 연결할 Chrome 이 없으면 테스트 전용 프로필(`~/.chrome-pi-test`)로 띄우고, Chrome 이 없으면 Edge 나 Chromium 을 쓴다. 9222 포트를 이미 쓰고 있으면 빈 포트를 고른다. WSL 에서는 Windows 의 Chrome 을 띄운다. 자동 실행이 실패하거나 로그인을 미리 해 둘 때 아래 절차로 직접 띄운다. SSH 로 접속한 서버에서는 그 서버 X 세션의 `DISPLAY` 가 Pi 에 있어야 한다([§2.1](#21-linux)).

어느 운영체제든 기존 프로필과 분리한 테스트 전용 데이터 디렉터리로, 디버깅 포트를 `127.0.0.1` 에만 열어 띄운다. Chrome 136 이후는 기본 프로필에서 원격 디버깅 옵션을 무시하므로 `--user-data-dir` 를 따로 줘야 한다. CDP 포트로 브라우저와 로그인 세션을 제어할 수 있으므로 외부 네트워크에 공개하지 않는다.

연결 확인 기준은 셋 다 같다: `http://127.0.0.1:9222/json/version` 이 `webSocketDebuggerUrl` 을 담은 JSON 을 돌려준다.

### 2.1 Linux

데스크톱 터미널에서 띄우는 것이 가장 확실하다.

```bash
google-chrome --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/.chrome-pi-test" --no-first-run > "$HOME/chrome-pi.log" 2>&1 &
curl -fsS http://127.0.0.1:9222/json/version
```

SSH 에서 띄워야 하면 로그인된 자신의 GNOME 세션 환경을 먼저 가져온다. 다른 사용자 세션이나 GDM 로그인 화면에는 접근하지 않는다.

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

실패하면 데스크톱에서 직접 실행하거나 `DISPLAY` · `XAUTHORITY` 를 확인한다. X 서버가 없으면 Chrome 화면이 뜨지 않는다.

### 2.2 macOS

`/Applications` 에 Chrome 이 있다고 본다. `open -n` 은 이미 쓰고 있는 Chrome 과 별도인 인스턴스를 띄운다.

```bash
open -na "Google Chrome" --args --remote-debugging-address=127.0.0.1 \
  --remote-debugging-port=9222 \
  --user-data-dir="$HOME/.chrome-pi-test" --no-first-run
curl -fsS http://127.0.0.1:9222/json/version
```

응답이 없으면 같은 데이터 디렉터리로 떠 있는 Chrome 이 있는지 확인하고, 그 창만 닫은 뒤 다시 띄운다.

### 2.3 Windows

PowerShell 에서 띄운다. 사용자 단위로 설치했다면 경로가 `$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe` 다.

```powershell
& "$env:ProgramFiles\Google\Chrome\Application\chrome.exe" `
  --remote-debugging-address=127.0.0.1 --remote-debugging-port=9222 `
  --user-data-dir="$env:USERPROFILE\.chrome-pi-test" --no-first-run
Invoke-RestMethod http://127.0.0.1:9222/json/version
```

Windows 방화벽이 허용을 물으면 외부 네트워크 허용은 하지 않는다. 포트는 `127.0.0.1` 에만 열려 있어 허용 없이도 같은 PC 에서 연결된다.

### 2.4 Windows (WSL)

Pi 를 WSL 안에서 돌린다. `/bqa-start` 가 Windows 의 Chrome 을 테스트용 프로필(Windows 사용자 폴더의 `.chrome-pi-test`)로 띄우고 연결한다. WSL 에 Chrome 을 설치하거나 `.wslconfig` · 포트 전달 · 방화벽을 설정할 필요가 없다. 그 창에서 테스트 계정으로 한 번 로그인하면 테스트용 프로필에 남는다.

- 평소 쓰는 Chrome 프로필을 복사하지 않는다. 모델이 제안해도 거절한다. 복사본에는 로그인 세션이 들어 있어, 디버깅 포트에 닿는 사람은 누구나 쓸 수 있다.
- 포트를 네트워크에 열지 않는다. 9222 포트의 `portproxy` 항목이나 방화벽 규칙을 추가했다면 지운다.
- WSL 에서 Windows 프로그램을 실행할 수 있어야 한다(`/etc/wsl.conf` 의 `[interop]`, 기본으로 켜져 있다).

## 3. 대상별 실행

대상마다 작업 디렉터리를 따로 둔다. 작업 디렉터리 이름과 `--browser-namespace` 는 `browser-qa-runs/<예제 이름>` · `browser-qa-<예제 이름>` 으로 맞춘다. Linux · macOS · WSL:

```bash
mkdir -p ~/workspace/browser-qa-runs/google-search
cd ~/workspace/browser-qa-runs/google-search
cp ~/.pi/agent/git/github.com/redcore75/pi-browser-qa/examples/google-search.json browser-qa.json
# Chrome 이 여러 개면 연결 대상을 지정한다
export BU_CDP_WS="$(curl -fsS http://127.0.0.1:9222/json/version | python3 -c 'import sys,json; print(json.load(sys.stdin)["webSocketDebuggerUrl"])')"
pi --browser-namespace browser-qa-google-search
```

macOS 의 `python3` 는 Xcode Command Line Tools 가 있어야 동작한다. Chrome 을 하나만 띄웠다면 `BU_CDP_WS` 줄은 생략해도 된다.

Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force "$HOME\workspace\browser-qa-runs\google-search" | Out-Null
Set-Location "$HOME\workspace\browser-qa-runs\google-search"
Copy-Item "$HOME\.pi\agent\git\github.com\redcore75\pi-browser-qa\examples\google-search.json" browser-qa.json
# Chrome 이 여러 개면 연결 대상을 지정한다
$env:BU_CDP_WS = (Invoke-RestMethod http://127.0.0.1:9222/json/version).webSocketDebuggerUrl
pi --browser-namespace browser-qa-google-search
```

예제 경로는 A 로 설치했을 때의 위치다. B 로 설치했으면 `~/workspace/pi-browser-qa/examples/` 에서 복사한다. 위는 구글 검색 예제다. 다른 대상은 `examples/generic.json` 을 복사해 고치고, 작업 디렉터리 이름과 namespace 도 같은 규칙으로 바꾼다. Pi 안에서 순서대로 실행한다.

```text
/bqa-setup browser-qa.json
/bqa-plan
/bqa-start
```

설정 파일 없이 문장으로 부탁해도 된다. 이때는 부탁한 내용만 테스트하고, 내용이 없으면 기본 항목을 테스트한다. 확인 창에서 주소와 목표가 맞는지 보고 승인한다.

```text
https://www.google.com/ 에서 '서울 날씨'를 검색해서 결과가 나오는지 테스트해줘
```

- 문장 요청이 QA 로 시작되지 않고 모델이 브라우저를 직접 조작하면 Escape 로 멈추고 한 줄로 시작한다: `/bqa-start https://www.google.com/ '서울 날씨' 검색`. 모델과 관계없이 시작된다. QA 밖의 조작에는 기록과 제한이 없다.
- 요청에 비밀번호를 적지 않는다. 목표는 실행 기록에 저장된다.
- 사이트가 띄운 창(alert · confirm · prompt)은 자동으로 닫는다. Chrome 자체 창만 사람에게 요청한다.
- 클릭이 전혀 먹지 않으면 "비밀번호를 변경하세요" 같은 Chrome 창이 떠 있는지 보고 닫는다. 자동 실행은 이런 창을 끄지만 Chrome 을 직접 띄울 때만 적용된다. 테스트용 Chrome 창을 한 번 모두 닫고 `/bqa-start` 나 `/bqa-resume` 을 실행한다. 테스트용 프로필은 유출된 비밀번호를 경고하지 않으므로 테스트 계정만 쓴다.
- 9222 포트를 비우거나 평소 쓰는 Chrome 의 원격 디버깅을 끌 필요가 없다. 하네스가 다른 Chrome 에 연결돼 있다며 일시 중지되면 [§6](#6-복구)대로 데몬을 끝낸다.
- 새 실행을 시작하면 이전 실행의 탭을 닫는다. 남기고 싶으면 그 탭을 다른 사이트로 옮긴다. 직접 연 탭은 닫지 않는다.
- QA 는 하네스에 저장된 브라우저 프로필을 무시하고 항상 연결된 테스트용 Chrome 을 쓴다. 그래도 프로필 안내와 함께 일시 중지되면 같은 Pi 세션에서 하네스가 먼저 그 프로필로 연결됐을 가능성이 크다. 평소 쓰는 Chrome 에 "pi browser harness — opening this profile…" 페이지가 남을 수 있다. 그 페이지를 닫고 `/browser-profile` 에서 Clear selection 을 고른 뒤 `/bqa-resume` 한다.
- QA 가 끝나거나 멈추면 상태와 보고서 위치가 표시된다. 이어 갈 수 있으면 방법도 함께 나온다: `/bqa-resume` 을 입력하거나 다 했다고 답한다.

- 하네스가 아직 연결되지 않았으면 QA 첫 단계에서 자동으로 연결한다. 이때 연결 확인용 GitHub 탭이 열릴 수 있다.
- 연결 상태는 `/browser-status` 로 보고, 자동 연결이 안 되면 `/browser-setup` 을 직접 실행한다. 조작하는 동안 Chrome 을 앞에 보이게 하려면 `/browser-background off` 를 쓴다(한 번 설정하면 유지된다).
- QA 가 띄운 데몬이 떠 있는 동안에는 QA 밖에서도 하네스가 테스트용 Chrome 만 찾는다. 하네스를 평소 쓰는 Chrome 에 쓰려면 [§6](#6-복구)대로 데몬을 끝낸다. Chrome 전체를 종료하지 않는다.
- QA 는 전용 탭을 따로 열고 다른 탭은 조작하지 않는다.
- 제어 중인 탭에는 주황색 QA 아이콘과 제목 앞 `[QA]` 가 보인다. 페이지가 바뀌면 다음 조작 때 다시 붙는다. QA 가 끝나면 바로 사라지고, 일시 중지됐거나 직접 멈췄거나 제한 · 오류로 멈췄으면 마지막 조작 5분 뒤 사라진다. 탭을 새로고침해도 사라진다.
- 로그인 화면이나 다른 출처의 인증이 나오면 QA 는 알려 준 테스트 아이디 · 이메일까지 입력하고 일시 중지된다. `[QA]` 표시가 있는 탭에서 비밀번호를 직접 입력해 로그인한 뒤 다 했다고 답하거나 `/bqa-resume` 한다. 같은 탭에서 이어진다. 요청에 비밀번호를 적어 줘도 QA 는 입력하지 않는다.

## 4. 설정 파일

| 항목 | 값 |
|---|---|
| `url` | 필수. 승인된 사이트 주소. query · hash 는 쓸 수 없다 |
| `name` | 보고서에 쓸 이름. 없으면 호스트 이름 |
| `objectives` | 확인할 목표 목록. 대상에 맞는 테스트는 여기에 적는다(최대 12개). 문자열이나 `{ "title": "...", "expected": "통과 기준" }`. 문자열이면 기본 기준을 쓴다 |
| `regression` | true 면 직전 실행(같은 origin)의 fail · blocked 케이스와 버그를 `Regression:`(한국어면 `회귀:`) 항목으로 가져온다. 기본 false |
| 실행 제한 | [표준 아키텍처 §3](../00_architecture/01_architecture.ko.md#3-실행-제한) |

필수 항목은 `url` 하나라서 `/bqa-setup https://your-site.example/` 처럼 URL 만 줘도 된다. query · hash 가 필요한 화면은 기본 URL 에서 UI 로 들어간다. 설정을 바꾸면 `/bqa-setup` 을 다시 한다. 이전 기록은 남는다. 예전 설정의 `mode` · `genre` · `profile` 은 무시하고 안내만 표시한다.

여러 계정은 순차로 실행한다. 작업 디렉터리 · Chrome 데이터 디렉터리 · 포트 · namespace · Pi 세션을 계정마다 나눈다. 같은 Chrome 프로필의 탭은 보통 로그인을 공유하지만, 탭마다 따로 보관하는 사이트도 있다.

### 4.1 출력 언어

확인 창 · 알림 · 보고서는 영어로 나온다. 한국어로 보려면 Pi 를 시작할 때 환경 변수를 준다.

```bash
BROWSER_QA_LANG=ko pi --browser-namespace browser-qa-google-search
```

Windows PowerShell 에서는 `$env:BROWSER_QA_LANG = "ko"` 를 먼저 실행하고 Pi 를 시작한다.

## 5. 명령

| 명령 | 동작 |
|---|---|
| `/bqa-setup [JSON 경로 또는 URL]` | 새 실행 생성 |
| `/bqa-plan` | 테스트 항목 조회 |
| `/bqa-start` | `/bqa-setup` 으로 준비한 것을 확인 후 실행. Chrome 이 없으면 띄운다 |
| `/bqa-start <URL> [테스트할 내용]` | 한 줄로 준비하고 시작. 내용은 줄마다 목표 하나(최대 12개, 각 200자). 주소만 쓰면 기본 항목을 테스트 |
| `/bqa-status` | 체크포인트 조회 |
| `/bqa-pause` | 일시 중지 |
| `/bqa-resume` | 기존 예산 · 상태로 계속 |
| `/bqa-stop` | 종료하고 보고서 저장 |
| `/bqa-report` | 현재 보고서 생성 |

처리 중에는 명령이 바로 전달되지 않을 수 있으므로 Escape 로 먼저 멈춘다. 멈춘 뒤 `/bqa-status` 를 확인하고 필요하면 재개한다. 시간이 끝난 실행은 새 `/bqa-setup` 으로 시작한다.

## 6. 복구

**재개** — 같은 작업 디렉터리에서 기존 Pi 세션을 `/resume` 또는 `pi -c` 로 연 뒤 `/bqa-resume` 한다. Chrome 이 종료됐거나 탭이 사라졌거나 새 Pi 세션이면 이전 결과를 갖고 새 탭에서 이어지며, 다시 로그인해야 할 수 있다.

**남은 잠금** — 비정상 종료로 잠금이 남으면 PID 가 없고 다른 QA 가 실행 중이 아닌 것을 확인한 뒤에만 지운다.

Linux · macOS · WSL:

```bash
cat .browser-qa/active.lock
ps -p "$(cat .browser-qa/active.lock)" -o pid,args    # 머리글만 나오고 프로세스 줄이 없으면 프로세스 없음
rm .browser-qa/active.lock    # 위에서 확인한 경우에만
```

Windows PowerShell:

```powershell
Get-Content .browser-qa\active.lock
Get-Process -Id (Get-Content .browser-qa\active.lock)    # 오류가 나면 프로세스 없음
Remove-Item .browser-qa\active.lock    # 위에서 확인한 경우에만
```

Windows 에서는 실행 기록의 파일 권한(소유자만 읽기)이 적용되지 않는다. 작업 디렉터리를 다른 사용자가 읽을 수 없는 사용자 프로필 아래에 둔다.

**하네스 데몬** — 같은 사용자의 Pi 세션은 데몬 하나를 함께 쓰며, 마지막 세션이 나가고 30분 뒤 스스로 끝난다. 다른 Chrome 에 연결돼 있으면 데몬만 끝낸다. 브라우저를 쓰는 다른 Pi 세션의 연결도 끊긴다.

Linux · macOS · WSL:

```bash
pkill -f 'pi-browser-harness/src/daemon/main.ts'
```

Windows PowerShell:

```powershell
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object CommandLine -Like '*pi-browser-harness*daemon*main.ts*' |
  ForEach-Object { Stop-Process -Id $_.ProcessId }
```

## 7. 모델

로컬 · 클라우드를 가리지 않고 Pi 에서 고른 모델을 그대로 쓴다. 도구 호출을 지원해야 하고, 스크린샷으로 화면을 판단하려면 이미지 입력도 지원해야 한다. 클라우드 모델을 쓰면 화면 내용과 스크린샷이 그 제공자에게 전송된다.

### 7.1 컨텍스트가 작은 모델 (예: Gemma4 32K)

`models.json` 은 contextWindow=32768 · maxTokens=4096 · reasoning=false, `settings.json` 은 defaultThinkingLevel=off 와 아래 값을 유지한다.

```json
{ "compaction": { "enabled": true, "reserveTokens": 12288, "keepRecentTokens": 6144 } }
```

auto-continue 나 다른 기억 확장은 함께 쓰지 않는 편이 안전하다.
