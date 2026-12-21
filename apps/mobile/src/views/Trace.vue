<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">全链条质量溯源</div>
      <div class="m-item__meta" style="margin: 0 0 8px">
        输入溯源码查看该批产品从整地到采收的完整生产链条；下游加工、仓储、物流、质检由外部系统提供，暂未接入。
      </div>
      <input v-model.trim="lookupCode" class="m-input" placeholder="溯源码，如 BT-2026-E01" @keyup.enter="lookupChain" />
      <div class="m-actions">
        <button class="m-btn" :disabled="chainLoading || !lookupCode" @click="lookupChain">{{ chainLoading ? '查询中…' : '查询链条' }}</button>
      </div>
      <div v-if="chainRecords.length" class="m-chain">
        <div v-for="row in chainRecords" :key="row.id" class="m-chain__node">
          <div class="m-chain__dot" />
          <div class="m-chain__body">
            <div class="m-item__head">
              <span class="m-tag m-tag--green">{{ TRACE_EVENT_LABELS[row.event] ?? row.event }}</span>
              <span class="m-item__meta" style="margin-top: 0">{{ shortTime(row.createdAt) }}</span>
            </div>
            <div class="m-item__detail">{{ row.detail || '（无详情）' }}</div>
            <div class="m-item__meta">{{ row.plotCode || '未关联地块' }} · {{ row.operator }}</div>
          </div>
        </div>
        <div class="m-chain__node">
          <div class="m-chain__dot m-chain__dot--hollow" />
          <div class="m-chain__body m-item__meta">加工 / 仓储 / 物流 / 质检 / 销售：由外部系统提供，尚未接入本平台</div>
        </div>
      </div>
      <div v-else-if="chainSearched && !chainLoading" class="m-empty">未找到该溯源码对应的生产链条</div>
    </div>

    <div class="m-card">
      <input v-model.trim="query.plotCode" class="m-input" placeholder="地块编码（可选）" />
      <select v-model="query.event" class="m-select">
        <option value="">全部事件</option>
        <option v-for="(label, value) in TRACE_EVENT_LABELS" :key="value" :value="value">{{ label }}</option>
      </select>
      <input v-model.trim="query.keyword" class="m-input" placeholder="关键词：追溯码 / 详情 / 操作人" @keyup.enter="search" />
      <div class="m-range">
        <input v-model="query.from" type="date" class="m-input" />
        <span class="m-muted">至</span>
        <input v-model="query.to" type="date" class="m-input" />
      </div>
      <div class="m-actions">
        <button class="m-btn" :disabled="loading" @click="search">{{ loading ? '查询中…' : '查询' }}</button>
        <button class="m-btn m-btn--ghost" @click="resetQuery">重置</button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        生产档案（{{ total }}）
        <button v-if="canWrite" class="m-link" @click="openCreate">新增记录</button>
      </div>
      <div v-if="loading && !records.length" class="m-loading">加载中…</div>
      <div v-else-if="!records.length" class="m-empty">暂无生产档案</div>
      <div v-for="row in records" :key="row.id" class="m-item m-item--tap" @click="selected = row">
        <div class="m-item__head">
          <span class="m-tag m-tag--green">{{ TRACE_EVENT_LABELS[row.event] ?? row.event }}</span>
          <span class="m-item__title">{{ row.traceCode }}</span>
        </div>
        <div class="m-item__detail">{{ clip(row.detail) }}</div>
        <div class="m-item__meta">
          {{ row.plotCode || '未关联地块' }}{{ row.batchCode ? ` · ${row.batchCode}` : '' }} · {{ row.operator }} · {{ shortTime(row.createdAt) }}
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="selected = null">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.traceCode }}
          <button class="m-sheet__close" @click="selected = null">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">事件<strong>{{ TRACE_EVENT_LABELS[selected.event] ?? selected.event }}</strong></div>
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotCode || '—' }}</strong></div>
          <div class="m-detail-grid__item">溯源码<strong>{{ selected.batchCode || '—' }}</strong></div>
          <div class="m-detail-grid__item">操作人<strong>{{ selected.operator }}</strong></div>
          <div class="m-detail-grid__item">时间<strong>{{ shortTime(selected.createdAt) }}</strong></div>
        </div>
        <div class="m-detail-block" style="white-space: pre-wrap">{{ selected.detail || '（无详情）' }}</div>
        <button v-if="selected.batchCode" class="m-btn m-btn--ghost m-btn--small" style="margin-top: 10px" @click="viewChain(selected.batchCode)">
          查看整条生产链
        </button>
      </div>
    </div>

    <div v-if="createVisible" class="m-sheet-mask" @click.self="createVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          新增溯源记录
          <button class="m-sheet__close" @click="createVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">地块编码（选填）</label>
          <input v-model.trim="form.plotCode" class="m-input" placeholder="留空表示不关联地块" />
        </div>
        <div class="m-field">
          <label class="m-field__label">溯源码（选填）</label>
          <input v-model.trim="form.batchCode" class="m-input" placeholder="填写后可串起整条生产链" />
        </div>
        <div class="m-field">
          <label class="m-field__label">事件</label>
          <select v-model="form.event" class="m-select">
            <option v-for="event in MANUAL_TRACE_EVENTS" :key="event" :value="event">{{ TRACE_EVENT_LABELS[event] }}</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">详情</label>
          <textarea v-model.trim="form.detail" class="m-textarea" maxlength="500" placeholder="写明作业内容与结果，追溯页按关键词检索此栏" />
        </div>
        <div class="m-field">
          <label class="m-field__label">操作人</label>
          <input v-model.trim="form.operator" class="m-input" placeholder="记录人" />
        </div>
        <div class="m-actions">
          <button class="m-btn" :disabled="busy || !form.event || !form.detail || !form.operator" @click="submitCreate">
            {{ busy ? '提交中…' : '提交' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm, session } from '../auth'
import { MANUAL_TRACE_EVENTS, TRACE_EVENT_LABELS } from '../labels'
import type { TraceRecord } from '../types'

const canWrite = hasPerm('trace:write')

const lookupCode = ref('')
const chainRecords = ref<TraceRecord[]>([])
const chainLoading = ref(false)
const chainSearched = ref(false)

const query = reactive({ plotCode: '', event: '', keyword: '', from: '', to: '' })
const records = ref<TraceRecord[]>([])
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const busy = ref(false)
const selected = ref<TraceRecord | null>(null)
const createVisible = ref(false)

const form = reactive({ plotCode: '', batchCode: '', event: MANUAL_TRACE_EVENTS[0] ?? '', detail: '', operator: '' })

function clip(text?: string): string {
  if (!text) return '（无内容）'
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

async function lookupChain(): Promise<void> {
  if (!lookupCode.value) return
  chainLoading.value = true
  chainSearched.value = true
  try {
    chainRecords.value = await api.traceChain(lookupCode.value)
  } catch (error) {
    chainRecords.value = []
    showToast(error instanceof Error ? error.message : '链条查询失败', 'err')
  } finally {
    chainLoading.value = false
  }
}

async function viewChain(batchCode: string): Promise<void> {
  selected.value = null
  lookupCode.value = batchCode
  window.scrollTo({ top: 0 })
  await lookupChain()
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.traceRecords({
      ...(query.plotCode ? { plotCode: query.plotCode } : {}),
      ...(query.event ? { event: query.event } : {}),
      ...(query.keyword ? { keyword: query.keyword } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
      page: 1
    })
    records.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '生产档案加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.traceRecords({
      ...(query.plotCode ? { plotCode: query.plotCode } : {}),
      ...(query.event ? { event: query.event } : {}),
      ...(query.keyword ? { keyword: query.keyword } : {}),
      ...(query.from ? { from: query.from } : {}),
      ...(query.to ? { to: query.to } : {}),
      page: page.value + 1
    })
    records.value = [...records.value, ...result.items]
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

function resetQuery(): void {
  query.plotCode = ''
  query.event = ''
  query.keyword = ''
  query.from = ''
  query.to = ''
  void load()
}

function openCreate(): void {
  form.plotCode = ''
  form.batchCode = ''
  form.event = MANUAL_TRACE_EVENTS[0] ?? ''
  form.detail = ''
  form.operator = session.user?.name || session.user?.username || ''
  createVisible.value = true
}

async function submitCreate(): Promise<void> {
  busy.value = true
  try {
    await api.createTrace({
      plotCode: form.plotCode,
      batchCode: form.batchCode || undefined,
      event: form.event,
      detail: form.detail,
      operator: form.operator
    })
    showToast('记录已写入生产档案', 'ok')
    createVisible.value = false
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '提交失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.m-range { display: flex; align-items: center; gap: 8px; }
.m-range .m-input { flex: 1; }
.m-chain { margin-top: 12px; }
.m-chain__node { position: relative; display: flex; gap: 10px; padding-bottom: 14px; }
.m-chain__node:not(:last-child)::before {
  content: ''; position: absolute; left: 5px; top: 14px; bottom: 0; width: 2px; background: var(--line);
}
.m-chain__dot { flex: 0 0 12px; height: 12px; margin-top: 3px; border-radius: 50%; background: var(--green-700); }
.m-chain__dot--hollow { background: #fff; border: 2px solid var(--line); }
.m-chain__body { flex: 1; min-width: 0; }
</style>
