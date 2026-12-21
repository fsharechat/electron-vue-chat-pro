<script setup lang="ts">
import { ref, computed, nextTick, watch, onMounted, onUnmounted } from 'vue'
import { storeToRefs } from 'pinia'
import { useMessage } from 'naive-ui'
import { useMessageStore } from '@/stores/useMessageStore'
import { useConversationStore } from '@/stores/useConversationStore'
import { useUIStore } from '@/stores/useUIStore'
import { useGroupStore } from '@/stores/useGroupStore'
import { useCallStore } from '@/stores/useCallStore'
import UserAvatar from '@/components/common/UserAvatar.vue'
import webSocketClient from '@/websocket/websocketcli'
import { SUCCESS_CODE } from '@/constant'
import EmojiPicker from './EmojiPicker.vue'
import SendMessage from '@/websocket/message/sendMessage'
import Message from '@/websocket/message/message'
import ProtoMessage from '@/websocket/message/protomessage'
import FscMessage from '@/websocket/message/FscMessage'
import TextMessageContent from '@/websocket/message/textMessageContent'
import ImageMessageContent from '@/websocket/message/imageMessageContent'
import FileMessageContent from '@/websocket/message/fileMessageContent'
import MessageContentMediaType from '@/websocket/message/messageContentMediaType'
import LocalStore from '@/websocket/store/localstore'
import axios from 'axios'
import { classifyFiles, resolveAttachmentKind, MAX_FILE_SIZE, MAX_ATTACHMENT_COUNT, type AttachmentKind } from '@/utils/attachment'
import Utils from '@/websocket/utils/utils'

const msgStore = useMessageStore()
const convStore = useConversationStore()
const uiStore = useUIStore()
const groupStore = useGroupStore()
const callStore = useCallStore()
const message = useMessage()

const { emojis, userInfoList, pendingScreenshotDataUrl } = storeToRefs(uiStore)

// ── 截图按钮下拉 ────────────────────────────────────────────────
const hideWindow = ref(localStorage.getItem('screenshot-hide-window') === 'true')
const showScreenshotMenu = ref(false)

function triggerScreenshot(): void {
  showScreenshotMenu.value = false
  window.electronAPI?.startScreenshot(hideWindow.value)
}

function toggleHideWindow(): void {
  hideWindow.value = !hideWindow.value
  localStorage.setItem('screenshot-hide-window', String(hideWindow.value))
  showScreenshotMenu.value = false
}

function closeScreenshotMenu(e: MouseEvent): void {
  if (!(e.target as HTMLElement).closest?.('.screenshot-btn-group')) {
    showScreenshotMenu.value = false
  }
}

// ── 待发附件队列 ────────────────────────────────────────────────
interface PendingAttachment {
  id: string
  file: File
  kind: AttachmentKind
  previewUrl: string // image 走 createObjectURL；file 为空串
}

const pendingAttachments = ref<PendingAttachment[]>([])
let attachmentSeq = 0

/** 所有入口（拖拽 / 回形针 / 图片按钮 / 粘贴 / 截图）唯一的入队通道 */
function addAttachments(files: File[], folderNames: string[] = []): void {
  for (const name of folderNames) message.warning(`不支持发送文件夹：${name}`)

  const { accepted, oversize, overflow } = classifyFiles(files, pendingAttachments.value.length)

  for (const name of oversize) {
    message.warning(`${name} 超过 ${MAX_FILE_SIZE / 1024 / 1024}MB，已跳过`)
  }
  if (overflow > 0) {
    message.warning(`一次最多发送 ${MAX_ATTACHMENT_COUNT} 个文件，已忽略 ${overflow} 个`)
  }

  for (const file of accepted) {
    const kind = resolveAttachmentKind(file)
    pendingAttachments.value.push({
      id: `att-${Date.now()}-${attachmentSeq++}`,
      file,
      kind,
      previewUrl: kind === 'image' ? URL.createObjectURL(file) : ''
    })
  }
}

function removeAttachment(id: string): void {
  const i = pendingAttachments.value.findIndex(a => a.id === id)
  if (i === -1) return
  const [removed] = pendingAttachments.value.splice(i, 1)
  if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl)
}

function clearAttachments(): void {
  for (const a of pendingAttachments.value) {
    if (a.previewUrl) URL.revokeObjectURL(a.previewUrl)
  }
  pendingAttachments.value = []
}

function focus(): void {
  nextTick(() => textareaRef.value?.focus())
}

