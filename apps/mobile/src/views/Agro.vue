<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="tab in TABS" :key="tab.value" class="m-chip" :class="{ active: activeTab === tab.value }" @click="activeTab = tab.value">
        {{ tab.label }}
      </button>
    </div>

    <!-- 概览 -->
    <template v-if="activeTab === 'overview'">
      <div class="m-card">
        <div class="m-card__title">
          实时墒情与告警
          <button class="m-link" :disabled="overviewLoading" @click="loadOverview">{{ overviewLoading ? '刷新中…' : '刷新' }}</button>
        </div>
        <div v-if="overviewLoading && !overview.latest.length" class="m-loading">加载中…</div>
        <div v-else-if="!overview.latest.length" class="m-empty">暂无遥测数据</div>
        <div v-for="(reading, index) in overview.latest.slice(0, 20)" :key="`${reading.deviceId}-${reading.metric}-${index}`" class="m-reading">
          <span>{{ metricLabel(reading.metric) }}<span class="m-muted"> · {{ plotLabel(reading.plotCode) }}</span></span>
          <b>{{ reading.value }}</b>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">未处理告警（{{ openAlerts.length }}）</div>
        <div v-if="!openAlerts.length" class="m-empty">暂无未处理告警</div>
        <div v-for="alert in openAlerts" :key="alert.id" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ alert.message }}</span>
            <span class="m-tag" :class="alert.level === 'CRITICAL' ? 'm-tag--red' : 'm-tag--amber'">{{ ALERT_LEVEL_LABELS[alert.level] ?? alert.level }}</span>
          </div>
          <div class="m-item__meta">{{ plotLabel(alert.plotCode) }} · {{ metricLabel(alert.metric) }} · {{ shortTime(alert.createdAt) }}</div>
          <button v-if="canWrite" class="m-btn m-btn--ghost m-btn--small" style="margin-top: 6px" @click="handleAlert(alert.id)">标记已处理</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">四情速览</div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">待处置虫情<strong>{{ pendingPestCount }}</strong></div>
          <div class="m-detail-grid__item">未归档灾情<strong>{{ openDisasterCount }}</strong></div>
        </div>
      </div>
    </template>

    <!-- 虫情 -->
    <template v-else-if="activeTab === 'pest'">
      <div class="m-card">
        <div class="m-card__title">
          虫情（{{ pests.length }}）
          <button v-if="canWrite" class="m-link" @click="pestFormVisible = !pestFormVisible">{{ pestFormVisible ? '收起上报' : '上报虫情' }}</button>
        </div>
        <div v-if="pestFormVisible" class="m-detail-block">
          <div class="m-field">
            <label class="m-field__label">地块</label>
            <select v-model="pestForm.plotCode" class="m-select">
              <option value="">请选择地块</option>
              <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">来源设备</label>
            <select v-model="pestForm.deviceId" class="m-select">
              <option v-for="device in devices" :key="device.id" :value="device.id">{{ device.name || device.deviceNo || device.id }}</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">虫害类型</label>
            <input v-model.trim="pestForm.pestType" class="m-input" placeholder="如 稻飞虱" />
          </div>
          <div class="m-field">
            <label class="m-field__label">等级</label>
            <select v-model.number="pestForm.level" class="m-select">
              <option :value="1">轻度</option>
              <option :value="2">中度</option>
              <option :value="3">重度</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">置信度（0~1）</label>
            <input v-model.number="pestForm.confidence" class="m-input" type="number" min="0" max="1" step="0.01" />
          </div>
          <button class="m-btn m-btn--block" :disabled="pestSaving" @click="submitPest">{{ pestSaving ? '提交中…' : '提交虫情' }}</button>
        </div>

        <div v-if="listLoading && !pests.length" class="m-loading">加载中…</div>
        <div v-else-if="!pests.length" class="m-empty">暂无虫情记录</div>
        <div v-for="pest in pests" :key="pest.id" class="m-item m-item--tap" @click="openGovern(pest)">
          <div class="m-item__head">
            <span class="m-item__title">{{ pest.pestType }}</span>
            <span class="m-tag" :class="pest.level === 3 ? 'm-tag--red' : pest.level === 2 ? 'm-tag--amber' : 'm-tag--gray'">{{ pestLevelLabel(pest.level) }}</span>
            <span class="m-tag" :class="pest.governanceStatus === 'archived' ? 'm-tag--green' : 'm-tag--blue'">{{ governanceStatusLabel(pest.governanceStatus) }}</span>
          </div>
          <div class="m-item__meta">
            {{ plotLabel(pest.plotCode) }} · 置信度 {{ Math.round(pest.confidence * 100) }}% · {{ shortTime(pest.detectedAt) }}
          </div>
          <div v-if="pest.measure || pest.pesticide" class="m-item__detail">{{ pest.measure }}{{ pest.pesticide ? ` · ${pest.pesticide} ${pest.dosage}` : '' }}</div>
        </div>
      </div>
    </template>

    <!-- 灾情 -->
    <template v-else-if="activeTab === 'disaster'">
      <div class="m-card">
        <div class="m-card__title">
          灾情（{{ disasters.length }}）
          <button v-if="canWrite" class="m-link" @click="disasterFormVisible = !disasterFormVisible">{{ disasterFormVisible ? '收起上报' : '上报灾情' }}</button>
        </div>
        <div v-if="disasterFormVisible" class="m-detail-block">
          <div class="m-field">
            <label class="m-field__label">灾种</label>
            <select v-model="disasterForm.disasterType" class="m-select">
              <option v-for="(label, value) in DISASTER_TYPE_LABELS" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">地块</label>
            <select v-model="disasterForm.plotCode" class="m-select">
              <option value="">不指定地块</option>
              <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">严重度</label>
            <select v-model.number="disasterForm.severity" class="m-select">
              <option :value="1">轻微</option><option :value="2">一般</option><option :value="3">较重</option><option :value="4">严重</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">受灾面积（亩）</label>
            <input v-model.number="disasterForm.affectedAreaMu" class="m-input" type="number" min="0" step="0.5" />
          </div>
          <div class="m-field">
            <label class="m-field__label">发生时间</label>
            <input v-model="disasterForm.occurredAt" class="m-input" type="datetime-local" />
          </div>
          <div class="m-field">
            <label class="m-field__label">处置建议</label>
            <textarea v-model.trim="disasterForm.suggestion" class="m-textarea" placeholder="选填"></textarea>
          </div>
          <button class="m-btn m-btn--block" :disabled="disasterSaving" @click="submitDisaster">{{ disasterSaving ? '提交中…' : '提交灾情' }}</button>
        </div>

        <div v-if="listLoading && !disasters.length" class="m-loading">加载中…</div>
        <div v-else-if="!disasters.length" class="m-empty">暂无灾情记录</div>
        <div v-for="record in disasters" :key="record.id" class="m-item m-item--tap" @click="openSupplement(record)">
          <div class="m-item__head">
            <span class="m-item__title">{{ disasterTypeLabel(record.disasterType) }} · {{ plotLabel(record.plotCode) }}</span>
            <span class="m-tag" :class="record.severity >= 3 ? 'm-tag--red' : 'm-tag--amber'">{{ disasterSeverityLabel(record.severity) }}</span>
            <span class="m-tag m-tag--gray">{{ disasterStatusLabel(record.status) }}</span>
          </div>
          <div class="m-item__meta">受灾 {{ record.affectedAreaMu }} 亩 · {{ shortTime(record.occurredAt) }}</div>
          <div v-if="record.suggestion" class="m-item__detail">{{ record.suggestion }}</div>
        </div>
      </div>
    </template>

    <!-- 生育期 -->
    <template v-else>
      <div class="m-card">
        <div class="m-card__title">
          生育期档案
          <button v-if="canWrite" class="m-link" @click="growthFormVisible = !growthFormVisible">{{ growthFormVisible ? '收起登记' : '登记生育期' }}</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">地块筛选</label>
          <select v-model="growthPlot" class="m-select" @change="loadGrowth">
            <option value="">全部地块</option>
            <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
          </select>
        </div>

        <div v-if="growthFormVisible" class="m-detail-block">
          <div class="m-field">
            <label class="m-field__label">地块</label>
            <select v-model="growthForm.plotCode" class="m-select">
              <option value="">请选择地块</option>
              <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">生育期</label>
            <select v-model="growthForm.stage" class="m-select">
              <option v-for="(label, value) in GROWTH_STAGE_LABELS" :key="value" :value="value">{{ label }}</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">计划开始 / 结束</label>
            <div style="display: flex; gap: 8px">
              <input v-model="growthForm.plannedStart" class="m-input" type="date" />
              <input v-model="growthForm.plannedEnd" class="m-input" type="date" />
            </div>
          </div>
          <div class="m-field">
            <label class="m-field__label">实际开始 / 结束</label>
            <div style="display: flex; gap: 8px">
              <input v-model="growthForm.actualStart" class="m-input" type="date" />
              <input v-model="growthForm.actualEnd" class="m-input" type="date" />
            </div>
          </div>
          <div class="m-field">
            <label class="m-field__label">备注</label>
            <textarea v-model.trim="growthForm.note" class="m-textarea" placeholder="长势描述、异常说明等"></textarea>
          </div>
          <button class="m-btn m-btn--block" :disabled="growthSaving" @click="submitGrowth">{{ growthSaving ? '保存中…' : '保存' }}</button>
        </div>
      </div>

      <div class="m-card">
        <div class="m-card__title">档案（{{ growthStages.length }}）</div>
        <div v-if="growthLoading && !growthStages.length" class="m-loading">加载中…</div>
        <div v-else-if="!growthStages.length" class="m-empty">暂无生育期档案</div>
        <div v-for="stage in sortedStages" :key="stage.id" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ plotLabel(stage.plotCode) }} · {{ growthStageLabel(stage.stage) }}</span>
            <button v-if="canWrite" class="m-link" @click="removeGrowth(stage)">删除</button>
          </div>
          <div class="m-item__meta">
            计划 {{ localDate(stage.plannedStartAt) }} ~ {{ localDate(stage.plannedEndAt) }}<br />
            实际 {{ localDate(stage.actualStartAt) }} ~ {{ localDate(stage.actualEndAt) }}
          </div>
          <div v-if="stage.note" class="m-item__detail">{{ stage.note }}</div>
        </div>
      </div>
    </template>

    <!-- 虫情治理弹层 -->
    <div v-if="governTarget" class="m-sheet-mask" @click.self="governTarget = null">
      <div class="m-sheet">
        <div class="m-sheet__title">
          虫情治理 · {{ governTarget.pestType }}
          <button class="m-sheet__close" @click="governTarget = null">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">地块<strong>{{ plotLabel(governTarget.plotCode) }}</strong></div>
          <div class="m-detail-grid__item">等级<strong>{{ pestLevelLabel(governTarget.level) }}</strong></div>
          <div class="m-detail-grid__item">置信度<strong>{{ Math.round(governTarget.confidence * 100) }}%</strong></div>
          <div class="m-detail-grid__item">当前状态<strong>{{ governanceStatusLabel(governTarget.governanceStatus) }}</strong></div>
        </div>
        <div v-if="canWrite" style="margin-top: 12px">
          <div class="m-field">
            <label class="m-field__label">治理状态</label>
            <select v-model="governForm.status" class="m-select">
              <option value="planned">已定方案</option>
              <option value="dispatched">已派工</option>
              <option value="archived">已归档</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">治理措施</label>
            <textarea v-model.trim="governForm.measure" class="m-textarea" placeholder="如：喷施吡蚜虫剂，田间排水降湿"></textarea>
          </div>
          <div class="m-field">
            <label class="m-field__label">药剂 / 用量</label>
            <div style="display: flex; gap: 8px">
              <input v-model.trim="governForm.pesticide" class="m-input" placeholder="药剂名称" />
              <input v-model.trim="governForm.dosage" class="m-input" placeholder="如 20g/亩" />
            </div>
          </div>
          <div class="m-field">
            <label class="m-field__label">负责人</label>
            <input v-model.trim="governForm.governedBy" class="m-input" placeholder="选填" />
          </div>
          <div class="m-actions">
            <button class="m-btn m-btn--ghost" @click="handlePest(governTarget)">标记已处理</button>
            <button class="m-btn" :disabled="governSaving" @click="submitGovern">{{ governSaving ? '保存中…' : '保存治理' }}</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 灾情补充处置弹层 -->
    <div v-if="supplementTarget" class="m-sheet-mask" @click.self="supplementTarget = null">
      <div class="m-sheet">
        <div class="m-sheet__title">
          灾情处置 · {{ disasterTypeLabel(supplementTarget.disasterType) }}
          <button class="m-sheet__close" @click="supplementTarget = null">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">地块<strong>{{ plotLabel(supplementTarget.plotCode) }}</strong></div>
          <div class="m-detail-grid__item">严重度<strong>{{ disasterSeverityLabel(supplementTarget.severity) }}</strong></div>
          <div class="m-detail-grid__item">当前状态<strong>{{ disasterStatusLabel(supplementTarget.status) }}</strong></div>
          <div class="m-detail-grid__item">受灾面积<strong>{{ supplementTarget.affectedAreaMu }} 亩</strong></div>
        </div>
        <div v-if="canWrite && supplementTarget.status !== 'ARCHIVED'" style="margin-top: 12px">
          <div class="m-field">
            <label class="m-field__label">推进状态（不可回退）</label>
            <select v-model="supplementForm.status" class="m-select">
              <option value="">不改变</option>
              <option v-for="option in supplementStatusOptions(supplementTarget.status)" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">处置人</label>
            <input v-model.trim="supplementForm.handledBy" class="m-input" />
          </div>
          <div class="m-field">
            <label class="m-field__label">损失评估</label>
            <textarea v-model.trim="supplementForm.lossAssessment" class="m-textarea" placeholder="定损说明；遥感定损需外部系统对接"></textarea>
          </div>
          <div class="m-field">
            <label class="m-field__label">受灾面积（亩）</label>
            <input v-model.number="supplementForm.affectedAreaMu" class="m-input" type="number" min="0" step="0.5" />
          </div>
          <button class="m-btn m-btn--block" :disabled="supplementSaving" @click="submitSupplement">{{ supplementSaving ? '保存中…' : '保存处置' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, farmDateToIso, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import {
  ALERT_LEVEL_LABELS, DISASTER_TYPE_LABELS, GROWTH_STAGE_LABELS,
  disasterSeverityLabel, disasterStatusLabel, disasterTypeLabel, governanceStatusLabel,
  growthStageLabel, metricLabel, pestLevelLabel
} from '../labels'
import type {
  DeviceItem, DisasterRecord, DisasterStatus, DisasterType, GovernanceStatus,
  GrowthStage, PestEvent, PlotItem, TelemetryOverview
} from '../types'

const TABS = [
  { value: 'overview', label: '概览' },
  { value: 'pest', label: '虫情' },
  { value: 'disaster', label: '灾情' },
  { value: 'growth', label: '生育期' }
]

const canWrite = hasPerm('telemetry:write')
const activeTab = ref('overview')
const plots = ref<PlotItem[]>([])
const devices = ref<DeviceItem[]>([])
const plotByCode = computed(() => new Map(plots.value.map((plot) => [plot.parcelCode, plot.parcelName])))

const overview = ref<TelemetryOverview>({ latest: [], alerts: [], pests: [], rules: [] })
const overviewLoading = ref(false)
const listLoading = ref(false)

const pests = ref<PestEvent[]>([])
const disasters = ref<DisasterRecord[]>([])
const growthPlot = ref('')
const growthStages = ref<GrowthStage[]>([])
const growthLoading = ref(false)

const openAlerts = computed(() => overview.value.alerts.filter((alert) => !alert.handled))
const pendingPestCount = computed(() => pests.value.filter((pest) => pest.governanceStatus !== 'archived').length)
const openDisasterCount = computed(() => disasters.value.filter((record) => record.status !== 'ARCHIVED').length)
const sortedStages = computed(() => [...growthStages.value].sort((a, b) => a.stage.localeCompare(b.stage)))

const pestFormVisible = ref(false)
const pestSaving = ref(false)
const pestForm = reactive({ plotCode: '', deviceId: '', pestType: '', level: 2 as 1 | 2 | 3, confidence: 0.9 })

const governTarget = ref<PestEvent | null>(null)
const governSaving = ref(false)
const governForm = reactive({ status: 'planned' as Exclude<GovernanceStatus, 'pending'>, measure: '', pesticide: '', dosage: '', governedBy: '' })

const disasterFormVisible = ref(false)
const disasterSaving = ref(false)
const disasterForm = reactive({
  disasterType: 'drought' as DisasterType, plotCode: '', severity: 2, affectedAreaMu: 0,
  occurredAt: new Date().toISOString().slice(0, 16), suggestion: ''
})
const supplementTarget = ref<DisasterRecord | null>(null)
const supplementSaving = ref(false)
const supplementForm = reactive({ status: '' as DisasterStatus | '', handledBy: '', lossAssessment: '', affectedAreaMu: 0 })

const growthFormVisible = ref(false)
const growthSaving = ref(false)
const growthForm = reactive({ plotCode: '', stage: 'seedling', plannedStart: '', plannedEnd: '', actualStart: '', actualEnd: '', note: '' })

function plotLabel(code?: string): string {
  if (!code) return '未关联地块'
  return plotByCode.value.get(code) ?? code
}

function localDate(iso?: string): string {
  if (!iso) return '—'
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return '—'
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

function supplementStatusOptions(current: DisasterStatus): Array<{ value: DisasterStatus; label: string }> {
  const order: DisasterStatus[] = ['REPORTED', 'ASSESSED', 'HANDLED', 'ARCHIVED']
  const index = order.indexOf(current)
  return order.slice(index + 1).map((value) => ({ value, label: disasterStatusLabel(value) }))
}

async function loadOverview(): Promise<void> {
  overviewLoading.value = true
  try {
    overview.value = await api.overview()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '遥测概览加载失败', 'err')
  } finally {
    overviewLoading.value = false
  }
}

async function loadPests(): Promise<void> {
  listLoading.value = true
  try {
    pests.value = await api.pests({ size: 100 })
  } catch (error) {
    showToast(error instanceof Error ? error.message : '虫情加载失败', 'err')
  } finally {
    listLoading.value = false
  }
}

async function loadDisasters(): Promise<void> {
  listLoading.value = true
  try {
    disasters.value = await api.disasters({ size: 100 })
  } catch (error) {
    showToast(error instanceof Error ? error.message : '灾情加载失败', 'err')
  } finally {
    listLoading.value = false
  }
}

async function loadGrowth(): Promise<void> {
  growthLoading.value = true
  try {
    growthStages.value = await api.growthStages(growthPlot.value || undefined)
  } catch (error) {
    showToast(error instanceof Error ? error.message : '生育期加载失败', 'err')
  } finally {
    growthLoading.value = false
  }
}

async function loadBase(): Promise<void> {
  try {
    const [plotResult, deviceResult] = await Promise.all([api.plots(), api.devices()])
    plots.value = plotResult.items
    devices.value = deviceResult.items
    if (!pestForm.deviceId && deviceResult.items.length) pestForm.deviceId = deviceResult.items[0]!.id
  } catch {
    // 无地块/设备权限时表单仍可手输，列表照常加载
  }
}

async function handleAlert(id: string): Promise<void> {
  try {
    await api.handleAlert(id)
    showToast('告警已处理', 'ok')
    await loadOverview()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'err')
  }
}

async function submitPest(): Promise<void> {
  if (!pestForm.plotCode || !pestForm.pestType || !pestForm.deviceId) {
    showToast('请选择地块、设备并填写虫害类型', 'err')
    return
  }
  pestSaving.value = true
  try {
    await api.reportPest({
      plotCode: pestForm.plotCode, deviceId: pestForm.deviceId, pestType: pestForm.pestType,
      level: pestForm.level, confidence: pestForm.confidence
    })
    showToast('虫情已上报', 'ok')
    pestFormVisible.value = false
    pestForm.pestType = ''
    await loadPests()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '上报失败', 'err')
  } finally {
    pestSaving.value = false
  }
}

