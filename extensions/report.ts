import type { State } from './core.ts'
import { t } from './lang.ts'

/** 사람이 읽는 Markdown 보고서 */
export function reportText(s: State): string {
  return (
    [
      t('# Web QA report', '# 웹 QA 보고서'),
      '',
      t('Target: ', '대상: ') + s.config.name,
      'URL: ' + s.config.url,
      t('Status: ', '상태: ') + s.status + ' / ' + s.reason,
      t('Actions: ', '단계 수: ') + s.actions + t(' / Compactions: ', ' / 압축: ') + s.compactions,
      '',
      t('## Test results', '## 테스트 결과'),
      ...s.cases.flatMap((c) => [
        '- ' + c.id + ' [' + c.result + '] ' + c.title + ' — ' + (c.evidence || t('not verified', '미검증')),
        ...(c.expected ? [t('  - Criterion: ', '  - 기준: ') + c.expected] : []),
        ...(c.actual ? [t('  - Actual: ', '  - 실제: ') + c.actual] : []),
      ]),
      '',
      t(
        '## Findings (observed by the model; those reproduced 0 times need a person to reproduce them)',
        '## 발견 사항 (모델 관찰; 재현 확인 0회는 사람의 재현 필요)',
      ),
      ...s.bugs.flatMap((b) => [
        '',
        '### ' + b.id + ' ' + b.title + ' (' + b.severity + ')',
        t('Steps: ', '재현: ') + b.steps,
        t('Expected: ', '기대: ') + b.expected,
        t('Actual: ', '실제: ') + b.actual,
        t('Evidence: ', '증거: ') + b.evidence,
        t('Times reproduced: ', '재현 확인: ') + b.reproduced + t('', '회'),
      ]),
      '',
      t('## Automatic diagnostic signals (sample; may contain duplicates)', '## 자동 진단 신호 (표본; 중복 가능)'),
      ...s.signals.map((v) => '- ' + v.kind + ': ' + v.value + ' × ' + v.count),
      '',
      t('## Observation notes', '## 관찰 메모'),
      ...s.observations.map((v) => '- ' + v),
      '',
      t('## Limits', '## 한계'),
      t(
        'Items that were not run are not counted as passed. Console and network samples do not guarantee the state of the whole server. No scores are made up.',
        '미실행 항목은 통과로 간주하지 않음. 콘솔/네트워크 표본은 서버 전체 상태를 보장하지 않음. 점수는 임의 생성하지 않음.',
      ),
      t('Latest note: ', '최근 상태: ') + s.note,
    ].join('\n') + '\n'
  )
}
