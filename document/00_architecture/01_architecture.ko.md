# 표준 아키텍처

[English](01_architecture.md) | 한국어

- 구분 · 프로젝트
- 상태 · 초안 · 최종 갱신 2026-12-30
- 대상 · 확장 코드를 읽거나 고치는 개발자와 에이전트

## 1. 구성

| 파일 | 책임 |
|---|---|
| `extensions/core.ts` | 실행 상태, 예산, 증거 ID, origin 비교, `clean()`. Pi 에 의존하지 않는다 |
| `extensions/config.ts` | 설정 검증. Pi 에 의존하지 않는다 |
| `extensions/plan.ts` | 테스트 계획, 회귀 항목, 새 실행 만들기. Pi 에 의존하지 않는다 |
| `extensions/store.ts` | `.browser-qa` 에 실행을 저장하고 읽는다. Pi 에 의존하지 않는다 |
| `extensions/report.ts` | Markdown 보고서의 내용. Pi 에 의존하지 않는다 |
| `extensions/index.ts` | 아래 조각을 조립한다. 테스트는 여기에 실제 Chrome 대신 쓸 것을 넣는다 |
| `extensions/session.ts` | 이 Pi 세션의 QA 실행 하나: 상태 · 잠금 · 시작 · 종료. 명령 · 이벤트 · 도구가 함께 쓴다 |
| `extensions/commands.ts` | `/bqa-*` 명령과 승인 확인 창 |
| `extensions/events.ts` | Pi 이벤트: QA 중 다른 도구 차단, 이어 가기, 일시 중지, 압축 뒤 복구 |
| `extensions/start-tools.ts` | `browser_qa_start` · `browser_qa_resume` |
| `extensions/page.ts` | `browser_qa_page`: 관찰 · 조작 · 스크린샷 |
| `extensions/tab-control.ts` | 전용 탭 열기, 조작 전 탭 · origin 확인, 사이트 창 응답 |
| `extensions/diagnostics.ts` | 콘솔 · 네트워크 표본 수집 |
| `extensions/record.ts` | `browser_qa_record` |
| `extensions/shared.ts` | 쓰는 하네스 도구(`required`)와 모델에 주는 규칙 |
| `extensions/chrome.ts` | 테스트 전용 Chrome(없으면 Edge · Chromium) 찾기 · 자동 실행. Pi 에 의존하지 않는다 |
| `extensions/cdp.ts` | Chrome 에 직접 연결하는 통로 하나. `dialogs.ts` 와 `tabs.ts` 가 쓴다. Pi 에 의존하지 않는다 |
| `extensions/dialogs.ts` | 제어 중인 탭에서 사이트의 alert · confirm · prompt · 페이지 나가기 창에 답한다. Pi 에 의존하지 않는다 |
| `extensions/doctor.ts` | `/bqa-doctor` 의 단계별 환경 확인. Pi 에 의존하지 않는다 |
| `extensions/tabs.ts` | 이전 실행이 쓰던 탭을 닫고, 탭이 테스트용 Chrome 에 있는지 확인한다. Pi 에 의존하지 않는다 |
| `extensions/wsl.ts` | WSL 에서 Windows 의 Chrome 을 띄우고 연결을 중계한다. 띄우는 코드는 `chrome.ts` 와 함께 쓴다. Pi 에 의존하지 않는다 |
| `extensions/harness.ts` | 하네스 데몬이 테스트용 Chrome 만 보도록 띄우고, 저장된 브라우저 프로필 없이 연결. Pi 에 의존하지 않는다 |
| `extensions/tab-mark.ts` | 제어 중인 탭의 아이콘 · 제목 표시. Pi 에 의존하지 않는다 |
| `extensions/lang.ts` | 출력 언어 선택 |
| `skills/browser-qa/SKILL.md` | 모델이 따르는 QA 진행 규칙 |

실행 의존성은 Pi 가 제공하는 typebox 와 호스트 API 뿐이다. 플레이는 모델이 다음 UI 행동을 고르고 결과를 확인하는 방식이다.

### 1.1 이름 규칙

모든 식별자는 이름공간 `browser-qa` 로 시작하고, 구분자는 그 종류의 관례를 따른다. 이름공간 뒤에는 역할을 붙인다. 사람이 직접 치는 명령만 약자 `bqa` 를 쓴다.

