// 大图查看的缩放 / 拖动计算。偏移量 x、y 以窗口中心为原点（图片在 scale=1 时居中）

export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
export interface View extends Point { scale: number }

export const MIN_SCALE = 0.2
export const MAX_SCALE = 5

// 图片比窗口大时可拖到边缘对齐窗口边缘，比窗口小时可在窗口内移动
export function clampView(view: View, img: Size, win: Size): View {
  const clamp = (v: number, i: number, s: number) => {
    const max = Math.abs(i * view.scale - s) / 2
    return Math.min(max, Math.max(-max, v))
  }
  return { scale: view.scale, x: clamp(view.x, img.w, win.w), y: clamp(view.y, img.h, win.h) }
}

// 以光标位置（相对窗口中心）为锚点缩放，光标下的内容保持不动
export function zoomAt(view: View, scale: number, at: Point, img: Size, win: Size): View {
  const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
  const k = next / view.scale
  return clampView({ scale: next, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k }, img, win)
}
