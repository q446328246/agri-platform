<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="chip in chips" :key="chip.value" class="m-chip" :class="{ active: filterStatus === chip.value }" @click="switchStatus(chip.value)">
        {{ chip.label }}
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        拖拉机作业（{{ total }}）
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="loading && !jobs.length" class="m-loading">加载中…</div>
      <div v-else-if="!jobs.length" class="m-empty">暂无作业记录</div>
      <div v-for="job in jobs" :key="job.id" class="m-item m-item--tap" @click="openDetail(job)">
        <div class="m-item__head">
          <span class="m-tag m-tag--blue">{{ tractorOperationLabel(job.operationType) }}</span>
          <span class="m-item__title">{{ job.plotCode }}</span>
          <span class="m-tag" :class="statusClass(job.status)">{{ tractorStatusLabel(job.status) }}</span>
        </div>
        <div class="m-item__meta">
          {{ job.deviceId }} · 分步 {{ job.currentStage }} · {{ shortTime(job.createdAt) }}
          <template v-if="job.operator"> · {{ job.operator }}</template>
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        安全事件
        <button class="m-link" :disabled="eventLoading" @click="loadEvents">{{ eventLoading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="eventLoading && !events.length" class="m-loading">加载中…</div>
      <div v-else-if="!events.length" class="m-empty">暂无安全事件</div>
      <div v-for="event in events" :key="event.id" class="m-item">
        <div class="m-item__head">
          <span class="m-tag" :class="levelClass(event.level)">{{ tractorSafetyKindLabel(event.kind) }}</span>
          <span class="m-item__title">{{ event.plotCode || event.deviceId || '—' }}</span>
        </div>
        <div class="m-item__detail">{{ event.message }}</div>
        <div class="m-item__meta">{{ shortTime(event.createdAt) }}</div>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          作业详情
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">操作<strong>{{ tractorOperationLabel(selected.operationType) }}</strong></div>
          <div class="m-detail-grid__item">状态<strong>{{ tractorStatusLabel(selected.status) }}</strong></div>
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotCode }}</strong></div>
          <div class="m-detail-grid__item">设备<strong>{{ selected.deviceId }}</strong></div>
          <div class="m-detail-grid__item">操作人<strong>{{ selected.operator || '—' }}</strong></div>
          <div class="m-detail-grid__item">完成分步<strong>{{ selected.currentStage }}</strong></div>
          <div class="m-detail-grid__item">开始<strong>{{ shortTime(selected.startedAt) }}</strong></div>
          <div class="m-detail-grid__item">结束<strong>{{ shortTime(selected.finishedAt) }}</strong></div>
        </div>
        <div v-if="selected.reason" class="m-detail-block">
          <div class="m-detail-block__line">原因：{{ selected.reason }}</div>
        </div>

        <div v-if="detailLoading" class="m-loading" style="margin-top: 10px">详情加载中…</div>
        <template v-else-if="detail">
          <div v-if="detail.stages.length" class="m-detail-block">
            <div class="m-detail-block__title">作业分步</div>
            <div v-for="stage in detail.stages" :key="stage.id" class="m-item">
              <div class="m-item__head">
                <span class="m-tag m-tag--gray">{{ tractorStageLabel(stage.stage) }}</span>
                <span class="m-item__title">{{ controlTypeLabel(stage.commandType) }}</span>
                <span class="m-tag" :class="stage.status === 'DONE' ? 'm-tag--green' : stage.status === 'FAILED' ? 'm-tag--red' : 'm-tag--amber'">
                  {{ tractorStageLabel(stage.status) }}
                </span>
              </div>
              <div v-if="stage.detail" class="m-item__detail">{{ stage.detail }}</div>
              <div class="m-item__meta">{{ shortTime(stage.createdAt) }}</div>
            </div>
          </div>

          <div v-if="detail.trajectory" class="m-detail-block">
            <div class="m-detail-block__title">作业轨迹</div>
            <div class="m-detail-block__line">来源：{{ detail.trajectory.source }} · 里程 {{ formatDistance(detail.trajectory.totalDistanceM) }} · 耗时 {{ detail.trajectory.durationMin }} 分钟</div>
            <div v-for="(warning, index) in detail.trajectory.warnings" :key="index" class="m-detail-block__line">⚠ {{ warning }}</div>
          </div>

          <div v-if="jobEvents.length" class="m-detail-block">
            <div class="m-detail-block__title">本作业安全事件</div>
            <div v-for="event in jobEvents" :key="event.id" class="m-detail-block__line">
              {{ tractorSafetyKindLabel(event.kind) }} · {{ event.message }} · {{ shortTime(event.createdAt) }}
            </div>
          </div>
        </template>

        <template v-if="canWrite && (selected.status === 'RUNNING' || selected.status === 'PAUSED')">
          <div class="m-actions">
            <button v-if="selected.status === 'RUNNING'" class="m-btn m-btn--small" :disabled="busy" @click="stop(false)">暂停</button>
            <button v-if="selected.status === 'PAUSED'" class="m-btn m-btn--small" :disabled="busy" @click="resume">恢复作业</button>
            <button class="m-btn m-btn--danger m-btn--small" :disabled="busy" @click="stop(true)">急停</button>
          </div>
        </template>
        <p v-else-if="selected.status === 'RUNNING' || selected.status === 'PAUSED'" class="m-muted" style="margin-top: 8px">需要拖拉机作业权限才能暂停或急停</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { controlTypeLabel, tractorOperationLabel, tractorSafetyKindLabel, tractorStageLabel, tractorStatusLabel } from '../labels'
