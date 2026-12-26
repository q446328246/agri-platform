<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="tab in TABS" :key="tab.value" class="m-chip" :class="{ active: activeTab === tab.value }" @click="switchTab(tab.value)">
        {{ tab.label }}
      </button>
    </div>

    <template v-if="activeTab === 'path'">
      <div class="m-card">
        <div class="m-card__title">路径规划</div>
        <div class="m-detail-block">
          <div class="m-detail-block__title">起点</div>
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">经度</label>
              <input v-model.number="start.lng" class="m-input" type="number" step="0.000001" placeholder="lng" />
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">纬度</label>
              <input v-model.number="start.lat" class="m-input" type="number" step="0.000001" placeholder="lat" />
            </div>
          </div>
        </div>

        <div class="m-card__title" style="margin: 10px 0 6px">
          途经点（{{ stops.length }}/20）
          <button class="m-link" :disabled="stops.length >= 20" @click="addStop">添加途经点</button>
        </div>
        <div v-for="(stop, index) in stops" :key="index" class="m-detail-block">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px">
            <span class="m-muted">途经点 {{ index + 1 }}</span>
            <button class="m-link" @click="removeStop(index)">删除</button>
          </div>
          <div class="m-field">
            <label class="m-field__label">名称（选填）</label>
            <input v-model.trim="stop.name" class="m-input" :placeholder="stop.code" />
          </div>
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1; margin-bottom: 0">
              <label class="m-field__label">经度</label>
              <input v-model.number="stop.lng" class="m-input" type="number" step="0.000001" placeholder="lng" />
            </div>
            <div class="m-field" style="flex: 1; margin-bottom: 0">
              <label class="m-field__label">纬度</label>
              <input v-model.number="stop.lat" class="m-input" type="number" step="0.000001" placeholder="lat" />
            </div>
          </div>
        </div>

        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">速度（km/h）</label>
            <input v-model.number="pathSpeed" class="m-input" type="number" min="1" max="40" step="1" />
          </div>
          <div class="m-field" style="flex: 1; justify-content: flex-end">
            <label class="m-field__label">返程</label>
            <label class="m-check">
              <input v-model="returnToStart" type="checkbox" />
              规划返回起点
            </label>
          </div>
        </div>
        <button class="m-btn m-btn--block" :disabled="pathLoading || !canWrite" @click="runPathPlan">
          {{ pathLoading ? '规划中…' : canWrite ? '生成路径规划' : '无作业写权限' }}
        </button>
      </div>

      <div v-if="pathResult" class="m-card">
        <div class="m-card__title">规划结果</div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">总距离<strong>{{ meterLabel(pathResult.distanceM) }}</strong></div>
          <div class="m-detail-grid__item">预计耗时<strong>{{ minuteLabel(pathResult.durationMin) }}</strong></div>
        </div>
        <div v-for="warning in pathResult.warnings" :key="warning" class="m-detail-block" style="color: #b45309">{{ warning }}</div>
        <div class="m-card__title" style="margin: 10px 0 4px">行进顺序</div>
        <div class="m-item">
          <div class="m-item__meta">{{ pathResult.order.join(' → ') }}</div>
        </div>
        <div v-for="(leg, index) in pathResult.legs" :key="index" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ leg.fromCode }} → {{ leg.toCode }}</span>
            <span class="m-tag m-tag--blue">{{ meterLabel(leg.distanceM) }}</span>
          </div>
          <div class="m-item__meta">{{ minuteLabel(leg.durationMin) }}</div>
        </div>
        <div class="m-muted" style="margin-top: 6px">方案号 {{ pathResult.planId }}</div>
      </div>
    </template>

    <template v-else-if="activeTab === 'coverage'">
      <div class="m-card">
        <div class="m-card__title">覆盖规划（无人农机作业路径）</div>
        <div class="m-field">
          <label class="m-field__label">地块</label>
          <select v-model="coveragePlot" class="m-select">
            <option value="">请选择有边界的地块</option>
            <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
          </select>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">幅宽（米）</label>
            <input v-model.number="implementWidthM" class="m-input" type="number" min="0.5" max="30" step="0.1" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">重叠（米）</label>
            <input v-model.number="overlapM" class="m-input" type="number" min="0" max="10" step="0.1" />
          </div>
        </div>
        <label class="m-check" style="margin-bottom: 6px">
          <input v-model="variableRate" type="checkbox" />
          变量速率作业（按长势网格逐带定点播量/施肥量）
        </label>
        <template v-if="variableRate">
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">作业类型</label>
              <select v-model="variableOperation" class="m-select">
                <option value="SEEDING">播种</option>
                <option value="FERTILIZATION">施肥</option>
              </select>
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">长势指标</label>
              <select v-model="variableMetric" class="m-select">
                <option v-for="(label, code) in VARIABLE_METRIC_LABELS" :key="code" :value="code">{{ label }}</option>
              </select>
            </div>
          </div>
          <div style="display: flex; gap: 8px">
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">基础速率（kg/亩）</label>
              <input v-model.number="baseRateKgMu" class="m-input" type="number" min="0" step="0.5" />
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">最低（kg/亩）</label>
              <input v-model.number="minRateKgMu" class="m-input" type="number" min="0" step="0.5" />
            </div>
            <div class="m-field" style="flex: 1">
              <label class="m-field__label">最高（kg/亩）</label>
              <input v-model.number="maxRateKgMu" class="m-input" type="number" min="0" step="0.5" />
            </div>
          </div>
          <label class="m-check">
            <input v-model="invertRate" type="checkbox" />
            长势低的地块反而多施（invert）
          </label>
        </template>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">方向（°，选填）</label>
            <input v-model.number="headingDeg" class="m-input" type="number" min="0" max="359" step="1" placeholder="自动" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">速度（km/h）</label>
            <input v-model.number="coverageSpeed" class="m-input" type="number" min="1" max="40" step="1" />
          </div>
        </div>
        <button class="m-btn m-btn--block" :disabled="coverageLoading || !canWrite" @click="runCoveragePlan">
          {{ coverageLoading ? '规划中…' : canWrite ? (variableRate ? '生成变量作业方案' : '生成覆盖路径') : '无作业写权限' }}
        </button>
      </div>

      <div v-if="variableResult" class="m-card">
        <div class="m-card__title">变量作业方案（{{ VARIABLE_OPERATION_LABELS[variableResult.operationType] }} · {{ variableMetricLabel(variableResult.metric) }}）</div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">总用量<strong>{{ variableResult.totalAmountKg }} kg</strong></div>
          <div class="m-detail-grid__item">加权平均<strong>{{ variableResult.avgRateKgMu }} kg/亩</strong></div>
          <div class="m-detail-grid__item">速率区间<strong>{{ variableResult.minRateKgMu }} ~ {{ variableResult.maxRateKgMu }}</strong></div>
          <div class="m-detail-grid__item">作业带数<strong>{{ variableResult.lanes.length }}</strong></div>
        </div>
        <div v-for="warning in variableResult.warnings" :key="warning" class="m-detail-block" style="color: #b45309">{{ warning }}</div>
        <div class="m-card__title" style="margin: 10px 0 4px">逐带速率</div>
        <div v-for="lane in variableResult.lanes" :key="lane.index" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">第 {{ lane.index + 1 }} 带</span>
            <span class="m-tag m-tag--green">{{ lane.rateKgMu }} kg/亩</span>
          </div>
          <div class="m-item__meta">用量 {{ lane.amountKg }} kg · 面积 {{ lane.areaMu }} 亩 · 长势 {{ lane.avgGridValue ?? '—' }}</div>
        </div>
        <div class="m-muted" style="margin-top: 6px">方案号 {{ variableResult.planId }}</div>
      </div>

      <div v-if="coverageResult" class="m-card">
        <div class="m-card__title">覆盖结果</div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">作业行数<strong>{{ coverageResult.laneCount }}</strong></div>
          <div class="m-detail-grid__item">掉头次数<strong>{{ coverageResult.turnCount }}</strong></div>
          <div class="m-detail-grid__item">作业距离<strong>{{ meterLabel(coverageResult.workDistanceM) }}</strong></div>
          <div class="m-detail-grid__item">总距离<strong>{{ meterLabel(coverageResult.totalDistanceM) }}</strong></div>
          <div class="m-detail-grid__item">预计耗时<strong>{{ minuteLabel(coverageResult.durationMin) }}</strong></div>
          <div class="m-detail-grid__item">覆盖率<strong>{{ Math.round(coverageResult.coverageRatio * 100) }}%</strong></div>
          <div class="m-detail-grid__item">地块面积<strong>{{ coverageResult.areaMu }} 亩</strong></div>
          <div class="m-detail-grid__item">行距<strong>{{ coverageResult.laneSpacingM }} m</strong></div>
        </div>
        <div v-if="coverageResult.headingAuto" class="m-muted" style="margin-top: 6px">方向已自动优化为 {{ coverageResult.headingDeg }}°</div>
        <div v-for="warning in coverageResult.warnings" :key="warning" class="m-detail-block" style="color: #b45309">{{ warning }}</div>
        <div class="m-muted" style="margin-top: 6px">方案号 {{ coverageResult.planId }}</div>
      </div>
    </template>

    <template v-else>
      <div class="m-card">
        <div class="m-card__title">
          变量作业方案留痕（{{ variableRecords.length }}）
          <button class="m-link" :disabled="variableLoading" @click="loadVariableRecords">{{ variableLoading ? '加载中…' : '刷新' }}</button>
        </div>
        <div v-if="variableLoading && !variableRecords.length" class="m-loading">加载中…</div>
        <div v-else-if="!variableRecords.length" class="m-empty">暂无变量作业方案</div>
        <div v-for="record in variableRecords" :key="record.id" class="m-item">
          <div class="m-item__head">
            <span class="m-tag m-tag--green">{{ VARIABLE_OPERATION_LABELS[record.operationType] }}</span>
            <span class="m-item__title">{{ record.plotCode }}</span>
          </div>
          <div class="m-item__meta">
            指标 {{ variableMetricLabel(record.metric) }} · 总用量 {{ record.plan.totalAmountKg }} kg · 均价 {{ record.plan.avgRateKgMu }} kg/亩 · 速率区间 {{ record.plan.minRateKgMu }}~{{ record.plan.maxRateKgMu }}
          </div>
          <div class="m-item__meta">方案号 {{ record.plan.planId }} · {{ shortTime(record.createdAt) }}</div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { parsePlotBoundary } from '../boundary'
