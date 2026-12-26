<template>
  <div class="m-page">
    <div class="m-card">
      <input v-model.trim="keyword" class="m-input" placeholder="搜索地块名称 / 编码" @keyup.enter="load" />
      <div class="m-actions">
        <button class="m-btn" :disabled="loading" @click="load">{{ loading ? '查询中…' : '查询' }}</button>
      </div>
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
    </div>

    <div class="m-card">
      <div class="m-card__title">
        地块（{{ total }}）
        <button v-if="canWrite" class="m-btn m-btn--small" @click="openCreate">新增地块</button>
      </div>
      <div v-if="loading && !plots.length" class="m-loading">加载中…</div>
      <div v-else-if="!plots.length" class="m-empty">没有符合条件的地块</div>
      <div v-for="plot in plots" :key="plot.parcelCode" class="m-item m-item--tap" @click="open(plot)">
        <div class="m-item__head">
          <span class="m-item__title">{{ plot.parcelName }}</span>
          <span class="m-tag m-tag--green">{{ plot.areaMu }} 亩</span>
        </div>
        <div class="m-item__meta">
          {{ plot.parcelCode }}{{ plot.currentCrop ? ` · ${plot.currentCrop}` : '' }}
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="createVisible" class="m-sheet-mask" @click.self="createVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          新增地块
          <button class="m-sheet__close" @click="createVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">地块名称（必填）</label>
          <input v-model.trim="form.parcelName" class="m-input" maxlength="50" placeholder="如：东一区 3 号地" />
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">地块类型</label>
            <select v-model="form.plotType" class="m-select">
              <option v-for="(label, code) in PLOT_TYPE_LABELS" :key="code" :value="code">{{ label }}</option>
            </select>
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">面积（亩，必填）</label>
            <input v-model.trim="form.areaMu" class="m-input" type="number" min="0.01" step="0.01" placeholder="0.00" />
          </div>
        </div>
        <div class="m-field">
          <label class="m-field__label">状态</label>
          <select v-model="form.plotStatus" class="m-select">
            <option v-for="(label, code) in PLOT_STATUS_LABELS" :key="code" :value="code">{{ label }}</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">当前作物</label>
          <input v-model.trim="form.currentCrop" class="m-input" maxlength="30" placeholder="如：玉米" />
        </div>
        <div class="m-field">
          <label class="m-field__label">土壤类型</label>
          <input v-model.trim="form.soilType" class="m-input" maxlength="30" placeholder="如：黑土" />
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
        <p class="m-muted">移动端建档案暂不绘制边界，如需边界请在桌面端编辑；边界面积以地图现算为准</p>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="createVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !formValid" @click="submitCreate">{{ busy ? '提交中…' : '建档' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, showToast } from '../api'
import { hasPerm } from '../auth'
import { PLOT_STATUS_LABELS, PLOT_TYPE_LABELS } from '../labels'
import type { PlotItem, PlotStats } from '../types'

const router = useRouter()
const canWrite = hasPerm('plot:write')
const createVisible = ref(false)
const busy = ref(false)
const form = reactive({
  parcelName: '',
  plotType: 'FIELD',
  areaMu: '',
  plotStatus: 'ACTIVE',
  currentCrop: '',
  soilType: '',
  ownerName: '',
  ownerPhone: '',
  remark: ''
})
const formValid = computed(() => form.parcelName !== '' && Number(form.areaMu) > 0)
const plots = ref<PlotItem[]>([])
const stats = ref<PlotStats | null>(null)
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const keyword = ref('')
const loading = ref(false)

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.plots({ keyword: keyword.value, page: 1 })
    plots.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '地块加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.plots({ keyword: keyword.value, page: page.value + 1 })
    plots.value = [...plots.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function open(plot: PlotItem): void {
  void router.push(`/plots/${encodeURIComponent(plot.parcelCode)}`)
}

function openCreate(): void {
  form.parcelName = ''
  form.plotType = 'FIELD'
  form.areaMu = ''
  form.plotStatus = 'ACTIVE'
  form.currentCrop = ''
  form.soilType = ''
  form.ownerName = ''
  form.ownerPhone = ''
  form.remark = ''
  createVisible.value = true
}

async function submitCreate(): Promise<void> {
  if (!formValid.value) return
  busy.value = true
  try {
    const created = await api.plotCreate({
      parcelName: form.parcelName,
      areaMu: Number(form.areaMu),
      plotType: form.plotType,
      plotStatus: form.plotStatus,
      ...(form.currentCrop ? { currentCrop: form.currentCrop } : {}),
      ...(form.soilType ? { soilType: form.soilType } : {}),
      ...(form.ownerName ? { ownerName: form.ownerName } : {}),
      ...(form.ownerPhone ? { ownerPhone: form.ownerPhone } : {}),
      ...(form.remark ? { remark: form.remark } : {})
    })
    showToast(`地块已建档：${created.parcelCode}`, 'ok')
    createVisible.value = false
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '建档失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  void load()
  try {
    stats.value = await api.plotStats()
  } catch {
    // 统计失败不影响列表
  }
})
</script>
