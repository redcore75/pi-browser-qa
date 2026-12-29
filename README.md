# pi-browser-qa

웹게임이나 일반 웹사이트를 실제 Chrome 화면에서 조작하며 QA 하고, 결과를 디스크에 남기는 Pi 확장 · Skill 패키지다. 설정의 `mode` 로 game(기본) · web 을 고른다. Pi 1.12.0 + pi-browser-harness 0.19.2 를 전제로 한다. 모델은 Pi 에서 선택한 것을 그대로 사용한다(도구 호출 지원 필요). 서버 코드 · DB · 내부 API 는 건드리지 않는다. 현재 0.1.0 초기 검증판이다.

| 경로 | 내용 |
|---|---|
| `extensions/` | Pi 확장. `core.ts` 는 설정 · 상태 · 저장 · 보고서, `index.ts` 는 명령 · 이벤트 · 도구, `chrome.ts` 는 Chrome 자동 실행 |
| `skills/browser-qa/` | 모델이 따르는 QA 진행 규칙 |
| `examples/` | 게임 · 웹사이트 설정 예제 |
| `tests/` | 단위 테스트, 모의 모델 · 하네스 통합 테스트 |
| `document/` | 구조 · 검증 · 운영 문서 |

## 빠른 시작

```bash
pi install npm:pi-browser-harness@0.19.2
pi install git:github.com/redcore75/pi-browser-qa
```

압축 파일로 설치하는 방법과 설정 파일 준비는 [운영 런북](document/08_operation/01_운영_런북.md)을 따른다. 대상별 작업 디렉터리에서 Pi 를 열고 실행한다. 테스트용 Chrome 이 없으면 `/bqa-start` 가 띄운다.

```text
/bqa-setup browser-qa.json
/bqa-start
```

테스트 전용 계정과 Chrome 프로필만 사용한다.

## 개발

```bash
npm install
npm run check      # 형식 · 타입 · 단위 테스트 · 문서 링크
npm run test:rpc   # 실제 Pi + 모의 모델 · 하네스 통합 테스트
```

작업 절차는 [AGENTS.md](AGENTS.md), 전체 문서는 [문서 인덱스](document/00_INDEX.md)에서 확인한다.
