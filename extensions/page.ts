import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Type } from 'typebox'
import { budget, clean, evidenceId, remember, type State } from './core.ts'
import { createCollector } from './diagnostics.ts'
import type { Session } from './session.ts'
import { own, required, string, textResult, type Call } from './shared.ts'
import type { TabControl } from './tab-control.ts'

const ACTIONS = ['click', 'type', 'select', 'check', 'key', 'scroll', 'drag']
// type 전에 포커스된 칸이 인증 · 결제 칸인지 읽기만 하는 고정 식. 페이지 상태를 바꾸지 않는다.
const FIELD_CHECK = `(() => {
  const e = document.activeElement
  if (!e || e === document.body) return 'none'
  const a = (k) => (e.getAttribute(k) || '').toLowerCase()
  const n = a('name') + ' ' + (e.id || '').toLowerCase()
  if (a('type') === 'password' || /password|one-time-code|cc-/.test(a('autocomplete')) ||
      /passw|pwd|otp|cvc|cvv|cardnum|card-number|ccnum/.test(n)) return 'sensitive'
  return 'ok'
})()`
interface Params {
  op: string
  ref?: string
  x?: number
  y?: number
  toX?: number
  toY?: number
  text?: string
  option?: string
  checked?: boolean
  key?: string
  deltaY?: number
}
interface Image {
  type: 'image'
  mimeType: string
  data: string
}
const needRef = (ref?: string) => {
  if (!ref || !/^e\d+$/.test(ref)) throw Error('A ref (e + number) from observe is required')
  return ref
}
const textOf = (r: any, separator: string): string | undefined =>
  r.content
    ?.filter((c: any) => c.type === 'text')
    .map((c: any) => c.text)
    .join(separator)

/** 화면을 읽고, 증거로 쓸 관찰 ID 를 붙인다. */
async function observe(q: Session, s: State, call: Call): Promise<string> {
  const r = await call('browser_snapshot', {
    maxNodes: 160,
    interestingOnly: true,
    includeScreenshot: false,
    format: 'outline',
  })
  const output = clean(
    r.content
      .filter((c: any) => c.type === 'text')
      .map((c: any) => c.text)
      .join('\n'),
    7000,
  )
  const id = evidenceId(output)
  remember(s, id)
  q.store.event(s, 'observation', { id, chars: output.length })
  return 'Observation ID: ' + id + '\n' + output
}
/** 스크린샷을 실행 기록에 저장한다. */
async function screenshot(q: Session, s: State, call: Call): Promise<{ output: string; image: Image }> {
  const r = await call('browser_screenshot', { format: 'jpeg', quality: 65, maxDim: 1100, fullPage: false })
  let image = r.content.find((c: any) => c.type === 'image')
  if (!image) {
    const d = r.details as any
    if (typeof d?.path !== 'string' || !['jpeg', 'png'].includes(d.format))
      throw Error('The harness returned no screenshot path')
    const raw = readFileSync(d.path)
    if (raw.length > 5_000_000) throw Error('The image is too large')
    image = {
      type: 'image',
      mimeType: d.format === 'png' ? 'image/png' : 'image/jpeg',
      data: raw.toString('base64'),
    }
  }
  if (!['image/jpeg', 'image/png'].includes(image.mimeType)) throw Error('Unsupported image format')
  const bytes = Buffer.from(image.data, 'base64')
  if (bytes.length > 5_000_000) throw Error('The image is too large')
  const name = 'shot-' + Date.now() + '.' + (image.mimeType === 'image/png' ? 'png' : 'jpg')
  const dir = join(q.store.dir(s), 'screenshots')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, name), bytes, { mode: 0o600 })
  remember(s, 'screenshots/' + name)
  const output = 'Evidence: screenshots/' + name + '\n' + clean(textOf(r, ' '), 400)
  return { output, image }
}
/** 페이지를 조작하고 모델에 알릴 결과를 돌려준다. */
async function act(p: Params, call: Call): Promise<string> {
  let output = ''
  if (p.op === 'click') {
    const ref = p.ref
    if (ref && !/^e\d+$/.test(ref)) throw Error('A valid snapshot ref is required')
    if (!ref && !(Number.isFinite(p.x) && Number.isFinite(p.y) && p.x! >= 0 && p.y! >= 0))
      throw Error('A ref or coordinates are required')
    await call('browser_click', ref ? { ref } : { x: p.x, y: p.y })
    output = 'Clicked. Verify the result with observe.'
  } else if (p.op === 'key') {
    if (!p.key || !/^(Enter|Escape|Tab|Space|Arrow(Up|Down|Left|Right)|[a-zA-Z0-9])$/.test(p.key))
      throw Error('Only an allowed single key can be pressed')
    await call('browser_press_key', { key: p.key })
    output = 'Key pressed. Check with observe.'
  } else if (p.op === 'type') {
    const ref = needRef(p.ref)
    if (typeof p.text !== 'string') throw Error('text is required')
    const text = p.text.replace(/[\x00-\x1f\x7f]/g, '')
    await call('browser_focus', { ref })
    const r = await call('browser_execute_js', { expression: FIELD_CHECK })
    const kind = textOf(r, '')?.trim()
    if (kind !== '"ok"')
      throw Error(
        kind === '"sensitive"'
          ? 'Not typed: this is a credential or payment field. Pause and leave it to the user.'
          : 'This field cannot be typed into. Check the ref with observe.',
      )
    const t = await call('browser_type', { ref, text })
    output = clean(textOf(t, ' '), 300) || 'Typed.'
    output += ' Verify the result with observe.'
  } else if (p.op === 'select') {
    const ref = needRef(p.ref)
    if (!p.option) throw Error('option (the visible item name) is required')
    await call('browser_select_option', { ref, label: p.option })
    output = 'Selected. Check with observe.'
  } else if (p.op === 'check') {
    const ref = needRef(p.ref)
    if (typeof p.checked !== 'boolean') throw Error('checked (true/false) is required')
    await call('browser_set_checked', { ref, checked: p.checked })
    output = 'Checked state changed. Check with observe.'
  } else if (p.op === 'drag') {
    const pts = [p.x, p.y, p.toX, p.toY]
    if (!pts.every((v) => Number.isFinite(v) && v! >= 0)) throw Error('x, y, toX, and toY are required')
    await call('browser_drag_and_drop', { startX: p.x, startY: p.y, endX: p.toX, endY: p.toY })
    output = 'Dragged. Verify the result with observe.'
  } else if (p.op === 'scroll') {
    await call('browser_scroll', { deltaY: Math.max(-800, Math.min(800, p.deltaY ?? 400)) })
    output = 'Scrolled. Check with observe.'
  }
  return output
}

