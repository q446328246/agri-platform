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
        <div class="m-card__title">
          档案信息
          <span v-if="canWrite" style="display: flex; gap: 6px">
            <button class="m-btn m-btn--ghost m-btn--small" @click="openTransfer">权属流转</button>
            <button class="m-btn m-btn--small" @click="openEdit">编辑档案</button>
          </span>
        </div>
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

    <div v-if="editVisible" class="m-sheet-mask" @click.self="editVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          编辑地块档案
          <button class="m-sheet__close" @click="editVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">地块名称</label>
          <input v-model.trim="form.parcelName" class="m-input" maxlength="50" />
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">地块类型</label>
            <select v-model="form.plotType" class="m-select">
              <option v-for="(label, code) in PLOT_TYPE_LABELS" :key="code" :value="code">{{ label }}</option>
            </select>
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">状态</label>
            <select v-model="form.plotStatus" class="m-select">
              <option v-for="(label, code) in PLOT_STATUS_LABELS" :key="code" :value="code">{{ label }}</option>
            </select>
          </div>
        </div>
        <div class="m-field">
          <label class="m-field__label">面积（亩）</label>
          <input v-model.trim="form.areaMu" class="m-input" type="number" min="0.01" step="0.01" />
        </div>
        <div class="m-field">
          <label class="m-field__label">当前作物</label>
          <input v-model.trim="form.currentCrop" class="m-input" maxlength="30" />
        </div>
        <div class="m-field">
          <label class="m-field__label">土壤类型</label>
          <input v-model.trim="form.soilType" class="m-input" maxlength="30" />
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">负责人</label>
            <input v-model.trim="form.ownerName" class="m-input" maxlength="30" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">联系电话</label>
            <input v-model.trim="form.ownerPhone" class="m-input" maxlength="20" />
          </div>
        </div>
        <div class="m-field">
          <label class="m-field__label">备注</label>
          <textarea v-model.trim="form.remark" class="m-textarea" maxlength="200"></textarea>
        </div>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="editVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !form.parcelName || !(Number(form.areaMu) > 0)" @click="submitEdit">{{ busy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <div v-if="transferVisible" class="m-sheet-mask" @click.self="transferVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          权属流转
          <button class="m-sheet__close" @click="transferVisible = false">✕</button>
        </div>
        <p class="m-muted">当前负责人：{{ detail?.ownerName || '未登记' }}{{ detail?.ownerPhone ? `（${detail.ownerPhone}）` : '' }}</p>
        <div class="m-field">
          <label class="m-field__label">新负责人（必填）</label>
          <input v-model.trim="transferForm.ownerName" class="m-input" maxlength="30" />
        </div>
        <div class="m-field">
          <label class="m-field__label">新联系电话</label>
          <input v-model.trim="transferForm.ownerPhone" class="m-input" maxlength="20" />
        </div>
        <div class="m-field">
          <label class="m-field__label">流转事由</label>
          <textarea v-model.trim="transferForm.reason" class="m-textarea" maxlength="200" placeholder="写入变更留痕，便于回查"></textarea>
        </div>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="transferVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !transferForm.ownerName" @click="submitTransfer">{{ busy ? '提交中…' : '确认流转' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { parsePlotBoundary } from '../boundary'
import { PLOT_STATUS_LABELS, PLOT_TYPE_LABELS, plotStatusLabel, plotTypeLabel, TASK_STATUS_LABELS, TASK_TYPE_LABELS } from '../labels'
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
const canWrite = hasPerm('plot:write')
const editVisible = ref(false)
const busy = ref(false)
const form = reactive({
  parcelName: '',
  plotType: '',
  plotStatus: '',
  areaMu: '',
  currentCrop: '',
  soilType: '',
  ownerName: '',
  ownerPhone: '',
  remark: ''
})

const transferVisible = ref(false)
const transferForm = reactive({ ownerName: '', ownerPhone: '', reason: '' })

function openTransfer(): void {
  if (!detail.value) return
  transferForm.ownerName = detail.value.ownerName || ''
  transferForm.ownerPhone = detail.value.ownerPhone || ''
  transferForm.reason = ''
  transferVisible.value = true
}

async function submitTransfer(): Promise<void> {
  busy.value = true
  try {
    await api.plotTransfer(code.value, {
      ownerName: transferForm.ownerName,
      ...(transferForm.ownerPhone ? { ownerPhone: transferForm.ownerPhone } : {}),
      ...(transferForm.reason ? { reason: transferForm.reason } : {})
    })
    transferVisible.value = false
    showToast('权属流转完成', 'ok')
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '流转失败', 'err')
  } finally {
    busy.value = false
  }
}

function openEdit(): void {
  if (!detail.value) return
  form.parcelName = detail.value.parcelName || detail.value.name || ''
  form.plotType = detail.value.plotType || detail.value.type || 'FIELD'
  form.plotStatus = detail.value.plotStatus || detail.value.status || 'ACTIVE'
  form.areaMu = String(detail.value.areaMu ?? '')
  form.currentCrop = detail.value.currentCrop || ''
  form.soilType = detail.value.soilType || ''
  form.ownerName = detail.value.ownerName || ''
  form.ownerPhone = detail.value.ownerPhone || ''
  form.remark = detail.value.remark || ''
  editVisible.value = true
}

async function submitEdit(): Promise<void> {
  busy.value = true
  try {
    await api.plotUpdate(code.value, {
      parcelName: form.parcelName,
      plotType: form.plotType,
      plotStatus: form.plotStatus,
      areaMu: Number(form.areaMu),
      soilType: form.soilType,
      currentCrop: form.currentCrop,
      ownerName: form.ownerName,
      ownerPhone: form.ownerPhone,
      remark: form.remark
    })
    editVisible.value = false
    showToast('地块档案已更新', 'ok')
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}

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
