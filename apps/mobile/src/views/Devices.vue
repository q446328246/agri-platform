<template>
  <div class="m-page">
    <div class="m-card">
      <input v-model.trim="keyword" class="m-input" placeholder="搜索设备名称 / 编号 / 地块" />
      <div class="m-field" style="margin: 10px 0 0">
        <select v-model="filterPlot" class="m-select">
          <option value="">全部地块</option>
          <option v-for="plot in plotOptions" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
        </select>
      </div>
    </div>

    <div class="m-chips">
      <button v-for="chip in statusChips" :key="chip.value" class="m-chip" :class="{ active: filterStatus === chip.value }" @click="filterStatus = chip.value">
        {{ chip.label }}<template v-if="chip.value"> {{ statusCount[chip.value] ?? 0 }}</template>
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        设备（{{ filtered.length }} / {{ devices.length }}）
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="loading && !devices.length" class="m-loading">加载中…</div>
      <div v-else-if="!filtered.length" class="m-empty">没有符合条件的设备</div>
      <div v-for="device in filtered" :key="device.id" class="m-item m-item--tap" @click="openDevice(device)">
        <div class="m-item__head">
          <span class="m-item__title">{{ device.name || device.deviceNo || device.id }}</span>
          <span class="m-tag" :class="statusClass(device.status)">{{ deviceStatusLabel(device.status) }}</span>
        </div>
        <div class="m-item__meta">
          {{ deviceTypeLabel(device.type) }}{{ device.plotCode ? ` · ${plotLabel(device.plotCode)}` : '' }}<br />
          最近上报 {{ shortTime(device.lastSeenAt ?? undefined) }} · {{ device.deviceNo || device.id }}
        </div>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="close">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.name || selected.deviceNo || selected.id }}
          <button class="m-sheet__close" @click="close">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">类型<strong>{{ deviceTypeLabel(selected.type) }}</strong></div>
          <div class="m-detail-grid__item">状态<strong>{{ deviceStatusLabel(selected.status) }}</strong></div>
          <div class="m-detail-grid__item">设备编号<strong>{{ selected.deviceNo || selected.id }}</strong></div>
          <div class="m-detail-grid__item">所属地块<strong>{{ selected.plotCode ? plotLabel(selected.plotCode) : '—' }}</strong></div>
          <div class="m-detail-grid__item">接入协议<strong>{{ selected.protocol || '—' }}</strong></div>
          <div class="m-detail-grid__item">最近上报<strong>{{ shortTime(selected.lastSeenAt ?? undefined) }}</strong></div>
        </div>
        <div v-if="selected.installCoords" class="m-muted" style="margin-top: 8px">
          安装坐标 {{ selected.installCoords.lng.toFixed(6) }}, {{ selected.installCoords.lat.toFixed(6) }}
        </div>

        <div class="m-card__title" style="margin: 14px 0 4px">
          最新遥测
          <button class="m-link" :disabled="readingLoading" @click="loadReadings(selected)">{{ readingLoading ? '加载中…' : '刷新' }}</button>
        </div>
        <div v-if="readingLoading && !readings.length" class="m-loading">加载中…</div>
        <div v-else-if="!readings.length" class="m-empty" style="padding: 16px 0">暂无遥测上报</div>
        <div v-for="reading in sortedReadings" :key="`${reading.metric}-${reading.depthCm ?? ''}`" class="m-reading">
          <span>{{ metricLabel(reading.metric) }}<span v-if="reading.depthCm" class="m-muted">（{{ reading.depthCm }}cm）</span></span>
          <b>{{ readingText(reading) }}</b>
        </div>
        <p v-if="readings.length" class="m-muted" style="margin-top: 6px">数据时间 {{ shortTime(latestReadingAt) }}</p>

        <div class="m-actions">
          <button class="m-btn" :disabled="!canLocate" @click="locate">驾驶舱定位</button>
        </div>
        <p v-if="!canLocate" class="m-muted" style="margin-top: 8px">该设备暂无安装坐标，且不是移动作业设备，无法在地图定位</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, shortTime, showToast } from '../api'
import { deviceStatusLabel, deviceTypeLabel, metricLabel, METRIC_LABELS } from '../labels'
import type { DeviceItem, PlotItem, TelemetryReading } from '../types'

const STATUS_CHIPS = [
  { value: '', label: '全部' },
  { value: 'ONLINE', label: '在线' },
  { value: 'FAULT', label: '故障' },
  { value: 'OFFLINE', label: '离线' },
  { value: 'MAINTENANCE', label: '维护' }
]
const METRIC_ORDER = Object.keys(METRIC_LABELS)