import type { CoveragePlan, NavPlan, NavStop, PlotItem, VariableRatePlan, VariableRatePlanRecord } from '../types'

const TABS = [
  { value: 'path', label: '路径规划' },
  { value: 'coverage', label: '覆盖规划' },
  { value: 'variable', label: '变量方案' }
]

const VARIABLE_OPERATION_LABELS = { SEEDING: '播种', FERTILIZATION: '施肥' } as const
const VARIABLE_METRIC_LABELS = {
  canopyCoverage: '覆盖度',
  plantHeight: '株高',
  leafColor: '叶色',
  uniformity: '均匀度'
} as const

const canWrite = hasPerm('operation:write')
const activeTab = ref('path')
const plots = ref<PlotItem[]>([])

const start = reactive<{ lng?: number; lat?: number }>({ lng: undefined, lat: undefined })
const stops = ref<Array<{ code: string; name: string; lng: number | undefined; lat: number | undefined }>>([
  { code: 'S1', name: '', lng: undefined, lat: undefined }
])
const pathSpeed = ref(8)
const returnToStart = ref(false)
const pathLoading = ref(false)
const pathResult = ref<NavPlan | null>(null)

const coveragePlot = ref('')
const implementWidthM = ref(6)
const overlapM = ref(0.2)
const headingDeg = ref<number | undefined>(undefined)
const coverageSpeed = ref(6)
const coverageLoading = ref(false)
const coverageResult = ref<CoveragePlan | null>(null)
const variableRate = ref(false)
const variableOperation = ref<'SEEDING' | 'FERTILIZATION'>('SEEDING')
const variableMetric = ref<keyof typeof VARIABLE_METRIC_LABELS>('canopyCoverage')
const baseRateKgMu = ref(15)
const minRateKgMu = ref(10)
const maxRateKgMu = ref(25)
const invertRate = ref(true)
const variableResult = ref<VariableRatePlan | null>(null)
const variableRecords = ref<VariableRatePlanRecord[]>([])
const variableLoading = ref(false)

