<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">智能问答</div>
      <p class="m-muted">检索农艺知识库给出回答；未配置 AI 时降级为规则式回答</p>
      <textarea v-model.trim="question" class="m-textarea" maxlength="200" placeholder="输入农艺或作业问题，如：灌溉定额是多少？"></textarea>
      <div class="m-chips" style="padding: 10px 0 0">
        <button v-for="example in examples" :key="example" class="m-chip" @click="askExample(example)">{{ example }}</button>
      </div>
      <div class="m-actions">
        <button class="m-btn" :disabled="loading || !question" @click="submit">{{ loading ? '思考中…' : '提问' }}</button>
      </div>
    </div>

    <div v-if="result" class="m-card">
      <div class="m-card__title">
        回答
        <span class="m-tag" :class="result.mode === 'ai' ? 'm-tag--green' : 'm-tag--gray'">{{ result.mode === 'ai' ? 'AI 回答' : '规则回答' }}</span>
      </div>
      <p class="m-muted">置信度 {{ (result.confidence * 100).toFixed(0) }}%</p>
      <div class="m-answer">{{ result.answer }}</div>
      <div v-if="result.sources.length" style="margin-top: 10px">
        <p class="m-muted">依据来源</p>
        <span v-for="source in result.sources" :key="source" class="m-source">{{ source }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { api, showToast } from '../api'
import type { AskResult } from '../types'

const examples = ['灌溉定额是多少', '料液密度怎么换算', '越限怎么补灌', '多明细面积怎么分摊', '土壤含水率阈值']
const question = ref('')
const result = ref<AskResult | null>(null)
const loading = ref(false)

function askExample(example: string): void {
  question.value = example
}

async function submit(): Promise<void> {
  const text = question.value.trim()
  if (!text) return
  loading.value = true
  try {
    result.value = await api.ask(text)
  } catch (error) {
    showToast(error instanceof Error ? error.message : '问答失败', 'err')
  } finally {
    loading.value = false
  }
}
</script>
