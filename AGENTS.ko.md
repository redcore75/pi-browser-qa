# pi-browser-qa 작업 지침

[English](AGENTS.md) | 한국어

웹사이트(웹게임 포함) QA 용 Pi 확장이다. 이 파일에는 길과 지킬 규칙만 두고, 자세한 내용은 링크한 문서에 둔다.

## 어디를 읽나

| 하려는 일 | 문서 |
|---|---|
| 구조 · 도구 · 실행 제한 · 저장 형식 | [표준 아키텍처](document/00_architecture/01_architecture.ko.md) |
| 무엇이 검증됐고 무엇이 아직인가 | [검증 기록](document/05_qa/01_verification_log.ko.md) |
| 설치 · Chrome 연결 · 명령 · 복구 | [운영 런북](document/08_operation/01_runbook.ko.md) |

## 명령

```bash
npm run check      # 형식 · 타입 · 단위 테스트 · 문서 링크
npm run test:rpc   # 실제 Pi + 모의 모델 · 하네스 통합 테스트
npm run format     # 형식 맞추기
```

## 지킬 규칙

1. QA 중 모델에 보이는 도구는 `browser_qa_page` · `browser_qa_record` 둘뿐이다. 하네스 도구는 그 안에서 `ctx.executeTool` 로만 부른다.
2. 페이지를 조작하거나 읽기 전에 전용 탭과 origin 을 확인한다. 이 확인을 건너뛰는 동작을 더하지 않는다.
3. 원본 DOM 전체 · 응답 본문 · 인증정보를 디스크에 쓰지 않는다. 저장하는 외부 문자열은 `clean()` 을 거친다.
4. 실행하지 않은 항목을 통과로 적지 않는다. 보고서에 점수를 만들지 않는다.
5. 하네스 도구를 더하거나 빼면 `extensions/shared.ts` 의 `required` 와 `tests/fixtures/` 의 모의 도구 목록을 함께 고친다.
6. 코드를 바꾸면 영향받는 `document/` 문서를 같은 작업에서 고친다.

## 언어

영어를 기본으로 하고 한국어도 지원한다. 더하거나 고칠 때는 같은 작업에서 두 언어를 함께 한다.

- 문서 · README · 이 파일: `이름.md` 는 영어, `이름.ko.md` 는 한국어다.
- 사람이 읽는 출력 문구: `t('English', '한국어')` 로 쓴다. `BROWSER_QA_LANG=ko` 가 없으면 영어로 나온다.
- 모델이 읽는 문구(규칙 · 도구 결과 · `SKILL.md`) · 예제 설정 · 커밋 메시지: 영어만 쓴다.

## 일하는 방식

- 실제 Chrome · 게임 · 사이트를 쓰는 QA 는 사용자가 실행한다. 에이전트는 위 명령까지 한다.
- 커밋 · 푸시는 지시가 있을 때만 한다.
- 코드와 문서에 이모지를 쓰지 않는다.
- 동작 변경은 실패하는 테스트부터 시작하고, 끝나면 실행한 명령과 결과를 [검증 기록](document/05_qa/01_verification_log.ko.md)에 남긴다.
