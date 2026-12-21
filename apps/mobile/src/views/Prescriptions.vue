<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">
        处方台账（{{ total }}）
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div class="m-field">
        <label class="m-field__label">地块编码（可选）</label>
        <input v-model.trim="plotCode" class="m-input" placeholder="留空查看全部" @keydown.enter="search" />
      </div>
      <div class="m-field" style="margin-top: 8px">
        <label class="m-field__label">状态</label>
        <select v-model="filterStatus" class="m-select">
          <option value="">全部状态</option>
          <option value="RECOMMENDED">有建议</option>
          <option value="NO_ACTION">无需处置</option>
        </select>
      </div>
      <div class="m-actions">
        <button class="m-btn m-btn--ghost m-btn--small" @click="reset">重置</button>
        <button class="m-btn m-btn--small" :disabled="loading" @click="search">查询</button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">决策留痕</div>
      <div v-if="loading && !items.length" class="m-loading">加载中…</div>
      <div v-else-if="!items.length" class="m-empty">暂无处方，决策规则命中后会在这里留痕</div>
      <div v-for="item in items" :key="item.id" class="m-item m-item--tap" @click="openDetail(item)">
        <div class="m-item__head">
          <span class="m-tag" :class="item.status === 'RECOMMENDED' ? 'm-tag--amber' : 'm-tag--gray'">{{ prescriptionStatusLabel(item.status) }}</span>
          <span class="m-item__title">{{ item.plotName || item.plotCode }}</span>
        </div>
        <div class="m-item__meta">
          墒情 {{ item.soilMoisture === undefined ? '—' : `${item.soilMoisture}%` }} · 降雨 {{ item.rainProbability === undefined ? '—' : `${Math.round(item.rainProbability * 100)}%` }}
          · {{ item.growthStage || '生育期未知' }}
        </div>
        <div class="m-item__meta">
          命中规则 {{ item.matchedRules.length }} 条 · 动作 {{ item.actions.length }} 项 · {{ shortTime(item.generatedAt) }}
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          处方详情
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotName || selected.plotCode }}</strong></div>
          <div class="m-detail-grid__item">状态<strong>{{ prescriptionStatusLabel(selected.status) }}</strong></div>
          <div class="m-detail-grid__item">地块编码<strong>{{ selected.plotCode }}</strong></div>
          <div class="m-detail-grid__item">生育期<strong>{{ selected.growthStage || '—' }}</strong></div>
          <div class="m-detail-grid__item">墒情<strong>{{ selected.soilMoisture === undefined ? '—' : `${selected.soilMoisture}%` }}</strong></div>
          <div class="m-detail-grid__item">降雨概率<strong>{{ selected.rainProbability === undefined ? '—' : `${Math.round(selected.rainProbability * 100)}%` }}</strong></div>
          <div class="m-detail-grid__item">生成<strong>{{ shortTime(selected.generatedAt) }}</strong></div>
          <div class="m-detail-grid__item">下发<strong>{{ shortTime(selected.issuedAt) }}</strong></div>
        </div>

        <div class="m-detail-block">
          <div class="m-detail-block__title">命中规则（{{ selected.matchedRules.length }}）</div>
          <div v-if="!selected.matchedRules.length" class="m-muted">未命中规则</div>
          <div v-for="rule in selected.matchedRules" :key="rule.id" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ rule.name }}</span>
            </div>
            <div v-if="rule.expression" class="m-item__detail">{{ rule.expression }}</div>
          </div>
        </div>

        <div class="m-detail-block">
          <div class="m-detail-block__title">动作明细（{{ selected.actions.length }}）</div>
          <div v-if="!selected.actions.length" class="m-muted">无需处置</div>
          <div v-for="(action, index) in selected.actions" :key="index" class="m-item">
            <div class="m-item__head">
              <span class="m-tag m-tag--blue">{{ action.materialCode }}</span>
              <span class="m-item__title">用量 {{ action.dosage }}</span>
            </div>
            <div class="m-item__meta">
              {{ action.gridCode || '未指定分区' }}
              <template v-if="action.targetMm !== undefined"> · 定额 {{ action.targetMm }}mm</template>
              <template v-if="action.areaMu !== undefined"> · {{ action.areaMu }} 亩</template>
            </div>
            <div class="m-item__meta">窗口 {{ shortTime(action.windowStart) }} ~ {{ shortTime(action.windowEnd) }}</div>
          </div>
        </div>

        <div class="m-detail-block">
          <div class="m-detail-block__title">输入快照</div>
          <div class="m-answer">{{ jsonText(selected.inputs) }}</div>
        </div>

        <div class="m-detail-block">
          <div class="m-detail-block__title">执行回流（{{ executions.length }}）</div>
          <div v-if="detailLoading" class="m-loading">加载中…</div>
          <div v-else-if="!executions.length" class="m-muted">暂无执行记录，指令结单后自动回流</div>
          <div v-for="execution in executions" :key="execution.id" class="m-item">
            <div class="m-item__head">
              <span class="m-tag m-tag--green">{{ execution.planType === 'fertilization' ? '施肥' : '灌溉' }}</span>
              <span class="m-item__title">{{ execution.deviceId }}</span>
            </div>
            <div class="m-item__meta">
              用水 {{ execution.waterVolume === undefined ? '—' : `${execution.waterVolume} m³` }}
              · 用肥 {{ execution.fertilizerKg === undefined ? '—' : `${execution.fertilizerKg} kg` }}
              · {{ execution.durationMin }} 分钟 · {{ shortTime(execution.finishedAt) }}
            </div>
          </div>
        </div>

        <div class="m-detail-block">
          <div class="m-detail-block__title">效果评估</div>
          <div v-if="detailLoading" class="m-muted">加载中…</div>
          <div v-else-if="!outcome" class="m-muted">尚未记录效果评估</div>
          <template v-else>
            <div class="m-item__meta">
              执行前 {{ outcome.soilMoistureBefore }}% → 执行后 {{ outcome.soilMoistureAfter }}% · 目标 {{ outcome.target }}%
            </div>
            <div class="m-item__meta">差值 {{ outcome.delta }}% · {{ outcome.effective ? '达标' : '未达标' }} · {{ shortTime(outcome.evaluatedAt) }}</div>
            <div v-if="outcome.suggestion" class="m-item__detail">建议阈值调整为 {{ outcome.suggestion.suggestedThreshold }}%（{{ outcome.applied ? '已写回规则' : '未写回' }}）</div>
            <div v-if="outcome.note" class="m-item__detail">{{ outcome.note }}</div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { prescriptionStatusLabel } from '../labels'
