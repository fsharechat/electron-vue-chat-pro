<script setup lang="ts">
// 居中的视频播放窗口：视频消息气泡、引用块共用。打开后主动播放（只写 autoplay 属性不可靠），
// 关闭时 <video> 随之卸载，播放自然停止
const props = defineProps<{
  show: boolean
  src: string
  poster?: string
}>()

const emit = defineEmits<{
  (e: 'update:show', value: boolean): void
}>()

function onVideoMounted(el: unknown) {
  const video = el as HTMLVideoElement | null
  if (video && video.paused) video.play().catch(() => {})
}
</script>

<template>
  <n-modal :show="props.show" @update:show="emit('update:show', $event)">
    <div class="video-dialog" @click.stop>
      <video
        v-if="props.show"
        :ref="onVideoMounted"
        :src="props.src"
        :poster="props.poster"
        controls
        autoplay
        class="video-dialog-player"
      ></video>
      <button class="video-dialog-close" title="关闭" @click="emit('update:show', false)">×</button>
    </div>
  </n-modal>
</template>

<style scoped>
.video-dialog { position: relative; border-radius: 6px; }
.video-dialog-player {
  display: block;
  max-width: 80vw;
  max-height: 80vh;
  min-width: 240px;
  border-radius: 6px;
  background: #000;
}
.video-dialog-close {
  position: absolute;
  top: -14px;
  right: -14px;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  font-size: 18px;
  line-height: 28px;
  cursor: pointer;
}
</style>
