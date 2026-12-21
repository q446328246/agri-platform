<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">
        预测预警（{{ total }}）
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div class="m-field">
        <label class="m-field__label">地块编码（可选）</label>
        <input v-model.trim="plotCode" class="m-input" placeholder="留空查看全部" @keydown.enter="search" />
      </div>
      <div style="display: flex; gap: 8px; margin-top: 8px">
        <select v-model="filterMetric" class="m-select" style="flex: 1">
          <option value="">全部指标</option>
          <option v-for="option in METRIC_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
        <select v-model="filterLevel" class="m-select" style="flex: 1">
          <option value="">全部等级</option>
          <option v-for="option in LEVEL_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
        </select>
      </div>
      <div class="m-actions">
        <button v-if="canWrite" class="m-btn m-btn--ghost m-btn--small" :disabled="running" @click="runNow">{{ running ? '预测中…' : '立即预测' }}</button>
        <button class="m-btn m-btn--ghost m-btn--small" @click="reset">重置</button>
        <button class="m-btn m-btn--small" :disabled="loading" @click="search">查询</button>
      </div>
    </div>

    <div class="m-card">
      <div v-if="loading && !items.length" class="m-loading">加载中…</div>
      <div v-else-if="!items.length" class="m-empty">暂无预测记录，定时扫描或手动预测后在这里留痕</div>
      <div v-for="item in items" :key="item.id" class="m-item m-item--tap" @click="selected = item">
        <div class="m-item__head">
          <span class="m-tag m-tag--blue">{{ predictionMetricLabel(item.metric) }}</span>
          <span class="m-item__title">{{ item.plotCode }}</span>
          <span class="m-tag" :class="levelClass(item.level)">{{ predictionLevelLabel(item.level) }}</span>
        </div>
        <div class="m-item__meta">
          预测值 {{ formatValue(item) }} · {{ item.horizonHours }} 小时后 · {{ shortTime(item.predictedAt) }}
        </div>
        <div v-if="item.basis" class="m-item__detail">{{ item.basis }}</div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="selected = null">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ predictionMetricLabel(selected.metric) }}
          <button class="m-sheet__close" @click="selected = null">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotCode }}</strong></div>
          <div class="m-detail-grid__item">等级<strong>{{ predictionLevelLabel(selected.level) }}</strong></div>
          <div class="m-detail-grid__item">预测值<strong>{{ formatValue(selected) }}</strong></div>
          <div class="m-detail-grid__item">时域<strong>{{ selected.horizonHours }} 小时</strong></div>
          <div class="m-detail-grid__item">预测时间<strong>{{ shortTime(selected.predictedAt) }}</strong></div>
          <div class="m-detail-grid__item">留痕时间<strong>{{ shortTime(selected.createdAt) }}</strong></div>
        </div>
        <div v-if="selected.threshold !== undefined" class="m-detail-block">
          <div class="m-detail-block__line">阈值：{{ selected.direction === 'below' ? '低于' : '高于' }} {{ selected.threshold }}{{ selected.unit }}</div>
        </div>
        <div v-if="selected.basis" class="m-detail-block">
          <div class="m-detail-block__title">依据</div>
          <div class="m-answer">{{ selected.basis }}</div>
        </div>
        <div v-if="selected.inputs" class="m-detail-block">
          <div class="m-detail-block__title">输入快照</div>
          <div class="m-answer">{{ jsonText(selected.inputs) }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { predictionLevelLabel, predictionMetricLabel } from '../labels'
import type { PredictionLevel, PredictionMetric, PredictionRecord } from '../types'

const METRIC_OPTIONS: Array<{ value: PredictionMetric; label: string }> = [
  { value: 'SOIL_MOISTURE', label: '土壤墒情' },
  { value: 'PEST_RISK', label: '病虫害风险' },
  { value: 'YIELD', label: '产量' }
]
const LEVEL_OPTIONS: Array<{ value: PredictionLevel; label: string }> = [
  { value: 'NORMAL', label: '正常' },
  { value: 'WARNING', label: '预警' },
  { value: 'CRITICAL', label: '严重' },
  { value: 'INSUFFICIENT_DATA', label: '数据不足' }
]

const canWrite = hasPerm('decision:write')
const plotCode = ref('')
const filterMetric = ref<PredictionMetric | ''>('')
const filterLevel = ref<PredictionLevel | ''>('')
const items = ref<PredictionRecord[]>([])
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const running = ref(false)
const selected = ref<PredictionRecord | null>(null)

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  if (level === 'NORMAL') return 'm-tag--green'
  return 'm-tag--gray'
}

function formatValue(item: PredictionRecord): string {
  return `${item.predictedValue}${item.unit}`
}

function jsonText(value: Record<string, unknown>): string {
  return JSON.stringify(value, null, 2)
}

function params(forPage: number): { plotCode?: string; metric?: PredictionMetric; level?: PredictionLevel; page: number } {
  return {
    page: forPage,
    ...(plotCode.value ? { plotCode: plotCode.value } : {}),
    ...(filterMetric.value ? { metric: filterMetric.value } : {}),
    ...(filterLevel.value ? { level: filterLevel.value } : {})
  }
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.predictions(params(1))
    items.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '预测台账加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.predictions(params(page.value + 1))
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
  filterMetric.value = ''
  filterLevel.value = ''
  void load()
}

async function runNow(): Promise<void> {
  running.value = true
  try {
    await api.runPredictions()
    await load()
    showToast('已执行一轮预测', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '预测执行失败', 'err')
  } finally {
    running.value = false
  }
}

onMounted(() => {
  void load()
})
</script>
