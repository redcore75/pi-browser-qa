# 검증 기록

[English](01_verification_log.md) | 한국어

- 구분 · 프로젝트
- 상태 · 초안 · 최종 갱신 2026-12-29
- 대상 · 무엇이 검증됐고 무엇이 아직인지 확인하는 사람

각 기록은 그때 실행한 범위와 결과다. 이후 변경의 검증으로 재사용하지 않는다.

## 1. 미검증

아래가 확인되기 전에는 전체 QA 동작을 보증하지 않는다. 첫 실행은 5~15분이 적합하다.

- Chrome 자동 실행과 하네스 자동 연결의 실제 동작(macOS · Linux · Windows)
- 사용자 Ubuntu 서버의 X11 · Chrome CDP 연결
- 실제 모델이 문장 요청에서 `browser_qa_start` 를 고르고 주소 · 목표를 바르게 뽑는지
- 사용자가 로그인했다고 답했을 때 실제 모델이 `browser_qa_resume` 을 부르고, 그 탭에 로그인이 남아 있는지
- 실제 모델 호출(지금까지는 모의 모델만 썼다)
- 실제 게임 장시간 테스트와 그래픽 입력 정확도
- 실제 자동 압축 이후의 브라우저 소유권 복구
- type 의 인증 · 결제 칸 판별이 실제 사이트에서 맞는지, drag 가 Canvas 게임에서 동작하는지
- 증거 참조 규칙을 작은 모델이 실제로 따르는지
- 탭 표시(아이콘 · 제목)가 실제 Chrome 에서 의도대로 보이고 지워지는지. 아이콘을 막는 사이트 포함

## 2. 2026-12-29 멈춘 실행을 문장으로 재개

macOS, Node 25.2.1 에서 실행했다. 문제: 실제 게임 사이트에서 사용자가 로그인했다고 답할 때마다 모델이 `browser_qa_start` 를 다시 불렀다. 실행과 탭이 3개씩 생겼고 사이트는 매번 로그인을 요구했다. 변경: 모델용 도구 `browser_qa_resume` 추가, 이어 갈 수 있는 실행이 있으면 `browser_qa_start` 가 재개를 안내, 모델이 일시 중지하면 탭 표시 유지, 일시 중지 알림에 이어 가는 방법 표시.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 54건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 + 모의 모델 · 하네스. 일시 중지 → 답장 → 같은 실행 재개(확인 창 없음)를 추가로 확인 |

새 테스트 5건은 구현 전에 실패하는 것을 확인했다. 고친 뒤 그 게임 사이트에서는 아직 실행하지 않았다.

## 3. 2026-12-29 제어 중인 탭 표시

macOS, Node 25.2.1 에서 실행했다. 변경: 제어 중인 탭에 QA 아이콘과 제목 앞 `[QA]` 표시, 모델이 실행을 끝내면 제거, 그 밖에는 마지막 조작 5분 뒤 페이지가 스스로 제거.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 49건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 + 모의 모델 · 하네스 |

새 테스트 11건 중 9건은 구현 전에 실패하는 것을 확인했다. 나머지 2건은 관계없는 페이지를 건드리지 않는지 확인하는 것이다. 표시 식은 모의 문서에서만 실행했고 실제 Chrome 에서는 실행하지 않았다.

## 4. 2026-12-29 출력 언어

macOS, Node 25.2.1 에서 실행했다. 변경: 출력 문구를 영어 기본으로 바꾸고 `BROWSER_QA_LANG=ko` 로 한국어 선택, 모델용 규칙 · 도구 결과 · SKILL.md 와 예제를 영어로 변경.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 38건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 + 모의 모델 · 하네스, 영어 출력 |

바꾼 테스트와 새 테스트 2건이 구현 전에 실패하는 것을 확인했다. 실제 모델이 기록을 선택한 언어로 쓰는지는 확인하지 않았다.

## 5. 2026-12-29 문장 요청으로 시작

macOS, Node 25.2.1 에서 실행했다. 변경: 모델용 도구 `browser_qa_start` 추가, 문장 요청은 요청한 목표만 테스트, QA 종료 때 상태와 보고서 위치 알림.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 36건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 + 모의 모델 · 하네스. 문장 요청 → 확인 1회 → QA → 기록 경로를 추가로 확인 |

새 테스트 4건은 구현 전에 실패하는 것을 확인했다. 모의 모델은 정해진 순서로 도구를 부르므로, 실제 모델이 문장을 듣고 `browser_qa_start` 를 고르는지는 확인하지 않았다.

## 6. 2026-12-29 설정 단순화

macOS, Node 25.2.1 에서 실행했다. 변경: 설정 `mode` · `genre` · `profile` 과 장르 추정 · 기록 제거, 기본 테스트 항목 통일, `regression` 을 true/false 설정으로 변경, 예제를 `generic` · `google-search` 로 정리. 예전 설정 파일의 제거된 항목은 무시하고 안내한다.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 32건 · 문서 링크 |
| `npm run test:rpc` | 통과. 모의 모델 · 하네스 |

바꾼 테스트가 구현 전에 실패하는 것을 확인했다. 실제 사이트로는 실행하지 않았다.

## 7. 2026-12-29 Chrome 자동 실행

