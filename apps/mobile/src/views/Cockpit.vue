<template>
  <div class="m-page">
    <!-- 一张图：天地图影像 + 地块边界 + 设备点位 + 拖拉机 RTK 实时位置 -->
    <div class="m-map-wrap">
      <div ref="mapEl" class="m-map"></div>
      <div class="m-map-tools">
        <button type="button" aria-label="刷新数据" :disabled="loading" @click="load">⟳</button>
        <button type="button" aria-label="复位视野" @click="resetView">⤢</button>
      </div>
      <div class="m-map-legend">
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--plot"></i>地块</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--online"></i>在线</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--offline"></i>离线</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--fault"></i>故障</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--tractor"></i>拖拉机</span>
      </div>
      <div v-if="mapMessage" class="m-map-msg">{{ mapMessage }}</div>
    </div>

    <!-- 实时天气：无 weather:read 权限时不请求也不展示 -->
    <div v-if="canWeather" class="m-card">
      <div class="m-card__title">
        实时天气
        <span class="m-muted">{{ weather ? `${weather.location || '本站'} · ${weatherSource}` : '' }}</span>
      </div>
      <div v-if="weatherLoading && !weather" class="m-loading">加载中…</div>
      <div v-else-if="!weather" class="m-empty">暂无气象数据</div>
      <template v-else>
        <div class="m-weather__main">
          <span class="m-weather__temp">{{ weatherTemp }}</span>
          <div class="m-weather__side">
            <div>{{ weatherText }}</div>
            <div class="m-muted">更新 {{ shortTime(weather.refreshedAt) }}</div>
          </div>
        </div>
        <div v-if="weatherElements.length" class="m-weather__grid">
          <span v-for="element in weatherElements" :key="element.key">
            {{ element.label }}
            <b>{{ formatWeatherValue(element.value, element.unit) }}</b>
          </span>
        </div>
        <p v-if="forecast?.headline" class="m-weather__note">{{ forecast.headline }}</p>
      </template>
    </div>

    <div class="m-stats">
      <div class="m-stat">
        <div class="m-stat__value">{{ stats ? stats.totalPlots : '—' }}<small>块</small></div>
        <div class="m-stat__label">地块总数</div>
      </div>
      <div class="m-stat">
        <div class="m-stat__value">{{ stats ? stats.totalAreaMu.toLocaleString() : '—' }}<small>亩</small></div>
        <div class="m-stat__label">种植总面积</div>
      </div>
      <div class="m-stat">
        <div class="m-stat__value">{{ deviceText }}</div>
        <div class="m-stat__label">在线设备 / 总数</div>
      </div>
      <div class="m-stat">
        <div class="m-stat__value">{{ runningTasks ?? '—' }}<small>项</small></div>
        <div class="m-stat__label">进行中任务</div>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        待处置告警
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="loading && !alerts.length" class="m-loading">加载中…</div>
      <div v-else-if="!alerts.length" class="m-empty">暂无待处置告警</div>
      <div v-for="alert in alerts" :key="alert.id" class="m-item">
        <div class="m-item__head">
          <span class="m-tag" :class="levelClass(alert.level)">{{ ALERT_LEVEL_LABELS[alert.level] ?? alert.level }}</span>
          <span class="m-item__title">{{ alert.message }}</span>
          <button v-if="canHandleAlert" class="m-link" :disabled="handlingId !== ''" @click="handleAlert(alert)">
            {{ handlingId === alert.id ? '处理中…' : '标记处理' }}
          </button>
        </div>
        <div class="m-item__meta">{{ alert.plotCode || '—' }} · {{ shortTime(alert.createdAt) }}</div>
      </div>
      <p v-if="alertTotal > alerts.length" class="m-muted" style="margin-top: 8px">共 {{ alertTotal }} 条待处置，展示最近 {{ alerts.length }} 条，完整处置请到桌面端</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { ALERT_LEVEL_LABELS, deviceStatusLabel, deviceTypeLabel } from '../labels'
import { parsePlotBoundaries } from '../boundary'
import type { DeviceItem, PlotItem, PlotStats, TelemetryAlert, WeatherForecast, WeatherRealtime } from '../types'

const TILE_KEY = (import.meta.env.VITE_TIANDITU_KEY as string | undefined) || ''
const MAP_CENTER: [number, number] = [30.982425, 107.421325]
const MAP_ZOOM = 14
const WEATHER_KEYS = ['airHumidity', 'windSpeed', 'rainfall', 'soilMoisture', 'soilTemperature', 'lightIntensity', 'co2Concentration']

const route = useRoute()
const canWeather = hasPerm('weather:read')
const canHandleAlert = hasPerm('telemetry:write')

