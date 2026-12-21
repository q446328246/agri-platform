<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">
        实时天气
        <span class="m-muted">{{ realtime ? `${realtime.location || '本站'} · ${sourceText}` : '' }}</span>
      </div>
      <div v-if="loading && !realtime" class="m-loading">加载中…</div>
      <div v-else-if="!realtime" class="m-empty">暂无气象数据</div>
      <template v-else>
        <div class="m-weather__main">
          <span class="m-weather__temp">{{ tempText }}</span>
          <div class="m-weather__side">
            <div>{{ weatherText }}</div>
            <div class="m-muted">更新 {{ shortTime(realtime.refreshedAt) }}</div>
          </div>
        </div>
        <div v-if="realtime.elements.length" class="m-weather__grid">
          <span v-for="element in realtime.elements" :key="element.key">
            {{ element.label }}
            <b>{{ formatValue(element.value, element.unit) }}</b>
          </span>
        </div>
      </template>
    </div>

    <div v-if="forecast" class="m-card">
      <div class="m-card__title">
        未来 {{ forecast.forecast.length }} 天
        <span class="m-muted">{{ forecast.location || '' }}</span>
      </div>
      <div class="m-forecast">
        <div v-for="day in forecast.forecast" :key="day.date" class="m-forecast__day">
          <b>{{ dayLabel(day.date) }}</b>
          {{ day.weather }}
          {{ Math.round(day.tempMin) }}~{{ Math.round(day.tempMax) }}℃
          <span v-if="day.rainProbability !== undefined" class="m-muted">降水 {{ day.rainProbability }}%</span>
        </div>
      </div>
      <p v-if="forecast.headline" class="m-weather__note">{{ forecast.headline }}</p>
    </div>

    <div v-if="forecast?.judges?.length" class="m-card">
      <div class="m-card__title">农事适宜度</div>
      <span v-for="judge in forecast.judges" :key="judge.operation" class="m-judge" :class="judge.suitable ? 'm-judge--ok' : 'm-judge--no'">
        {{ judge.label }}{{ judge.suitable ? ' 适宜' : ' 不宜' }}
      </span>
    </div>

    <div v-if="hourly.length" class="m-card">
      <div class="m-card__title">
        逐时预报
        <button class="m-link" @click="showAllHours = !showAllHours">{{ showAllHours ? '收起' : `查看全部 ${hourly.length} 小时` }}</button>
      </div>
      <div v-for="hour in visibleHours" :key="hour.hourAt" class="m-reading">
        <span>{{ hourLabel(hour.hourAt) }} · {{ hour.weather }}</span>
        <b>{{ Math.round(hour.temperature) }}℃ · 湿度 {{ Math.round(hour.humidity) }}%</b>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        气象预警（{{ alertTotal }}）
        <button class="m-link" :disabled="alertLoading" @click="loadAlerts">{{ alertLoading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div class="m-chips" style="padding-top: 2px">
        <button class="m-chip" :class="{ active: activeOnly }" @click="toggleActive">
          {{ activeOnly ? '仅生效中' : '全部预警' }}
        </button>
      </div>
      <div v-if="alertLoading && !alerts.length" class="m-loading">加载中…</div>
      <div v-else-if="!alerts.length" class="m-empty">暂无气象预警</div>
      <div v-for="alert in alerts" :key="alert.id" class="m-item">
        <div class="m-item__head">
          <span class="m-tag" :class="levelClass(alert.level)">{{ ALERT_LEVEL_LABELS[alert.level] ?? alert.level }}</span>
          <span class="m-tag m-tag--gray">{{ WEATHER_ALERT_TYPE_LABELS[alert.alertType] ?? alert.alertType }}</span>
          <span class="m-item__title">{{ alert.title }}</span>
        </div>
        <div v-if="alert.description" class="m-item__detail">{{ alert.description }}</div>
        <div class="m-item__meta">
          {{ alert.plotCode ? `${alert.plotCode} · ` : '' }}发布 {{ shortTime(alert.issuedAt) }}
          <template v-if="alert.expiresAt"> · 截止 {{ shortTime(alert.expiresAt) }}</template>
          <template v-if="alert.active === false"> · 已失效</template>
        </div>
      </div>
      <div v-if="alertPage < alertPages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="alertLoading" @click="loadMoreAlerts">{{ alertLoading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { ALERT_LEVEL_LABELS, WEATHER_ALERT_TYPE_LABELS } from '../labels'
import type { WeatherAlertItem, WeatherForecastDetail, WeatherRealtime } from '../types'

const realtime = ref<WeatherRealtime | null>(null)
const forecast = ref<WeatherForecastDetail | null>(null)
const alerts = ref<WeatherAlertItem[]>([])
const alertTotal = ref(0)
const alertPage = ref(1)
const alertPages = ref(1)
const loading = ref(false)
const alertLoading = ref(false)
const activeOnly = ref(false)
const showAllHours = ref(false)

const hourly = computed(() => forecast.value?.hourly ?? [])
const visibleHours = computed(() => (showAllHours.value ? hourly.value : hourly.value.slice(0, 12)))
const tempText = computed(() => {
  const element = realtime.value?.elements.find((item) => item.key === 'airTemperature')
  if (element && element.value !== null) return formatValue(element.value, '°')
  const today = forecast.value?.today
  return today ? `${Math.round(today.tempMin)}~${Math.round(today.tempMax)}°` : '—'
})
const weatherText = computed(() => {
  const today = forecast.value?.today
  if (today) return [today.weather, today.windDirection, today.windLevel ? `${today.windLevel} 级` : ''].filter(Boolean).join(' ')
  if (!realtime.value) return ''
  return realtime.value.stationStatus === 'ONLINE' ? '气象站在线' : '气象站暂无数据'
})
const sourceText = computed(() => {
  const source = realtime.value?.dataSource
  if (source === 'telemetry') return '站点遥测'
  if (source === 'unavailable') return '暂无数据'
  return source || '气象站'
})

function formatValue(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const text = Math.abs(value) >= 100 ? String(Math.round(value)) : String(Math.round(value * 10) / 10)
  return `${text}${unit ? ` ${unit}` : ''}`
}

function dayLabel(date: string): string {
  const at = new Date(`${date}T00:00:00`)
  if (Number.isNaN(at.getTime())) return date
  return `${at.getMonth() + 1}/${at.getDate()}`
}

function hourLabel(iso: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return iso
  return `${String(at.getHours()).padStart(2, '0')}:00`
}

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  return 'm-tag--blue'
}

async function load(): Promise<void> {
  loading.value = true
  const [realtimeResult, forecastResult] = await Promise.allSettled([api.weatherRealtime(), api.weatherForecast(7, 24)])
  if (realtimeResult.status === 'fulfilled') realtime.value = realtimeResult.value
  if (forecastResult.status === 'fulfilled') forecast.value = forecastResult.value
  if (realtimeResult.status === 'rejected' && forecastResult.status === 'rejected') {
    showToast(realtimeResult.reason instanceof Error ? realtimeResult.reason.message : '气象数据加载失败', 'err')
  }
  loading.value = false
}

async function loadAlerts(): Promise<void> {
  alertLoading.value = true
  try {
    const result = await api.weatherAlerts({ active: activeOnly.value ? true : undefined, page: 1 })
    alerts.value = result.items
    alertTotal.value = result.total
    alertPage.value = result.page
    alertPages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '预警加载失败', 'err')
  } finally {
    alertLoading.value = false
  }
}

async function loadMoreAlerts(): Promise<void> {
  alertLoading.value = true
  try {
    const result = await api.weatherAlerts({ active: activeOnly.value ? true : undefined, page: alertPage.value + 1 })
    alerts.value = [...alerts.value, ...result.items]
    alertPage.value = result.page
    alertPages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    alertLoading.value = false
  }
}

function toggleActive(): void {
  activeOnly.value = !activeOnly.value
  void loadAlerts()
}

onMounted(() => {
  void load()
  void loadAlerts()
})
</script>
