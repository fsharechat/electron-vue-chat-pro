import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('benz-amr-recorder', () => ({ default: class {} }))
vi.mock('naive-ui', async (orig) => ({ ...(await orig<object>()), useMessage: () => ({ error: vi.fn(), info: vi.fn() }) }))
vi.mock('@/stores/useAuthStore', () => ({ useAuthStore: () => ({ initData: vi.fn() }) }))
vi.mock('@/stores/useGroupCallStore', () => ({ useGroupCallStore: () => ({ showGroupCallDialog: false }) }))
vi.mock('@/components/layout/AppSidebar.vue', () => ({ default: { name: 'AppSidebar', template: '<div />' } }))
vi.mock('@/components/group/GroupVideoCall.vue', () => ({ default: { template: '<div />' } }))

import AppLayout from '@/components/layout/AppLayout.vue'
import AppTitleBar from '@/components/layout/AppTitleBar.vue'

function mountOn(platform: string) {
  Object.defineProperty(window, 'electronAPI', {
    value: { platform, setLoggedIn: vi.fn(), onWindowFocusChange: vi.fn(() => vi.fn()) },
    writable: true,
    configurable: true,
  })
  return shallowMount(AppLayout, { global: { stubs: { 'router-view': true } } })
}

describe('AppLayout', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('macOS 不渲染标题栏，拖拽带排在最前', () => {
    const wrapper = mountOn('darwin')
    expect(wrapper.findComponent(AppTitleBar).exists()).toBe(false)
    expect(wrapper.element.firstElementChild?.className).toContain('drag-strip')
  })

  it('其他平台保留自绘标题栏', () => {
    const wrapper = mountOn('win32')
    expect(wrapper.findComponent(AppTitleBar).exists()).toBe(true)
    expect(wrapper.find('.drag-strip').exists()).toBe(false)
  })
})