import type { PrescriptionExecution, PrescriptionOutcome, PrescriptionRecord, PrescriptionStatus } from '../types'

const plotCode = ref('')
const filterStatus = ref<PrescriptionStatus | ''>('')
const items = ref<PrescriptionRecord[]>([])
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const selected = ref<PrescriptionRecord | null>(null)
const detailLoading = ref(false)
const executions = ref<PrescriptionExecution[]>([])
const outcome = ref<PrescriptionOutcome | null>(null)

function jsonText(value: Record<string, unknown>): string {
  return JSON.stringify(value, null, 2)
}

function params(forPage: number): { plotCode?: string; status?: PrescriptionStatus; page: number } {
  return {
    page: forPage,
    ...(plotCode.value ? { plotCode: plotCode.value } : {}),
    ...(filterStatus.value ? { status: filterStatus.value } : {})
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.prescriptions(params(1))
    items.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '处方台账加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.prescriptions(params(page.value + 1))
    items.value = [...items.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function search(): void {
  void load()
}

function reset(): void {
  plotCode.value = ''
  filterStatus.value = ''
  void load()
}

async function openDetail(item: PrescriptionRecord): Promise<void> {
  selected.value = item
  executions.value = []
  outcome.value = null
  detailLoading.value = true
  try {
    const [executionResult, outcomeResult] = await Promise.allSettled([
      api.prescriptionExecutions({ prescriptionId: item.id }),
      api.prescriptionOutcome(item.id)
    ])
    if (selected.value?.id !== item.id) return
    if (executionResult.status === 'fulfilled') executions.value = executionResult.value.items
    // 未评估时服务端返回 404，视为空态而不是错误
    if (outcomeResult.status === 'fulfilled') outcome.value = outcomeResult.value
  } finally {
    detailLoading.value = false
  }
}

function closeDetail(): void {
  selected.value = null
  executions.value = []
  outcome.value = null
}

onMounted(() => {
  void load()
})
</script>
