<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-field">
        <label class="m-field__label">设备</label>
        <select v-model="deviceId" class="m-select" @change="onDeviceChange">
          <option value="">请选择设备</option>
          <option v-for="device in devices" :key="device.id" :value="device.id">
            {{ device.name || device.deviceNo || device.id }}{{ device.plotCode ? `（${device.plotCode}）` : '' }}
          </option>
        </select>
      </div>
      <div class="m-chips" style="padding-bottom: 0">
        <button v-for="chip in RANGE_CHIPS" :key="chip.hours" class="m-chip" :class="{ active: rangeHours === chip.hours }" @click="rangeHours = chip.hours; loadSeries()">
          {{ chip.label }}
        </button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        最新指标
        <button class="m-link" :disabled="latestLoading" @click="loadLatest">{{ latestLoading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="!deviceId" class="m-empty">先选择一台设备</div>
      <div v-else-if="latestLoading && !latest.length" class="m-loading">加载中…</div>
      <div v-else-if="!latest.length" class="m-empty">该设备暂无遥测上报</div>
      <template v-else>
        <div class="m-chips">
          <button v-for="item in latest" :key="item.metric" class="m-chip" :class="{ active: metric === item.metric }" @click="selectMetric(item.metric)">
            {{ metricLabel(item.metric) }}
          </button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">当前值<strong>{{ latestValue }}</strong></div>
          <div class="m-detail-grid__item">数据时间<strong>{{ shortTime(latestAt) }}</strong></div>
        </div>
      </template>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        {{ metric ? metricLabel(metric) : '历史曲线' }}
        <span class="m-muted">{{ rangeHours }}h</span>
      </div>
      <div v-if="!deviceId || !metric" class="m-empty">选择设备和指标后查看曲线</div>
      <div v-else-if="seriesLoading" class="m-loading">加载中…</div>
      <div v-else-if="!chart" class="m-empty">该时段暂无足够数据</div>
      <template v-else>
        <svg viewBox="0 0 320 110" style="width: 100%; height: 130px; display: block">
          <polyline :points="chart.points" fill="none" stroke="#15803d" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <line x1="0" y1="102" x2="320" y2="102" stroke="#e2e8f0" stroke-width="1" />
        </svg>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">最高<strong>{{ chart.max }}</strong></div>
          <div class="m-detail-grid__item">最低<strong>{{ chart.min }}</strong></div>
          <div class="m-detail-grid__item">平均<strong>{{ chart.avg }}</strong></div>
          <div class="m-detail-grid__item">样本数<strong>{{ chart.count }}</strong></div>
        </div>
      </template>
    </div>

    <div class="m-card">
      <div class="m-card__title">数据质量日志</div>
      <div v-if="!deviceId" class="m-empty">先选择设备</div>
      <div v-else-if="qualityLoading && !qualityLogs.length" class="m-loading">加载中…</div>
      <div v-else-if="!qualityLogs.length" class="m-empty">近期数据质量正常</div>
      <div v-for="log in qualityLogs" :key="log.id" class="m-item">
        <div class="m-item__head">
          <span class="m-item__title">{{ metricLabel(log.metric) }} · {{ log.value }}{{ log.unit ? ` ${log.unit}` : '' }}</span>
          <span class="m-tag m-tag--amber">{{ shortTime(log.recordedAt) }}</span>
        </div>
        <div class="m-item__meta">
          <span v-for="flag in log.flags" :key="flag" class="m-tag m-tag--red" style="margin-right: 4px">{{ qualityFlagLabel(flag) }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { metricLabel, qualityFlagLabel } from '../labels'
import type { DeviceItem, TelemetryHistoryPoint, TelemetryQualityLog, TelemetryReading } from '../types'

const RANGE_CHIPS = [
  { hours: 6, label: '6 小时' },
  { hours: 24, label: '24 小时' },
  { hours: 168, label: '7 天' }
]

const devices = ref<DeviceItem[]>([])
const deviceId = ref('')
const latest = ref<TelemetryReading[]>([])
const latestLoading = ref(false)
const metric = ref('')
const rangeHours = ref(24)
const series = ref<TelemetryHistoryPoint[]>([])
const seriesLoading = ref(false)
const qualityLogs = ref<TelemetryQualityLog[]>([])
const qualityLoading = ref(false)

const latestAt = computed(() => latest.value[0]?.recordedAt ?? '')
const latestValue = computed(() => {
  const reading = latest.value.find((item) => item.metric === metric.value) ?? latest.value[0]
  return reading ? `${reading.value}${reading.unit ? ` ${reading.unit}` : ''}` : '—'
})

const chart = computed(() => {
  const points = [...series.value].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))
  if (points.length < 2) return null
  const values = points.map((point) => point.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const coords = points.map((point, index) => {
    const x = (index / (points.length - 1)) * 320
    const y = 100 - ((point.value - min) / span) * 84
    return `${x.toFixed(1)},${y.toFixed(1)}`
  })
  const avg = values.reduce((total, value) => total + value, 0) / values.length
  const round = (value: number) => String(Math.round(value * 10) / 10)
  return { points: coords.join(' '), min: round(min), max: round(max), avg: round(avg), count: points.length }
})

async function loadDevices(): Promise<void> {
  try {
    const result = await api.devices()
    devices.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '设备加载失败', 'err')
  }
}

async function loadLatest(): Promise<void> {
  if (!deviceId.value) return
  latestLoading.value = true
  try {
    latest.value = await api.deviceLatest(deviceId.value)
    if (!metric.value || !latest.value.some((item) => item.metric === metric.value)) {
      metric.value = latest.value[0]?.metric ?? ''
    }
    await loadSeries()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '遥测加载失败', 'err')
  } finally {
    latestLoading.value = false
  }
}

async function loadSeries(): Promise<void> {
  if (!deviceId.value || !metric.value) return
  seriesLoading.value = true
  try {
    const from = new Date(Date.now() - rangeHours.value * 3600_000).toISOString()
    series.value = await api.telemetrySeries({ deviceId: deviceId.value, metric: metric.value, from, size: 500 })
  } catch (error) {
    series.value = []
    showToast(error instanceof Error ? error.message : '曲线加载失败', 'err')
  } finally {
    seriesLoading.value = false
  }
}

async function loadQuality(): Promise<void> {
  if (!deviceId.value) return
  qualityLoading.value = true
  try {
    qualityLogs.value = await api.qualityLogs({ deviceId: deviceId.value, size: 20 })
  } catch {
    qualityLogs.value = []
  } finally {
    qualityLoading.value = false
  }
}

function selectMetric(next: string): void {
  metric.value = next
  void loadSeries()
}

function onDeviceChange(): void {
  latest.value = []
  series.value = []
  qualityLogs.value = []
  metric.value = ''
  void loadLatest()
  void loadQuality()
}

onMounted(() => {
  void loadDevices()
})
</script>
