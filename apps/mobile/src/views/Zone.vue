<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">
        片区（{{ zones.length }}）
        <button v-if="canWrite" class="m-link" @click="createVisible = !createVisible">{{ createVisible ? '收起' : '新建片区' }}</button>
      </div>
      <div v-if="createVisible" class="m-detail-block">
        <div class="m-field">
          <label class="m-field__label">片区名称</label>
          <input v-model.trim="createForm.zoneName" class="m-input" placeholder="如：东区示范片" />
        </div>
        <div class="m-field">
          <label class="m-field__label">片区编码（选填）</label>
          <input v-model.trim="createForm.zoneCode" class="m-input" placeholder="留空自动生成" />
        </div>
        <div class="m-field">
          <label class="m-field__label">标识色</label>
          <input v-model="createForm.color" class="m-input" type="color" style="height: 40px; padding: 4px" />
        </div>
        <div class="m-field">
          <label class="m-field__label">说明（选填）</label>
          <textarea v-model.trim="createForm.description" class="m-textarea" rows="2" placeholder="用途、责任人或备注"></textarea>
        </div>
        <button class="m-btn m-btn--block" :disabled="creating" @click="createZone">{{ creating ? '创建中…' : '创建片区' }}</button>
      </div>

      <div v-if="loading && !zones.length" class="m-loading">加载中…</div>
      <div v-else-if="!zones.length" class="m-empty">暂无片区</div>
      <div v-for="zone in zones" :key="zone.zoneCode" class="m-item m-item--tap" @click="openZone(zone.zoneCode)">
        <div class="m-item__head">
          <span class="m-item__title">
            <span class="m-color-dot" :style="{ background: zone.color || '#15803d' }"></span>
            {{ zone.zoneName }}
          </span>
          <span class="m-tag m-tag--blue">{{ zone.plotCount ?? zone.plots?.length ?? 0 }} 地块</span>
        </div>
        <div class="m-item__meta">
          {{ zone.zoneCode }}<template v-if="typeof zone.areaMu === 'number'"> · {{ zone.areaMu }} 亩</template>
          <template v-if="zone.description"> · {{ zone.description }}</template>
        </div>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeZone">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.zoneName }}
          <button class="m-sheet__close" @click="closeZone">✕</button>
        </div>

        <div v-if="detailLoading" class="m-loading">加载中…</div>
        <template v-else>
          <div class="m-detail-grid">
            <div class="m-detail-grid__item">编码<strong>{{ selected.zoneCode }}</strong></div>
            <div class="m-detail-grid__item">地块<strong>{{ selected.plots?.length ?? 0 }}</strong></div>
            <div class="m-detail-grid__item">面积<strong>{{ selected.areaMu ?? '—' }}{{ typeof selected.areaMu === 'number' ? ' 亩' : '' }}</strong></div>
          </div>

          <div class="m-card__title" style="margin: 12px 0 6px">片区地块</div>
          <div v-if="!selected.plots?.length" class="m-empty">尚未划入地块</div>
          <div v-for="plot in selected.plots" :key="plot.parcelCode" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ plot.parcelName }}</span>
              <button v-if="canWrite" class="m-link" @click="removePlot(plot.parcelCode)">移出</button>
            </div>
            <div class="m-item__meta">{{ plot.parcelCode }} · {{ plot.areaMu ?? '—' }} 亩</div>
          </div>

          <template v-if="canWrite">
            <div class="m-card__title" style="margin: 12px 0 6px">划入地块</div>
            <div class="m-field">
              <select v-model="assignCode" class="m-select">
                <option value="">选择未划入的地块</option>
                <option v-for="plot in availablePlots" :key="plot.parcelCode" :value="plot.parcelCode">
                  {{ plot.parcelName }}（{{ plot.parcelCode }}）
                </option>
              </select>
            </div>
            <button class="m-btn m-btn--block" :disabled="!assignCode || assigning" @click="assignPlot">{{ assigning ? '划入中…' : '划入该地块' }}</button>

            <div class="m-card__title" style="margin: 14px 0 6px">编辑片区</div>
            <div class="m-field">
              <label class="m-field__label">名称</label>
              <input v-model.trim="editForm.zoneName" class="m-input" />
            </div>
            <div class="m-field">
              <label class="m-field__label">标识色</label>
              <input v-model="editForm.color" class="m-input" type="color" style="height: 40px; padding: 4px" />
            </div>
            <div class="m-field">
              <label class="m-field__label">说明</label>
              <textarea v-model.trim="editForm.description" class="m-textarea" rows="2"></textarea>
            </div>
            <div class="m-actions">
              <button class="m-btn" :disabled="saving" @click="saveZone">{{ saving ? '保存中…' : '保存修改' }}</button>
              <button class="m-btn m-btn--danger" :disabled="deleting" @click="deleteZone">{{ deleting ? '删除中…' : '删除片区' }}</button>
            </div>
            <p class="m-muted" style="margin-top: 6px">片区内有地块时需先移出地块才能删除。</p>
          </template>
          <p v-else class="m-muted" style="margin-top: 10px">当前账号无地块写权限，仅可查看。</p>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, showToast } from '../api'