macOS, Node 25.2.1 에서 실행했다. 변경: `extensions/chrome.ts` 추가, `/bqa-start` 의 Chrome 자동 실행, 첫 `open` 의 하네스 자동 연결(`browser_setup` 을 `required` · 모의 도구 목록에 추가).

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 34건 · 문서 링크 |
| `npm run test:rpc` | 통과. 모의 하네스(도구 17개). `BU_CDP_WS` 를 지정해 실제 Chrome 을 띄우지 않는다 |

macOS 의 Pi 1.12.0 과 임시 설정 폴더에서 GitHub 설치 · 커밋 고정 · 갱신 명령 · 해제와, GitHub 압축 파일을 받아 푼 폴더의 설치 · 해제가 되는 것을 확인했다(커밋 dc18729). 갱신은 이미 최신인 상태에서만 실행했다. Windows 명령은 실행하지 않았다.

새 테스트 10건은 구현 전에 모듈 · export 가 없어 실패하는 것을 확인했다. Chrome 실행과 하네스 연결은 모의로만 확인했다.

## 8. 2026-12-29 이름 정리

이름을 [표준 아키텍처 §1.1](../00_architecture/01_architecture.ko.md#11-이름-규칙) 의 규칙 하나로 맞췄다. 명령은 타이핑 길이 때문에 약자 `bqa` 를 쓴다. 동작은 바꾸지 않았다.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 24건 · 문서 링크 |
| `npm run test:rpc` | 통과. 모델에 보이는 도구가 `browser_qa_page` · `browser_qa_record` 둘뿐임을 확인 |

Pi 1.12.0 · pi-browser-harness 0.19.2 소스에 `bqa` · `browser-qa` · `browser_qa` 로 시작하는 명령 · 도구가 없어 이름이 겹치지 않는다.

## 9. 2026-12-29 웹 모드 · 입력 조작

macOS, Node 25.2.1 에서 실행했다. 변경: 설정 `mode`(game 기본 · web), web 전용 프로필 · 케이스 · 보고서 제목, 두 모드 공통 조작 type · select · check · drag, type 전 인증 · 결제 칸 판별, 하네스 도구 6개 추가(`required` · 모의 도구 목록 함께 수정).

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 24건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 RPC + 모의 모델 · 하네스(도구 16개) |

- 새 테스트 5건과 바꾼 기존 테스트 2건(plan 인자)은 구현 전에 실패하는 것을 확인했다.
- 하네스 도구 이름 · 인자 · 결과 필드는 npm 의 pi-browser-harness 0.19.2 패키지 소스를 읽어 확인했다. 콘솔 `records[].level · text`, 네트워크 `requests[].url · method · status · failed · durationMs` 로, 앞 절의 가정과 같다. 실제 Chrome 으로 호출한 것은 아니다.

## 10. 2026-12-29 QA 기록 보강

macOS, Node 25.2.1 에서 실행했다. 변경: pass · fail · bug · repro 증거에 이번 실행의 관찰 ID 또는 스크린샷 경로 요구, 케이스 기준(`expected`) · 실제(`actual`), 케이스 변경 이벤트, 버그 중복 거부와 `repro`, 행동 뒤 자동 진단과 메시지 · 경로 신호, regression 이월, 보고서의 평가 절을 관찰 메모로 변경.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 19건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 RPC + 모의 모델 · 하네스. Q1 을 관찰 ID 증거로 pass 기록 |

새 테스트 10건 중 9건은 구현 전에 실패하는 것을 확인했다. 스크린샷 경로 참조 테스트는 기존 동작을 고정하는 용도라 처음부터 통과했다. 진단 필드는 모의 하네스로만 확인했다.

## 11. 2026-12-29 구조 정리

macOS, Node 25.2.1 에서 실행했다.

| 명령 | 결과 |
|---|---|
| `npm run check` | 통과. 형식 · 타입 · 단위 테스트 9건 · 문서 링크 |
| `npm run test:rpc` | 통과. 실제 Pi 1.12.0 RPC + 모의 모델 · 하네스 |

## 12. 0.1.0 최초 작성 시 기록

이 패키지를 처음 만들 때 남긴 기록을 옮겼다. 2026-12-29 에 다시 실행한 것은 §6 ~ §9 뿐이다.

- `@earendil-works/pi-coding-agent@1.12.0` 과 `pi-browser-harness@0.19.2` 의 코드 · 문서 · 타입을 검사했다.
- Pi API: registerTool, registerCommand, getAllTools, getActiveTools, setActiveTools, ctx.executeTool(`result.content` · `result.details`), nested tool 이벤트, session_before_compact, session_compact, session_compact_failed, context, agent_before_settle, agent_settled, session_shutdown.
- 하네스 도구 10개의 스키마와 결과를 소스에서 확인했다. screenshot 은 경로를 반환하므로 파일을 읽어 모델에 첨부한다.
- 하네스의 legacy `@mariozechner` import 는 Pi 1.12 의 호환 매핑으로 로딩된다.
- 실제 Pi CLI 에 하네스와 이 확장을 함께 로드해 등록 명령을 확인했다.
- 압축 패키지를 풀어 설치하고, Skill 발견, 설정 · 보고서 명령, 보고서 생성을 확인했다.

참고: [Pi](https://github.com/earendil-works/pi) · [pi-browser-harness](https://github.com/amankumarsingh77/pi-browser-harness)