import type { TractorJob, TractorJobDetail, TractorSafetyEvent } from '../types'

const chips = [
  { value: '', label: '全部' },
  { value: 'RUNNING', label: '作业中' },
  { value: 'PAUSED', label: '已暂停' },
  { value: 'PLANNED', label: '已排程' },
  { value: 'SAFETY_UNKNOWN', label: '安全未知' },
  { value: 'COMPLETED', label: '已完成' },
  { value: 'FAILED', label: '失败' },
  { value: 'ESTOPPED', label: '已急停' }
]

const canWrite = hasPerm('tractor:write')
const jobs = ref<TractorJob[]>([])
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const events = ref<TractorSafetyEvent[]>([])
const eventLoading = ref(false)
const filterStatus = ref('')
const selected = ref<TractorJob | null>(null)
const detail = ref<TractorJobDetail | null>(null)
const jobEvents = ref<TractorSafetyEvent[]>([])
const detailLoading = ref(false)
const busy = ref(false)

function statusClass(status: string): string {
  if (status === 'RUNNING') return 'm-tag--blue'
  if (status === 'COMPLETED') return 'm-tag--green'
  if (status === 'FAILED' || status === 'ESTOPPED') return 'm-tag--red'
  if (status === 'SAFETY_UNKNOWN') return 'm-tag--amber'
  if (status === 'PAUSED') return 'm-tag--amber'
  return 'm-tag--gray'
}

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  return 'm-tag--blue'
}

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return '—'
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.tractorJobs({ status: filterStatus.value || undefined, page: 1 })
    jobs.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '作业加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.tractorJobs({ status: filterStatus.value || undefined, page: page.value + 1 })
    jobs.value = [...jobs.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadEvents(): Promise<void> {
  eventLoading.value = true
  try {
    const result = await api.tractorSafetyEvents({ page: 1, size: 10 })
    events.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '安全事件加载失败', 'err')
  } finally {
    eventLoading.value = false
  }
}

function switchStatus(status: string): void {
  filterStatus.value = status
  void load()
}

function patchJob(job: TractorJob): void {
  const index = jobs.value.findIndex((item) => item.id === job.id)
  if (index >= 0) jobs.value[index] = job
  selected.value = job
  if (detail.value) detail.value = { ...detail.value, job }
}

async function openDetail(job: TractorJob): Promise<void> {
  selected.value = job
  detail.value = null
  jobEvents.value = []
  detailLoading.value = true
  try {
    const [detailResult, eventResult] = await Promise.allSettled([
      api.tractorJobDetail(job.id),
      api.tractorSafetyEvents({ jobId: job.id, page: 1, size: 20 })
    ])
    if (selected.value?.id !== job.id) return
    if (detailResult.status === 'fulfilled') {
      detail.value = detailResult.value
      if (detailResult.value.job) selected.value = detailResult.value.job
    }
    if (eventResult.status === 'fulfilled') jobEvents.value = eventResult.value.items
  } finally {
    detailLoading.value = false
  }
}

function closeDetail(): void {
  selected.value = null
  detail.value = null
  jobEvents.value = []
}

async function stop(emergency: boolean): Promise<void> {
  if (!selected.value) return
  if (emergency && !window.confirm('确认急停该作业？现场设备将立即停止。')) return
  busy.value = true
  try {
    patchJob(await api.tractorStop(selected.value.id, emergency))
    void loadEvents()
    showToast(emergency ? '已下发急停' : '已暂停作业', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'err')
  } finally {
    busy.value = false
  }
}

async function resume(): Promise<void> {
  if (!selected.value) return
  busy.value = true
  try {
    patchJob(await api.tractorResume(selected.value.id))
    showToast('已恢复作业', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '恢复失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load()
  void loadEvents()
})
</script>