import { hasPerm } from '../auth'
import type { PlotItem, PlotZone } from '../types'

const canWrite = hasPerm('plot:write')
const zones = ref<PlotZone[]>([])
const plots = ref<PlotItem[]>([])
const loading = ref(false)
const creating = ref(false)
const createVisible = ref(false)
const createForm = reactive({ zoneName: '', zoneCode: '', color: '#15803d', description: '' })

const selected = ref<PlotZone | null>(null)
const detailLoading = ref(false)
const assignCode = ref('')
const assigning = ref(false)
const saving = ref(false)
const deleting = ref(false)
const editForm = reactive({ zoneName: '', color: '#15803d', description: '' })

const availablePlots = computed(() => {
  const used = new Set((selected.value?.plots ?? []).map((plot) => plot.parcelCode))
  return plots.value.filter((plot) => !used.has(plot.parcelCode))
})

async function load(): Promise<void> {
  loading.value = true
  try {
    const [zoneList, plotResult] = await Promise.all([api.zones(), api.plots({ size: 200 })])
    zones.value = zoneList
    plots.value = plotResult.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '片区加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function createZone(): Promise<void> {
  if (!createForm.zoneName) {
    showToast('请填写片区名称', 'err')
    return
  }
  creating.value = true
  try {
    await api.createZone({
      zoneName: createForm.zoneName,
      ...(createForm.zoneCode ? { zoneCode: createForm.zoneCode } : {}),
      ...(createForm.color ? { color: createForm.color } : {}),
      ...(createForm.description ? { description: createForm.description } : {})
    })
    showToast('片区已创建', 'ok')
    createForm.zoneName = ''
    createForm.zoneCode = ''
    createForm.description = ''
    createVisible.value = false
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '创建失败', 'err')
  } finally {
    creating.value = false
  }
}

async function openZone(code: string): Promise<void> {
  detailLoading.value = true
  selected.value = zones.value.find((zone) => zone.zoneCode === code) ?? null
  assignCode.value = ''
  try {
    const detail = await api.zoneDetail(code)
    selected.value = detail
    editForm.zoneName = detail.zoneName
    editForm.color = detail.color || '#15803d'
    editForm.description = detail.description ?? ''
  } catch (error) {
    selected.value = null
    showToast(error instanceof Error ? error.message : '片区详情加载失败', 'err')
  } finally {
    detailLoading.value = false
  }
}

function closeZone(): void {
  selected.value = null
  assignCode.value = ''
}

async function assignPlot(): Promise<void> {
  const zone = selected.value
  if (!zone || !assignCode.value) return
  assigning.value = true
  try {
    await api.assignZonePlot(zone.zoneCode, assignCode.value)
    showToast('地块已划入片区', 'ok')
    assignCode.value = ''
    await refreshDetail(zone.zoneCode)
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '划入失败', 'err')
  } finally {
    assigning.value = false
  }
}

async function removePlot(parcelCode: string): Promise<void> {
  const zone = selected.value
  if (!zone) return
  if (!window.confirm(`确认将地块 ${parcelCode} 移出片区？`)) return
  try {
    await api.removeZonePlot(zone.zoneCode, parcelCode)
    showToast('地块已移出', 'ok')
    await refreshDetail(zone.zoneCode)
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '移出失败', 'err')
  }
}

async function refreshDetail(code: string): Promise<void> {
  try {
    selected.value = await api.zoneDetail(code)
  } catch {
    // 详情刷新失败保留旧数据，列表已重新拉取
  }
}

async function saveZone(): Promise<void> {
  const zone = selected.value
  if (!zone) return
  if (!editForm.zoneName) {
    showToast('片区名称不能为空', 'err')
    return
  }
  saving.value = true
  try {
    const updated = await api.updateZone(zone.zoneCode, {
      zoneName: editForm.zoneName,
      color: editForm.color,
      description: editForm.description
    })
    selected.value = { ...zone, ...updated }
    showToast('片区已更新', 'ok')
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    saving.value = false
  }
}

async function deleteZone(): Promise<void> {
  const zone = selected.value
  if (!zone) return
  if (!window.confirm(`确认删除片区「${zone.zoneName}」？`)) return
  deleting.value = true
  try {
    await api.deleteZone(zone.zoneCode)
    showToast('片区已删除', 'ok')
    closeZone()
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  } finally {
    deleting.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.m-color-dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  margin-right: 6px;
  vertical-align: middle;
}
</style>