defineExpose({ addAttachments, focus })

// ── 引用 ───────────────────────────────────────────────────────
// 只在发起引用的会话里显示；切走会话即作废，防止把引用带到别的会话
const activeQuote = computed(() => {
  const d = msgStore.quoteDraft
  return d && d.target === convStore.selectTarget ? d.quote : null
})

// 截图确认后 → 进入预览（不自动发送）
watch(pendingScreenshotDataUrl, (dataUrl) => {
  if (!dataUrl) return
  uiStore.pendingScreenshotDataUrl = ''
  const [header, b64] = dataUrl.split(',')
  const mime = header.match(/:(.*?);/)?.[1] ?? 'image/png'
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  const file = new File([bytes], `screenshot-${Date.now()}.png`, { type: mime })
  addAttachments([file])
})

// 切换会话时清除图片预览和引用，防止误发到其他会话
watch(() => convStore.selectTarget, () => {
  clearAttachments()
  msgStore.clearQuoteDraft()
})

onMounted(() => {
  document.addEventListener('click', closeScreenshotMenu)
})

onUnmounted(() => {
  document.removeEventListener('click', closeScreenshotMenu)
  clearAttachments()
})

const content = ref('')
const showEmoji = ref(false)
const textareaRef = ref<HTMLTextAreaElement>()
const uploadImgRef = ref<HTMLInputElement>()
const uploadFileRef = ref<HTMLInputElement>()

// @ mention
const showAtMenu = ref(false)
const atLoading = ref(false)
const atQuery = ref('')
const atStartPos = ref(-1)
const atSelectedIndex = ref(0)
const atCompletedPos = ref(-1) // @ position that was already handled by selection
const isComposing = ref(false)

const atMembers = computed(() => {
  const query = atQuery.value.toLowerCase()
  const all = { memberId: '__all__', name: '所有人', portrait: '' }
  const members = groupStore.currentGroupMembers
    .map(m => {
      const info = userInfoList.value.find((u: any) => u.uid === m.memberId)
      return {
        memberId: m.memberId,
        name: m.alias || info?.displayName || m.memberId,
        portrait: info?.portrait || ''
      }
    })
    .filter(m => !query || m.name.toLowerCase().includes(query))
  const list = !query || '所有人'.includes(query) ? [all, ...members] : members
  return list
})

function checkAtMention() {
  if (convStore.isSingleConversation || isComposing.value) return
  const el = textareaRef.value
  if (!el) return
  const pos = el.selectionStart ?? 0
  const text = content.value
  let i = pos - 1
  while (i >= 0 && text[i] !== '@' && text[i] !== '\n') i--
  if (i >= 0 && text[i] === '@') {
    const query = text.slice(i + 1, pos)
    if (!/\s/.test(query)) {
      // Skip @ that was already completed via member selection
      if (i === atCompletedPos.value) {
        showAtMenu.value = false
        return
      }
      atStartPos.value = i
      atQuery.value = query
      atSelectedIndex.value = 0
      showAtMenu.value = true
      if (groupStore.currentGroupMembers.length === 0 && !atLoading.value) {
        atLoading.value = true
        ;(webSocketClient as any)._instance?.getGroupMember(convStore.selectTarget).then((data: any) => {
          if (data?.code === SUCCESS_CODE) {
            groupStore.groupMemberMap.set(convStore.selectTarget, data.result)
          }
          atLoading.value = false
        })
      }
      return
    }
  }
  showAtMenu.value = false
}

function selectAtMember(member: { memberId: string; name: string }) {
  const el = textareaRef.value
  if (!el) return
  const pos = el.selectionStart ?? 0
  const before = content.value.slice(0, atStartPos.value)
  const after = content.value.slice(pos)
  content.value = before + '@' + member.name + ' ' + after
  showAtMenu.value = false
  nextTick(() => {
    const newPos = atStartPos.value + member.name.length + 2
    el.setSelectionRange(newPos, newPos)
    el.focus()
  })
}

const sendBtnActive = computed(() => content.value.trim().length > 0 || pendingAttachments.value.length > 0)

function buildLocal(mc: any, target: string) {
  const sm = new SendMessage(target, mc)
  const m = Message.conert2Message(sm)
  const protoMsg = ProtoMessage.convertToProtoMessage(m)
  msgStore.preAddProtoMessage(protoMsg as any)
  if (target === convStore.selectTarget) msgStore.triggerScrollBottom()
  return { protoMsg, m }
}