const router = useRouter()
const devices = ref<DeviceItem[]>([])
const plots = ref<PlotItem[]>([])
const loading = ref(false)
const keyword = ref('')
const filterPlot = ref('')
const filterStatus = ref('')
const selected = ref<DeviceItem | null>(null)
const readings = ref<TelemetryReading[]>([])
const readingLoading = ref(false)

const statusChips = STATUS_CHIPS
const plotByCode = computed(() => new Map(plots.value.map((plot) => [plot.parcelCode, plot.parcelName])))

const plotOptions = computed(() => {
  const map = new Map(plotByCode.value)
  for (const device of devices.value) {
    if (device.plotCode && !map.has(device.plotCode)) map.set(device.plotCode, device.plotCode)
  }
  return [...map].map(([parcelCode, parcelName]) => ({ parcelCode, parcelName })).sort((a, b) => a.parcelCode.localeCompare(b.parcelCode))
})

const statusCount = computed(() => {
  const count: Record<string, number> = {}
  for (const device of devices.value) count[device.status] = (count[device.status] ?? 0) + 1
  return count
})

function statusRank(status: string): number {
  if (status === 'FAULT') return 0
  if (status === 'OFFLINE') return 1
  if (status === 'MAINTENANCE') return 2
  return 3
}

/** 故障/离线优先，便于现场先处理异常设备 */
const filtered = computed(() => {
  const text = keyword.value.toLowerCase()
  return devices.value
    .filter((device) => !filterStatus.value || device.status === filterStatus.value)
    .filter((device) => !filterPlot.value || device.plotCode === filterPlot.value)
    .filter((device) => {
      if (!text) return true
      return [device.name, device.deviceNo, device.id, device.plotCode].some((value) => (value ?? '').toLowerCase().includes(text))
    })
    .sort((a, b) => statusRank(a.status) - statusRank(b.status) || (a.name || a.deviceNo || '').localeCompare(b.name || b.deviceNo || ''))
})

const sortedReadings = computed(() => [...readings.value].sort((a, b) => {
  const left = METRIC_ORDER.indexOf(a.metric)
  const right = METRIC_ORDER.indexOf(b.metric)
  return (left === -1 ? METRIC_ORDER.length : left) - (right === -1 ? METRIC_ORDER.length : right)
}))

const latestReadingAt = computed(() => readings.value.reduce((latest, reading) => (reading.recordedAt > latest ? reading.recordedAt : latest), ''))
const canLocate = computed(() => !!selected.value && (!!selected.value.installCoords || selected.value.type === 'AUTO_TRACTOR'))

function plotLabel(code: string): string {
  return plotByCode.value.get(code) ?? code
}

function statusClass(status: string): string {
  if (status === 'ONLINE') return 'm-tag--green'
  if (status === 'FAULT') return 'm-tag--red'
  if (status === 'MAINTENANCE') return 'm-tag--gray'
  return 'm-tag--amber'
}

function readingText(reading: TelemetryReading): string {
  if (reading.metric.startsWith('rtk')) return `${reading.value.toFixed(6)}${reading.unit ? ` ${reading.unit}` : ''}`
  const value = Math.abs(reading.value) >= 100 ? String(Math.round(reading.value)) : String(Math.round(reading.value * 10) / 10)
  return `${value}${reading.unit ? ` ${reading.unit}` : ''}`
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.devices()
    devices.value = result.items
    if (selected.value) {
      const fresh = result.items.find((device) => device.id === selected.value?.id)
      if (fresh) selected.value = fresh
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : '设备加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadPlots(): Promise<void> {
  try {
    const result = await api.plots()
    plots.value = result.items
  } catch {
    // 无 plot:read 时按设备自带 plotCode 兜底
  }
}

async function loadReadings(device: DeviceItem): Promise<void> {
  readingLoading.value = true
  try {
    const rows = await api.deviceLatest(device.id)
    if (selected.value?.id === device.id) readings.value = rows
  } catch (error) {
    if (selected.value?.id === device.id) showToast(error instanceof Error ? error.message : '遥测加载失败', 'err')
  } finally {
    if (selected.value?.id === device.id) readingLoading.value = false
  }
}

function openDevice(device: DeviceItem): void {
  selected.value = device
  readings.value = []
  void loadReadings(device)
}

function close(): void {
  selected.value = null
  readings.value = []
  readingLoading.value = false
}

function locate(): void {
  if (!selected.value) return
  const id = selected.value.id
  close()
  void router.push({ path: '/cockpit', query: { device: id } })
}

onMounted(() => {
  void loadPlots()
  void load()
})
</script>
