import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'

vi.mock('benz-amr-recorder', () => ({ default: vi.fn() }))

import { useUIStore } from '@/stores/useUIStore'

describe('useUIStore isAppVisible', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('is true when document visible and window focused (defaults)', () => {
    const uiStore = useUIStore()
    expect(uiStore.isAppVisible).toBe(true)
  })

  it('is false when document is visible but the window lost OS focus', () => {
    // 模拟窗口未最小化/隐藏（document.visibilityState 仍为 visible），
    // 但被其他应用挡住失去了系统焦点 —— 这正是当前会话收不到通知的场景
    const uiStore = useUIStore()
    uiStore.visibilityChange('visible')
    uiStore.setWindowFocused(false)
    expect(uiStore.isAppVisible).toBe(false)
  })

  it('is false when document visibility is hidden even if focused', () => {
    const uiStore = useUIStore()
    uiStore.setWindowFocused(true)
    uiStore.visibilityChange('hidden')
    expect(uiStore.isAppVisible).toBe(false)
  })

  it('recovers to true once focus returns', () => {
    const uiStore = useUIStore()
    uiStore.setWindowFocused(false)
    expect(uiStore.isAppVisible).toBe(false)
    uiStore.setWindowFocused(true)
    expect(uiStore.isAppVisible).toBe(true)
  })
})

describe('useUIStore initialSyncing', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is cleared when the connection drops so the skeleton never sticks', () => {
    const uiStore = useUIStore()
    uiStore.setInitialSyncing(true)
    expect(uiStore.initialSyncing).toBe(true)
    uiStore.setOnlineStatus(true)
    expect(uiStore.initialSyncing).toBe(true)
    uiStore.setOnlineStatus(false)
    expect(uiStore.initialSyncing).toBe(false)
  })

  it('falls back to false after 30 seconds', () => {
    const uiStore = useUIStore()
    uiStore.setInitialSyncing(true)
    vi.advanceTimersByTime(29_999)
    expect(uiStore.initialSyncing).toBe(true)
    vi.advanceTimersByTime(1)
    expect(uiStore.initialSyncing).toBe(false)
  })

  it('restarts the fallback timer when set again', () => {
    const uiStore = useUIStore()
    uiStore.setInitialSyncing(true)
    vi.advanceTimersByTime(20_000)
    uiStore.setInitialSyncing(true)
    vi.advanceTimersByTime(20_000)
    expect(uiStore.initialSyncing).toBe(true)
    uiStore.setInitialSyncing(false)
    vi.advanceTimersByTime(30_000)
    expect(uiStore.initialSyncing).toBe(false)
  })
})