function sendToServer(m: any) {
  const fscMsg = FscMessage.convertToFscMessage(m)
  ;(webSocketClient as any)._instance?.sendMessage(fscMsg)
}

function buildAndSend(mc: any, target: string) {
  try {
    const { protoMsg, m } = buildLocal(mc, target)
    sendToServer(m)
    return protoMsg
  } catch (e) {
    console.error('Send failed', e)
    return null
  }
}

function extractMentions(): { mentionedType: number; mentionedTargets: string[] } {
  if (convStore.isSingleConversation) return { mentionedType: 0, mentionedTargets: [] }
  if (content.value.includes('@所有人')) return { mentionedType: 2, mentionedTargets: [] }
  const targets: string[] = []
  for (const m of groupStore.currentGroupMembers) {
    const info = userInfoList.value.find((u: any) => u.uid === m.memberId)
    const name = m.alias || info?.displayName || m.memberId
    if (content.value.includes('@' + name)) targets.push(m.memberId)
  }
  return { mentionedType: targets.length ? 1 : 0, mentionedTargets: targets }
}

async function send() {
  const hasText = !!content.value.trim()
  if (!hasText && pendingAttachments.value.length === 0) {
    message.warning('不能发送空白信息')
    return
  }

  // 先快照再清空：清空 UI 不依赖异步结果，也防止上传期间重复点发送
  // target 同样要快照——串行上传耗时较长，期间用户可能切换会话，
  // buildLocal 若临时读取 convStore.selectTarget 会把消息错投到新会话
  const target = convStore.selectTarget
  const list = pendingAttachments.value.slice()
  const textSnapshot = hasText ? content.value : ''
  const mentionData = hasText ? extractMentions() : null
  // 引用只跟文本一起发；只发附件时保留引用，留给下一条文本
  const quoteSnapshot = hasText ? activeQuote.value : null
  if (quoteSnapshot) msgStore.clearQuoteDraft()

  clearAttachments()
  if (hasText) content.value = ''
  showAtMenu.value = false
  textareaRef.value?.focus()

  // 串行上传，避免并发打爆带宽；单个失败不阻断其余
  for (const att of list) {
    try {
      if (att.kind === 'image') await sendImage(att.file, target)
      else await sendFile(att.file, target)
    } catch (e) {
      console.error('Attachment send failed', e)
      message.error(`${att.file.name} 发送失败`)
    }
  }

  if (textSnapshot && mentionData) {
    try {
      const mc = new TextMessageContent(textSnapshot, mentionData.mentionedType, mentionData.mentionedTargets, quoteSnapshot)
      buildAndSend(mc, target)
    } catch (e) {
      console.error('Text send failed', e)
      message.error('消息发送失败')
    }
  }
}

function onKeydown(e: KeyboardEvent) {
  if (showAtMenu.value) {
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      atSelectedIndex.value = Math.max(0, atSelectedIndex.value - 1)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      atSelectedIndex.value = Math.min(atMembers.value.length - 1, atSelectedIndex.value + 1)
      return
    }
    if (e.key === 'Enter' && atMembers.value.length > 0) {
      e.preventDefault()
      selectAtMember(atMembers.value[atSelectedIndex.value])
      return
    }
    if (e.key === 'Escape') {
      showAtMenu.value = false
      return
    }
  }
  if (e.key === 'Escape' && activeQuote.value) {
    e.preventDefault()
    msgStore.clearQuoteDraft()
    return
  }
  if (e.key === 'Enter' && !e.ctrlKey && !e.shiftKey) {
    e.preventDefault(); send()
  } else if (e.key === 'Enter' && e.ctrlKey) {
    content.value += '\n'; e.preventDefault()
  }
}

function pickEmoji(code: string) {
  content.value += code; showEmoji.value = false; textareaRef.value?.focus()
}

function onImageSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (files.length > 0) addAttachments(files)
  input.value = ''
}

async function sendImage(file: File, target: string) {
  try {
    const key = `${MessageContentMediaType.Image}-${LocalStore.getUserId()}-${Date.now()}-${file.name}`
    const data = await webSocketClient.getMinioUploadUrl(MessageContentMediaType.Image, key)
    if (data?.code !== SUCCESS_CODE) throw new Error('获取上传地址失败')

    const thumbnail = await getImageThumbnail(file)
    const { protoMsg, m } = buildLocal(new ImageMessageContent(file, null, thumbnail), target)

    await fetch(data.result.url, { method: 'PUT', body: file })
    const remotePath = `${data.result.domain}/${key}`
    const finalMc = new ImageMessageContent(file, remotePath, thumbnail)
    m.content = finalMc
    sendToServer(m)
    msgStore.updateSendMessage({ messageId: protoMsg.messageId, messageContent: finalMc })
  } catch (e) { console.error('Image send failed', e); throw e }
}

