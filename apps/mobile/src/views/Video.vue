<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="tab in TABS" :key="tab.value" class="m-chip" :class="{ active: activeTab === tab.value }" @click="activeTab = tab.value">
        {{ tab.label }}
      </button>
    </div>

    <template v-if="activeTab === 'cameras'">
      <div class="m-card">
        <div class="m-card__title">
          相机（{{ cameras.length }}）
          <button class="m-link" :disabled="loading" @click="loadCameras">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>
        <div v-if="loading && !cameras.length" class="m-loading">加载中…</div>
        <div v-else-if="!cameras.length" class="m-empty">暂无相机</div>
        <div v-for="camera in cameras" :key="camera.id" class="m-item m-item--tap" @click="openCamera(camera)">
          <div class="m-item__head">
            <span class="m-item__title">{{ camera.name }}</span>
            <span class="m-tag" :class="camera.status === 'ONLINE' ? 'm-tag--green' : 'm-tag--gray'">{{ camera.status === 'ONLINE' ? '在线' : '离线' }}</span>
          </div>
          <div class="m-item__meta">{{ camera.plotCode ? camera.plotCode : '未绑定地块' }} · {{ camera.id }}</div>
        </div>
      </div>
    </template>

    <template v-else-if="activeTab === 'events'">
      <div class="m-card">
        <div class="m-card__title">
          AI 识别事件（{{ events.length }}）
          <button class="m-link" :disabled="loading" @click="loadEvents">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>
        <div v-if="loading && !events.length" class="m-loading">加载中…</div>
        <div v-else-if="!events.length" class="m-empty">暂无 AI 识别事件</div>
        <div v-for="event in events" :key="event.id" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ event.pestType }}</span>
            <span class="m-tag" :class="event.level === 3 ? 'm-tag--red' : 'm-tag--amber'">{{ event.level }} 级</span>
            <span class="m-tag" :class="event.forwarded ? 'm-tag--green' : 'm-tag--gray'">{{ event.forwarded ? '已转虫情' : '未转' }}</span>
          </div>
          <div class="m-item__meta">
            置信度 {{ Math.round(event.confidence * 100) }}% · {{ event.plotCode || '未关联地块' }} · {{ shortTime(event.detectedAt) }}
          </div>
          <div v-if="event.forwardMessage" class="m-item__detail">{{ event.forwardMessage }}</div>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="m-card">
        <div class="m-card__title">
          录播归档（{{ archives.length }}）
          <button class="m-link" :disabled="loading" @click="loadArchives">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>
        <div v-if="loading && !archives.length" class="m-loading">加载中…</div>
        <div v-else-if="!archives.length" class="m-empty">暂无录播归档</div>
        <div v-for="archive in archives" :key="archive.id" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ archive.cameraId }}</span>
            <span class="m-tag" :class="archive.status === 'READY' ? 'm-tag--green' : 'm-tag--gray'">{{ archive.status }}</span>
          </div>
          <div class="m-item__meta">
            {{ archive.plotCode || '未关联地块' }} · {{ archive.source }}{{ archive.eventType ? ` · ${archive.eventType}` : '' }} · {{ shortTime(archive.startedAt) }}
          </div>
          <a v-if="archive.playbackUrl" :href="archive.playbackUrl" target="_blank" rel="noopener" class="m-link">打开回放</a>
          <div v-if="archive.message" class="m-item__detail">{{ archive.message }}</div>
        </div>
      </div>
    </template>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeCamera">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.name }}
          <button class="m-sheet__close" @click="closeCamera">✕</button>
        </div>
        <video ref="videoRef" controls playsinline style="width: 100%; border-radius: 8px; background: #000; aspect-ratio: 16 / 9"></video>
        <p v-if="streamHint" class="m-muted" style="margin-top: 6px">{{ streamHint }}</p>
        <p v-else class="m-muted" style="margin-top: 6px">{{ selected.status === 'ONLINE' ? '实时画面' : '相机离线，画面可能无法拉取' }}</p>

        <template v-if="canControl">
          <div class="m-card__title" style="margin: 12px 0 6px">云台控制</div>
          <div class="m-detail-grid" style="grid-template-columns: repeat(3, 1fr)">
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('UP')">上抬</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('STOP')">停止</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('DOWN')">下压</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('LEFT')">左转</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('RIGHT')">右转</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('STOP')">复位</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('ZOOM_IN')">拉近</button>
            <button class="m-btn m-btn--ghost m-btn--small" @click="ptz('ZOOM_OUT')">拉远</button>
            <select v-model.number="ptzSpeed" class="m-select">
              <option :value="2">慢速</option>
              <option :value="4">中速</option>
              <option :value="6">快速</option>
            </select>
          </div>
        </template>
        <p v-else class="m-muted" style="margin-top: 8px">当前账号无设备控制权限，云台操作已隐藏</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import type { PtzAction, RecordingArchive, VideoAiEvent, VideoCamera } from '../types'