const stats = ref<PlotStats | null>(null)
const devices = ref<DeviceItem[]>([])
const alerts = ref<TelemetryAlert[]>([])
const alertTotal = ref(0)
const runningTasks = ref<number | null>(null)
const weather = ref<WeatherRealtime | null>(null)
const forecast = ref<WeatherForecast | null>(null)
const weatherLoading = ref(false)
const loading = ref(false)
const handlingId = ref('')
const mapEl = ref<HTMLElement | null>(null)
const mapMessage = ref('')
let map: L.Map | null = null
let plotLayer: L.LayerGroup | null = null
let deviceLayer: L.LayerGroup | null = null
let plotBounds: L.LatLngBounds | null = null
let viewInitialized = false
const plotShapes = new Map<string, L.Polygon>()
const deviceMarkers = new Map<string, L.CircleMarker>()
let rtkTimer: ReturnType<typeof setInterval> | undefined

const deviceText = computed(() => {
  if (!devices.value.length) return '—'
  const online = devices.value.filter((device) => device.status === 'ONLINE').length
  return `${online}/${devices.value.length}`
})

const weatherElements = computed(() => {
  const elements = weather.value?.elements ?? []
  return WEATHER_KEYS.flatMap((key) => {
    const element = elements.find((item) => item.key === key)
    return element && element.value !== null ? [element] : []
  }).slice(0, 4)
})

const weatherTemp = computed(() => {
  const element = weather.value?.elements.find((item) => item.key === 'airTemperature')
  if (element && element.value !== null) return formatWeatherValue(element.value, '°')
  const today = forecast.value?.today
  if (today) return `${Math.round(today.tempMin)}~${Math.round(today.tempMax)}°`
  return '—'
})

const weatherText = computed(() => {
  const today = forecast.value?.today
  if (today) {
    const wind = `${today.windDirection ?? ''}${today.windLevel ? `${today.windLevel} 级` : ''}`
    return [today.weather, wind].filter(Boolean).join(' ')
  }
  if (!weather.value) return ''
  return weather.value.stationStatus === 'ONLINE' ? '气象站在线' : '气象站暂无数据'
})

const weatherSource = computed(() => {
  const source = weather.value?.dataSource
  if (source === 'telemetry') return '站点遥测'
  if (source === 'unavailable') return '暂无数据'
  return source || '气象站'
})

function formatWeatherValue(value: number | null, unit: string): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const text = Math.abs(value) >= 100 ? String(Math.round(value)) : String(Math.round(value * 10) / 10)
  return `${text}${unit ? ` ${unit}` : ''}`
}

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  return 'm-tag--blue'
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
}

function statusColor(status: string): string {
  if (status === 'ONLINE') return '#16a34a'
  if (status === 'FAULT') return '#dc2626'
  if (status === 'MAINTENANCE') return '#64748b'
  return '#f59e0b'
}

function devicePopup(device: DeviceItem, extra?: string): string {
  const lines = [
    `<b>${escapeHtml(device.name || device.deviceNo || device.id)}</b>`,
    `${escapeHtml(deviceTypeLabel(device.type))} · ${escapeHtml(deviceStatusLabel(device.status))}`,
  ]
  if (device.plotCode) lines.push(`地块 ${escapeHtml(device.plotCode)}`)
  if (device.lastSeenAt) lines.push(`最近上报 ${escapeHtml(shortTime(device.lastSeenAt))}`)
  if (extra) lines.push(extra)
  return lines.join('<br/>')
}