async function sendFile(file: File, target: string) {
  const key = `${MessageContentMediaType.File}-${LocalStore.getUserId()}-${Date.now()}-${file.name}`
  const data = await webSocketClient.getMinioUploadUrl(MessageContentMediaType.File, key)
  if (data?.code !== SUCCESS_CODE) throw new Error('获取上传地址失败')

  const { protoMsg, m } = buildLocal(new FileMessageContent(file, ''), target)
  try {
    await axios.request({
      method: 'PUT', url: data.result.url, data: file,
      onUploadProgress: (p: any) => msgStore.setFileDownloadStatus({
        messageId: protoMsg.messageId,
        downloadStatus: 1,
        downloadPercent: Math.floor(p.loaded / p.total * 100)
      })
    })
    msgStore.setFileDownloadStatus({ messageId: protoMsg.messageId, downloadStatus: 2, downloadPercent: 100 })
    const finalMc = new FileMessageContent(file, `${data.result.domain}/${key}`)
    m.content = finalMc
    sendToServer(m)
    msgStore.updateSendMessage({ messageId: protoMsg.messageId, messageContent: finalMc })
  } catch (e) {
    // downloadStatus -1：停止转圈；status 2：气泡显示红点，点击可走「重新选择文件」引导
    msgStore.setFileDownloadStatus({ messageId: protoMsg.messageId, downloadStatus: -1, downloadPercent: 0 })
    msgStore.updateMessageStatus({ messageId: protoMsg.messageId, status: 2 })
    throw e
  }
}

function getImageThumbnail(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = e => {
      const img = new Image()
      img.onerror = () => reject(new Error('无法解码该图片'))
      img.onload = () => {
        const scale = img.width / img.height
        const w = Math.min(img.width * 0.5, 113)
        const h = w / scale
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        canvas.getContext('2d')!.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.5).split(',')[1])
      }
      img.src = e.target!.result as string
    }
    reader.readAsDataURL(file)
  })
}

function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (files.length > 0) addAttachments(files)
  input.value = ''
}

function startAudioCall() {
  if (!convStore.isSingleConversation) return
  callStore.startCall(convStore.selectTarget, true)
}

function startVideoCall() {
  if (convStore.isSingleConversation) {
    callStore.startCall(convStore.selectTarget, false)
  } else {
    uiStore.showCreateGroupDialog = true
    groupStore.groupOperateState = 4
  }
}

function onPaste(e: ClipboardEvent) {
  const items = e.clipboardData?.items
  if (!items) return
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const blob = item.getAsFile()
      if (blob && blob.size > 0) {
        const file = new File([blob], `paste-${Date.now()}.png`, { type: blob.type })
        addAttachments([file])
        break
      }
    }
  }
}
</script>