/** 화면을 보고 조작하는 모델용 도구 */
export function registerPage(q: Session, tab: TabControl) {
  const { pi } = q
  const collect = createCollector(q)
  let busy = false
  // Keep raw browser tools callable via nested API, but not visible to the model during QA.
  pi.registerTool({
    name: own[0],
    label: 'Browser QA page',
    description:
      'QA UI only: open, observe, click, type, select, check, key, scroll, drag, screenshot, diagnostics. Open before other actions; use a recent snapshot ref or CSS-pixel coordinates. type/select/check need ref; drag needs x,y,toX,toY. Site dialogs are closed automatically: alert is accepted, confirm/prompt/leave-page are dismissed; pass dialog "accept" with an action to accept the one it opens.',
    defaultActive: false,
    executionMode: 'sequential',
    exposure: 'model-only',
    reachesTools: () => required,
    prepareLoadout: (l) => ({
      hiddenDeclarations: l.declared.filter((t) => required.includes(t.name)).map((t) => t.name),
    }),
    parameters: Type.Object({
      op: Type.Union(
        [
          'open',
          'observe',
          'click',
          'type',
          'select',
          'check',
          'key',
          'scroll',
          'drag',
          'screenshot',
          'diagnostics',
        ].map((x) => Type.Literal(x)),
      ),
      ref: Type.Optional(string(30)),
      x: Type.Optional(Type.Number()),
      y: Type.Optional(Type.Number()),
      toX: Type.Optional(Type.Number()),
      toY: Type.Optional(Type.Number()),
      text: Type.Optional(string(200)),
      option: Type.Optional(string(100)),
      checked: Type.Optional(Type.Boolean()),
      key: Type.Optional(string(30)),
      deltaY: Type.Optional(Type.Number()),
      dialog: Type.Optional(Type.Literal('accept')),
    }),
    async execute(_id, p, signal, _up, ctx) {
      if (busy) return textResult('Another browser operation is in progress')
      busy = true
      let restoreAddress: (() => void) | null = null
      try {
        const s = q.active()
        // 수락은 요청한 행동에서 다음 조작 전까지만 유효하다.
        tab.acceptNext = false
        restoreAddress = await tab.bypass()
        const call: Call = async (name, args) => {
          if (signal?.aborted) throw Error('Aborted')
          const r = await ctx.executeTool(name, args, { signal })
          if (r.isError) throw Error(name + ' failed: ' + clean(textOf(r.result, ' '), 180))
          return r.result
        }
        let output = '',
          image: Image | undefined
        if (p.op === 'open') output = await tab.open(s, call)
        else {
          if (!s.targetId) throw Error('Run open first')
          await tab.verify(s, call)
          if (ACTIONS.includes(p.op)) tab.acceptNext = p.dialog === 'accept'
          if (p.op === 'observe') output = await observe(q, s, call)
          else if (p.op === 'screenshot') ({ output, image } = await screenshot(q, s, call))
          else if (p.op === 'diagnostics') {
            output = JSON.stringify(await collect(s, call))
            q.store.event(s, 'diagnostics', { sample: output })
          } else output = await act(p, call)
          if (ACTIONS.includes(p.op)) {
            // 행동 직후 자동 수집. 진단 실패는 행동 실패로 세지 않는다.
            try {
              const d = await collect(s, call)
              q.store.event(s, 'diagnostics', { auto: true, sample: JSON.stringify(d) })
              if (d.errors || d.failed)
                output +=
                  ' New console errors: ' +
                  d.errors +
                  ', failed responses: ' +
                  d.failed +
                  '. Check the cause and record a bug if needed.'
            } catch {}
          }
        }
        s.actions++
        s.failures = 0
        q.save()
        q.store.event(s, 'browser', { op: p.op, ok: true, ref: p.ref ?? null })
        if (restoreAddress) tab.keepBypass()
        output += tab.popupText()
        return { content: [{ type: 'text' as const, text: output }, ...(image ? [image] : [])], details: {} }
      } catch (e) {
        const { state } = q
        if (state && q.lock && state.status === 'running') {
          state.actions++
          state.failures++
          state.note = clean((e as Error).message, 200)
          q.save()
          q.store.event(state, 'browser_error', { op: p.op, error: state.note })
          if (budget(state)) q.finish('paused', budget(state)!)
        }
        return textResult('QA error: ' + clean((e as Error).message, 300) + tab.popupText())
      } finally {
        restoreAddress?.()
        busy = false
      }
    },
  })
}
