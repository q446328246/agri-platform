<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-field" style="margin-bottom: 0">
        <label class="m-field__label">按地块筛选</label>
        <select v-model="filterPlot" class="m-select" @change="load">
          <option value="">全部地块</option>
          <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
        </select>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        种植季（{{ seasons.length }}）
        <button v-if="canWrite" class="m-link" @click="toggleCreate">{{ createVisible ? '收起' : '新增季度' }}</button>
      </div>

      <div v-if="createVisible" class="m-detail-block">
        <div class="m-field">
          <label class="m-field__label">地块</label>
          <select v-model="form.plotCode" class="m-select">
            <option value="">请选择地块</option>
            <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
          </select>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">作物</label>
            <input v-model.trim="form.crop" class="m-input" placeholder="如：水稻" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">品种</label>
            <input v-model.trim="form.variety" class="m-input" placeholder="选填" />
          </div>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">年份</label>
            <input v-model.number="form.seasonYear" class="m-input" type="number" min="2000" max="2100" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">第几季</label>
            <input v-model.number="form.seasonIndex" class="m-input" type="number" min="1" max="12" />
          </div>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">播种日期</label>
            <input v-model="form.plantDate" class="m-input" type="date" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">收获日期</label>
            <input v-model="form.harvestDate" class="m-input" type="date" />
          </div>
        </div>
        <div class="m-field">
          <label class="m-field__label">状态</label>
          <select v-model="form.status" class="m-select">
            <option v-for="option in STATUS_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">产量（kg，选填）</label>
          <input v-model.number="form.yieldKg" class="m-input" type="number" min="0" step="0.1" />
        </div>
        <div class="m-field">
          <label class="m-field__label">备注（选填）</label>
          <textarea v-model.trim="form.note" class="m-textarea" rows="2"></textarea>
        </div>
        <button class="m-btn m-btn--block" :disabled="creating" @click="createSeason">{{ creating ? '保存中…' : '创建种植季' }}</button>
      </div>

      <div v-if="loading && !seasons.length" class="m-loading">加载中…</div>
      <div v-else-if="!seasons.length" class="m-empty">暂无种植季档案</div>
      <div v-for="season in seasons" :key="season.id" class="m-item" :class="{ 'm-item--tap': canWrite }" @click="canWrite && openEdit(season)">
        <div class="m-item__head">
          <span class="m-item__title">{{ season.crop }}{{ season.variety ? ` · ${season.variety}` : '' }}</span>
          <span class="m-tag" :class="season.status === 'growing' ? 'm-tag--green' : season.status === 'harvested' ? 'm-tag--blue' : 'm-tag--gray'">{{ cropSeasonStatusLabel(season.status) }}</span>
        </div>
        <div class="m-item__meta">
          {{ season.plotCode }} · {{ season.seasonYear }} 年第 {{ season.seasonIndex }} 季
          <template v-if="season.plantDate"> · 播 {{ season.plantDate }}</template>
          <template v-if="season.harvestDate"> · 收 {{ season.harvestDate }}</template>
        </div>
        <div v-if="season.yieldKg !== null" class="m-item__detail">产量 {{ season.yieldKg }} kg</div>
      </div>
    </div>

    <div v-if="editing" class="m-sheet-mask" @click.self="closeEdit">
      <div class="m-sheet">
        <div class="m-sheet__title">
          编辑种植季
          <button class="m-sheet__close" @click="closeEdit">✕</button>
        </div>
        <div class="m-detail-block">
          <div class="m-muted">{{ editing.seasonCode }}</div>
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">作物</label>
              <input v-model.trim="editForm.crop" class="m-input" />
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">品种</label>
              <input v-model.trim="editForm.variety" class="m-input" />
            </div>
          </div>
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">播种日期</label>
              <input v-model="editForm.plantDate" class="m-input" type="date" />
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">收获日期</label>
              <input v-model="editForm.harvestDate" class="m-input" type="date" />
            </div>
          </div>
          <div class="m-field">
            <label class="m-field__label">状态</label>
            <select v-model="editForm.status" class="m-select">
              <option v-for="option in STATUS_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">产量（kg）</label>
            <input v-model.number="editForm.yieldKg" class="m-input" type="number" min="0" step="0.1" />
          </div>
          <div class="m-field">
            <label class="m-field__label">备注</label>
            <textarea v-model.trim="editForm.note" class="m-textarea" rows="2"></textarea>
          </div>
        </div>
        <div class="m-actions">
          <button class="m-btn" :disabled="saving" @click="saveEdit">{{ saving ? '保存中…' : '保存修改' }}</button>
          <button class="m-btn m-btn--danger" :disabled="deleting" @click="removeSeason">{{ deleting ? '删除中…' : '删除' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, showToast } from '../api'
import { hasPerm } from '../auth'
import { cropSeasonStatusLabel } from '../labels'
import type { CropSeason, CropSeasonStatus, PlotItem } from '../types'

const STATUS_OPTIONS: Array<{ value: CropSeasonStatus; label: string }> = [
  { value: 'planned', label: '计划中' },
  { value: 'growing', label: '生长中' },
  { value: 'harvested', label: '已收获' }
]

const canWrite = hasPerm('plot:write')
const plots = ref<PlotItem[]>([])
const seasons = ref<CropSeason[]>([])
const filterPlot = ref('')
const loading = ref(false)
const createVisible = ref(false)
const creating = ref(false)

const form = reactive({
  plotCode: '',
  crop: '',
  variety: '',
  seasonYear: new Date().getFullYear(),
  seasonIndex: 1,
  plantDate: '',
  harvestDate: '',
  status: 'planned' as CropSeasonStatus,
  yieldKg: undefined as number | undefined,
  note: ''
})

const editing = ref<CropSeason | null>(null)
const saving = ref(false)
const deleting = ref(false)
const editForm = reactive({
  crop: '',
  variety: '',
  plantDate: '',
  harvestDate: '',
  status: 'planned' as CropSeasonStatus,
  yieldKg: undefined as number | undefined,
  note: ''
})

async function load(): Promise<void> {
  loading.value = true
  try {
    seasons.value = await api.seasons(filterPlot.value ? { plotCode: filterPlot.value } : undefined)
  } catch (error) {
    showToast(error instanceof Error ? error.message : '种植季加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadPlots(): Promise<void> {
  try {
    const result = await api.plots({ size: 200 })
    plots.value = result.items
  } catch {
    plots.value = []
  }
}

function toggleCreate(): void {
  createVisible.value = !createVisible.value
  if (createVisible.value && filterPlot.value) form.plotCode = filterPlot.value
}

async function createSeason(): Promise<void> {
  if (!form.plotCode || !form.crop || !form.seasonYear) {
    showToast('地块、作物和年份为必填项', 'err')
    return
  }
  creating.value = true
  try {
    await api.createSeason({
      plotCode: form.plotCode,
      crop: form.crop,
      seasonYear: form.seasonYear,
      ...(form.variety ? { variety: form.variety } : {}),
      seasonIndex: form.seasonIndex || 1,
      ...(form.plantDate ? { plantDate: form.plantDate } : {}),
      ...(form.harvestDate ? { harvestDate: form.harvestDate } : {}),
      status: form.status,
      ...(typeof form.yieldKg === 'number' && !Number.isNaN(form.yieldKg) ? { yieldKg: form.yieldKg } : {}),
      ...(form.note ? { note: form.note } : {})
    })
    showToast('种植季已创建', 'ok')
    form.crop = ''
    form.variety = ''
    form.plantDate = ''
    form.harvestDate = ''
    form.yieldKg = undefined
    form.note = ''
    createVisible.value = false
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '创建失败', 'err')
  } finally {
    creating.value = false
  }
}

function openEdit(season: CropSeason): void {
  editing.value = season
  editForm.crop = season.crop
  editForm.variety = season.variety ?? ''
  editForm.plantDate = season.plantDate ?? ''
  editForm.harvestDate = season.harvestDate ?? ''
  editForm.status = season.status
  editForm.yieldKg = season.yieldKg ?? undefined
  editForm.note = season.note ?? ''
}

function closeEdit(): void {
  editing.value = null
}

async function saveEdit(): Promise<void> {
  const season = editing.value
  if (!season) return
  if (!editForm.crop) {
    showToast('作物不能为空', 'err')
    return
  }
  saving.value = true
  try {
    await api.updateSeason(season.seasonCode, {
      crop: editForm.crop,
      variety: editForm.variety,
      plantDate: editForm.plantDate,
      harvestDate: editForm.harvestDate,
      status: editForm.status,
      yieldKg: typeof editForm.yieldKg === 'number' && !Number.isNaN(editForm.yieldKg) ? editForm.yieldKg : null,
      note: editForm.note
    })
    showToast('种植季已更新', 'ok')
    closeEdit()
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    saving.value = false
  }
}

async function removeSeason(): Promise<void> {
  const season = editing.value
  if (!season) return
  if (!window.confirm(`确认删除 ${season.crop} ${season.seasonYear} 年第 ${season.seasonIndex} 季档案？`)) return
  deleting.value = true
  try {
    await api.deleteSeason(season.seasonCode)
    showToast('种植季已删除', 'ok')
    closeEdit()
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  } finally {
    deleting.value = false
  }
}

onMounted(() => {
  void loadPlots()
  void load()
})
</script>