| 종류 | 형식 | 이름 |
|---|---|---|
| 패키지 | `pi-` + 이름공간 (Pi 패키지 관례) | `pi-browser-qa` |
| Skill | kebab-case | `browser-qa` (`skills/browser-qa/SKILL.md`) |
| 명령 | `/bqa-<동사>` (`bqa` = browser-qa) | setup · start · resume · status · plan · pause · stop · report · doctor |
| 모델용 도구 | `browser_qa_<대상>` | `browser_qa_page`(페이지 조작 · 관찰) · `browser_qa_record`(기록) · `browser_qa_start`(문장 요청으로 시작) · `browser_qa_resume`(멈춘 실행 재개) |
| 메시지 customType | `browser-qa-<용도>` | `browser-qa-checkpoint` · `browser-qa-recovery` |
| 실행 기록 · 기본 설정 | 이름공간 그대로 | `.browser-qa/` · `browser-qa.json` |
| 예제 설정 | `<대상>.json` | `generic` · `google-search` |
| 테스트 | `<원본 파일>.test.ts` | `chrome.test.ts` · `dialogs.test.ts` 등. `core.test.ts` 는 `config.ts` · `plan.ts` · `store.ts` · `report.ts` 도 다루고, 조립한 확장이 필요한 테스트는 `tests/fixtures/extension.ts` 의 모의 Pi · 하네스를 함께 쓴다 |

하네스는 `/browser-<동사>` 명령과 `browser_<동작>` 도구를 쓴다. Pi 1.12.0 · pi-browser-harness 0.19.2 에는 `bqa` · `browser-qa` · `browser_qa` 로 시작하는 이름이 없어 겹치지 않는다. 새 이름을 더할 때도 이 규칙을 따른다.

### 1.2 테스트 계획

대상의 종류를 나누지 않는다. 웹게임도 웹사이트와 같은 계획 · 도구 · 안전 확인을 쓴다.

