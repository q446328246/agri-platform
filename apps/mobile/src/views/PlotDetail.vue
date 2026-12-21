<template>
  <div class="m-page">
    <div v-if="loading && !detail" class="m-loading">加载中…</div>
    <div v-else-if="!detail" class="m-empty">地块不存在或无权查看</div>
    <template v-else>
      <div class="m-card">
        <div class="m-card__title">
          {{ detail.parcelName || detail.name || detail.parcelCode }}
          <span class="m-tag m-tag--green">{{ detail.areaMu }} 亩</span>
        </div>
        <div v-if="boundary" ref="mapEl" class="m-mini-map"></div>
        <p v-else class="m-muted">该地块暂无边界数据</p>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="locateOnMap">驾驶舱定位</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">档案信息</div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">地块编码<strong>{{ detail.parcelCode }}</strong></div>
          <div class="m-detail-grid__item">面积<strong>{{ detail.areaMu }} 亩</strong></div>
          <div class="m-detail-grid__item">类型<strong>{{ plotTypeLabel(detail.plotType || detail.type) }}</strong></div>
          <div class="m-detail-grid__item">状态<strong>{{ plotStatusLabel(detail.plotStatus || detail.status) }}</strong></div>
          <div class="m-detail-grid__item">当前作物<strong>{{ detail.currentCrop || '—' }}</strong></div>
          <div class="m-detail-grid__item">土壤类型<strong>{{ detail.soilType || '—' }}</strong></div>
          <div class="m-detail-grid__item">所属区域<strong>{{ regionText }}</strong></div>
          <div class="m-detail-grid__item">网格编码<strong>{{ detail.gridCode || '—' }}</strong></div>
          <div class="m-detail-grid__item">负责人<strong>{{ detail.ownerName || '—' }}</strong></div>
          <div class="m-detail-grid__item">联系电话<strong>{{ detail.ownerPhone || '—' }}</strong></div>
          <div class="m-detail-grid__item">更新时间<strong>{{ shortTime(detail.updatedAt) }}</strong></div>
          <div class="m-detail-grid__item">创建时间<strong>{{ shortTime(detail.createdAt) }}</strong></div>
        </div>
        <div v-if="detail.remark" class="m-detail-block">
          <div class="m-detail-block__title">备注</div>
          <div class="m-detail-block__line">{{ detail.remark }}</div>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">最近任务</div>
        <div v-if="taskLoading" class="m-loading">加载中…</div>
        <div v-else-if="!tasks.length" class="m-empty">暂无关联任务</div>
        <div v-for="task in tasks" :key="task.id" class="m-item">
          <div class="m-item__head">
            <span class="m-tag m-tag--blue">{{ TASK_TYPE_LABELS[task.type] ?? task.type }}</span>
            <span class="m-item__title">{{ task.name }}</span>
            <span class="m-tag" :class="taskStatusClass(task.status)">{{ TASK_STATUS_LABELS[task.status] ?? task.status }}</span>
          </div>
          <div class="m-item__meta">{{ shortTime(task.scheduledAt || task.createdAt) }}{{ task.assigneeName ? ` · ${task.assigneeName}` : '' }}</div>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">变更记录</div>
        <div v-if="historyLoading" class="m-loading">加载中…</div>
        <div v-else-if="!history.length" class="m-empty">暂无变更记录</div>
        <div v-for="log in history" :key="log.id" class="m-item">
          <div class="m-item__head">
            <span class="m-tag m-tag--gray">{{ log.action }}</span>
            <span class="m-item__title">{{ log.summary }}</span>
          </div>
          <div class="m-item__meta">{{ log.actor }} · {{ shortTime(log.createdAt) }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api, shortTime, showToast } from '../api'
import { parsePlotBoundary } from '../boundary'
import { plotStatusLabel, plotTypeLabel, TASK_STATUS_LABELS, TASK_TYPE_LABELS } from '../labels'
import type { FarmTask, PlotChangeLog, PlotDetail } from '../types'

const TILE_KEY = (import.meta.env.VITE_TIANDITU_KEY as string | undefined) || ''

const route = useRoute()
const router = useRouter()
const code = computed(() => String(route.params.code ?? ''))
const detail = ref<PlotDetail | null>(null)
const history = ref<PlotChangeLog[]>([])
const tasks = ref<FarmTask[]>([])
const loading = ref(false)
const historyLoading = ref(false)
const taskLoading = ref(false)
const mapEl = ref<HTMLElement | null>(null)
let map: L.Map | null = null

const boundary = computed(() => (detail.value ? parsePlotBoundary(detail.value) : null))
const regionText = computed(() => [detail.value?.regionName, detail.value?.villageName].filter(Boolean).join(' / ') || '—')

function taskStatusClass(status: string): string {
  if (status === 'RUNNING') return 'm-tag--blue'
  if (status === 'COMPLETED') return 'm-tag--green'
  if (status === 'CANCELLED') return 'm-tag--gray'
  return 'm-tag--amber'
}

function renderMap(): void {
  if (!mapEl.value || map || !boundary.value) return
  map = L.map(mapEl.value, { zoomControl: false, attributionControl: false, maxZoom: 18 })
  if (TILE_KEY) {
    L.tileLayer(
      `https://t{s}.tianditu.gov.cn/img_w/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=img` +
        `&STYLE=default&TILEMATRIXSET=w&FORMAT=tiles&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&tk=${TILE_KEY}`,
      { subdomains: ['0', '1', '2', '3', '4', '5', '6', '7'], maxZoom: 18, minZoom: 3 },
    ).addTo(map)
  }
  const polygon = L.polygon(boundary.value.rings as L.LatLngExpression[][], { color: '#16a34a', weight: 2, fillColor: '#22c55e', fillOpacity: 0.2 })
  polygon.addTo(map)
  const bounds = polygon.getBounds()
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [16, 16], maxZoom: 17 })
  else map.setView(boundary.value.center, 16)
  setTimeout(() => map?.invalidateSize(), 0)
}

function locateOnMap(): void {
  void router.push({ path: '/cockpit', query: { plot: code.value } })
}

async function load(): Promise<void> {
  loading.value = true
  historyLoading.value = true
  taskLoading.value = true
  const [detailResult, historyResult, taskResult] = await Promise.allSettled([
    api.plotById(code.value),
    api.plotHistory(code.value),
    api.tasks({ keyword: code.value, size: 5 })
  ])
  if (detailResult.status === 'fulfilled') {
    detail.value = detailResult.value
    await nextTick()
    renderMap()
  } else {
    showToast(detailResult.reason instanceof Error ? detailResult.reason.message : '地块加载失败', 'err')
  }
  if (historyResult.status === 'fulfilled') history.value = historyResult.value
  if (taskResult.status === 'fulfilled') tasks.value = taskResult.value.items
  historyLoading.value = false
  taskLoading.value = false
  loading.value = false
}

onMounted(() => {
  void load()
})

onUnmounted(() => {
  map?.remove()
  map = null
})
</script>
