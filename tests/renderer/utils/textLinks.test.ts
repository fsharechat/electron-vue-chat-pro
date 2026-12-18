import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { detectTextLinks, decorateTextLinks } from '@/utils/textLinks'
import MarkdownText from '@/components/chat/MarkdownText.vue'

const TICKET = '【星享福】2026-12-19 14:05横店电影城（珠海高新宝龙店）《复仇者联盟5》6号激光厅（免费停车3小时）(7排8座、7排9座)2张票已定,请凭取票码:008953,验证码:742632到影院取票机或者柜台取票'

const texts = (s: string) => detectTextLinks(s).map((m) => m.text)

describe('detectTextLinks', () => {
  it('取票短信：日期时间、取票码、验证码，与 Android 一致', () => {
    expect(detectTextLinks(TICKET).map((m) => [m.text, m.kind])).toEqual([
      ['2026-12-19 14:05', 'date'],
      ['008953', 'number'],
      ['742632', 'number'],
    ])
  })

  it('不到 5 位的数字不标', () => {
    expect(texts('12点46的时候就已经到了，2张票，3小时，1234')).toEqual([])
  })

  it('电话号码', () => {
    expect(texts('打 13800138000 或 138-0013-8000 或+8613800138000')).toEqual(['13800138000', '138-0013-8000', '+8613800138000'])
  })

  it('日期与时间', () => {
    expect(texts('2026年12月19日 9:30见，12月20号也行，或 18:36')).toEqual(['2026年12月19日 9:30', '12月20号', '18:36'])
  })

  it('紧挨英文字母的数字不标', () => {
    expect(texts('版本 v2.0.28 构建 abc20028')).toEqual([])
  })
})

describe('decorateTextLinks', () => {
  it('链接与代码里的数字不处理', () => {
    const html = '<p><a href="https://a.com/1234567">https://a.com/1234567</a> <code>1234567</code> 1234567</p>'
    const out = decorateTextLinks(html)
    expect(out.match(/class="text-link"/g)?.length).toBe(1)
    expect(out).toContain('<code>1234567</code>')
  })
})

describe('MarkdownText 识别日期与号码', () => {
  it('渲染下划线 span，点击复制', async () => {
    const writes: string[] = []
    Object.assign(window, { electronAPI: { writeTextToClipboard: (t: string) => { writes.push(t) } } })
    const wrapper = mount(MarkdownText, { props: { content: TICKET } })
    const spans = wrapper.findAll('.text-link')
    expect(spans.map((s) => s.text())).toEqual(['2026-12-19 14:05', '008953', '742632'])
    await spans[1].trigger('click')
    expect(writes).toEqual(['008953'])
    expect(spans[1].classes()).toContain('copied')
  })

  it('流式输出中不识别', () => {
    const wrapper = mount(MarkdownText, { props: { content: TICKET, streaming: true } })
    expect(wrapper.findAll('.text-link').length).toBe(0)
  })
})
