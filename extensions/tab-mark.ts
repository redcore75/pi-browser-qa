/**
 * QA 가 조작 중인 탭을 알아보게 하는 표시. 탭 아이콘을 바꾸고 제목 앞에 [QA] 를 붙인다.
 * 페이지 안에서 실행하는 고정 식이며 외부 값을 넣지 않는다. Pi 에 의존하지 않는다.
 */
export const MARK_ID = 'browser-qa-tab'
/** 마지막 조작 뒤 이 시간이 지나면 페이지가 스스로 표시를 지운다. 확장이 지우지 못하고 끝난 경우를 위한 것이다. */
export const MARK_MS = 5 * 60_000

const ICON =
  `data:image/svg+xml;id=${MARK_ID},` +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#e8590c"/><text x="16" y="22" font-family="sans-serif" font-size="17" font-weight="700" text-anchor="middle" fill="#fff">QA</text></svg>',
  )

// \u{1F7E2} 는 하네스가 탭을 전환할 때 제목 앞에 붙이는 표시다.
const script = (body: string) => `(() => {
  const id = '${MARK_ID}'
  const plain = () => document.title.replace(/^(?:\\u{1F7E2} ?|\\[QA\\] ?)+/u, '')
  const off = () => {
    clearTimeout(window.__browserQaTab)
    document.getElementById(id)?.remove()
    for (const l of document.querySelectorAll('link'))
      if (l.dataset.browserQaRel) {
        l.rel = l.dataset.browserQaRel
        delete l.dataset.browserQaRel
      }
    if (/^(?:\\u{1F7E2} ?)?\\[QA\\]/u.test(document.title)) document.title = plain()
  }
  const on = () => {
    if (!document.head) return
    for (const l of document.querySelectorAll('link'))
      if (l.id !== id && /(^|\\s)icon(\\s|$)/i.test(l.rel)) {
        l.dataset.browserQaRel = l.rel
        l.rel = 'browser-qa-original'
      }
    const icon = '${ICON}'
    let mark = document.getElementById(id)
    if (!mark) {
      mark = document.createElement('link')
      mark.id = id
      mark.rel = 'icon'
      mark.href = icon
      document.head.append(mark)
    } else if (mark.href !== icon) mark.href = icon
    const title = ('[QA] ' + plain()).trim()
    if (document.title !== title) document.title = title
    clearTimeout(window.__browserQaTab)
    window.__browserQaTab = setTimeout(off, ${MARK_MS})
  }
  ${body}
})()`

// 읽는 중에 제목을 바꾸면 사이트의 제목을 가리므로 문서를 다 읽은 뒤에 붙인다.
export const markTab = script(
  `if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', on, { once: true })
  else on()`,
)
export const unmarkTab = script('off()')
