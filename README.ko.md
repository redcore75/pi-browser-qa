# pi-browser-qa

[English](README.md) | 한국어

웹사이트(웹게임 포함)를 실제 Chrome 화면에서 조작하며 QA 하고, 결과를 디스크에 남기는 Pi 확장 · Skill 패키지다. Pi 1.12.0 + pi-browser-harness 0.19.2 를 전제로 한다. 모델은 Pi 에서 선택한 것을 그대로 사용한다(도구 호출 지원 필요). 서버 코드 · DB · 내부 API 는 건드리지 않는다. 현재 0.1.0 초기 검증판이다.

출력은 영어가 기본이다. 확인 창 · 알림 · 보고서를 한국어로 보려면 `BROWSER_QA_LANG=ko` 로 Pi 를 시작한다.

| 경로 | 내용 |
|---|---|
| `extensions/` | Pi 확장. `index.ts` 가 조각을 조립한다. 파일별 역할은 [아키텍처 문서](document/00_architecture/01_architecture.ko.md#1-구성)에 있다 |
| `skills/browser-qa/` | 모델이 따르는 QA 진행 규칙 |
| `examples/` | 설정 예제 |
| `tests/` | 단위 테스트, 모의 모델 · 하네스 통합 테스트 |
| `document/` | 구조 · 검증 · 운영 문서 |

## 빠른 시작

```bash
pi install npm:pi-browser-harness@0.19.2
pi install git:github.com/redcore75/pi-browser-qa
```

압축 파일로 설치하는 방법과 설정 파일 준비는 [운영 런북](document/08_operation/01_runbook.ko.md)을 따른다. 대상별 작업 디렉터리에서 Pi 를 열고 실행한다. 테스트용 Chrome 이 없으면 자동으로 띄운다. WSL 에서는 Windows 의 Chrome 을 쓴다. 새 컴퓨터에서는 `/bqa-doctor` 를 먼저 실행해 Chrome 과 하네스가 되는지 확인한다.

```text
https://www.google.com/ 에서 '서울 날씨'를 검색해서 결과가 나오는지 테스트해줘
```

문장으로 부탁해도 모델이 QA 를 시작하지 않으면 명령 한 줄에 주소와 할 일을 함께 적는다. 모델과 관계없이 시작된다.

```text
/bqa-start https://www.google.com/ '서울 날씨'를 검색해서 결과가 나오는지 확인
```

주소와 확인할 내용을 보여 주는 창에서 승인하면 QA 가 시작되고, 끝나면 보고서 위치가 표시된다. 같은 테스트를 설정 파일로 반복할 때는 명령을 쓴다.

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

작업 절차는 [AGENTS.ko.md](AGENTS.ko.md), 전체 문서는 [문서 인덱스](document/00_INDEX.ko.md)에서 확인한다.
