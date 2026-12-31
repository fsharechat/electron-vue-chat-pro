import { describe, it, expect, afterEach } from 'vitest'
import { mount, VueWrapper } from '@vue/test-utils'
import ImageViewer from '@/components/chat/ImageViewer.vue'

const images = [
  { id: 'a', src: 'http://x/a.png' },
  { id: 'b', src: 'http://x/b.png' },
  { id: 'c', src: 'http://x/c.png' },
]

let wrapper: VueWrapper
afterEach(() => wrapper?.unmount())

// 组件用 Teleport 渲染到 body,断言走 document
function q(sel: string) {
  return document.body.querySelector(sel) as HTMLElement | null
}

describe('ImageViewer', () => {
  it('显示起始图片与计数', () => {
    wrapper = mount(ImageViewer, { props: { images, startIndex: 1 } })
    expect(q('.iv-img')?.getAttribute('src')).toBe('http://x/b.png')
    expect(q('.iv-counter')?.textContent).toContain('2 / 3')
  })

  it('点击右侧按钮切到下一张;末张时右按钮消失', async () => {
    wrapper = mount(ImageViewer, { props: { images, startIndex: 1 } })
    q('.iv-next')!.click()
    await wrapper.vm.$nextTick()
    expect(q('.iv-img')?.getAttribute('src')).toBe('http://x/c.png')
    expect(q('.iv-next')).toBeNull()
  })

  it('方向键切换,ESC emit close', async () => {
    wrapper = mount(ImageViewer, { props: { images, startIndex: 1 } })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await wrapper.vm.$nextTick()
    expect(q('.iv-img')?.getAttribute('src')).toBe('http://x/a.png')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(wrapper.emitted('close')).toBeTruthy()
  })
  // jsdom 没有布局和 PointerEvent：手动给图片尺寸，用 MouseEvent 代替（窗口固定 1024×768）
  function mountSized() {
    wrapper = mount(ImageViewer, { props: { images, startIndex: 1 } })
    const img = q('.iv-img')!
    Object.defineProperty(img, 'offsetWidth', { value: 800 })
    Object.defineProperty(img, 'offsetHeight', { value: 600 })
    return img
  }
  async function fire(el: HTMLElement, type: string, x: number, y: number) {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    await wrapper.vm.$nextTick()
  }

  it('放大后可拖动，松手后停止，不触发关闭', async () => {
    const img = mountSized()
    await fire(img, 'dblclick', 512, 384)
    expect(img.style.transform).toBe('translate(0px, 0px) scale(2)')
    await fire(img, 'pointerdown', 500, 400)
    await fire(img, 'pointermove', 450, 430)
    expect(img.style.transform).toBe('translate(-50px, 30px) scale(2)')
    await fire(img, 'pointerup', 450, 430)
    await fire(img, 'pointermove', 300, 300)
    expect(img.style.transform).toBe('translate(-50px, 30px) scale(2)')
    expect(wrapper.emitted('close')).toBeFalsy()
  })

  it('没放大时也能拖动', async () => {
    const img = mountSized()
    await fire(img, 'pointerdown', 500, 400)
    await fire(img, 'pointermove', 450, 430)
    expect(img.style.transform).toBe('translate(-50px, 30px) scale(1)')
  })

  it('切换图片后缩放和位置复位', async () => {
    const img = mountSized()
    await fire(img, 'dblclick', 600, 400)
    q('.iv-next')!.click()
    await wrapper.vm.$nextTick()
    expect(q('.iv-img')!.style.transform).toBe('translate(0px, 0px) scale(1)')
  })
})
