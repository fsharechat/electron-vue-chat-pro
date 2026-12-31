<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { clampView, zoomAt, type View } from './zoomPan'

const props = defineProps<{
  images: { id: string; src: string }[]
  startIndex: number
}>()

const emit = defineEmits<{ (e: 'close'): void }>()

const index = ref(Math.min(Math.max(props.startIndex, 0), props.images.length - 1))
const view = ref<View>({ scale: 1, x: 0, y: 0 })
const imgRef = ref<HTMLImageElement>()
const dragging = ref(false)
const current = computed(() => props.images[index.value])

const imgSize = () => ({ w: imgRef.value?.offsetWidth ?? 0, h: imgRef.value?.offsetHeight ?? 0 })
const winSize = () => ({ w: window.innerWidth, h: window.innerHeight })

function resetView() {
  dragging.value = false
  view.value = { scale: 1, x: 0, y: 0 }
}
function zoomTo(scale: number, e: MouseEvent) {
  const win = winSize()
  view.value = zoomAt(view.value, scale, { x: e.clientX - win.w / 2, y: e.clientY - win.h / 2 }, imgSize(), win)
}

function prev() {
  if (index.value > 0) {
    index.value--
    resetView()
  }
}
function next() {
  if (index.value < props.images.length - 1) {
    index.value++
    resetView()
  }
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') emit('close')
  else if (e.key === 'ArrowLeft') prev()
  else if (e.key === 'ArrowRight') next()
}
function onWheel(e: WheelEvent) {
  e.preventDefault()
  if (dragging.value || !e.deltaY) return
  zoomTo(view.value.scale * (e.deltaY < 0 ? 1.1 : 0.9), e)
}
function onDblclick(e: MouseEvent) {
  if (view.value.scale === 1) zoomTo(2, e)
  else resetView()
}

// 按住拖动，任何缩放倍数下都可以
let last = { x: 0, y: 0 }
function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return
  // 捕获后鼠标移出图片或窗口也能继续拖，松手时也不会误触遮罩的点击关闭
  imgRef.value?.setPointerCapture?.(e.pointerId)
  last = { x: e.clientX, y: e.clientY }
  dragging.value = true
}
function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return
  const { scale, x, y } = view.value
  view.value = clampView({ scale, x: x + e.clientX - last.x, y: y + e.clientY - last.y }, imgSize(), winSize())
  last = { x: e.clientX, y: e.clientY }
}
function onPointerEnd() {
  dragging.value = false
}
function onResize() {
  view.value = clampView(view.value, imgSize(), winSize())
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', onResize)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <Teleport to="body">
    <div class="iv-mask" @click.self="emit('close')" @wheel="onWheel">
      <img
        v-if="current"
        ref="imgRef"
        class="iv-img"
        :class="{ dragging }"
        draggable="false"
        :src="current.src"
        :style="{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }"
        @dblclick="onDblclick"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
      />
      <button v-if="index > 0" class="iv-nav iv-prev" @click.stop="prev">‹</button>
      <button v-if="index < images.length - 1" class="iv-nav iv-next" @click.stop="next">›</button>
      <button class="iv-close" @click.stop="emit('close')">×</button>
      <div class="iv-counter">{{ index + 1 }} / {{ images.length }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.iv-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: rgba(0, 0, 0, 0.85);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.iv-img {
  max-width: 90vw;
  max-height: 85vh;
  border-radius: 4px;
  transition: transform 0.15s ease-out;
  user-select: none;
  touch-action: none;
  cursor: grab;
}
/* 拖动时去掉过渡，图片才能跟手 */
.iv-img.dragging { cursor: grabbing; transition: none; }
.iv-nav {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 50%;
  background: var(--bg-float);
  color: var(--text-primary);
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}
.iv-nav:hover { background: var(--bg-elevated); }
.iv-prev { left: 24px; }
.iv-next { right: 24px; }
.iv-close {
  position: absolute;
  top: 16px;
  right: 20px;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: var(--bg-float);
  color: var(--text-primary);
  font-size: 20px;
  cursor: pointer;
}
.iv-close:hover { background: var(--bg-elevated); }
.iv-counter {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--font-mono);
  font-size: 12px;
  color: rgba(255, 255, 255, 0.85);
  background: rgba(0, 0, 0, 0.4);
  padding: 4px 12px;
  border-radius: var(--radius-pill);
}
</style>
