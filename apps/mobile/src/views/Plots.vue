<template>
  <div class="m-page">
    <div class="m-card">
      <input v-model.trim="keyword" class="m-input" placeholder="搜索地块名称 / 编码" @keyup.enter="load" />
      <div class="m-actions">
        <button class="m-btn" :disabled="loading" @click="load">{{ loading ? '查询中…' : '查询' }}</button>
      </div>
    </div>

    <div class="m-stats">
      <div class="m-stat">
        <div class="m-stat__value">{{ stats ? stats.totalPlots : '—' }}<small>块</small></div>
        <div class="m-stat__label">地块总数</div>
      </div>
      <div class="m-stat">
        <div class="m-stat__value">{{ stats ? stats.totalAreaMu.toLocaleString() : '—' }}<small>亩</small></div>
        <div class="m-stat__label">种植总面积</div>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">地块（{{ total }}）</div>
      <div v-if="loading && !plots.length" class="m-loading">加载中…</div>
      <div v-else-if="!plots.length" class="m-empty">没有符合条件的地块</div>
      <div v-for="plot in plots" :key="plot.parcelCode" class="m-item m-item--tap" @click="open(plot)">
        <div class="m-item__head">
          <span class="m-item__title">{{ plot.parcelName }}</span>
          <span class="m-tag m-tag--green">{{ plot.areaMu }} 亩</span>
        </div>
        <div class="m-item__meta">
          {{ plot.parcelCode }}{{ plot.currentCrop ? ` · ${plot.currentCrop}` : '' }}
        </div>
      </div>
      <div v-if="page < pages" style="text-align: center; padding-top: 10px">
        <button class="m-btn m-btn--ghost m-btn--small" :disabled="loading" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, showToast } from '../api'
import type { PlotItem, PlotStats } from '../types'

const router = useRouter()
const plots = ref<PlotItem[]>([])
const stats = ref<PlotStats | null>(null)
const total = ref(0)
const page = ref(1)
const pages = ref(1)
const keyword = ref('')
const loading = ref(false)

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.plots({ keyword: keyword.value, page: 1 })
    plots.value = result.items
    total.value = result.total
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '地块加载失败', 'err')
  } finally {
    loading.value = false
  }
}

async function loadMore(): Promise<void> {
  loading.value = true
  try {
    const result = await api.plots({ keyword: keyword.value, page: page.value + 1 })
    plots.value = [...plots.value, ...result.items]
    page.value = result.page
    pages.value = result.pages
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function open(plot: PlotItem): void {
  void router.push(`/plots/${encodeURIComponent(plot.parcelCode)}`)
}

onMounted(async () => {
  void load()
  try {
    stats.value = await api.plotStats()
  } catch {
    // 统计失败不影响列表
  }
})
</script>
