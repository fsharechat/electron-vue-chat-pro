<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'

// 与 ConversationItem 同尺寸：头像 42 + 上下内边距 16 + 外边距 2
const ROW_HEIGHT = 60

const root = ref<HTMLElement | null>(null)
const rowCount = ref(12)
const left = ref(0)
const width = ref(0)
let observer: ResizeObserver | null = null

// 行数按可视高度铺满；扫光用 background-attachment: fixed，按面板在视口中的位置和宽度对齐，
// 所有灰条共用同一道高光，从面板左边扫到右边
function measure() {
  const el = root.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  rowCount.value = Math.max(1, Math.ceil(rect.height / ROW_HEIGHT) + 1)
  left.value = rect.left
  width.value = rect.width
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && root.value) {
    observer = new ResizeObserver(measure)
    observer.observe(root.value)
  }
  window.addEventListener('resize', measure)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', measure)
})

// 每行灰条长度略有变化，看起来更像真实列表
const NAME_WIDTHS = [38, 52, 30, 46, 34, 56, 42]
const PREVIEW_WIDTHS = [78, 62, 86, 70, 58, 82, 66]
</script>

<template>
  <div
    ref="root"
    class="conv-skeleton"
    role="status"
    aria-label="正在加载会话"
    :style="{ '--sk-left': left + 'px', '--sk-width': width + 'px' }"
  >
    <div v-for="i in rowCount" :key="i" class="sk-row">
      <div class="sk-bar sk-avatar"></div>
      <div class="sk-info">
        <div class="sk-top">
          <div class="sk-bar sk-name" :style="{ width: NAME_WIDTHS[i % NAME_WIDTHS.length] + '%' }"></div>
          <div class="sk-bar sk-time"></div>
        </div>
        <div class="sk-bar sk-preview" :style="{ width: PREVIEW_WIDTHS[i % PREVIEW_WIDTHS.length] + '%' }"></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conv-skeleton {
  --sk-base: var(--bg-float);
  --sk-shine: rgba(255, 255, 255, 0.08);
  height: 100%;
  overflow: hidden;
  pointer-events: none;
}
:global([data-theme="light"]) .conv-skeleton {
  --sk-shine: rgba(255, 255, 255, 0.85);
}
.sk-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 58px;
  padding: 0 12px;
  margin: 1px 8px;
}
.sk-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.sk-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.sk-bar {
  background-color: var(--sk-base);
  background-image: linear-gradient(90deg, transparent 0%, var(--sk-shine) 50%, transparent 100%);
  background-size: var(--sk-width) 100%;
  background-repeat: no-repeat;
  background-attachment: fixed;
  animation: sk-shimmer 1.4s ease-in-out infinite;
  border-radius: 6px;
}
.sk-avatar {
  flex-shrink: 0;
  width: 42px;
  height: 42px;
  border-radius: 50%;
}
.sk-name { height: 12px; }
.sk-time { flex-shrink: 0; width: 32px; height: 10px; }
.sk-preview { height: 10px; }

@keyframes sk-shimmer {
  from { background-position: calc(var(--sk-left) - var(--sk-width)) 0; }
  to   { background-position: calc(var(--sk-left) + var(--sk-width)) 0; }
}
@keyframes sk-pulse {
  0%, 100% { opacity: 1; }
  50%      { opacity: 0.55; }
}
@media (prefers-reduced-motion: reduce) {
  .sk-bar {
    background-image: none;
    animation: sk-pulse 1.6s ease-in-out infinite;
  }
}
</style>