<template>
  <div class="message-input" style="position:relative">
    <!-- Toolbar -->
    <div class="toolbar">
      <n-popover v-model:show="showEmoji" trigger="click" placement="top-start" :show-arrow="false" style="padding:0">
        <template #trigger>
          <button class="tool-btn" title="表情">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/><path d="M8 13s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>
            </svg>
          </button>
        </template>
        <EmojiPicker @pick="pickEmoji" />
      </n-popover>

      <!-- 截图按钮 -->
      <div class="screenshot-btn-group tool-btn-group">
        <button class="tool-btn" title="截图" @click.stop="triggerScreenshot">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
          </svg>
        </button>
        <button class="tool-btn tool-btn-chevron" title="截图选项" @click.stop="showScreenshotMenu = !showScreenshotMenu">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M7 10l5 5 5-5z"/></svg>
        </button>
        <div v-if="showScreenshotMenu" class="screenshot-menu">
          <div class="screenshot-menu-item" @click.stop="toggleHideWindow">
            <span class="screenshot-menu-check">{{ hideWindow ? '✓' : '' }}</span>
            隐藏当前窗口
          </div>
        </div>
      </div>

      <label class="tool-btn" title="发送图片">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
        </svg>
        <input ref="uploadImgRef" type="file" accept="image/*" multiple class="hidden-input" @change="onImageSelected" />
      </label>

      <label class="tool-btn" title="发送文件">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
        </svg>
        <input ref="uploadFileRef" type="file" multiple class="hidden-input" @change="onFileSelected" />
      </label>

      <div class="toolbar-divider"></div>

      <button v-if="convStore.isSingleConversation" class="tool-btn" title="语音通话" @click="startAudioCall">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.65 3.4 2 2 0 0 1 3.62 1.2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 9.4a16 16 0 0 0 5.66 5.66l1.47-1.47a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
        </svg>
      </button>

      <button class="tool-btn" title="视频通话" @click="startVideoCall">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
        </svg>
      </button>
    </div>

    <!-- 待发附件预览 -->
    <div v-if="pendingAttachments.length > 0" class="pending-preview">
      <div v-for="att in pendingAttachments" :key="att.id" class="pending-item">
        <img
          v-if="att.kind === 'image'"
          :src="att.previewUrl"
          class="pending-thumb"
          :alt="att.file.name"
        />
        <div v-else class="pending-file" :title="att.file.name">
          <div class="pending-file-icon"></div>
          <div class="pending-file-info">
            <p class="pending-file-name">{{ att.file.name }}</p>
            <p class="pending-file-size">{{ Utils.formateSize(att.file.size) }}</p>
          </div>
        </div>
        <button class="pending-remove" title="移除" @click="removeAttachment(att.id)">×</button>
      </div>
    </div>

    <!-- 待发送的引用 -->
    <div v-if="activeQuote" class="quote-bar">
      <div class="quote-bar-text" :title="`${activeQuote.userDisplayName}: ${activeQuote.digest}`">
        {{ activeQuote.userDisplayName }}: {{ activeQuote.digest }}
      </div>
      <button class="quote-bar-close" title="取消引用（Esc）" @click="msgStore.clearQuoteDraft(); focus()">×</button>
    </div>

    <!-- @ mention menu -->
    <Transition name="at-fade">
      <div v-if="showAtMenu" class="at-menu">
        <div v-if="atLoading" class="at-loading">
          <span class="at-spinner"></span>
          <span>加载成员中…</span>
        </div>
        <template v-else-if="atMembers.length > 0">
          <div
            v-for="(m, i) in atMembers"
            :key="m.memberId"
            class="at-item"
            :class="{ active: i === atSelectedIndex, 'at-all': m.memberId === '__all__' }"
            @mousedown.prevent="selectAtMember(m)"
            @mouseover="atSelectedIndex = i"
          >
            <div v-if="m.memberId === '__all__'" class="at-all-icon">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
                <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
              </svg>
            </div>
            <UserAvatar v-else :src="m.portrait" :name="m.name" :size="32" radius="var(--radius-sm)" />
            <span class="at-name">{{ m.name }}</span>
          </div>
        </template>
        <div v-else class="at-empty">没有匹配的成员</div>
      </div>
    </Transition>

    <!-- Text area -->
    <textarea
      ref="textareaRef"
      v-model="content"
      class="text-input"
      placeholder="发送消息…"
      @keydown="onKeydown"
      @input="checkAtMention"
      @compositionstart="isComposing = true"
      @compositionend="isComposing = false; checkAtMention()"
      @paste="onPaste"
      @focus="convStore.clearUnreadStatus()"
      @click="showEmoji = false; showAtMenu = false"
    ></textarea>

    <!-- Send -->
    <div class="send-row">
      <span class="shortcut-hint">Enter 发送 · Ctrl+Enter 换行</span>
      <button class="send-btn" :class="{ active: sendBtnActive }" :disabled="!sendBtnActive" @click="send">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>
        </svg>
        发送
      </button>
    </div>
  </div>
</template>

<style scoped>
.message-input {
  display: flex;
  flex-direction: column;
  height: 100%;
  background: var(--bg-surface);
}

/* 待发送的引用 */
.quote-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 16px 0;
  padding: 6px 8px 6px 10px;
  border-left: 3px solid var(--border-accent);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 12px;
  color: var(--text-secondary);
}
.quote-bar-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quote-bar-close {
  width: 20px; height: 20px;
  flex-shrink: 0;
  border: none; background: transparent;
  color: var(--text-muted); cursor: pointer;
  border-radius: 50%;
  font-size: 15px; line-height: 1;
  display: flex; align-items: center; justify-content: center;
}
.quote-bar-close:hover { background: var(--bg-tertiary); color: var(--text-primary); }