function switchTab(tab: string): void {
  activeTab.value = tab
  if (tab === 'variable') void loadVariableRecords()
}

async function loadVariableRecords(): Promise<void> {
  variableLoading.value = true
  try {
    variableRecords.value = await api.variableRatePlans()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '变量方案加载失败', 'err')
  } finally {
    variableLoading.value = false
  }
}

function addStop(): void {
  if (stops.value.length >= 20) return
  stops.value.push({ code: `S${stops.value.length + 1}`, name: '', lng: undefined, lat: undefined })
}

function removeStop(index: number): void {
  stops.value.splice(index, 1)
}

function validPoint(point: { lng?: number; lat?: number }): point is { lng: number; lat: number } {
  return typeof point.lng === 'number' && Number.isFinite(point.lng)
    && typeof point.lat === 'number' && Number.isFinite(point.lat)
}

function toStop(code: string, name: string, point: { lng: number; lat: number }): NavStop {
  return { code, ...(name ? { name } : {}), lng: point.lng, lat: point.lat }
}

async function runPathPlan(): Promise<void> {
  if (!validPoint(start)) {
    showToast('请填写起点经纬度', 'err')
    return
  }
  if (!stops.value.length) {
    showToast('至少需要一个途经点', 'err')
    return
  }
  if (!stops.value.every(validPoint)) {
    showToast('存在未填写完整的途经点', 'err')
    return
  }
  const waypoints: NavStop[] = []
  stops.value.forEach((stop, index) => {
    if (validPoint(stop)) waypoints.push(toStop(stop.code || `S${index + 1}`, stop.name, stop))
  })
  pathLoading.value = true
  try {
    pathResult.value = await api.pathPlan({
      start: toStop('START', '起点', start),
      stops: waypoints,
      speedKmh: pathSpeed.value,
      returnToStart: returnToStart.value
    })
  } catch (error) {
    pathResult.value = null
    showToast(error instanceof Error ? error.message : '路径规划失败', 'err')
  } finally {
    pathLoading.value = false
  }
}

