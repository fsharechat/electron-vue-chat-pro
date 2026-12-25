<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useAuthStore } from '@/stores/useAuthStore'
import { useUIStore } from '@/stores/useUIStore'
import { useGroupCallStore } from '@/stores/useGroupCallStore'
import { useMessage } from 'naive-ui'
import AppSidebar from './AppSidebar.vue'
import AppTitleBar from './AppTitleBar.vue'
import GroupVideoCallModal from '@/components/group/GroupVideoCall.vue'
import SearchFriendDialog from '@/components/friend/SearchFriendDialog.vue'
import CreateGroup from '@/components/common/CreateGroup.vue'

const authStore = useAuthStore()
const uiStore = useUIStore()
// Initialize early so the GroupCallClient registers its message listener before any calls arrive
const groupCallStore = useGroupCallStore()
const message = useMessage()

// macOS 用系统红绿灯，不要标题栏，改由顶部隐形拖拽带负责拖动窗口
const isMac = window.electronAPI?.platform === 'darwin'

function onVisibility() { uiStore.visibilityChange(document.visibilityState) }

let offWindowFocusChange: (() => void) | undefined

onMounted(() => {
  window.electronAPI?.setLoggedIn(true)
  authStore.initData((isError, msg) => {
    if (isError) message.error(msg)
    else message.info(msg)
  })
  document.addEventListener('visibilitychange', onVisibility)
  offWindowFocusChange = window.electronAPI?.onWindowFocusChange(uiStore.setWindowFocused)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisibility)
  offWindowFocusChange?.()
})
</script>

<template>
  <div class="app-layout">
    <!-- 必须排在最前：拖拽区按 DOM 顺序叠加计算，后面的 no-drag 元素才能从中挖掉 -->
    <div v-if="isMac" class="drag-strip" />
    <AppSidebar class="sidebar" />
    <div class="app-content">
      <AppTitleBar v-if="!isMac" class="title-bar-row" />
      <div class="main">
        <router-view />
      </div>
    </div>
    <GroupVideoCallModal v-if="groupCallStore.showGroupCallDialog" />
    <SearchFriendDialog v-if="uiStore.showSearchFriendDialog" />
    <CreateGroup v-if="uiStore.showCreateGroupDialog" />
  </div>
</template>

<style scoped>
/* 高度不超过各页头部（最矮的会话列表头 54px），只做拖拽不参与点击 */
.drag-strip {
  position: absolute;
  inset: 0 0 auto 0;
  height: 48px;
  pointer-events: none;
  -webkit-app-region: drag;
}

/* 侧边栏独占整窗左侧一列，标题栏只覆盖右侧内容区 */
.app-layout {
  display: flex;
  flex-direction: row;
  width: 100vw;
  height: 100vh;
  background: var(--bg-base);
  overflow: hidden;
}
:global([data-vibrancy] .app-layout) { background: transparent; }

.app-content {
  background: var(--bg-base);
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.title-bar-row { width: 100%; }

.sidebar { flex-shrink: 0; }
.main { flex: 1; min-height: 0; overflow: hidden; }
</style>