/* Toolbar */
.toolbar {
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--border);
}
.tool-btn {
  position: relative;
  width: 30px; height: 30px;
  border: none; background: transparent;
  color: var(--text-muted); cursor: pointer;
  border-radius: var(--radius-sm);
  display: flex; align-items: center; justify-content: center;
  transition: background var(--dur-normal), color var(--dur-normal);
}
.tool-btn:hover { background: var(--bg-elevated); color: var(--text-secondary); }
.toolbar-divider {
  width: 1px; height: 16px;
  background: var(--border);
  margin: 0 6px;
  flex-shrink: 0;
}
.hidden-input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 0; width: 100%; height: 100%; }

/* Textarea */
.text-input {
  flex: 1;
  min-height: 0;
  padding: 12px 20px;
  background: transparent;
  border: none; outline: none; resize: none;
  color: var(--text-primary);
  font-size: 13.5px;
  font-family: var(--font-body);
  line-height: 1.7;
}
.text-input::placeholder { color: var(--text-muted); }

/* Send row */
.send-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding: 8px 16px 12px;
}
.shortcut-hint {
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: var(--text-muted);
}
.send-btn {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-muted);
  font-size: 12.5px;
  font-weight: 500;
  font-family: var(--font-body);
  cursor: pointer;
  transition: all var(--dur-normal) var(--ease-out);
}
.send-btn:disabled { cursor: default; }
.send-btn.active {
  background: var(--accent);
  color: #fff;
  border-color: var(--accent);
  box-shadow: 0 0 12px var(--accent-glow);
}
.send-btn.active:hover {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

/* @ mention menu */
.at-menu {
  position: absolute;
  left: 16px;
  bottom: calc(100% - 44px);
  z-index: 300;
  background: var(--bg-float);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: 0 4px 20px var(--shadow);
  min-width: 200px;
  max-width: 300px;
  max-height: 320px;
  overflow-y: auto;
  overflow-x: hidden;
}

.at-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  cursor: pointer;
  transition: background var(--dur-fast);
}
.at-item.active,
.at-item:hover {
  background: var(--accent-subtle);
}

.at-name {
  font-size: 13px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.at-all .at-name { font-weight: 600; color: var(--accent); }

.at-all-icon {
  width: 32px;
  height: 32px;
  border-radius: var(--radius-sm);
  background: var(--accent-subtle);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.at-loading, .at-empty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 14px;
  font-size: 12px;
  color: var(--text-muted);
}

.at-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: at-spin 0.7s linear infinite;
  flex-shrink: 0;
}
@keyframes at-spin { to { transform: rotate(360deg); } }

.at-fade-enter-active, .at-fade-leave-active {
  transition: opacity var(--dur-fast), transform var(--dur-fast);
}
.at-fade-enter-from, .at-fade-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

/* 截图按钮组 */
.tool-btn-group {
  position: relative;
  display: flex;
  align-items: center;
}
.tool-btn-chevron {
  width: 14px !important;
  padding: 0 !important;
  color: var(--text-muted);
}
.screenshot-menu {
  position: absolute;
  bottom: calc(100% + 6px);
  left: 0;
  background: var(--bg-float);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: 0 4px 16px var(--shadow);
  min-width: 140px;
  z-index: 500;
  padding: 4px 0;
}
.screenshot-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
}
.screenshot-menu-item:hover { background: var(--bg-elevated); }
.screenshot-menu-check {
  width: 14px;
  color: var(--accent);
  font-weight: 700;
}

/* 图片预览区 */
.pending-preview {
  padding: 8px 16px 4px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  max-height: 84px;
  overflow-y: auto;
}
.pending-item {
  position: relative;
  display: inline-flex;
}
.pending-thumb {
  height: 64px;
  max-width: 120px;
  object-fit: cover;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  display: block;
}
.pending-remove {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0,0,0,0.6);
  color: #fff;
  border: none;
  cursor: pointer;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}
.pending-remove:hover { background: #f5222d; }

/* 待发文件卡片 —— 视觉对齐 MessageBubble 的 .file-msg */
.pending-file {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 64px;
  box-sizing: border-box;
  padding: 0 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.pending-file-icon {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}
.pending-file-icon::after { content: '📄'; font-size: 18px; }
.pending-file-info { min-width: 0; }
.pending-file-name {
  margin: 0;
  max-width: 140px;
  font-size: 12.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pending-file-size {
  margin: 2px 0 0;
  font-size: 11px;
  color: var(--text-muted);
}
</style>
