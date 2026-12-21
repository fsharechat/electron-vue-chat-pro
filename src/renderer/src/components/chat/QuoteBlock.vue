<script lang="ts">
import { reactive } from 'vue'

// 本地没有的原消息从服务端补拉的结果，按 messageUid 缓存（null 表示服务端也没有），
// 模块级共享：虚拟列表卸载重挂、同一条原消息被多次引用时都不再重复请求
const remoteOriginals = reactive(new Map<string, any | null>())
const pendingUids = new Set<string>()
</script>

<script setup lang="ts">
// 气泡下方的引用块。原消息在当前会话已加载的消息里、或从服务端补拉到时，按原消息类型显示：
// 图片 / 视频带缩略图，点击图片进大图、视频在居中的播放窗口里播放、语音直接播放，
// 文件 / 位置 / 文字弹出内容；
// 都找不到时只显示引用里存的摘要，点击弹出摘要。
// Web 与 PC 共用同一份代码（PC 端打开链接走 electronAPI）
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import type { ProtoMessage } from '@/types'
import { useUIStore } from '@/stores/useUIStore'
import { useMessageStore } from '@/stores/useMessageStore'
import { useConversationStore } from '@/stores/useConversationStore'
import webSocketClient from '@/websocket/websocketcli'
import Conversation from '@/websocket/model/conversation'
import ProtoMessageModel from '@/websocket/message/protomessage'
import type { QuoteInfo } from '@/websocket/message/quote'
import MessageConfig from '@/websocket/message/messageConfig'
import Utils from '@/websocket/utils/utils'
import MarkdownText from './MarkdownText.vue'
import LocationMessage from './LocationMessage.vue'
import VideoPlayerDialog from './VideoPlayerDialog.vue'

const props = defineProps<{
  quote: QuoteInfo
  isSelf: boolean
  emojis?: { file: string; code: string; reg: RegExp }[]
}>()

const emit = defineEmits<{
  (e: 'image-click', message: ProtoMessage): void
}>()

const uiStore = useUIStore()
const msgStore = useMessageStore()
const { selectTarget, isSingleConversation } = storeToRefs(useConversationStore())

const uid = computed(() => props.quote.messageUid)
const validUid = computed(() => !!uid.value && uid.value !== '0' && /^\d+$/.test(uid.value))

/** 当前会话已加载的消息里按 messageUid 找（每个会话只保留最近 50 条） */
const localOriginal = computed<any | null>(() => {
  if (!validUid.value) return null
  return (msgStore.currentMessages as any[]).find((m) => String(m.messageUid) === uid.value) ?? null
})

/** 被引用的原消息：先找本地，没有再用服务端补拉的 */
const original = computed<any | null>(() => localOriginal.value ?? remoteOriginals.get(uid.value) ?? null)

/**
 * 原消息不在本地时向服务端补拉：服务端按 `_mid < beforeUid` 倒序取（DatabaseStore.loadRemoteMessages），
 * 传 beforeUid = 原消息 uid + 1、只取 1 条，取到的就是原消息；原消息已不存在时会取到更早的别的消息，按 uid 核对。
 * 拉到的只用于显示和打开，不写进消息列表
 */
async function fetchRemoteOriginal() {
  const key = uid.value
  if (!validUid.value || localOriginal.value || remoteOriginals.has(key) || pendingUids.has(key)) return
  const target = selectTarget.value
  if (!target) return
  pendingUids.add(key)
  try {
    const conv = new Conversation(isSingleConversation.value ? 0 : 1, target, 0)
    const data = await webSocketClient.getRemoteMessages(conv, (BigInt(key) + 1n).toString(), 1)
    if (!data?.result) return
    const parsed = JSON.parse(data.result)
    const list: any[] = Array.isArray(parsed.messageResponseList) ? parsed.messageResponseList : []
    const found = list.map((raw) => ProtoMessageModel.toProtoMessage(raw) as any).find((m) => String(m.messageUid) === key)
    remoteOriginals.set(key, found ?? null)
  } catch {
    // 请求失败不缓存，下次重新挂载时再试
  } finally {
    pendingUids.delete(key)
  }
}

onMounted(fetchRemoteOriginal)

function decode(m: any): any {
  try { return MessageConfig.convert2MessageContent(m.from, m.content) } catch { return null }
}

type Media =
  | { kind: 'text'; text: string }
  | { kind: 'image'; thumb: string }
  | { kind: 'video'; thumb: string; url: string }
  | { kind: 'voice'; url: string }
  | { kind: 'file'; name: string; size: string; url: string }
  | { kind: 'location'; title: string; thumbnail: string; lat: number; long: number }
  | { kind: 'digest' }

