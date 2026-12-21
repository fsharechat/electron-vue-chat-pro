import { describe, it, expect } from 'vitest'
import { buildQuote, canQuote, encodeQuote, parseQuote, quoteDigest, QUOTE_DIGEST_MAX } from '@/websocket/message/quote'
import TextMessageContent from '@/websocket/message/textMessageContent'

const sent = (content: any, extra: any = {}) => ({
  messageId: 'm1', messageUid: '1234567890123456789', from: 'u1', status: 3, content, ...extra
})

describe('quoteDigest', () => {
  it('文本：折叠空白，超长截断', () => {
    expect(quoteDigest({ type: 1, searchableContent: ' 你好\n\n世界 ' })).toBe('你好 世界')
    const long = 'a'.repeat(QUOTE_DIGEST_MAX + 10)
    expect(quoteDigest({ type: 1, searchableContent: long })).toBe('a'.repeat(QUOTE_DIGEST_MAX) + '…')
  })

  it('按码点截断，不切坏 emoji', () => {
    const text = '😀'.repeat(QUOTE_DIGEST_MAX + 1)
    expect(quoteDigest({ type: 1, searchableContent: text })).toBe('😀'.repeat(QUOTE_DIGEST_MAX) + '…')
  })

  it('非文本消息显示类型', () => {
    expect(quoteDigest({ type: 2, content: '{"duration":5}' })).toBe('[语音] 5"')
    expect(quoteDigest({ type: 2, content: '' })).toBe('[语音]')
    expect(quoteDigest({ type: 3 })).toBe('[图片]')
    expect(quoteDigest({ type: 4, searchableContent: '公司' })).toBe('[位置] 公司')
    expect(quoteDigest({ type: 5, searchableContent: '[文件] 合同.pdf' })).toBe('[文件] 合同.pdf')
    expect(quoteDigest({ type: 6 })).toBe('[视频]')
  })
})

describe('canQuote', () => {
  it('已发送的普通消息可以引用', () => {
    expect(canQuote(sent({ type: 1, searchableContent: 'hi' }))).toBe(true)
    expect(canQuote(sent({ type: 3 }))).toBe(true)
  })

  it('发送中、发送失败、没有 messageUid 的不能引用', () => {
    expect(canQuote(sent({ type: 1 }, { status: 0 }))).toBe(false)
    expect(canQuote(sent({ type: 1 }, { status: 2 }))).toBe(false)
    expect(canQuote(sent({ type: 1 }, { messageUid: '0' }))).toBe(false)
    expect(canQuote(sent({ type: 1 }, { messageUid: undefined }))).toBe(false)
  })

  it('通知、撤回提示、通话记录、AI 流式消息不能引用', () => {
    expect(canQuote(sent({ type: 80 }))).toBe(false)
    expect(canQuote(sent({ type: 90 }))).toBe(false)
    expect(canQuote(sent({ type: 105 }))).toBe(false)
    expect(canQuote(sent({ type: 400 }))).toBe(false)
    expect(canQuote(sent({ type: 1 }, { streaming: true }))).toBe(false)
  })
})

describe('encodeQuote / parseQuote', () => {
  it('往返一致，messageUid 保持字符串不丢精度', () => {
    const q = buildQuote(sent({ type: 1, searchableContent: '显示账单' }), '杨文婷')!
    const raw = encodeQuote(q)
    expect(JSON.parse(raw)).toEqual({
      quote: { u: '1234567890123456789', i: 'u1', n: '杨文婷', d: '显示账单', t: 1 }
    })
    expect(parseQuote(raw)).toEqual(q)
  })

  it('不是引用格式时返回 null', () => {
    expect(parseQuote(undefined)).toBeNull()
    expect(parseQuote('')).toBeNull()
    expect(parseQuote('123')).toBeNull()
    expect(parseQuote('{"quote":')).toBeNull()
    expect(parseQuote('{"quote":{"i":"u1"}}')).toBeNull()
  })

  it('其他端写成 number 的 messageUid 也能读', () => {
    expect(parseQuote('{"quote":{"u":42,"i":"u1","n":"a","d":"b","t":3}}')?.messageUid).toBe('42')
  })
})

describe('TextMessageContent 带引用', () => {
  it('引用写入 payload.content，正文仍在 searchableContent', () => {
    const q = buildQuote(sent({ type: 3 }), '张三')!
    const payload = new TextMessageContent('看这张', 0, [], q).encode()
    expect(payload.searchableContent).toBe('看这张')
    expect(parseQuote(payload.content)).toEqual(q)

    const decoded = new TextMessageContent('') as any
    decoded.decode(payload)
    expect(decoded.content).toBe('看这张')
    expect(decoded.quote).toEqual(q)
  })

  it('不带引用时 content 不写入，解码出 null', () => {
    const payload = new TextMessageContent('hi').encode()
    expect(payload.content).toBeUndefined()
    const decoded = new TextMessageContent('') as any
    decoded.decode(payload)
    expect(decoded.quote).toBeNull()
  })
})
