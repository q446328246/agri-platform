<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="chip in chips" :key="chip.value" class="m-chip" :class="{ active: filterCategory === chip.value }" @click="switchCategory(chip.value)">
        {{ chip.label }}
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        农艺知识库（{{ visibleEntries.length }}）
        <span v-if="canWrite" style="display: inline-flex; gap: 6px">
          <button class="m-btn m-btn--small" @click="openCreate">新增</button>
          <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
        </span>
        <button v-else class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>
      <div v-if="loading && !entries.length" class="m-loading">加载中…</div>
      <div v-else-if="!visibleEntries.length" class="m-empty">暂无知识条目</div>
      <div v-for="entry in visibleEntries" :key="entry.id" class="m-item m-item--tap" @click="openDetail(entry)">
        <div class="m-item__head">
          <span class="m-tag m-tag--blue">{{ knowledgeCategoryLabel(entry.category) }}</span>
          <span class="m-item__title">{{ entry.title }}</span>
          <span v-if="!entry.enabled" class="m-tag m-tag--gray">停用</span>
        </div>
        <div class="m-item__meta">{{ entry.keywords }}</div>
        <div v-if="entry.source" class="m-item__meta">来源：{{ entry.source }}</div>
      </div>
      <div v-if="truncated" class="m-muted" style="padding-top: 8px">条目较多，仅展示前 {{ entries.length }} 条，共 {{ total }} 条</div>
    </div>

    <div v-if="selected && !formVisible" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ selected.title }}
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-item__meta">
          {{ knowledgeCategoryLabel(selected.category) }} · 关键词 {{ selected.keywords }} · 排序 {{ selected.sort }} · {{ selected.enabled ? '启用' : '停用' }}
        </div>
        <div v-if="selected.source" class="m-item__meta">来源：{{ selected.source }}</div>
        <div class="m-detail-block">
          <div class="m-detail-block__title">内容</div>
          <div class="m-answer">{{ selected.content }}</div>
        </div>
        <div class="m-item__meta">更新于 {{ shortTime(selected.updatedAt) }}</div>
        <div v-if="canWrite" class="m-actions">
          <button class="m-btn m-btn--danger m-btn--small" :disabled="busy" @click="remove(selected)">删除</button>
          <button class="m-btn m-btn--small" :disabled="busy" @click="openEdit(selected)">编辑</button>
        </div>
      </div>
    </div>

    <div v-if="formVisible" class="m-sheet-mask" @click.self="formVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ editingId ? '编辑知识条目' : '新增知识条目' }}
          <button class="m-sheet__close" @click="formVisible = false">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">分类</label>
          <select v-model="form.category" class="m-select">
            <option v-for="option in CATEGORY_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-field__label">标题（必填）</label>
          <input v-model.trim="form.title" class="m-input" maxlength="100" placeholder="如：玉米拔节期灌溉定额" />
        </div>
        <div class="m-field">
          <label class="m-field__label">关键词（必填，逗号分隔）</label>
          <input v-model.trim="form.keywords" class="m-input" maxlength="200" placeholder="灌溉,定额,玉米" />
        </div>
        <div class="m-field">
          <label class="m-field__label">内容（必填）</label>
          <textarea v-model.trim="form.content" class="m-textarea" style="min-height: 140px" maxlength="2000" placeholder="写清口径、数值与适用条件"></textarea>
        </div>
        <div class="m-field">
          <label class="m-field__label">来源（可选）</label>
          <input v-model.trim="form.source" class="m-input" maxlength="100" placeholder="如：农艺规程 2026 版" />
        </div>
        <div class="m-field">
          <label class="m-field__label">状态与排序</label>
          <div style="display: flex; gap: 8px">
            <select v-model="form.enabled" class="m-select" style="flex: 1">
              <option :value="true">启用</option>
              <option :value="false">停用</option>
            </select>
            <input v-model.trim="form.sort" class="m-input" style="width: 90px" type="number" min="0" step="1" placeholder="排序" />
          </div>
        </div>
        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="formVisible = false">取消</button>
          <button class="m-btn" :disabled="busy || !formValid" @click="submit">{{ busy ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { knowledgeCategoryLabel } from '../labels'
import type { KnowledgeCategory, KnowledgeEntry } from '../types'

const CATEGORY_OPTIONS: Array<{ value: KnowledgeCategory; label: string }> = [
  { value: 'CROP', label: '作物' },
  { value: 'INDICATOR', label: '指标' },
  { value: 'DISPOSAL', label: '处置' },
  { value: 'CRITERIA', label: '判定准则' }
]
const chips: Array<{ value: KnowledgeCategory | ''; label: string }> = [{ value: '', label: '全部' }, ...CATEGORY_OPTIONS]

const canWrite = hasPerm('decision:knowledge')
const entries = ref<KnowledgeEntry[]>([])
const total = ref(0)
const loading = ref(false)
const busy = ref(false)
const filterCategory = ref<KnowledgeCategory | ''>('')
const selected = ref<KnowledgeEntry | null>(null)
const formVisible = ref(false)
const editingId = ref('')
const form = reactive({ category: 'CROP' as KnowledgeCategory, title: '', keywords: '', content: '', source: '', enabled: true, sort: '100' })
const formValid = computed(() => form.title !== '' && form.keywords !== '' && form.content !== '')
const visibleEntries = computed(() => filterCategory.value ? entries.value.filter((entry) => entry.category === filterCategory.value) : entries.value)
const truncated = computed(() => total.value > entries.value.length)

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.knowledge({ page: 1, size: 200 })
    entries.value = result.items
    total.value = result.total
  } catch (error) {
    showToast(error instanceof Error ? error.message : '知识库加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function switchCategory(category: KnowledgeCategory | ''): void {
  filterCategory.value = category
}

function openDetail(entry: KnowledgeEntry): void {
  selected.value = entry
}

function closeDetail(): void {
  selected.value = null
}

function resetForm(): void {
  form.category = 'CROP'
  form.title = ''
  form.keywords = ''
  form.content = ''
  form.source = ''
  form.enabled = true
  form.sort = '100'
}

function openCreate(): void {
  editingId.value = ''
  resetForm()
  if (filterCategory.value) form.category = filterCategory.value
  formVisible.value = true
}

function openEdit(entry: KnowledgeEntry): void {
  editingId.value = entry.id
  form.category = entry.category
  form.title = entry.title
  form.keywords = entry.keywords
  form.content = entry.content
  form.source = entry.source ?? ''
  form.enabled = entry.enabled
  form.sort = String(entry.sort)
  formVisible.value = true
}

async function submit(): Promise<void> {
  if (!formValid.value) return
  busy.value = true
  try {
    await api.saveKnowledge({
      category: form.category,
      title: form.title,
      keywords: form.keywords,
      content: form.content,
      ...(form.source ? { source: form.source } : {}),
      enabled: form.enabled,
      sort: Number(form.sort) || 0
    }, editingId.value || undefined)
    formVisible.value = false
    selected.value = null
    await load()
    showToast('知识条目已保存', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    busy.value = false
  }
}

async function remove(entry: KnowledgeEntry): Promise<void> {
  if (!window.confirm(`确认删除「${entry.title}」？`)) return
  busy.value = true
  try {
    await api.deleteKnowledge(entry.id)
    selected.value = null
    await load()
    showToast('已删除', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  void load()
})
</script>
