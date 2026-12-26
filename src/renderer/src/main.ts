import { createApp } from 'vue'
import { createPinia } from 'pinia'
import naive from 'naive-ui'
import App from './App.vue'
import router from './router'
import './styles/variables.css'
import './styles/reset.css'
import './styles/vibrancy.css'
import './styles/popup.css'
import { installConsoleTimestamp } from './websocket/utils/logger'

installConsoleTimestamp()

const isOverlay = new URLSearchParams(window.location.search).has('overlay')

// 仅 macOS 主窗口开启了毛玻璃（见 src/main/index.ts），其他平台保持纯色
if (!isOverlay && window.electronAPI?.platform === 'darwin') {
  document.documentElement.setAttribute('data-vibrancy', '')
}

const app = createApp(App)
app.use(createPinia())
if (!isOverlay) app.use(router)
app.use(naive)
app.mount('#app')
