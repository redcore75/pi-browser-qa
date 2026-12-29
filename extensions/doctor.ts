import { connect } from 'node:net'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromeUrl, ensureChrome, testDir } from './chrome.ts'
import { startDaemon } from './harness.ts'
import { t } from './lang.ts'
import { hasTab } from './tabs.ts'

export interface Client {
  call: (method: string, params?: Record<string, unknown>, sessionId?: string) => Promise<any>
  close: () => void
}
export interface DoctorDeps {
  chrome: () => Promise<'existing' | 'launched'>
  /** 연결된 브라우저의 이름과 버전 */
  browser: () => Promise<string | undefined>
  /** 하네스의 데몬을 거치는 연결 */
  daemon: () => Promise<Client>
  inChrome: (targetId: string) => Promise<boolean | undefined>
  sleep: (ms: number) => Promise<void>
}

/** 하네스와 같은 길로 Chrome 에 명령을 보낸다. */
export async function daemonClient(harness: string): Promise<Client> {
  const at = (file: string) => import(pathToFileURL(join(dirname(harness), 'daemon', file)).href)
  if (!(await startDaemon(await at('spawn.ts'), await testDir())))
    throw Error(t('the harness daemon did not start', '하네스 데몬이 뜨지 않았습니다'))
  const socket = connect((await at('protocol.ts')).DAEMON_SOCKET_PATH)
  const waiting = new Map<number, { done: (v: any) => void; fail: (e: Error) => void }>()
  const lost = () => {
    for (const w of waiting.values())
      w.fail(Error(t('the harness daemon closed the connection', '하네스 데몬이 연결을 끊었습니다')))
    waiting.clear()
  }
  let rest = '',
    next = 1
  const registered = new Promise<void>((done, fail) => {
    waiting.set(0, { done, fail })
  })
  socket.setEncoding('utf8')
  socket.on('error', lost)
  socket.on('close', lost)
  socket.on('data', (chunk) => {
    const lines = (rest + chunk).split('\n')
    rest = lines.pop()!
    for (const line of lines) {
      const m = JSON.parse(line)
      const id = m.action === 'registered' ? 0 : m.type === 'response' ? m.id : -1
      const w = waiting.get(id)
      if (!w) continue
      waiting.delete(id)
      if (m.error) w.fail(Error(m.error.message))
      else w.done(m.result)
    }
  })
  const send = (m: object) => socket.write(JSON.stringify(m) + '\n')
  send({ type: 'control', action: 'register', clientId: 'browser-qa-doctor-' + process.pid + '-' + Date.now() })
  await registered
  const call: Client['call'] = (method, params, sessionId) =>
    new Promise((done, fail) => {
      const id = next++
      waiting.set(id, { done, fail })
      send({ type: 'request', id, method, ...(params && { params }), ...(sessionId && { sessionId }) })
    })
  // 앞서 연결에 실패했으면 데몬이 한동안 다시 시도하지 않으므로 지금 연결하게 한다.
  await call('Daemon.reconnect').catch((e) => {
    socket.destroy()
    throw e
  })
  return { call, close: () => void socket.destroy() }
}

export const system = (harness: string | undefined): DoctorDeps => ({
  chrome: ensureChrome,
  browser: async () => {
    const url = await chromeUrl()
    if (!url) return undefined
    const r = await fetch('http://' + new URL(url).host + '/json/version', { signal: AbortSignal.timeout(5000) })
    return String(((await r.json()) as { Browser?: string }).Browser)
  },
  daemon: () => {
    if (!harness) throw Error(t('pi-browser-harness is not installed', 'pi-browser-harness 가 설치되지 않았습니다'))
    return daemonClient(harness)
  },
  inChrome: hasTab,
  sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
})

const PAGE =
  'data:text/html,' +
  encodeURIComponent(
    '<title>ready</title><button style="width:200px;height:80px" onclick="document.title=\'clicked\'">QA</button>',
  )

/** 테스트 환경을 실제로 끝까지 써 보고, 처음 막힌 단계와 이유를 알려 준다. 사이트에는 접속하지 않는다. */
export async function doctor(d: DoctorDeps): Promise<{ ok: boolean; text: string }> {
  const lines: string[] = []
  let client: Client | null = null
  let tab: string | null = null
  const step = async <T>(name: string, run: () => Promise<T>, note: (v: T) => string = () => ''): Promise<T> => {
    try {
      const v = await run()
      lines.push('[ok] ' + name + note(v))
      return v
    } catch (e) {
      lines.push('[fail] ' + name + ': ' + (e as Error).message)
      throw e
    }
  }
  let ok = false
  try {
    await step(t('Test Chrome', '테스트용 Chrome'), d.chrome, (v) =>
      v === 'launched' ? t(': launched', ': 새로 띄움') : t(': already open', ': 이미 떠 있음'),
    )
    await step(
      t('Debugging connection', '디버깅 연결'),
      async () => {
        const name = await d.browser()
        if (!name) throw Error(t('no answer from the test Chrome', '테스트용 Chrome 이 답하지 않습니다'))
        return name
      },
      (name) => ': ' + name,
    )
    const c = (client = await step(t('Harness daemon', '하네스 데몬'), d.daemon))
    await step(t('Harness is in the test Chrome', '하네스가 테스트용 Chrome 에 연결됨'), async () => {
      tab = (await c.call('Target.createTarget', { url: PAGE })).targetId
      if ((await d.inChrome(tab!)) !== true)
        throw Error(
          t(
            'it is connected to another Chrome. Stop the harness daemon (section 6 of the operation runbook) and run /bqa-doctor again',
            '다른 Chrome 에 연결돼 있습니다. 하네스 데몬을 끝내고(운영 런북 §6) /bqa-doctor 를 다시 실행하세요',
          ),
        )
    })
    await step(t('Page opens and reacts to a click', '페이지가 열리고 클릭에 반응함'), async () => {
      const { sessionId } = await c.call('Target.attachToTarget', { targetId: tab, flatten: true })
      const read = async (expression: string) =>
        String((await c.call('Runtime.evaluate', { expression }, sessionId)).result?.value ?? '')
      const center =
        "(()=>{const b=document.querySelector('button')?.getBoundingClientRect();return b?(b.x+b.width/2)+','+(b.y+b.height/2):''})()"
      let at = ''
      for (let i = 0; i < 25 && !(at = await read(center)); i++) await d.sleep(200)
      const [x, y] = at.split(',').map(Number)
      if (!at) throw Error(t('the page did not open', '페이지가 열리지 않았습니다'))
      for (const type of ['mousePressed', 'mouseReleased'])
        await c.call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, sessionId)
      for (let i = 0; i < 10; i++) {
        if ((await read('document.title')) === 'clicked') return
        await d.sleep(200)
      }
      throw Error(t('the click had no effect', '클릭이 먹지 않았습니다'))
    })
    ok = true
  } catch {
    // 막힌 단계는 이미 적었다.
  }
  if (client && tab) await (client as Client).call('Target.closeTarget', { targetId: tab }).catch(() => {})
  ;(client as Client | null)?.close()
  lines.push(
    ok
      ? t('Ready: /bqa-start can be used on this computer.', '준비됨: 이 컴퓨터에서 /bqa-start 를 쓸 수 있습니다.')
      : t(
          'Not ready: fix the failed step, then run /bqa-doctor again.',
          '준비 안 됨: 실패한 단계를 해결한 뒤 /bqa-doctor 를 다시 실행하세요.',
        ),
  )
  return { ok, text: lines.join('\n') }
}
