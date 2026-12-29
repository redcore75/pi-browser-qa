import { clean, pathOf, type State } from './core.ts'
import type { Session } from './session.ts'
import type { Call } from './shared.ts'
import { MARK_ID } from './tab-mark.ts'

export function createCollector(q: Session) {
  let lastCollect = 0
  /** 직전 수집 이후(최대 15초)의 콘솔 · 네트워크 표본을 읽어 신호로 남긴다. */
  return async function collect(s: State, call: Call) {
    const now = Date.now()
    const sinceMs = Math.max(1000, Math.min(15000, lastCollect ? now - lastCollect : 15000))
    lastCollect = now
    const c = await call('browser_console', { levels: ['error', 'warn'], sinceMs, limit: 15 })
    const n = await call('browser_network_requests', { sinceMs, limit: 30, includeResponseBodies: false })
    // 탭 표시 아이콘을 사이트의 CSP 가 막아 생긴 오류는 사이트 결함이 아니므로 뺀다.
    const cs: any[] = ((c.details as any)?.records ?? []).filter(
        (r: any) => !String(r.text ?? r.message ?? '').includes(MARK_ID),
      ),
      ns: any[] = (n.details as any)?.requests ?? []
    const failed = ns.filter((r) => r.failed || Number(r.status) >= 400)
    for (const r of cs)
      q.store.signal(
        s,
        'console',
        [String(r.level ?? 'unknown'), clean(r.text ?? r.message ?? '', 120)].filter(Boolean).join(': '),
      )
    for (const r of failed)
      q.store.signal(
        s,
        'network',
        [String(r.status ?? 'failed'), r.method ? String(r.method) : '', r.url ? pathOf(String(r.url)) : '']
          .filter(Boolean)
          .join(' '),
      )
    const times = ns
      .map((r) => r.durationMs)
      .filter((v) => typeof v === 'number' && Number.isFinite(v))
      .sort((a: number, b: number) => a - b)
    return {
      windowMs: sinceMs,
      console: cs.length,
      errors: cs.filter((r) => r.level === 'error').length,
      networkSample: ns.length,
      failed: failed.length,
      medianMs: times.length ? times[Math.floor(times.length / 2)] : null,
      coverage: 'bounded sample since last collection',
    }
  }
}
