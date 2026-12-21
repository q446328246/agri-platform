<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="chip in chips" :key="chip.value" class="m-chip" :class="{ active: filterStatus === chip.value }" @click="switchStatus(chip.value)">
        {{ chip.label }}
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        控制指令（{{ total }}）
        <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="loading && !commands.length" class="m-loading">加载中…</div>
      <div v-else-if="!commands.length" class="m-empty">暂无控制指令</div>
      <div v-for="command in commands" :key="command.id" class="m-item m-item--tap" @click="openDetail(command)">
        <div class="m-item__head">
          <span class="m-tag m-tag--blue">{{ controlTypeLabel(command.type) }}</span>
          <span class="m-item__title">{{ command.deviceId }}</span>
          <span class="m-tag" :class="statusClass(command.status)">{{ controlStatusLabel(command.status) }}</span>
        </div>
        <div class="m-item__meta">
          {{ command.plotCode || '未关联地块' }} · {{ CONTROL_ORIGIN_LABELS[command.origin] ?? command.origin }} · {{ shortTime(command.createdAt) }}
          <template v-if="command.overdue"> · 已超时 {{ command.pendingMin }} 分钟</template>
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ controlTypeLabel(selected.type) }}指令
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">状态<strong>{{ controlStatusLabel(selected.status) }}</strong></div>
          <div class="m-detail-grid__item">来源<strong>{{ CONTROL_ORIGIN_LABELS[selected.origin] ?? selected.origin }}</strong></div>
          <div class="m-detail-grid__item">设备<strong>{{ selected.deviceId }}</strong></div>
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotCode || '—' }}</strong></div>
          <div class="m-detail-grid__item">创建<strong>{{ shortTime(selected.createdAt) }}</strong></div>
          <div class="m-detail-grid__item">计划<strong>{{ shortTime(selected.scheduledAt) }}</strong></div>
          <div class="m-detail-grid__item">下发<strong>{{ shortTime(selected.sentAt) }}</strong></div>
          <div class="m-detail-grid__item">接收<strong>{{ shortTime(selected.ackedAt) }}</strong></div>
          <div class="m-detail-grid__item">完成<strong>{{ shortTime(selected.finishedAt) }}</strong></div>
          <div class="m-detail-grid__item">操作人<strong>{{ selected.operatorId || '—' }}</strong></div>
        </div>
        <div v-if="selected.reason || selected.receiptMessage || selected.sourceEventId" class="m-detail-block">
          <div v-if="selected.reason" class="m-detail-block__line">取消/失败原因：{{ selected.reason }}</div>
          <div v-if="selected.receiptMessage" class="m-detail-block__line">回执：{{ selected.receiptMessage }}</div>
          <div v-if="selected.sourceEventId" class="m-detail-block__line">来源事件：{{ selected.sourceEventId }}</div>
        </div>
        <p class="m-muted" style="margin-top: 8px">指令 ID：{{ selected.id }}</p>

        <template v-if="canControl && selected.status === 'QUEUED'">
          <div class="m-field" style="margin-top: 10px">
            <label class="m-field__label">取消原因（可选）</label>
            <input v-model.trim="cancelReason" class="m-input" maxlength="100" placeholder="取消原因" />
          </div>
          <div class="m-actions">
            <button class="m-btn m-btn--danger" :disabled="busy" @click="cancel">{{ busy ? '取消中…' : '取消指令' }}</button>
          </div>
        </template>
        <p v-else-if="selected.status !== 'QUEUED'" class="m-muted" style="margin-top: 8px">只有未领取的指令可以取消；在途作业请到拖拉机作业页执行暂停/急停</p>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { CONTROL_ORIGIN_LABELS, controlStatusLabel, controlTypeLabel } from '../labels'
import type { ControlCommand } from '../types'

const chips = [
  { value: '', label: '全部' },
  { value: 'QUEUED', label: '已入队' },
  { value: 'SENT', label: '已下发' },
  { value: 'ACKED', label: '已接收' },
  { value: 'PAUSED', label: '已暂停' },
  { value: 'DONE', label: '执行到位' },
  { value: 'FAILED', label: '失败' },
  { value: 'CANCELLED', label: '已取消' }
]

const canControl = hasPerm('device:control')
const commands = ref<ControlCommand[]>([])
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const busy = ref(false)
const filterStatus = ref<'' | ControlCommand['status']>('')
const selected = ref<ControlCommand | null>(null)
const cancelReason = ref('')

function statusClass(status: string): string {
  if (status === 'DONE') return 'm-tag--green'
  if (status === 'FAILED') return 'm-tag--red'
  if (status === 'CANCELLED') return 'm-tag--gray'
  if (status === 'QUEUED') return 'm-tag--amber'
  return 'm-tag--blue'
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.commands({ status: filterStatus.value || undefined, page: 1 })
    commands.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '指令加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.commands({ status: filterStatus.value || undefined, page: page.value + 1 })
    commands.value = [...commands.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function switchStatus(status: string): void {
  filterStatus.value = status as '' | ControlCommand['status']
  void load()
}

function openDetail(command: ControlCommand): void {
  selected.value = command
  cancelReason.value = ''
}

function closeDetail(): void {
  selected.value = null
  cancelReason.value = ''
}

async function cancel(): Promise<void> {
  if (!selected.value) return
  busy.value = true
  try {
    const updated = await api.cancelCommand(selected.value.id, cancelReason.value || undefined)
    const index = commands.value.findIndex((item) => item.id === updated.id)
    if (index >= 0) commands.value[index] = updated
    selected.value = updated
    showToast('指令已取消', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '取消失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load()
})
</script>