const media = computed<Media>(() => {
  const m = original.value
  if (!m) return { kind: 'digest' }
  const c = m.content
  const thumb = c.binaryContent ? `data:image/png;base64,${c.binaryContent}` : ''
  switch (c.type) {
    case 1:
    case 9:
      return c.searchableContent ? { kind: 'text', text: c.searchableContent } : { kind: 'digest' }
    case 3:
      return { kind: 'image', thumb: thumb || c.remoteMediaUrl || '' }
    case 6:
      return c.remoteMediaUrl ? { kind: 'video', thumb, url: c.remoteMediaUrl } : { kind: 'digest' }
    case 2: {
      const mc = decode(m)
      return mc?.remotePath ? { kind: 'voice', url: mc.remotePath } : { kind: 'digest' }
    }
    case 5: {
      const mc = decode(m)
      if (!mc?.remotePath) return { kind: 'digest' }
      return { kind: 'file', name: mc.name ?? '', size: mc.size ? Utils.formateSize(mc.size) : '', url: mc.remotePath }
    }
    case 4: {
      const mc = decode(m)
      if (!mc) return { kind: 'digest' }
      return { kind: 'location', title: mc.title, thumbnail: mc.thumbnail, lat: mc.lat, long: mc.long }
    }
    default:
      return { kind: 'digest' }
  }
})

/** 引用块右侧的小缩略图（图片 / 视频） */
const thumb = computed(() => {
  const md = media.value
  return md.kind === 'image' || md.kind === 'video' ? md.thumb : ''
})

/** 图片、视频、语音点击直接处理，其余弹出内容 */
const usesPopover = computed(() => !['image', 'video', 'voice'].includes(media.value.kind))

// 视频：居中的播放窗口（VideoPlayerDialog）
const showVideo = ref(false)
const videoUrl = computed(() => (media.value.kind === 'video' ? media.value.url : ''))
const videoPoster = computed(() => (media.value.kind === 'video' ? media.value.thumb : ''))

const isPlaying = computed(() => !!original.value && uiStore.currentAudioMessageId === original.value.messageId)

function onDirectClick() {
  const m = original.value
  const md = media.value
  if (!m) return
  if (md.kind === 'image') {
    emit('image-click', m)
  } else if (md.kind === 'video') {
    showVideo.value = true
  } else if (md.kind === 'voice') {
    if (isPlaying.value) { uiStore.stopAudio(); return }
    msgStore.markPlayed(m.messageId)
    uiStore.playAudio(md.url, m.messageId, () => {})
  }
}

function openFile(url: string) {
  const api = (window as any).electronAPI
  if (api?.openExternal) api.openExternal(url)
  else window.open(url, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <div v-if="!usesPopover" class="quote-block" :class="{ self: isSelf }" @click.stop="onDirectClick">
    <span class="quote-text">
      {{ quote.userDisplayName }}: {{ quote.digest }}<span v-if="media.kind === 'voice'" class="quote-hint">{{ isPlaying ? ' 播放中…' : '' }}</span>
    </span>
    <span v-if="thumb" class="quote-thumb">
      <img :src="thumb" alt="" />
      <span v-if="media.kind === 'video'" class="quote-play">▶</span>
    </span>
  </div>
  <n-popover
    v-else
    trigger="click"
    :placement="isSelf ? 'left' : 'right'"
    :style="{ maxWidth: '360px' }"
  >
    <template #trigger>
      <div class="quote-block" :class="{ self: isSelf }">
        <span class="quote-text">{{ quote.userDisplayName }}: {{ quote.digest }}</span>
      </div>
    </template>
    <div class="quote-popover">
      <div v-if="media.kind === 'file'" class="quote-file">
        <div class="quote-file-info">
          <p class="quote-file-name">{{ media.name }}</p>
          <p class="quote-file-size">{{ media.size }}</p>
        </div>
        <button class="quote-file-open" @click.stop="openFile(media.url)">下载</button>
      </div>
      <LocationMessage
        v-else-if="media.kind === 'location'"
        :title="media.title"
        :thumbnail="media.thumbnail"
        :lat="media.lat"
        :long="media.long"
      />
      <!-- 文字与摘要：与消息气泡同样按 Markdown 渲染 -->
      <div v-else class="quote-popover-text">
        <MarkdownText :content="media.kind === 'text' ? media.text : quote.digest" :emojis="emojis" />
      </div>
    </div>
  </n-popover>
  <VideoPlayerDialog v-model:show="showVideo" :src="videoUrl" :poster="videoPoster" />
</template>

<style scoped>
/* 引用块：气泡下方，灰色竖线 + 最多两行，图片 / 视频在右侧带缩略图 */
.quote-block {
  margin-top: 6px;
  padding: 2px 0 2px 8px;
  max-width: 100%;
  border-left: 2px solid var(--border);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  cursor: pointer;
}
.quote-block:hover { color: var(--text-secondary); }
.quote-block.self { align-self: flex-end; }
.quote-text {
  min-width: 0;
  word-break: break-word;
  white-space: pre-wrap;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.quote-hint { color: var(--text-secondary); }
.quote-thumb {
  position: relative;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--bg-tertiary);
}
.quote-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.quote-play {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: #fff;
  background: rgba(0, 0, 0, 0.3);
}
.quote-popover-text {
  font-size: 13.5px;
  line-height: 1.6;
  word-break: break-word;
  max-height: 320px;
  overflow-y: auto;
  user-select: text;
}
.quote-file { display: flex; align-items: center; gap: 12px; min-width: 220px; }
.quote-file-info { flex: 1; min-width: 0; }
.quote-file-name { margin: 0; font-size: 13.5px; word-break: break-all; }
.quote-file-size { margin: 2px 0 0; font-size: 12px; color: var(--text-muted); }
.quote-file-open {
  flex-shrink: 0;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font-size: 12px;
  cursor: pointer;
}
.quote-file-open:hover { background: var(--bg-tertiary); }
</style>
