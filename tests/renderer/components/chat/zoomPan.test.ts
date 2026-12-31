import { describe, it, expect } from 'vitest'
import { clampView, zoomAt, MAX_SCALE, MIN_SCALE } from '@/components/chat/zoomPan'

const img = { w: 800, h: 600 }
const win = { w: 1000, h: 800 }

describe('zoomPan', () => {
  it('以光标为锚点缩放，光标下的内容不动', () => {
    const v = zoomAt({ scale: 2, x: 0, y: 0 }, 3, { x: 100, y: -50 }, img, win)
    expect(v).toEqual({ scale: 3, x: -50, y: 25 })
  })

  it('缩放倍数有上下限', () => {
    expect(zoomAt({ scale: 4, x: 0, y: 0 }, 99, { x: 0, y: 0 }, img, win).scale).toBe(MAX_SCALE)
    expect(zoomAt({ scale: 1, x: 0, y: 0 }, 0.01, { x: 0, y: 0 }, img, win).scale).toBe(MIN_SCALE)
  })

  it('拖动不超过图片边缘', () => {
    expect(clampView({ scale: 2, x: 9999, y: -9999 }, img, win)).toEqual({ scale: 2, x: 300, y: -200 })
  })

  it('没放大或缩小时可在窗口内移动，不超出窗口', () => {
    expect(clampView({ scale: 1, x: 50, y: 50 }, img, win)).toEqual({ scale: 1, x: 50, y: 50 })
    expect(clampView({ scale: 0.5, x: 9999, y: -9999 }, img, win)).toEqual({ scale: 0.5, x: 300, y: -250 })
  })
})
