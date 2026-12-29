import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { MARK_ID, MARK_MS, markTab, unmarkTab } from '../extensions/tab-mark.ts'

/** 표시 식이 쓰는 만큼만 흉내 낸 문서. */
function page(title: string, rels: string[] = [], readyState = 'complete') {
  const links: any[] = []
  const link = (rel = '') => {
    const l: any = { rel, id: '', href: '', dataset: {}, remove: () => links.splice(links.indexOf(l), 1) }
    return l
  }
  for (const rel of rels) links.push(link(rel))
  const timers = new Map<number, { f: () => void; ms: number }>()
  const ready: (() => void)[] = []
  let next = 1
  const document: any = {
    title,
    readyState,
    head: { append: (l: any) => links.push(l) },
    createElement: () => link(),
    getElementById: (id: string) => links.find((l) => l.id === id) ?? null,
    querySelectorAll: () => links,
    addEventListener: (_: string, f: () => void) => ready.push(f),
  }
  const window: any = {}
  const box = {
    window,
    document,
    setTimeout: (f: () => void, ms: number) => (timers.set(next, { f, ms }), next++),
    clearTimeout: (id: number) => timers.delete(id),
  }
  return { document, links, timers, ready, run: (code: string) => runInNewContext(code, box) }
}
const icons = (p: ReturnType<typeof page>) => p.links.filter((l) => l.rel.split(' ').includes('icon'))

test('mark replaces the icon and prefixes the title once; unmark restores both', () => {
  const p = page('Google', ['shortcut icon', 'stylesheet'])
  p.run(markTab)
  p.run(markTab)
  assert.equal(p.document.title, '[QA] Google')
  assert.deepEqual(
    icons(p).map((l) => l.id),
    [MARK_ID],
  )
  assert.match(icons(p)[0].href, /^data:image\/svg\+xml/)
  assert.equal(p.timers.size, 1)
  p.run(unmarkTab)
  assert.equal(p.document.title, 'Google')
  assert.deepEqual(
    p.links.map((l) => l.rel),
    ['shortcut icon', 'stylesheet'],
  )
  assert.equal(p.timers.size, 0)
})
test('mark follows a title and icon the site changed, and keeps the new title on unmark', () => {
  const p = page('Home', ['icon'])
  p.run(markTab)
  p.document.title = 'Cart (2)'
  p.links.push({ rel: 'icon', id: '', dataset: {} })
  p.run(markTab)
  assert.equal(p.document.title, '[QA] Cart (2)')
  assert.equal(icons(p).length, 1)
  p.run(unmarkTab)
  assert.equal(p.document.title, 'Cart (2)')
  assert.equal(icons(p).length, 2)
})
test('mark replaces the harness marker instead of stacking on it', () => {
  const p = page('\u{1F7E2} [QA] Home')
  p.run(markTab)
  assert.equal(p.document.title, '[QA] Home')
})
test('mark expires by itself when no operation refreshes it', () => {
  const p = page('Home', ['icon'])
  p.run(markTab)
  const [timer] = p.timers.values()
  assert.equal(timer.ms, MARK_MS)
  timer.f()
  assert.equal(p.document.title, 'Home')
  assert.deepEqual(
    icons(p).map((l) => l.id),
    [''],
  )
})
test('mark waits for the document so that the site title is not replaced', () => {
  const p = page('', [], 'loading')
  p.run(markTab)
  assert.equal(p.document.title, '')
  p.document.title = 'Loaded'
  p.document.readyState = 'interactive'
  p.ready[0]()
  assert.equal(p.document.title, '[QA] Loaded')
})
test('unmark leaves an unmarked page alone', () => {
  const p = page('Home', ['icon'])
  p.run(unmarkTab)
  assert.equal(p.document.title, 'Home')
  assert.equal(icons(p).length, 1)
})
test('unmark still restores the title and icons when the site removed or changed the mark', () => {
  const p = page('Home', ['icon'])
  p.run(markTab)
  const mark = p.document.getElementById(MARK_ID)
  mark.href = '/badge.png'
  p.run(markTab)
  assert.match(mark.href, /^data:/)
  mark.remove()
  p.run(unmarkTab)
  assert.equal(p.document.title, 'Home')
  assert.equal(icons(p).length, 1)
})
