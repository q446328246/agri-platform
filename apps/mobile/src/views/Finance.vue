<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">
        收支汇总
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div class="m-detail-grid">
        <div class="m-detail-grid__item">投入合计<strong>{{ money(summary.input) }}</strong></div>
        <div class="m-detail-grid__item">产出合计<strong>{{ money(summary.output) }}</strong></div>
        <div class="m-detail-grid__item">利润<strong :style="{ color: summary.profit >= 0 ? 'var(--green-700)' : 'var(--red)' }">{{ money(summary.profit) }}</strong></div>
      </div>
      <div class="m-field" style="margin-top: 10px">
        <label class="m-field__label">地块编码（可选）</label>
        <input v-model.trim="plotCode" class="m-input" placeholder="留空查看全部" @keydown.enter="search" />
      </div>
      <div class="m-actions">
        <button class="m-btn m-btn--ghost m-btn--small" @click="reset">重置</button>
        <button class="m-btn m-btn--small" :disabled="loading" @click="search">查询</button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">月度投入产出</div>
      <div v-if="!report.months.length" class="m-empty">暂无数据</div>
      <div v-for="month in report.months" :key="month.month" class="m-bar">
        <div class="m-bar__head">
          <span>{{ month.month }}</span>
          <span>利润 {{ money(month.profit) }}</span>
        </div>
        <div class="m-bar__track">
          <div class="m-bar__fill" :style="{ width: barWidth(month.input, monthBarMax) }"></div>
        </div>
        <div class="m-bar__track" style="margin-top: 3px">
          <div class="m-bar__fill m-bar__fill--out" :style="{ width: barWidth(month.output, monthBarMax) }"></div>
        </div>
        <div class="m-bar__head" style="margin: 3px 0 0">
          <span>投入 {{ money(month.input) }}</span>
          <span>产出 {{ money(month.output) }}</span>
        </div>
      </div>
    </div>

    <div v-if="report.categories.length" class="m-card">
      <div class="m-card__title">类别构成</div>
      <div class="m-item__meta">
        <span v-for="category in report.categories" :key="`${category.kind}-${category.category}`" style="margin-right: 10px">
          {{ FINANCE_KIND_LABELS[category.kind] ?? category.kind }} · {{ category.category }} {{ money(category.amount) }}
        </span>
      </div>
    </div>

    <div v-if="report.plots.length" class="m-card">
      <div class="m-card__title">地块利润排行</div>
      <div v-for="plot in rankedPlots" :key="plot.plotCode" class="m-bar">
        <div class="m-bar__head">
          <span>{{ plot.plotCode || '未关联地块' }}</span>
          <span :style="{ color: plot.profit >= 0 ? 'var(--green-700)' : 'var(--red)' }">{{ money(plot.profit) }}</span>
        </div>
        <div class="m-bar__track">
          <div class="m-bar__fill" :style="{ width: barWidth(Math.abs(plot.profit), plotBarMax) }"></div>
        </div>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        收支明细（{{ entries.length }}）
        <span style="display: flex; gap: 6px">
          <button class="m-btn m-btn--ghost m-btn--small" :disabled="!entries.length" @click="exportEntries">导出 CSV</button>
          <button v-if="canWrite" class="m-btn m-btn--small" @click="openCreate">登记</button>
        </span>
      </div>
      <div v-if="loading && !entries.length" class="m-loading">加载中…</div>
      <div v-else-if="!entries.length" class="m-empty">暂无收支记录</div>
      <div v-for="entry in visibleEntries" :key="entry.id" class="m-item">
        <div class="m-item__head">
          <span class="m-tag" :class="entry.kind === 'INPUT' ? 'm-tag--amber' : 'm-tag--green'">{{ FINANCE_KIND_LABELS[entry.kind] ?? entry.kind }}</span>
          <span class="m-item__title">{{ entry.category }}</span>
          <span class="m-item__title">{{ entry.amount }} {{ entry.unit }}</span>
        </div>
        <div class="m-item__meta">
          {{ entry.plotCode || '未关联地块' }} · 产季 {{ entry.season }} · {{ shortTime(entry.createdAt) }}
          <template v-if="entry.createdBy"> · {{ entry.createdBy }}</template>
        </div>
        <div v-if="entry.note" class="m-item__detail">{{ entry.note }}</div>
      </div>
      <div v-if="visibleCount < entries.length" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" @click="visibleCount += 20">加载更多</button>
      </div>
    </div>

    <div v-if="createVisible" class="m-sheet-mask" @click.self="createVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          登记投入产出
          <button class="m-sheet__close" @click="createVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">类型</label>
          <select v-model="form.kind" class="m-select">
            <option value="INPUT">投入</option>
            <option value="OUTPUT">产出</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">类别（必填）</label>
          <input v-model.trim="form.category" class="m-input" maxlength="50" placeholder="如：农资、人工、机械" />
        </div>
        <div class="m-field">
          <label class="m-field__label">金额（必填）</label>
          <input v-model.trim="form.amount" class="m-input" type="number" min="0.01" step="0.01" placeholder="0.00" />
        </div>
        <div class="m-field">
          <label class="m-field__label">单位</label>
          <input v-model.trim="form.unit" class="m-input" maxlength="10" placeholder="元" />
        </div>
        <div class="m-field">
          <label class="m-field__label">产季</label>
          <input v-model.trim="form.season" class="m-input" maxlength="20" placeholder="如：2026" />
        </div>
        <div class="m-field">
          <label class="m-field__label">关联地块（可选）</label>
          <input v-model.trim="form.plotCode" class="m-input" placeholder="地块编码" />
        </div>
        <div class="m-field">
          <label class="m-field__label">备注</label>
          <textarea v-model.trim="form.note" class="m-textarea" maxlength="200" placeholder="写明处置依据，便于按关键词复盘"></textarea>
        </div>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="createVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !formValid" @click="submitCreate">{{ busy ? '提交中…' : '登记' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { FINANCE_KIND_LABELS } from '../labels'
import type { FinanceEntry, FinanceReport, FinanceSummary } from '../types'

const canWrite = hasPerm('finance:write')
const plotCode = ref('')
const summary = ref<FinanceSummary>({ input: 0, output: 0, profit: 0, currency: 'CNY' })
const report = ref<FinanceReport>({ months: [], categories: [], plots: [] })
const entries = ref<FinanceEntry[]>([])
const loading = ref(false)
const busy = ref(false)
const visibleCount = ref(20)
const createVisible = ref(false)
const form = reactive({ kind: 'INPUT' as 'INPUT' | 'OUTPUT', category: '', amount: '', unit: '元', season: String(new Date().getFullYear()), plotCode: '', note: '' })

const visibleEntries = computed(() => entries.value.slice(0, visibleCount.value))
const monthBarMax = computed(() => Math.max(1, ...report.value.months.flatMap((month) => [month.input, month.output])))
const plotBarMax = computed(() => Math.max(1, ...report.value.plots.map((plot) => Math.abs(plot.profit))))
const rankedPlots = computed(() => [...report.value.plots].sort((a, b) => b.profit - a.profit).slice(0, 5))
const formValid = computed(() => form.category !== '' && Number(form.amount) > 0 && form.unit !== '' && form.season !== '')

function money(value: number): string {
  return `¥ ${Number(value || 0).toFixed(2)}`
}

function barWidth(value: number, max: number): string {
  return `${Math.min(100, Math.max(2, (Math.abs(value) / max) * 100))}%`
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const params = plotCode.value ? { plotCode: plotCode.value } : undefined
    const results = await Promise.allSettled([api.financeSummary(params), api.financeReport(params), api.financeEntries(params)])
    const failed = results.find((item) => item.status === 'rejected')
    if (results[0].status === 'fulfilled') summary.value = results[0].value
    if (results[1].status === 'fulfilled') report.value = results[1].value
    if (results[2].status === 'fulfilled') {
      entries.value = results[2].value
      visibleCount.value = 20
    }
    if (failed && failed.status === 'rejected') {
      showToast(failed.reason instanceof Error ? failed.reason.message : '收支数据加载失败', 'err')
    }
  } finally {
    loading.value = false
  }
}

function search(): void {
  void load()
}

function reset(): void {
  plotCode.value = ''
  void load()
}

function exportEntries(): void {
  if (!entries.value.length) return
  const headers = ['地块编码', '类型', '类别', '金额', '单位', '产季', '备注', '登记时间']
  const rows = entries.value.map((entry) => [
    entry.plotCode || '',
    entry.kind === 'INPUT' ? '投入' : '产出',
    entry.category,
    String(entry.amount),
    entry.unit,
    entry.season,
    entry.note || '',
    formatDateTime(entry.createdAt)
  ])
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  const csv = `\ufeff${[headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n')}`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `投入产出_${fileStamp()}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function formatDateTime(iso: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return iso
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`
}

function fileStamp(): string {
  const at = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}_${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
}

function openCreate(): void {
  form.kind = 'INPUT'
  form.category = ''
  form.amount = ''
  form.unit = '元'
  form.season = String(new Date().getFullYear())
  form.plotCode = plotCode.value
  form.note = ''
  createVisible.value = true
}

async function submitCreate(): Promise<void> {
  if (!formValid.value) return
  busy.value = true
  try {
    await api.createFinanceEntry({
      kind: form.kind,
      category: form.category,
      amount: Number(form.amount),
      unit: form.unit,
      season: form.season,
      ...(form.plotCode ? { plotCode: form.plotCode } : {}),
      ...(form.note ? { note: form.note } : {})
    })
    createVisible.value = false
    await load()
    showToast('收支已登记', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '登记失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load()
})
</script>