async function runCoveragePlan(): Promise<void> {
  const plot = plots.value.find((item) => item.parcelCode === coveragePlot.value)
  if (!plot) {
    showToast('请选择地块', 'err')
    return
  }
  const boundary = parsePlotBoundary(plot)
  if (!boundary) {
    showToast('该地块缺少边界，无法生成覆盖路径', 'err')
    return
  }
  const ring = boundary.rings[0]
  if (!ring || ring.length < 3) {
    showToast('地块边界点数不足', 'err')
    return
  }
  const coordinates = ring.map(([lat, lng]) => [lng, lat])
  const first = coordinates[0]
  const last = coordinates[coordinates.length - 1]
  if (first && last && (first[0] !== last[0] || first[1] !== last[1])) coordinates.push([...first])

  const payload = {
    plotCode: plot.parcelCode,
    boundary: { type: 'Polygon' as const, coordinates: [coordinates], srid: 4326 },
    implementWidthM: implementWidthM.value,
    overlapM: overlapM.value,
    ...(typeof headingDeg.value === 'number' && Number.isFinite(headingDeg.value) ? { headingDeg: headingDeg.value } : {}),
    speedKmh: coverageSpeed.value,
    ...(plot.areaMu ? { areaMu: plot.areaMu } : {})
  }
  if (variableRate.value && minRateKgMu.value > maxRateKgMu.value) {
    showToast('最低速率不能高于最高速率', 'err')
    return
  }

  coverageLoading.value = true
  try {
    if (variableRate.value) {
      const grid = await api.growthGrid({ plotCode: plot.parcelCode, metric: variableMetric.value, cellSizeM: 10 })
      const plan = await api.variableRatePlan({
        ...payload,
        operationType: variableOperation.value,
        metric: variableMetric.value,
        baseRateKgMu: baseRateKgMu.value,
        minRateKgMu: minRateKgMu.value,
        maxRateKgMu: maxRateKgMu.value,
        invert: invertRate.value,
        rateGrid: {
          cellSizeM: grid.cellSizeM,
          minValue: grid.minValue,
          maxValue: grid.maxValue,
          cells: grid.cells.map((cell) => ({ center: cell.center, value: cell.value }))
        }
      })
      variableResult.value = plan
      coverageResult.value = plan.coverage
    } else {
      variableResult.value = null
      coverageResult.value = await api.coveragePlan(payload)
    }
  } catch (error) {
    coverageResult.value = null
    variableResult.value = null
    showToast(error instanceof Error ? error.message : variableRate.value ? '变量作业规划失败' : '覆盖规划失败', 'err')
  } finally {
    coverageLoading.value = false
  }
}

function variableMetricLabel(metric: string): string {
  return (VARIABLE_METRIC_LABELS as Record<string, string>)[metric] ?? metric
}

function meterLabel(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(2)} km` : `${Math.round(value)} m`
}

function minuteLabel(value: number): string {
  return value >= 60 ? `${(value / 60).toFixed(1)} 小时` : `${Math.round(value)} 分钟`
}

onMounted(async () => {
  try {
    const result = await api.plots({ size: 200 })
    plots.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '地块加载失败', 'err')
  }
})
</script>

<style scoped>
.m-check {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  font-size: 14px;
  color: #334155;
}
</style>