function openGovern(pest: PestEvent): void {
  governTarget.value = pest
  governForm.status = pest.governanceStatus === 'pending' ? 'planned' : pest.governanceStatus
  governForm.measure = pest.measure || ''
  governForm.pesticide = pest.pesticide || ''
  governForm.dosage = pest.dosage || ''
  governForm.governedBy = pest.governedBy || ''
}

async function handlePest(pest: PestEvent): Promise<void> {
  try {
    await api.handlePest(pest.id)
    showToast('虫情已标记处理', 'ok')
    governTarget.value = null
    await loadPests()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'err')
  }
}

async function submitGovern(): Promise<void> {
  const target = governTarget.value
  if (!target) return
  if (!governForm.measure) {
    showToast('请填写治理措施', 'err')
    return
  }
  governSaving.value = true
  try {
    await api.governPest(target.id, {
      status: governForm.status,
      measure: governForm.measure,
      ...(governForm.pesticide ? { pesticide: governForm.pesticide } : {}),
      ...(governForm.dosage ? { dosage: governForm.dosage } : {}),
      ...(governForm.governedBy ? { governedBy: governForm.governedBy } : {})
    })
    showToast('治理记录已保存', 'ok')
    governTarget.value = null
    await loadPests()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    governSaving.value = false
  }
}

