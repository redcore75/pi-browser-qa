import type { ExtensionCommandContext, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { clean, config, ignoredKeys, summary, type Config } from './core.ts'
import { doctor, system as doctorSystem } from './doctor.ts'
import { t } from './lang.ts'
import type { Session } from './session.ts'

/** 주소와 목표를 보여 주고 승인을 받는다. */
export const approve = (ctx: ExtensionContext, c: Config) =>
  ctx.ui.confirm(
    t('Start web QA', '웹 QA 시작'),
    c.url +
      '\n' +
      (c.objectives.length
        ? c.objectives.map((g) => '- ' + g.title + ' → ' + g.expected).join('\n')
        : t('- Basic checks', '- 기본 점검 항목')) +
      t('\nApproved test target, no payments. Start?', '\n승인된 테스트 대상, 결제 금지. 시작할까요?'),
  )
/** "URL 할 일" 한 줄을 설정으로 바꾼다. 할 일은 줄마다 목표 하나다. */
function request(line: string): Config {
  const [, url, rest] = line.match(/^(https?:\/\/\S+)\s*([\s\S]*)$/i) ?? []
  if (!url)
    throw Error(
      t(
        'A request starts with a URL: /bqa-start https://your-site.example/ what to test',
        '주소로 시작해야 합니다: /bqa-start https://your-site.example/ 테스트할 내용',
      ),
    )
  const goals = rest
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
  // 조용히 잘리면 사용자가 부탁한 것과 다른 테스트가 되므로 거부한다.
  if (goals.length > 12 || goals.some((x) => x.length > 200))
    throw Error(
      t(
        'Too long: up to 12 lines, 200 characters each. Use a settings file for more',
        '너무 깁니다: 최대 12줄, 한 줄에 200자. 더 필요하면 설정 파일을 쓰세요',
      ),
    )
  return config({ url, objectives: goals })
}

/** 사람이 치는 /bqa-* 명령 */
export function registerCommands(q: Session) {
  function cmd(
    name: string,
    description: string,
    handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> | void,
  ) {
    q.pi.registerCommand(name, {
      description,
      handler: async (args, ctx) => {
        try {
          await handler(args, ctx)
        } catch (e) {
          ctx.ui.notify(clean((e as Error).message, 350), 'error')
        }
      },
    })
  }
  cmd(
    'bqa-setup',
    t('/bqa-setup [settings JSON file or URL]', '/bqa-setup [config JSON 파일 또는 URL]'),
    (args, ctx) => {
      if (q.lock) throw Error(t('Run /bqa-stop first', '먼저 /bqa-stop'))
      const arg = args.trim()
      const raw =
        arg.startsWith('http://') || arg.startsWith('https://')
          ? { url: arg }
          : JSON.parse(readFileSync(resolve(ctx.cwd, arg || 'browser-qa.json'), 'utf8'))
      const s = q.setup(config(raw))
      const ignored = ignoredKeys(raw)
      q.notify(
        ctx,
        t('Settings saved: ', '설정 완료: ') +
          s.config.name +
          ' / /bqa-start' +
          (ignored.length
            ? t('\nIgnored settings that are no longer used: ', '\n더는 쓰지 않는 설정이라 무시함: ') +
              ignored.join(', ')
            : ''),
      )
    },
  )
  cmd(
    'bqa-start',
    t('/bqa-start [URL what to test]: start a new QA run', '/bqa-start [주소 테스트할 내용]: 새 QA 실행 시작'),
    async (args, ctx) => {
      const line = args.trim()
      if (!line) return q.start(ctx, false)
      if (!ctx.isIdle()) throw Error(t('Run this when Pi is idle', 'Pi가 유휴 상태일 때 실행하세요'))
      if (q.lock) throw Error(t('QA is already running', '현재 QA 실행 중'))
      const c = request(line)
      if (ctx.hasUI && !(await approve(ctx, c))) return
      q.setup(c, !c.objectives.length)
      await q.start(ctx, false, true)
    },
  )
  cmd('bqa-resume', t('Resume the saved run (keeps its limits)', '저장된 실행 재개 (기존 제한 유지)'), async (_, ctx) =>
    q.start(ctx, true),
  )
  cmd(
    'bqa-doctor',
    t(
      'Check that the test Chrome and the harness work on this computer',
      '이 컴퓨터에서 테스트용 Chrome 과 하네스가 되는지 확인',
    ),
    async (_, ctx) => {
      if (q.lock) throw Error(t('QA is already running', '현재 QA 실행 중'))
      ctx.ui.notify(t('Checking the test environment...', '테스트 환경 확인 중...'), 'info')
      const r = await doctor(doctorSystem(q.harnessPath()))
      ctx.ui.notify(r.text, r.ok ? 'info' : 'error')
    },
  )
  cmd('bqa-status', t('Show the status and test plan', '상태 및 테스트 계획 확인'), (_, ctx) => {
    if (!q.lock) q.state = q.store.load()
    q.notify(ctx, q.state ? JSON.stringify(summary(q.state), null, 2) : t('No run', '실행 없음'))
  })
  cmd('bqa-plan', t('List the current test items', '현재 테스트 목록 확인'), (_, ctx) => {
    if (!q.lock) q.state = q.store.load()
    q.notify(
      ctx,
      q.state ? q.state.cases.map((c) => c.id + ' [' + c.result + '] ' + c.title).join('\n') : t('No run', '실행 없음'),
    )
  })
  cmd('bqa-pause', t('Pause the run', '실행 일시 중지'), (_, ctx) => {
    if (!q.lock) throw Error(t('No QA is running in this session', '이 세션에서 실행 중인 QA 없음'))
    q.finish('paused', t('Paused by the user', '사용자 일시 중지'))
    if (ctx.isIdle()) q.restore()
    q.notify(ctx, t('Saved. Continue with /bqa-resume', '저장 완료. /bqa-resume'))
  })
  cmd('bqa-stop', t('End the run and save the report', '실행 종료 및 보고서 저장'), (_, ctx) => {
    if (!q.lock) {
      q.acquire()
    }
    try {
      if (!q.savedTools) q.state = q.store.load()
      if (!q.state) throw Error(t('No run', '실행 없음'))
      q.finish('completed', t('Ended by the user', '사용자 종료'))
      q.notify(ctx, q.store.report(q.state))
    } finally {
      if (ctx.isIdle()) q.restore()
    }
  })
  cmd('bqa-report', t('Create a Markdown report', 'Markdown 보고서 생성'), (_, ctx) => {
    if (!q.lock) q.state = q.store.load()
    if (!q.state) throw Error(t('No run', '실행 없음'))
    q.notify(ctx, q.store.report(q.state))
  })
}