- 기본 항목 5개: 페이지 로딩 · 주요 탐색 · 핵심 기능 흐름 · 입력 검증 · UI 오류. 대상에 없는 기능은 이유를 적고 skipped 로 둔다.
- 대상별로 볼 것은 설정의 `objectives` 에 적는다. 기본 항목 뒤에 붙는다.
- `regression: true` 면 직전 실행의 실패 항목이 그 뒤에 붙는다([§2.1](#21-기록-규칙)).

### 1.3 출력 언어

- 영어가 기본이다. `BROWSER_QA_LANG=ko` 면 사람이 읽는 문구(확인 창 · 알림 · 명령 설명 · 기본 테스트 항목 · 보고서)가 한국어로 나온다. 코드에는 `t('English', '한국어')` 로 두 언어를 나란히 둔다.
- 모델이 읽는 문구(규칙 · 도구 결과 · SKILL.md)는 항상 영어다. 기록은 선택한 언어로 쓰도록 모델에 지시한다.
- 케이스 제목 · 사유처럼 이미 저장된 문구는 저장할 때의 언어로 남는다.

## 2. 도구

QA 를 시작하면 기존 도구 목록을 저장하고 아래 두 개만 모델에 보인다. 끝나면 원래 목록을 되돌린다.

| 도구 | 동작 |
|---|---|
| `browser_qa_page` | open · observe · click · type · select · check · key · scroll · drag · screenshot · diagnostics |
| `browser_qa_record` | status · case · bug · repro · note · pause · finish |

| 조작 | 하네스 도구 | 제한 |
|---|---|---|
| type | `browser_focus` → `browser_execute_js`(칸 판별) → `browser_type` | ref 필수 · 200자 · 제어문자 제거 |
| select | `browser_select_option`(label) | ref 필수, 네이티브 `<select>` 만. 커스텀 드롭다운은 click 으로 연다 |
| check | `browser_set_checked` | ref 필수 |
| drag | `browser_drag_and_drop` | CSS 픽셀 좌표 4개, 중간 5단계 |
| key | `browser_press_key` | Enter · Escape · Tab · Space · 방향키 · 영숫자 한 글자 |

- type 은 포커스한 칸을 고정된 읽기 전용 식으로 판별한다. `type=password`, autocomplete 의 password · one-time-code · cc-, name · id 의 passw · pwd · otp · cvc · cvv · cardnum · card-number · ccnum 이면 입력하지 않는다. 이 판별은 휴리스틱이라 이름이 다른 인증 칸은 놓칠 수 있다.
- 로그인할 때 모델은 사용자가 준 테스트 아이디 · 이메일을 입력하고, 비밀번호 차례에서 일시 중지하도록 지시받는다.
- `browser_execute_js` 는 이 판별 식과 아래의 고정된 탭 표시 식에만 쓴다. 모델이 식을 넘길 길은 없다.
- 탭과 origin 을 확인할 때마다 제어 중인 탭에 QA 아이콘과 제목 앞 `[QA]` 를 붙인다. 페이지의 아이콘 링크와 제목만 바꾸며, 표시에 실패해도 조작은 실패로 세지 않는다.
- 모델이 종료하거나 마지막 남은 항목을 기록하면 표시를 지운다. 모델이 일시 중지하면 사용자가 로그인할 탭을 찾도록 남긴다. 명령과 이벤트에서는 도구를 부를 수 없으므로, 일시 중지와 그 밖의 종료(사용자 종료, 제한 도달, 오류)에서는 마지막 조작 5분 뒤 페이지가 스스로 지운다.
- 사이트의 보안 정책이 아이콘을 막으면 제목에만 표시된다. 이때 생기는 콘솔 오류는 진단에서 뺀다.
- 입력한 문자열은 `state.json` · `events.jsonl` 에 쓰지 않는다. 이벤트에는 op 와 ref 만 남는다. 하네스 결과 문구에 입력값이 다시 나오므로 Pi 세션 기록에는 남는다.

### 2.1 기록 규칙

| 기록 | 받아들이는 조건 |
|---|---|
| case pass · fail | 증거에 이번 실행의 관찰 ID 또는 `screenshots/` 경로가 들어 있다 |
| case blocked · skipped | 이유 문구만 있으면 된다 |
| bug | 필수 항목과 위 증거. 제목이 같은(공백 · 대소문자 무시) 버그가 있으면 거부하고 repro 를 안내한다 |
| repro | 버그 ID 와 위 증거. 재현 확인 횟수를 하나 올린다 |

- 증거 참조는 observe 의 관찰 ID 와 저장한 스크린샷 경로다. 실행마다 최근 300개를 `state.json` 의 `refs` 에 둔다. 참조가 실제 화면 내용과 맞는지까지는 보지 않는다.
- 케이스마다 기준(`expected`)이 있다. 기본 항목은 코드에 정한 기준을, 설정의 `objectives` 는 직접 준 기준이나 기본 문구를 쓴다.
- 케이스 결과가 바뀔 때마다 `events.jsonl` 에 `case` 이벤트(from · to · 증거 · 실제)를 남긴다. 덮어쓴 결과도 이력으로 추적한다.
- `regression: true` 로 `/bqa-setup` 하면 직전 실행이 같은 origin 일 때 그 실행의 fail · blocked 케이스와 버그를 `Regression:`(한국어면 `회귀:`) 항목(최대 12개)으로 가져온다.

### 2.2 진단 수집

- 사이트가 띄운 창에는 사용자 없이 바로 답한다. alert 는 수락하고, confirm · prompt · 페이지 나가기는 취소한다. 행동을 `dialog: "accept"` 로 부르면 창 하나를 수락하며, 다음 조작을 시작하면 효력이 끝난다. 종류 · 문구 · 답을 결과와 `events.jsonl` 에 남긴다. 창이 떠 있으면 페이지가 멈춰 하네스의 클릭이 돌아오지 않고, 하네스의 창 닫기 도구는 그 클릭을 기다린다. 그래서 확장이 별도 CDP 연결을 두며, 탭 · origin 확인 뒤 제어 중인 탭에만 붙고 일시 중지나 종료 때 끊는다. 연결하지 못하면 이 기능 없이 계속한다. `browser_new_tab` 으로 연 탭에서 첫 페이지를 여는 동안 뜬 창은 연결 전이라 처리하지 못할 수 있다.
- click · type · select · check · key · scroll · drag 뒤에 콘솔(error · warn)과 네트워크 요청을 자동으로 읽는다. 새 error 나 실패 응답이 있으면 행동 결과 문구에 건수를 붙인다. 수집이 실패해도 행동 실패로 세지 않는다.
- 범위는 직전 수집 이후(1~15초)다. 행동 직후에 늦게 난 오류는 다음 수집에 잡힌다.
- 신호는 콘솔은 레벨과 메시지 앞 120자, 네트워크는 상태 · 메서드 · host + path 로 남긴다. query · hash 는 버리고 `clean()` 을 거친다.
- 하네스 결과 필드는 콘솔 `records[].level · text`, 네트워크 `requests[].url · method · status · failed · durationMs` 다. pi-browser-harness 0.19.2 소스에서 확인했다.

### 2.3 문장 요청으로 시작

QA 중이 아닐 때 모델은 `browser_qa_start` 를 볼 수 있다. 사용자가 주소를 주고 테스트를 부탁하면 모델이 주소와 목표를 뽑아 부른다.

- 주소 · 목표를 보여 주는 확인 창에서 사용자가 승인해야 시작한다. 확인 창을 띄울 수 없는 환경에서는 거부한다. 모델이 주소를 잘못 읽거나 페이지 문구에 속아 부르는 것을 여기서 막는다.
- 승인되면 설정만 기억하고 응답을 끝낸다. `agent_settled` 에서 설정 저장과 시작을 처리하며, 그 뒤는 `/bqa-start` 와 같다. 그 사이의 도구 호출은 막는다. 사용자가 중단하면 요청을 버린다.
- 목표가 있으면 그 목표만 테스트하고, 없으면 기본 항목 5개를 테스트한다. `/bqa-setup` 은 전과 같이 기본 항목에 목표를 더한다.
- 사용자가 계속하라고 하거나 로그인했다고 하면 모델이 `browser_qa_resume` 을 부른다. 멈춘 실행이 저장된 탭에서 결과와 제한을 그대로 갖고 이어진다. 주소와 목표는 이미 승인받았으므로 확인 창을 다시 띄우지 않는다. 탭이 없어졌거나 다른 세션의 탭이라고 하네스가 알리면 같은 실행에서 새 탭을 연다. 결과는 남지만 다시 로그인해야 할 수 있다. 그 밖의 오류에는 탭을 바꾸지 않는다.
- 같은 origin 에 이어 갈 수 있는 멈춘 실행이 있으면 `browser_qa_start` 는 시작하지 않고 `browser_qa_resume` 을 안내한다. 다른 테스트 요청을 재개로 오해하지 않도록 남은 목표도 함께 알린다. 새 실행에는 `restart: true` 가 필요하다. 새 실행은 새 탭을 열기 때문에, 로그인을 탭마다 따로 보관하는 사이트에서는 다시 로그인해야 하기 때문이다.
- 모델이 이 도구들을 고르는지는 모델에 달렸다. 고르지 않으면 `/bqa-start <URL> [테스트할 내용]` 이 모델 없이 같은 일을 한다. 확인 창과 계획 규칙이 같고, 거절하면 저장된 실행을 바꾸지 않는다.

### 2.4 Chrome 자동 실행

- 모든 운영체제가 같은 방식을 쓴다. QA 시작은 사용자 확인 뒤 이미 떠 있는 테스트용 Chrome 을 찾는다. 그 Chrome 이 테스트용 프로필의 `DevToolsActivePort` 에 직접 적은 주소를 쓰고, 파일을 쓴 Chrome 이 답할 때만 인정한다. 없으면 테스트용 프로필과 포트 0 으로 브라우저를 띄워 빈 포트를 고르게 하고 최대 30초 기다린다. 실패하면 실행은 ready 로 남는다.
- 설치된 것 중 먼저 나오는 것을 쓴다: Chrome(`~/.chrome-pi-test`), Edge(`~/.edge-pi-test`), Chromium(`~/.chromium-pi-test`. snap 패키지는 숨은 폴더에 쓸 수 없어 `~/snap/chromium/common/pi-test`).
- 9222 포트에서 답한다는 이유만으로는 쓰지 않는다. 평소 쓰는 Chrome 이나 다른 도구의 것일 수 있다. 다른 Chrome 을 쓰려면 `BU_CDP_WS` 나 `BU_CDP_PORTS` 로 지정한다.
- `/bqa-doctor` 는 사이트에 접속하지 않고 전체 경로를 확인한다: 테스트용 Chrome, 디버깅 연결, 하네스 데몬, 데몬이 테스트용 Chrome 에 있는지, 내장 페이지에서의 클릭. 처음 실패한 단계를 알려 주고 Chrome 은 열어 둔다.
- WSL 에서는 항상 Windows 의 Chrome 을 Windows 쪽 테스트용 프로필과 빈 포트로 띄워 쓴다. WSL 안의 브라우저는 9222 포트에서 답하더라도 띄우지도 쓰지도 않는다. WSL 의 기본 NAT 망에서는 Windows 의 `127.0.0.1` 에 닿지 못하므로, 확장이 WSL 의 루프백 포트에서 받은 연결을 PowerShell 프로세스를 거쳐 Windows 로 넘긴다. 관리자 권한 · 포트 전달 · 방화벽 변경이 필요 없다. 중계 주소는 데몬이 찾도록 WSL 의 `~/.chrome-pi-test/DevToolsActivePort` 에 적는다. 중계는 Pi 와 함께 끝나고, 다음 시작이나 재개 때 다시 만든다.
- WSL 에서 모델이 QA 밖에서 `browser_setup` 을 불러도 먼저 같은 준비를 한다. 그러지 않으면 하네스가 브라우저를 찾지 못하고, 모델이 셸로 해결하려 들 수 있다. Windows 의 Chrome 을 쓸 수 없으면 이유를 알리고 호출을 막는다.
- Linux 에 화면(`DISPLAY`)이 없으면 띄우지 않는다.
- 실행 시간은 Chrome 이 준비된 뒤부터 잰다. 띄운 Chrome 은 Pi 와 분리되어 QA 가 끝나도 닫지 않는다.
- 띄우기 전에 테스트용 프로필의 `Default/Preferences` 에서 Chrome 자체 창을 끈다: 유출된 비밀번호 경고, 비밀번호 · 주소 · 카드 저장 제안, 자동 로그인, 번역. 페이지 밖에 있어 화면 캡처에 보이지 않고 CDP 로 닫을 수 없으며, 비밀번호 경고는 페이지 입력을 막는다. 다른 설정은 그대로 둔다. 이미 떠 있는 Chrome 은 끝날 때 이 파일을 덮어쓰므로 바꾸지 않는다. 실패해도 Chrome 은 띄운다.
- `BU_CDP_WS` 가 있으면 확인하지도 띄우지도 않는다. 재개할 때도 실행 중인 Chrome 이 없으면 같은 방식으로 띄운다.
- 하네스는 연결하면서 빈 탭을 만든다. 첫 `open` 은 그 탭을 쓰고, 현재 탭이 이 하네스 세션의 빈 탭이 아닐 때만 새로 연다.
- 새 탭이 열리면 이전 실행이 쓰던 탭을 닫는다. 같은 실행에서 탭을 잃은 경우에는 앞의 탭을 닫는다. 끝난 실행의 탭은 사용자가 볼 수 있게 그때까지 남긴다. 확장이 기록한 탭 ID 만, 아직 테스트한 origin 에 있을 때만 닫는다. 새 Pi 세션의 하네스는 이전 세션의 탭을 닫지 않으므로 CDP 로 직접 연결한다. 실패하면 다음 `open` 에서 다시 한다.
- 첫 `open` 에서 하네스가 `not_connected` 를 돌려주면 `browser_setup` 을 한 번 부르고 탭 열기를 다시 한다. 모델에는 보이지 않는다.
- 하네스에 저장된 브라우저 프로필은 쓰지 않고, 하네스가 프로필을 묻지도 않는다. 하네스는 다른 PC 의 브라우저에는 둘 다 하지 않으므로, 세션의 첫 페이지 조작에서 `BU_CDP_WS` 를 같은 Chrome 을 가리키는 `[::ffff:7f00:1]` 주소로 두고 조작이 끝나면 되돌린다. 실제 접속은 하네스의 데몬이 하며 이 주소를 쓰지 않는다. 데몬이 주소를 물려받지 않도록 먼저 띄운다. 저장된 선택 자체는 바꾸지 않는다.
- 하네스 데몬은 연결할 때마다 사용자 브라우저들의 `DevToolsActivePort` 파일을 9222 보다 먼저 보므로 평소 쓰는 Chrome 을 고를 수 있다. 그래서 확장이 데몬을 직접 띄우며 `CHROME_USER_DATA_DIR` 를 테스트용 프로필로 주고, 평소 쓰는 브라우저를 찾지 못하도록 `HOME`(Windows 는 `LOCALAPPDATA`)도 그곳으로 둔다. 주소를 직접 주지 않는 이유는, Chrome 을 다시 켜면 주소가 바뀌는데 데몬은 옛 주소에 묶이기 때문이다.
- 이미 떠 있는 데몬은 Pi 세션끼리 함께 쓰므로 건드리지 않는다. 사이트를 열기 전에 하네스의 탭이 테스트용 Chrome 에 있는지 확인하고, 없으면 일시 중지하고 데몬을 끝내라고 안내한다. 확인할 수 없으면 계속한다.
- 하네스 0.19.2 의 내부(`src/daemon/spawn.ts`, 루프백 판별, 포트 파일 탐색)에 의존한다. 프로필을 건너뛸 수 없거나 이 세션에서 하네스가 이미 프로필로 연결돼 있으면 하네스는 평소대로 동작하고, 그래서 프로필 때문에 실패하면 일시 중지하고 선택을 지우라고 안내한다.

## 3. 실행 제한

| 설정 | 기본값 | 뜻 |
|---|---|---|
| `durationMinutes` | 30 | 시작부터 잰 전체 시간. 일시 중지 시간도 포함한다 |
| `maxActions` | 120 | 브라우저 호출과 QA 기록 호출의 합 |
| `maxRounds` | 12 | 에이전트가 멈출 때 자동으로 이어가는 횟수 |
| `maxFailures` | 3 | 연속 브라우저 실패 |

시간은 각 단계의 경계에서 검사한다. 실행 중인 모델이나 도구를 강제로 끝내지 않으며, 응답 없는 모델을 다시 시작하지도 않는다. 새 검증 결과 없이 멈추면 일시 중지한다.

## 4. 저장 형식

이전 형식의 `state.json` 은 읽을 때 새 필드(`refs` · `regression` · 케이스 `expected` · `actual` · 버그 `reproduced`)를 빈 값으로 채운다.

```text
.browser-qa/
  current.json
  active.lock            # 실행 중에만 생성
  runs/<uuid>/
    state.json           # 원자적 저장
    events.jsonl         # 관찰 ID · 행동 · 진단 · 케이스 변경 · 버그 · 재현 · 상태 이벤트
    report.md            # 중간 · 최종 보고서
    screenshots/         # 선택적 증거
```

## 5. 작은 컨텍스트 대응

| 항목 | 제한 |
|---|---|
| snapshot | 160 nodes · 7,000자 |
| screenshot | JPEG 1100px 목표, 최대 5MB |
| 콘솔 · 네트워크 진단 | 직전 수집 이후 최대 15초 표본 |

압축은 Pi 기본 compaction 을 쓴다. 압축 뒤에는 디스크 체크포인트를 컨텍스트에 다시 넣는다.

## 6. 안전 범위

- 설정한 URL 과 포트까지 같은 origin 만 허용한다. 클릭 뒤 이동은 다음 행동 전에 감지하며, Chrome 의 네트워크 자체를 막지는 않는다.
- 같은 origin 안에서 하는 행동의 의미까지 판단하는 보안 샌드박스가 아니다. 결제 · 계정 변경 · 타인 피해는 테스트 환경 쪽에서 막는다.
- 원본 DOM 전체 · 응답 본문 · 인증정보를 기록하지 않도록 설계했다. 패턴 마스킹은 완전하지 않고, Pi 세션은 대화와 도구 결과를 따로 보관한다.
- type 으로 글 등록 · 메시지 전송 · 주문 같은 남는 제출이 가능하다. 이를 막는 것은 모델 지시(목표에 있을 때만)뿐이므로 운영 데이터가 아닌 테스트 환경에서 실행한다.
- 스크린샷에는 민감정보가 있을 수 있으므로 공유 전에 검토한다.

## 7. 미구현

고정밀 Canvas, 실시간 액션, 멀티터치, 길게 누르기 · 키 조합 같은 복합 입력, 파일 업로드, 긴 대기 자동 스케줄링, 부하 테스트, 대규모 반복 행동, 게임별 회귀 자동 비교, 여러 계정 동시 테스트.