async function submitDisaster(): Promise<void> {
  if (!disasterForm.affectedAreaMu || !disasterForm.occurredAt) {
    showToast('请填写受灾面积与发生时间', 'err')
    return
  }
  disasterSaving.value = true
  try {
    await api.reportDisaster({
      disasterType: disasterForm.disasterType,
      ...(disasterForm.plotCode ? { plotCode: disasterForm.plotCode } : {}),
      severity: disasterForm.severity,
      affectedAreaMu: disasterForm.affectedAreaMu,
      occurredAt: new Date(disasterForm.occurredAt).toISOString(),
      ...(disasterForm.suggestion ? { suggestion: disasterForm.suggestion } : {})
    })
    showToast('灾情已上报', 'ok')
    disasterFormVisible.value = false
    await loadDisasters()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '上报失败', 'err')
  } finally {
    disasterSaving.value = false
  }
}

function openSupplement(record: DisasterRecord): void {
  supplementTarget.value = record
  supplementForm.status = ''
  supplementForm.handledBy = record.handledBy || ''
  supplementForm.lossAssessment = record.lossAssessment || ''
  supplementForm.affectedAreaMu = record.affectedAreaMu
}

async function submitSupplement(): Promise<void> {
  const target = supplementTarget.value
  if (!target) return
  supplementSaving.value = true
  try {
    await api.supplementDisaster(target.id, {
      ...(supplementForm.status ? { status: supplementForm.status } : {}),
      ...(supplementForm.handledBy ? { handledBy: supplementForm.handledBy } : {}),
      ...(supplementForm.lossAssessment ? { lossAssessment: supplementForm.lossAssessment } : {}),
      ...(supplementForm.affectedAreaMu ? { affectedAreaMu: supplementForm.affectedAreaMu } : {})
    })
    showToast('处置记录已保存', 'ok')
    supplementTarget.value = null
    await loadDisasters()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    supplementSaving.value = false
  }
}