function tiandituLayer(layer: 'img' | 'cia'): L.TileLayer {
  return L.tileLayer(
    `https://t{s}.tianditu.gov.cn/${layer}_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}` +
      `&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TILE_KEY}`,
    { subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'], maxZoom: 18, minZoom: 3 },
  )
}

function initMap(): void {
  if (!mapEl.value || map) return
  map = L.map(mapEl.value, { center: MAP_CENTER, zoom: MAP_ZOOM, maxZoom: 18, attributionControl: false })
  if (TILE_KEY) {
    tiandituLayer('img').addTo(map)
    tiandituLayer('cia').addTo(map)
  } else {
    mapMessage.value = '未配置天地图 Key，底图不可用'
  }
  plotLayer = L.layerGroup().addTo(map)
  deviceLayer = L.layerGroup().addTo(map)
  setTimeout(() => map?.invalidateSize(), 0)
}

function resetView(): void {
  if (!map) return
  if (plotBounds?.isValid()) map.fitBounds(plotBounds, { padding: [24, 24], maxZoom: 16 })
  else map.setView(MAP_CENTER, MAP_ZOOM)
}

/** 地块边界：清空重绘，避免刷新叠加；首屏自动框选全部地块 */
function renderPlots(items: PlotItem[]): void {
  if (!map || !plotLayer) return
  plotLayer.clearLayers()
  plotShapes.clear()
  plotBounds = null
  const boundaries = parsePlotBoundaries(items)
  const plotByCode = new Map(items.map((item) => [item.parcelCode, item]))
  for (const boundary of boundaries) {
    const plot = plotByCode.get(boundary.parcelCode)
    const meta = plot ? [`${plot.areaMu} 亩`, plot.currentCrop].filter(Boolean).join(' · ') : ''
    const polygon = L.polygon(boundary.rings as L.LatLngExpression[][], { color: '#16a34a', weight: 2, fillColor: '#22c55e', fillOpacity: 0.15 })
    polygon.bindPopup(`<b>${escapeHtml(boundary.name)}</b><br/>${escapeHtml(boundary.parcelCode)}${meta ? `<br/>${escapeHtml(meta)}` : ''}`)
    polygon.addTo(plotLayer)
    if (boundary.parcelCode) plotShapes.set(boundary.parcelCode, polygon)
    const bounds = polygon.getBounds()
    plotBounds = plotBounds ? plotBounds.extend(bounds) : bounds
  }
  if (!boundaries.length) {
    mapMessage.value = '服务端暂无地块边界'
    return
  }
  mapMessage.value = `已加载 ${boundaries.length} 个地块`
  if (!viewInitialized) {
    viewInitialized = true
    resetView()
  }
}

/** 拖拉机 RTK：只做增量更新，保留未上报的旧点位，避免 15 秒轮询闪烁 */
async function updateTractors(tractors: DeviceItem[]): Promise<void> {
  if (!deviceLayer) return
  await Promise.all(tractors.map(async (tractor) => {
    try {
      const [lngRows, latRows] = await Promise.all([
        api.latestTelemetry(tractor.id, 'rtkLongitude'),
        api.latestTelemetry(tractor.id, 'rtkLatitude'),
      ])
      const lng = Number(lngRows?.[0]?.value)
      const lat = Number(latRows?.[0]?.value)
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !deviceLayer) return
      const stale = deviceMarkers.get(tractor.id)
      if (stale) deviceLayer.removeLayer(stale)
      const marker = L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 })
        .bindPopup(devicePopup(tractor, '移动作业中'))
        .addTo(deviceLayer)
      deviceMarkers.set(tractor.id, marker)
    } catch { /* RTK 未上报的拖拉机暂不打点 */ }
  }))
}

/** 设备打点：固定设备用安装坐标；拖拉机用最新 RTK 遥测 */
async function renderDevices(items: DeviceItem[]): Promise<void> {
  if (!deviceLayer) return
  deviceLayer.clearLayers()
  deviceMarkers.clear()
  for (const device of items) {
    if (device.type === 'AUTO_TRACTOR') continue
    const coords = device.installCoords
    if (!coords || !Number.isFinite(coords.lng) || !Number.isFinite(coords.lat)) continue
    const marker = L.circleMarker([coords.lat, coords.lng], { radius: 5, color: '#fff', weight: 1.5, fillColor: statusColor(device.status), fillOpacity: 0.95 })
      .bindPopup(devicePopup(device))
      .addTo(deviceLayer)
    deviceMarkers.set(device.id, marker)
  }
  await updateTractors(items.filter((device) => device.type === 'AUTO_TRACTOR'))
}

function focusPlot(code: string): void {
  const polygon = plotShapes.get(code)
  if (!polygon || !map) {
    mapMessage.value = `未找到地块 ${code} 的边界`
    return
  }
  map.fitBounds(polygon.getBounds(), { padding: [24, 24], maxZoom: 17 })
  polygon.openPopup()
  mapMessage.value = `已定位地块 ${code}`
}

function focusDevice(id: string): void {
  const marker = deviceMarkers.get(id)
  if (!marker || !map) {
    mapMessage.value = '该设备暂无定位数据'
    return
  }
  map.setView(marker.getLatLng(), Math.max(map.getZoom(), 16))
  marker.openPopup()
  mapMessage.value = '已定位设备'
}

/** 跨页跳转：任务详情带 plot，设备页带 device */
function applyRouteFocus(): void {
  const plotCode = typeof route.query.plot === 'string' ? route.query.plot : ''
  const deviceId = typeof route.query.device === 'string' ? route.query.device : ''
  if (plotCode) focusPlot(plotCode)
  else if (deviceId) focusDevice(deviceId)
}