const TABS = [
  { value: 'cameras', label: '相机' },
  { value: 'events', label: 'AI 事件' },
  { value: 'archives', label: '录播归档' }
]

const canControl = hasPerm('device:control')
const activeTab = ref('cameras')
const loading = ref(false)
const cameras = ref<VideoCamera[]>([])
const events = ref<VideoAiEvent[]>([])
const archives = ref<RecordingArchive[]>([])

const selected = ref<VideoCamera | null>(null)
const videoRef = ref<HTMLVideoElement | null>(null)
const streamHint = ref('')
const ptzSpeed = ref(4)
let hls: { destroy: () => void } | null = null

async function loadCameras(): Promise<void> {
  loading.value = true
  try {
    const result = await api.videoCameras()
    cameras.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '相机加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadEvents(): Promise<void> {
  loading.value = true
  try {
    const result = await api.videoAiEvents()
    events.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'AI 事件加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadArchives(): Promise<void> {
  loading.value = true
  try {
    const result = await api.videoArchives()
    archives.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '归档加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function cleanupStream(): void {
  if (hls) {
    hls.destroy()
    hls = null
  }
  const video = videoRef.value
  if (video) {
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}

async function attachStream(url: string): Promise<void> {
  const video = videoRef.value
  if (!video) return
  cleanupStream()
  streamHint.value = ''
  if (!url) {
    streamHint.value = '相机未配置播放地址'
    return
  }
  if (/\.m3u8(\?|$)/i.test(url)) {
    try {
      const { default: Hls } = await import('hls.js')
      if (Hls.isSupported()) {
        const instance = new Hls({ lowLatencyMode: true })
        hls = instance
        instance.on(Hls.Events.ERROR, (_event: unknown, data: { fatal?: boolean }) => {
          if (data.fatal) streamHint.value = '视频流拉取失败，请稍后重试'
        })
        instance.loadSource(url)
        instance.attachMedia(video)
        void video.play().catch(() => undefined)
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url
        void video.play().catch(() => undefined)
      } else {
        streamHint.value = '当前浏览器不支持 HLS 播放'
      }
    } catch {
      streamHint.value = '播放器加载失败'
    }
    return
  }
  if (/\.mp4(\?|$)/i.test(url)) {
    video.src = url
    void video.play().catch(() => undefined)
    return
  }
  streamHint.value = '暂不支持该流协议（仅支持 HLS / MP4），FLV 需服务端转 HLS'
}

async function openCamera(camera: VideoCamera): Promise<void> {
  selected.value = camera
  await nextTick()
  void attachStream(camera.streamUrl)
}

function closeCamera(): void {
  cleanupStream()
  selected.value = null
  streamHint.value = ''
}

async function ptz(action: PtzAction): Promise<void> {
  const camera = selected.value
  if (!camera) return
  try {
    await api.sendPtz(camera.id, { action, speed: ptzSpeed.value })
    showToast('云台指令已下发', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '云台操作失败', 'err')
  }
}

onMounted(() => {
  void loadCameras()
  void loadEvents()
  void loadArchives()
})

onBeforeUnmount(() => {
  cleanupStream()
})
</script>