async function submitGrowth(): Promise<void> {
  if (!growthForm.plotCode) {
    showToast('请选择地块', 'err')
    return
  }
  growthSaving.value = true
  try {
    await api.saveGrowthStage({
      plotCode: growthForm.plotCode,
      stage: growthForm.stage,
      ...(growthForm.plannedStart ? { plannedStartAt: farmDateToIso(growthForm.plannedStart) } : {}),
      ...(growthForm.plannedEnd ? { plannedEndAt: farmDateToIso(growthForm.plannedEnd) } : {}),
      ...(growthForm.actualStart ? { actualStartAt: farmDateToIso(growthForm.actualStart) } : {}),
      ...(growthForm.actualEnd ? { actualEndAt: farmDateToIso(growthForm.actualEnd) } : {}),
      ...(growthForm.note ? { note: growthForm.note } : {})
    })
    showToast('生育期已登记', 'ok')
    growthFormVisible.value = false
    growthPlot.value = growthForm.plotCode
    await loadGrowth()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    growthSaving.value = false
  }
}

async function removeGrowth(stage: GrowthStage): Promise<void> {
  if (!window.confirm(`确认删除「${growthStageLabel(stage.stage)}」档案？`)) return
  try {
    await api.deleteGrowthStage(stage.id)
    showToast('已删除', 'ok')
    await loadGrowth()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  }
}

onMounted(() => {
  void loadBase()
  void loadOverview()
  void loadPests()
  void loadDisasters()
})
</script>