/** 驾驶舱一屏聚合：单项失败不拖垮整页，失败项留空态 */
async function load(): Promise<void> {
  if (loading.value) return
  loading.value = true
  const weatherTask = canWeather
    ? Promise.allSettled([api.weatherRealtime(), api.weatherForecast(1)])
    : null
  weatherLoading.value = !!weatherTask
  try {
    const [plotResult, overviewResult, taskResult, deviceResult, plotsResult] = await Promise.allSettled([
      api.plotStats(),
      api.overview(),
      api.tasks({ status: 'RUNNING', size: 1 }),
      api.devices(),
      api.plots()
    ])
    if (plotResult.status === 'fulfilled') stats.value = plotResult.value
    if (overviewResult.status === 'fulfilled') {
      const pending = overviewResult.value.alerts.filter((alert) => !alert.handled)
      alertTotal.value = pending.length
      alerts.value = pending.slice(0, 5)
    }
    if (taskResult.status === 'fulfilled') runningTasks.value = taskResult.value.total
    if (deviceResult.status === 'fulfilled') {
      devices.value = deviceResult.value.items
      await renderDevices(deviceResult.value.items)
    }
    if (plotsResult.status === 'fulfilled') renderPlots(plotsResult.value.items)
    if (weatherTask) {
      const [weatherResult, forecastResult] = await weatherTask
      if (weatherResult.status === 'fulfilled') weather.value = weatherResult.value
      if (forecastResult.status === 'fulfilled') forecast.value = forecastResult.value
    }
    applyRouteFocus()
  } finally {
    weatherLoading.value = false
    loading.value = false
  }
}

async function handleAlert(alert: TelemetryAlert): Promise<void> {
  if (handlingId.value) return
  handlingId.value = alert.id
  try {
    await api.handleAlert(alert.id)
    alerts.value = alerts.value.filter((item) => item.id !== alert.id)
    alertTotal.value = Math.max(0, alertTotal.value - 1)
    showToast('告警已标记处理', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '处理失败，请稍后重试', 'err')
  } finally {
    handlingId.value = ''
  }
}

onMounted(() => {
  initMap()
  void load()
  rtkTimer = setInterval(() => {
    void updateTractors(devices.value.filter((device) => device.type === 'AUTO_TRACTOR'))
  }, 15_000)
})

onUnmounted(() => {
  if (rtkTimer) clearInterval(rtkTimer)
  map?.remove()
  map = null
  plotLayer = null
  deviceLayer = null
  plotShapes.clear()
  deviceMarkers.clear()
})
</script>

<style scoped>
.m-map-wrap { position: relative; margin: 0 0 12px; border-radius: var(--radius); overflow: hidden; box-shadow: 0 1px 3px rgba(15, 23, 42, .08); }
.m-map { width: 100%; height: 46vh; min-height: 260px; max-height: 420px; }
.m-map-tools { position: absolute; right: 8px; top: 8px; z-index: 400; display: flex; flex-direction: column; gap: 6px; }
.m-map-tools button { width: 34px; height: 34px; border-radius: 8px; border: 1px solid rgba(15, 23, 42, .12); background: rgba(255, 255, 255, .92); color: var(--ink-600); font-size: 17px; line-height: 1; box-shadow: 0 1px 3px rgba(15, 23, 42, .15); }
.m-map-tools button:disabled { opacity: .5; }
.m-map-legend { position: absolute; left: 8px; bottom: 8px; z-index: 400; display: flex; flex-wrap: wrap; gap: 4px 8px; max-width: calc(100% - 120px); padding: 4px 8px; border-radius: 6px; background: rgba(255, 255, 255, .88); font-size: 11px; color: var(--ink-600); }
.m-map-legend__item { display: inline-flex; align-items: center; gap: 4px; }
.m-map-legend__dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.m-map-legend__dot--plot { background: #22c55e; }
.m-map-legend__dot--online { background: #16a34a; }
.m-map-legend__dot--offline { background: #f59e0b; }
.m-map-legend__dot--fault { background: #dc2626; }
.m-map-legend__dot--tractor { background: #2563eb; }
.m-map-msg { position: absolute; right: 8px; bottom: 8px; z-index: 400; padding: 2px 8px; border-radius: 6px; background: rgba(255, 255, 255, .88); font-size: 11px; color: var(--ink-600); }
.m-weather__main { display: flex; align-items: center; gap: 12px; }
.m-weather__temp { font-size: 30px; font-weight: 700; color: var(--green-900); line-height: 1.1; white-space: nowrap; }
.m-weather__side { font-size: 13px; color: var(--ink-900); line-height: 1.5; }
.m-weather__grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
.m-weather__grid > span { display: flex; flex-direction: column; gap: 2px; padding: 6px; border-radius: 8px; background: var(--bg); font-size: 11px; color: var(--ink-400); text-align: center; }
.m-weather__grid b { font-size: 12px; font-weight: 600; color: var(--ink-900); }
.m-weather__note { margin-top: 8px; font-size: 12px; line-height: 1.5; color: var(--ink-600); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
</style>
