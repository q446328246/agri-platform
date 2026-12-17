<template>
  <div class="m-page">
    <!-- 一张图：天地图影像 + 地块边界 + 设备点位 + 拖拉机 RTK 实时位置 -->
    <div class="m-map-wrap">
      <div ref="mapEl" class="m-map"></div>
      <div class="m-map-legend">
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--plot"></i>地块</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--online"></i>在线</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--offline"></i>离线</span>
        <span class="m-map-legend__item"><i class="m-map-legend__dot m-map-legend__dot--tractor"></i>拖拉机</span>
      </div>
      <div v-if="mapMessage" class="m-map-msg">{{ mapMessage }}</div>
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
        </div>
        <div class="m-item__meta">{{ alert.plotCode || '—' }} · {{ shortTime(alert.createdAt) }}</div>
      </div>
      <p v-if="alertTotal > alerts.length" class="m-muted" style="margin-top: 8px">共 {{ alertTotal }} 条待处置，展示最近 {{ alerts.length }} 条，完整处置请到桌面端</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api, shortTime } from '../api'
import { ALERT_LEVEL_LABELS } from '../labels'
import { parsePlotBoundaries } from '../boundary'
import type { DeviceItem, PlotItem, PlotStats, TelemetryAlert } from '../types'

const TILE_KEY = (import.meta.env.VITE_TIANDITU_KEY as string | undefined) || ''
const MAP_CENTER: [number, number] = [30.982425, 107.421325]
const MAP_ZOOM = 14

const stats = ref<PlotStats | null>(null)
const devices = ref<DeviceItem[]>([])
const alerts = ref<TelemetryAlert[]>([])
const alertTotal = ref(0)
const runningTasks = ref<number | null>(null)
const loading = ref(false)
const mapEl = ref<HTMLElement | null>(null)
const mapMessage = ref('')
let map: L.Map | null = null
let deviceLayer: L.LayerGroup | null = null
let rtkTimer: ReturnType<typeof setInterval> | undefined

const deviceText = computed(() => {
  if (!devices.value.length) return '—'
  const online = devices.value.filter((device) => device.status === 'ONLINE').length
  return `${online}/${devices.value.length}`
})

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  return 'm-tag--blue'
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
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
  tiandituLayer('img').addTo(map)
  tiandituLayer('cia').addTo(map)
  deviceLayer = L.layerGroup().addTo(map)
}

/** 地块边界：有几何画多边形，无几何回退地块中心打点 */
function renderPlots(items: PlotItem[]): void {
  if (!map) return
  const boundaries = parsePlotBoundaries(items)
  if (boundaries.length) {
    const group = L.layerGroup()
    for (const boundary of boundaries) {
      const polygon = L.polygon(boundary.rings as L.LatLngExpression[][], { color: '#16a34a', weight: 2, fillColor: '#22c55e', fillOpacity: 0.15 })
      polygon.bindPopup(`<b>${escapeHtml(boundary.name)}</b><br/>${escapeHtml(boundary.parcelCode)}`)
      group.addTo(map)
      group.addLayer(polygon)
    }
    const bounds = L.latLngBounds(boundaries.map((boundary) => boundary.center))
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [20, 20] })
    mapMessage.value = `已加载 ${boundaries.length} 个地块`
    return
  }
  mapMessage.value = '服务端暂无地块边界'
}

/** 设备打点：固定设备用安装坐标；拖拉机用最新 RTK 遥测 */
async function renderDevices(items: DeviceItem[]): Promise<void> {
  if (!deviceLayer) return
  deviceLayer.clearLayers()
  for (const device of items) {
    if (device.type === 'AUTO_TRACTOR') continue
    const coords = device.installCoords
    if (!coords || !Number.isFinite(coords.lng) || !Number.isFinite(coords.lat)) continue
    const online = device.status === 'ONLINE'
    L.circleMarker([coords.lat, coords.lng], { radius: 5, color: '#fff', weight: 1.5, fillColor: online ? '#16a34a' : '#f59e0b', fillOpacity: 0.95 })
      .bindPopup(`<b>${escapeHtml(device.name || device.deviceNo || device.id)}</b><br/>${online ? '在线' : '离线'}`)
      .addTo(deviceLayer)
  }
  // 拖拉机 RTK 实时位置
  const tractors = items.filter((device) => device.type === 'AUTO_TRACTOR')
  await Promise.all(tractors.map(async (tractor) => {
    try {
      const [lngRows, latRows] = await Promise.all([
        api.latestTelemetry(tractor.id, 'rtkLongitude'),
        api.latestTelemetry(tractor.id, 'rtkLatitude'),
      ])
      const lng = Number(lngRows?.[0]?.value)
      const lat = Number(latRows?.[0]?.value)
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || !deviceLayer) return
      L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 })
        .bindPopup(`<b>${escapeHtml(tractor.name || tractor.deviceNo || tractor.id)}</b><br/>移动作业中`)
        .addTo(deviceLayer)
    } catch { /* RTK 未上报的拖拉机不打点 */ }
  }))
}

/** 驾驶舱一屏聚合：单项失败不拖垮整页，失败项留空态 */
async function load(): Promise<void> {
  loading.value = true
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
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  initMap()
  void load()
  rtkTimer = setInterval(() => void renderDevices(devices.value), 15_000)
})

onUnmounted(() => {
  if (rtkTimer) clearInterval(rtkTimer)
  map?.remove()
  map = null
  deviceLayer = null
})
</script>

<style scoped>
.m-map-wrap { position: relative; margin: 10px 12px 0; border-radius: var(--radius); overflow: hidden; box-shadow: 0 1px 3px rgba(15, 23, 42, .08); }
.m-map { width: 100%; height: 46vh; min-height: 260px; max-height: 420px; }
.m-map-legend { position: absolute; left: 8px; bottom: 8px; z-index: 400; display: flex; gap: 8px; padding: 4px 8px; border-radius: 6px; background: rgba(255, 255, 255, .88); font-size: 11px; color: var(--ink-600); }
.m-map-legend__item { display: inline-flex; align-items: center; gap: 4px; }
.m-map-legend__dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
.m-map-legend__dot--plot { background: #22c55e; }
.m-map-legend__dot--online { background: #16a34a; }
.m-map-legend__dot--offline { background: #f59e0b; }
.m-map-legend__dot--tractor { background: #2563eb; }
.m-map-msg { position: absolute; right: 8px; top: 8px; z-index: 400; padding: 2px 8px; border-radius: 6px; background: rgba(255, 255, 255, .88); font-size: 11px; color: var(--ink-600); }
</style>