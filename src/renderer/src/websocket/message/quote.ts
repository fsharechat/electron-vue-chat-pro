/**
 * 消息引用
 *
 * 引用信息放在文本消息（type=1）MessageContent 的 `content` 字段里，JSON 格式（四端一致）：
 *   {"quote":{"u":"<原消息 messageUid>","i":"<原发送者 uid>","n":"<发送者显示名>","d":"<摘要>","t":<原消息 type>}}
 *
 * - 只有文本消息能带引用：其他类型的 content 已被占用（文件大小、位置 JSON、语音/视频时长）
 * - u 用字符串：messageUid 是 64 位 long，JS number 会丢精度
 * - 存的是快照，显示时不依赖原消息是否在本地
 * - 旧版本只读 searchableContent，收到带引用的消息会显示成普通文本
 */

export interface QuoteInfo {
  /** 原消息 messageUid */
  messageUid: string
  /** 原消息发送者 uid */
  userId: string
  /** 原消息发送者显示名（引用时的快照） */
  userDisplayName: string
  /** 原消息摘要 */
  digest: string
  /** 原消息类型 */
  contentType: number
}

/** 摘要最长字数 */
export const QUOTE_DIGEST_MAX = 100

/** 可被引用的消息类型：用户发出的普通消息；通知、撤回提示、通话记录不可引用 */
const QUOTABLE_TYPES = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9])

const FILE_NAME_PREFIX = '[文件] '

function truncate(text: string, max = QUOTE_DIGEST_MAX): string {
  const chars = Array.from(text) // 按码点截断，避免把 emoji 切成半个
  return chars.length > max ? chars.slice(0, max).join('') + '…' : text
}

function readDuration(content: any): number {
  try {
    const d = Number(JSON.parse(content?.content || '{}').duration)
    return Number.isFinite(d) && d > 0 ? Math.round(d) : 0
  } catch {
    return 0
  }
}

/** 原消息内容（ProtoMessageContent）→ 引用摘要 */
export function quoteDigest(content: any): string {
  const text: string = content?.searchableContent || ''
  switch (content?.type) {
    case 1:
    case 9:
      return truncate(text.replace(/\s+/g, ' ').trim())
    case 2: {
      const d = readDuration(content)
      return d > 0 ? `[语音] ${d}"` : '[语音]'
    }
    case 3:
      return '[图片]'
    case 4:
      return text ? truncate(`[位置] ${text}`) : '[位置]'
    case 5: {
      const name = text.startsWith(FILE_NAME_PREFIX) ? text.slice(FILE_NAME_PREFIX.length) : text
      return name ? truncate(`[文件] ${name}`) : '[文件]'
    }
    case 6:
      return '[视频]'
    case 7:
      return '[动态表情]'
    case 8:
      return text ? truncate(`[链接] ${text}`) : '[链接]'
    default:
      return '[消息]'
  }
}

/** 这条消息能否被引用：类型可引用，且已发送成功拿到了 messageUid */
export function canQuote(msg: any): boolean {
  if (!msg || msg.streaming) return false
  if (!QUOTABLE_TYPES.has(msg.content?.type)) return false
  if (msg.status === 0 || msg.status === 2) return false // 发送中 / 发送失败
  const uid = msg.messageUid
  return uid !== undefined && uid !== null && String(uid) !== '' && String(uid) !== '0'
}

/** 从一条消息生成引用快照；不能引用时返回 null */
export function buildQuote(msg: any, userDisplayName: string): QuoteInfo | null {
  if (!canQuote(msg)) return null
  return {
    messageUid: String(msg.messageUid),
    userId: msg.from,
    userDisplayName: userDisplayName || msg.from,
    digest: quoteDigest(msg.content),
    contentType: msg.content.type
  }
}

/** QuoteInfo → 写入 payload.content 的字符串 */
export function encodeQuote(quote: QuoteInfo): string {
  return JSON.stringify({
    quote: {
      u: quote.messageUid,
      i: quote.userId,
      n: quote.userDisplayName,
      d: quote.digest,
      t: quote.contentType
    }
  })
}

/** payload.content → QuoteInfo；不是引用格式（空、非 JSON、缺字段）返回 null */
export function parseQuote(content: unknown): QuoteInfo | null {
  if (typeof content !== 'string' || !content.includes('"quote"')) return null
  try {
    const q = JSON.parse(content)?.quote
    if (!q || typeof q !== 'object') return null
    if (q.u === undefined || q.u === null || q.u === '') return null
    return {
      messageUid: String(q.u),
      userId: typeof q.i === 'string' ? q.i : '',
      userDisplayName: typeof q.n === 'string' ? q.n : '',
      digest: typeof q.d === 'string' ? q.d : '',
      contentType: Number.isFinite(Number(q.t)) ? Number(q.t) : 1
    }
  } catch {
    return null
  }
}
