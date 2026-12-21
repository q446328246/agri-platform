<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="chip in chips" :key="chip.key" class="m-chip" :class="{ active: activeChip === chip.key }" @click="switchChip(chip.key)">
        {{ chip.label }}<template v-if="chip.key === 'unread' && unread > 0"> {{ unread }}</template>
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        消息（{{ total }}）
        <button v-if="canWrite" class="m-btn m-btn--small" @click="openCreate">发布</button>
      </div>
      <div v-if="loading && !messages.length" class="m-loading">加载中…</div>
      <div v-else-if="!messages.length" class="m-empty">暂无消息</div>
      <div v-for="message in messages" :key="message.id" class="m-item m-item--tap" @click="openDetail(message)">
        <div class="m-item__head">
          <span class="m-tag" :class="levelClass(message.level)">{{ ALERT_LEVEL_LABELS[message.level] ?? message.level }}</span>
          <span class="m-item__title">{{ message.title }}</span>
          <span v-if="!message.read" class="m-tag m-tag--amber">未读</span>
        </div>
        <div class="m-item__detail">{{ clip(message.content) }}</div>
        <div class="m-item__meta">
          {{ message.type === 'ALERT' ? '告警' : '通知' }}{{ message.plotCode ? ` · ${message.plotCode}` : '' }} · {{ shortTime(message.createdAt) }}
          <template v-if="message.ignored"> · 已忽略</template>
          <template v-else-if="message.dispatched"> · 已派发</template>
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>

    <div v-if="preferences.length" class="m-card">
      <div class="m-card__title">消息订阅</div>
      <div v-for="pref in preferences" :key="pref.topic" class="m-item">
        <div class="m-item__head">
          <span class="m-item__title">{{ pref.label }}</span>
          <label class="m-muted">
            <input v-model="pref.enabled" type="checkbox" @change="savePreference(pref)" />
            接收
          </label>
        </div>
        <div class="m-field" style="margin: 6px 0 0">
          <select v-model="pref.minLevel" class="m-select" @change="savePreference(pref)">
            <option value="INFO">提示及以上</option>
            <option value="WARNING">警告及以上</option>
            <option value="CRITICAL">仅严重</option>
          </select>
        </div>
      </div>
    </div>

    <div v-if="selected" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.title }}
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">类型<strong>{{ selected.type === 'ALERT' ? '告警' : '通知' }}</strong></div>
          <div class="m-detail-grid__item">级别<strong>{{ ALERT_LEVEL_LABELS[selected.level] ?? selected.level }}</strong></div>
          <div class="m-detail-grid__item">地块<strong>{{ selected.plotCode || '—' }}</strong></div>
          <div class="m-detail-grid__item">时间<strong>{{ shortTime(selected.createdAt) }}</strong></div>
        </div>
        <div v-if="selected.content" class="m-detail-block" style="white-space: pre-wrap">{{ selected.content }}</div>
        <div v-if="selected.dispatched" class="m-detail-block">
          <div class="m-detail-block__title">处置记录</div>
          <div class="m-detail-block__line">{{ selected.dispatchedBy || '—' }} · {{ shortTime(selected.dispatchedAt) }}</div>
          <div v-if="selected.dispatchNote" class="m-detail-block__line">说明：{{ selected.dispatchNote }}</div>
        </div>

        <template v-if="canWrite">
          <div v-if="showDispatch" class="m-field" style="margin-top: 10px">
            <label class="m-field__label">派发说明（必填）</label>
            <textarea v-model.trim="dispatchNote" class="m-textarea" maxlength="200" placeholder="处置措施、责任人等"></textarea>
          </div>
          <div class="m-actions">
            <button v-if="!selected.read" class="m-btn m-btn--ghost m-btn--small" :disabled="busy" @click="markRead">标记已读</button>
            <button v-if="!selected.ignored" class="m-btn m-btn--danger m-btn--small" :disabled="busy" @click="ignore">忽略</button>
            <button
              v-if="selected.type === 'ALERT' && !selected.dispatched && !selected.ignored"
              class="m-btn m-btn--small"
              :disabled="busy || (showDispatch && !dispatchNote)"
              @click="onDispatch"
            >
              {{ showDispatch ? '确认派发' : '派发处置' }}
            </button>
          </div>
        </template>
      </div>
    </div>

    <div v-if="createVisible" class="m-sheet-mask" @click.self="createVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          发布消息
          <button class="m-sheet__close" @click="createVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">类型</label>
          <select v-model="form.type" class="m-select">
            <option value="NOTICE">通知</option>
            <option value="ALERT">告警</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">级别</label>
          <select v-model="form.level" class="m-select">
            <option value="INFO">提示</option>
            <option value="WARNING">警告</option>
            <option value="CRITICAL">严重</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">标题（必填）</label>
          <input v-model.trim="form.title" class="m-input" maxlength="100" placeholder="消息标题" />
        </div>
        <div class="m-field">
          <label class="m-field__label">内容</label>
          <textarea v-model.trim="form.content" class="m-textarea" maxlength="500" placeholder="消息内容"></textarea>
        </div>
        <div class="m-field">
          <label class="m-field__label">关联地块（可选）</label>
          <input v-model.trim="form.plotCode" class="m-input" placeholder="地块编码" />
        </div>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="createVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !form.title" @click="submitCreate">{{ busy ? '提交中…' : '发布' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { ALERT_LEVEL_LABELS } from '../labels'
import type { MessageItem, MessagePreference } from '../types'

const chips = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未读' },
  { key: 'alert', label: '告警' },
  { key: 'notice', label: '通知' }
]

const canWrite = hasPerm('message:write')
const messages = ref<MessageItem[]>([])
const preferences = ref<MessagePreference[]>([])
const total = ref(0)
const unread = ref(0)
const page = ref(1)
const pages = ref(1)
const loading = ref(false)
const busy = ref(false)
const activeChip = ref('all')
const selected = ref<MessageItem | null>(null)
const showDispatch = ref(false)
const dispatchNote = ref('')
const createVisible = ref(false)
const form = reactive({ type: 'NOTICE' as 'ALERT' | 'NOTICE', level: 'INFO' as 'INFO' | 'WARNING' | 'CRITICAL', title: '', content: '', plotCode: '' })

function clip(text?: string): string {
  if (!text) return '（无内容）'
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

function levelClass(level: string): string {
  if (level === 'CRITICAL') return 'm-tag--red'
  if (level === 'WARNING') return 'm-tag--amber'
  return 'm-tag--blue'
}

function currentParams(): { type?: 'ALERT' | 'NOTICE'; read?: boolean } {
  if (activeChip.value === 'unread') return { read: false }
  if (activeChip.value === 'alert') return { type: 'ALERT' }
  if (activeChip.value === 'notice') return { type: 'NOTICE' }
  return {}
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.messages({ ...currentParams(), page: 1 })
    messages.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '消息加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.messages({ ...currentParams(), page: page.value + 1 })
    messages.value = [...messages.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function refreshUnread(): Promise<void> {
  try {
    const result = await api.messageUnread()
    unread.value = result.unread
  } catch {
    // 角标失败不影响列表
  }
}

function switchChip(key: string): void {
  activeChip.value = key
  void load()
}

function openDetail(message: MessageItem): void {
  selected.value = message
  showDispatch.value = false
  dispatchNote.value = ''
}

function closeDetail(): void {
  selected.value = null
  showDispatch.value = false
  dispatchNote.value = ''
}

function patchSelected(updated: MessageItem): void {
  const index = messages.value.findIndex((item) => item.id === updated.id)
  if (index >= 0) messages.value[index] = updated
  selected.value = updated
}

async function markRead(): Promise<void> {
  if (!selected.value) return
  busy.value = true
  try {
    patchSelected(await api.markMessageRead(selected.value.id))
    await refreshUnread()
    showToast('已标记为已读', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'err')
  } finally {
    busy.value = false
  }
}

async function ignore(): Promise<void> {
  if (!selected.value) return
  busy.value = true
  try {
    await api.ignoreMessage(selected.value.id)
    closeDetail()
    await Promise.all([load(), refreshUnread()])
    showToast('消息已忽略', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败', 'err')
  } finally {
    busy.value = false
  }
}

function onDispatch(): void {
  if (!showDispatch.value) {
    showDispatch.value = true
    return
  }
  void dispatch()
}

async function dispatch(): Promise<void> {
  if (!selected.value || !dispatchNote.value) return
  busy.value = true
  try {
    patchSelected(await api.dispatchMessage(selected.value.id, dispatchNote.value))
    showDispatch.value = false
    dispatchNote.value = ''
    showToast('已派发处置', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '派发失败', 'err')
  } finally {
    busy.value = false
  }
}

async function savePreference(pref: MessagePreference): Promise<void> {
  try {
    const updated = await api.updateMessagePreference(pref.topic, { enabled: pref.enabled, minLevel: pref.minLevel })
    Object.assign(pref, updated)
    showToast('订阅已保存', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  }
}

function openCreate(): void {
  form.type = 'NOTICE'
  form.level = 'INFO'
  form.title = ''
  form.content = ''
  form.plotCode = ''
  createVisible.value = true
}

async function submitCreate(): Promise<void> {
  busy.value = true
  try {
    await api.createMessage({ type: form.type, level: form.level, title: form.title, content: form.content || undefined, plotCode: form.plotCode || undefined })
    createVisible.value = false
    await Promise.all([load(), refreshUnread()])
    showToast('消息已发布', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '发布失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  void load()
  void refreshUnread()
  try {
    preferences.value = await api.messagePreferences()
  } catch {
    // 订阅配置读取失败不影响消息列表
  }
})
</script>
