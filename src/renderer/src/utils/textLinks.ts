// 消息正文里的日期时间、电话号码 / 长数字（取票码、验证码）自动加下划线，
// 对齐 Android 端 autoLink 与 iOS 端 TextLinkDetector。网址由 marked 的 GFM
// 自动链接处理，这里不重复识别。

export type TextLinkKind = 'date' | 'number'

export interface TextLinkMatch {
  start: number
  end: number
  text: string
  kind: TextLinkKind
}

// 少于 5 位的数字（「2张」「3小时」「7排8座」）不标
const MIN_NUMBER_DIGITS = 5
const MAX_NUMBER_DIGITS = 20

const DATE_PATTERNS = [
  // 2026-12-19 / 2026/12/19 / 2026.12.19 / 2026年12月19日，可带 14:05(:30)
  /(?<!\d)\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?(?:\s?\d{1,2}[:：]\d{2}(?:[:：]\d{2})?)?(?!\d)/g,
  // 12月19日 / 12月19号，可带时间
  /(?<!\d)\d{1,2}月\d{1,2}[日号](?:\s?\d{1,2}[:：]\d{2})?/g,
  // 单独的时间 14:05 / 14:05:30
  /(?<![\d:：])\d{1,2}[:：]\d{2}(?:[:：]\d{2})?(?![\d:：])/g,
]

// 可带 + 前缀，中间可用 - 分隔；前后紧挨英文字母 / 数字的不算（v2.0.28、abc20028）
const NUMBER_PATTERN = /(?<![0-9A-Za-z_.+])\+?\d(?:-?\d)+(?![0-9A-Za-z_])/g

export function detectTextLinks(text: string): TextLinkMatch[] {
  const matches: TextLinkMatch[] = []
  const overlaps = (start: number, end: number) => matches.some((m) => start < m.end && m.start < end)

  for (const pattern of DATE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const start = m.index ?? 0
      const end = start + m[0].length
      if (!overlaps(start, end)) matches.push({ start, end, text: m[0], kind: 'date' })
    }
  }
  for (const m of text.matchAll(NUMBER_PATTERN)) {
    const start = m.index ?? 0
    const end = start + m[0].length
    const digits = m[0].replace(/\D/g, '').length
    if (digits < MIN_NUMBER_DIGITS || digits > MAX_NUMBER_DIGITS) continue
    if (!overlaps(start, end)) matches.push({ start, end, text: m[0], kind: 'number' })
  }
  return matches.sort((a, b) => a.start - b.start)
}

// 链接、代码里的内容不处理
const SKIP_TAGS = new Set(['A', 'CODE', 'PRE', 'SCRIPT', 'STYLE'])

/** 在渲染好的 HTML 里，把识别到的日期 / 数字包成 `<span class="text-link">`。 */
export function decorateTextLinks(html: string): string {
  if (!/\d/.test(html)) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const textNodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let parent = node.parentElement
    let skip = false
    while (parent) {
      if (SKIP_TAGS.has(parent.tagName)) { skip = true; break }
      parent = parent.parentElement
    }
    if (!skip) textNodes.push(node as Text)
  }
  for (const node of textNodes) {
    const text = node.data
    const matches = detectTextLinks(text)
    if (matches.length === 0) continue
    const fragment = document.createDocumentFragment()
    let cursor = 0
    for (const m of matches) {
      if (m.start > cursor) fragment.append(text.slice(cursor, m.start))
      const span = document.createElement('span')
      span.className = 'text-link'
      span.dataset.kind = m.kind
      span.title = '点击复制'
      span.textContent = m.text
      fragment.append(span)
      cursor = m.end
    }
    if (cursor < text.length) fragment.append(text.slice(cursor))
    node.replaceWith(fragment)
  }
  return template.innerHTML
}
