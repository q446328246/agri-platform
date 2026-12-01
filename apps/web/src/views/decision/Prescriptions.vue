<template>
  <div class="prescription-page">
    <div class="query-bar">
      <el-select v-model="query.plotCode" placeholder="全部地块" clearable filterable style="width: 220px">
        <el-option v-for="item in plots" :key="item.parcelCode" :label="item.name" :value="item.parcelCode" />
      </el-select>
      <el-select v-model="query.status" placeholder="全部状态" clearable style="width: 160px">
        <el-option v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <el-button type="primary" @click="reload">查询</el-button>
      <el-button @click="resetQuery">重置</el-button>
    </div>

    <el-table :data="rows" v-loading="loading" border size="small">
      <el-table-column label="地块" min-width="170" show-overflow-tooltip>
        <template #default="{ row }">{{ row.plotName || row.plotCode }}</template>
      </el-table-column>
      <el-table-column label="状态" width="110" align="center">
        <template #default="{ row }">
          <el-tag :type="row.status === 'RECOMMENDED' ? 'warning' : 'info'" size="small">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="墒情" width="90" align="center">
        <template #default="{ row }">{{ row.soilMoisture === undefined ? '—' : `${row.soilMoisture}%` }}</template>
      </el-table-column>
      <el-table-column label="降雨概率" width="100" align="center">
        <template #default="{ row }">{{ row.rainProbability === undefined ? '—' : `${Math.round(row.rainProbability * 100)}%` }}</template>
      </el-table-column>
      <el-table-column prop="growthStage" label="生育期" width="110" align="center">
        <template #default="{ row }">{{ row.growthStage || '—' }}</template>
      </el-table-column>
      <el-table-column label="命中规则" width="100" align="center">
        <template #default="{ row }">{{ row.matchedRules.length }} 条</template>
      </el-table-column>
      <el-table-column label="动作明细" width="100" align="center">
        <template #default="{ row }">{{ row.actions.length }} 项</template>
      </el-table-column>
      <el-table-column label="生成时间" width="160">
        <template #default="{ row }">{{ formatDateTime(row.generatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetail(row)">详情</el-button>
        </template>
      </el-table-column>
      <template #empty>
        <el-empty description="暂无处方，决策规则命中后会在这里留痕" />
      </template>
    </el-table>

    <el-pagination
      class="pager"
      layout="total, prev, pager, next"
      :total="total"
      :page-size="query.size"
      :current-page="query.page"
      @current-change="(page: number) => { query.page = page; reload() }"
    />

    <el-drawer v-model="drawerVisible" title="处方详情" :size="drawerSize">
      <template v-if="active">
        <el-descriptions :column="2" border size="small" title="基本信息">
          <el-descriptions-item label="地块">{{ active.plotName || active.plotCode }}</el-descriptions-item>
          <el-descriptions-item label="地块编码">{{ active.plotCode }}</el-descriptions-item>
          <el-descriptions-item label="状态">{{ statusLabel(active.status) }}</el-descriptions-item>
          <el-descriptions-item label="生育期">{{ active.growthStage || '—' }}</el-descriptions-item>
          <el-descriptions-item label="墒情">{{ active.soilMoisture === undefined ? '—' : `${active.soilMoisture}%` }}</el-descriptions-item>
          <el-descriptions-item label="降雨概率">{{ active.rainProbability === undefined ? '—' : `${Math.round(active.rainProbability * 100)}%` }}</el-descriptions-item>
          <el-descriptions-item label="生成时间">{{ formatDateTime(active.generatedAt) }}</el-descriptions-item>
          <el-descriptions-item label="下发时间">{{ active.issuedAt ? formatDateTime(active.issuedAt) : '—' }}</el-descriptions-item>
        </el-descriptions>

        <div class="section">
          <div class="section-title">输入快照</div>
          <pre class="json-block">{{ jsonText(active.inputs) }}</pre>
        </div>

        <div class="section">
          <div class="section-title">命中规则（{{ active.matchedRules.length }}）</div>
          <el-table :data="active.matchedRules" border size="small">
            <el-table-column prop="name" label="规则" min-width="140" show-overflow-tooltip />
            <el-table-column prop="expression" label="触发表达式" min-width="200" show-overflow-tooltip />
          </el-table>
        </div>

        <div class="section">
          <div class="section-title">动作明细（{{ active.actions.length }}）</div>
          <el-table :data="active.actions" border size="small">
            <el-table-column prop="gridCode" label="分区/地块" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">{{ row.gridCode || '—' }}</template>
            </el-table-column>
            <el-table-column prop="materialCode" label="物料" min-width="150" show-overflow-tooltip />
            <el-table-column label="用量" width="100" align="right">
              <template #default="{ row }">{{ row.dosage }}</template>
            </el-table-column>
            <el-table-column label="水肥定额" width="100" align="right">
              <template #default="{ row }">{{ row.targetMm === undefined ? '—' : `${row.targetMm}mm` }}</template>
            </el-table-column>
            <el-table-column label="作业窗口" min-width="220">
              <template #default="{ row }">{{ formatDateTime(row.windowStart) }} ~ {{ formatDateTime(row.windowEnd) }}</template>
            </el-table-column>
          </el-table>
        </div>

        <div class="section">
          <div class="section-title">执行回流（{{ executions.length }}）</div>
          <el-table :data="executions" border size="small" empty-text="暂无执行记录，指令结单后自动回流">
            <el-table-column label="类型" width="90" align="center">
              <template #default="{ row }">{{ row.planType === 'fertilization' ? '施肥' : '灌溉' }}</template>
            </el-table-column>
            <el-table-column prop="deviceId" label="设备" min-width="120" show-overflow-tooltip />
            <el-table-column label="用水量" width="110" align="right">
              <template #default="{ row }">{{ row.waterVolume === undefined ? '—' : `${row.waterVolume} m³` }}</template>
            </el-table-column>
            <el-table-column label="施肥量" width="110" align="right">
              <template #default="{ row }">{{ row.fertilizerKg === undefined ? '—' : `${row.fertilizerKg} kg` }}</template>
            </el-table-column>
            <el-table-column label="时长" width="90" align="right">
              <template #default="{ row }">{{ row.durationMin }} 分钟</template>
            </el-table-column>
            <el-table-column label="结单时间" width="160">
              <template #default="{ row }">{{ formatDateTime(row.finishedAt) }}</template>
            </el-table-column>
          </el-table>
        </div>

        <div class="section">
          <div class="section-title">效果评估</div>
          <div v-if="outcomeLoading" v-loading="true" class="outcome-loading" />
          <el-descriptions v-else-if="outcome" :column="2" border size="small">
            <el-descriptions-item label="执行前墒情">{{ outcome.soilMoistureBefore }}%</el-descriptions-item>
            <el-descriptions-item label="执行后墒情">{{ outcome.soilMoistureAfter }}%</el-descriptions-item>
            <el-descriptions-item label="目标">{{ outcome.target }}%</el-descriptions-item>
            <el-descriptions-item label="变化量">{{ outcome.delta.toFixed(2) }}%</el-descriptions-item>
            <el-descriptions-item label="是否达标">
              <el-tag :type="outcome.effective ? 'success' : 'danger'" size="small">{{ outcome.effective ? '达标' : '未达标' }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="评估时间">{{ formatDateTime(outcome.evaluatedAt) }}</el-descriptions-item>
            <el-descriptions-item label="阈值建议" :span="2">
              <template v-if="outcome.suggestion">
                {{ outcome.suggestion.ruleName }}：{{ outcome.suggestion.currentThreshold }}% → {{ outcome.suggestion.suggestedThreshold }}%（{{ outcome.suggestion.reason }}）
                <el-tag :type="outcome.applied ? 'success' : 'info'" size="small" class="ml-8">{{ outcome.applied ? '已写回规则' : '未写回' }}</el-tag>
              </template>
              <template v-else>无调整建议</template>
            </el-descriptions-item>
            <el-descriptions-item label="备注" :span="2">{{ outcome.note || '—' }}</el-descriptions-item>
          </el-descriptions>

          <el-form v-if="!outcomeLoading && canWrite && !outcome" :model="outcomeForm" label-width="120px" class="outcome-form">
            <el-form-item label="执行后墒情" required>
              <el-input-number v-model="outcomeForm.soilMoistureAfter" :min="0" :max="100" :precision="1" :step="0.5" />
              <span class="form-hint">%，田间实测含水率</span>
            </el-form-item>
            <el-form-item label="目标墒情">
              <el-input-number v-model="outcomeForm.target" :min="0" :max="100" :precision="1" :step="0.5" />
              <span class="form-hint">留空取规则阈值</span>
            </el-form-item>
            <el-form-item label="备注">
              <el-input v-model="outcomeForm.note" type="textarea" :rows="2" maxlength="200" show-word-limit placeholder="执行情况与异常说明（选填）" />
            </el-form-item>
            <el-form-item label="写回规则">
              <el-switch v-model="outcomeForm.applySuggestion" active-text="有建议时调优阈值" inactive-text="仅记录" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="outcomeSubmitting" @click="submitOutcome">记录评估</el-button>
            </el-form-item>
          </el-form>
          <el-empty v-else-if="!outcomeLoading && !canWrite && !outcome" description="需要决策写权限才能记录效果评估" />
        </div>
      </template>
    </el-drawer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { decisionApi, plotApi } from '@/api'
import type { Plot, PrescriptionExecution, PrescriptionOutcome, PrescriptionRecord, PrescriptionStatus } from '@/types'
import { formatDateTime } from '@/utils'
import { useUserStore } from '@/stores'
import { checkPermission } from '@/utils/permission'

const statusOptions: Array<{ value: PrescriptionStatus; label: string }> = [
  { value: 'RECOMMENDED', label: '已生成建议' },
  { value: 'NO_ACTION', label: '无需作业' },
]

function statusLabel(status: PrescriptionStatus): string {
  return statusOptions.find((item) => item.value === status)?.label ?? status
}

const userStore = useUserStore()
const canWrite = computed(() => checkPermission(userStore.permissions, 'decision:write'))

const query = reactive({ plotCode: '', status: '' as PrescriptionStatus | '', page: 1, size: 20 })
const plots = ref<Plot[]>([])
const rows = ref<PrescriptionRecord[]>([])
const total = ref(0)
const loading = ref(false)

const drawerVisible = ref(false)
/** 内嵌面板宽度有限时抽屉跟随视口，展开为整页时也不至于过宽 */
const drawerSize = 'min(720px, 92vw)'
const active = ref<PrescriptionRecord | null>(null)
const executions = ref<PrescriptionExecution[]>([])
const outcome = ref<PrescriptionOutcome | null>(null)
const outcomeLoading = ref(false)
const outcomeSubmitting = ref(false)
const outcomeForm = reactive({ soilMoistureAfter: 0, target: undefined as number | undefined, note: '', applySuggestion: false })

function jsonText(value: unknown): string {
  if (value === undefined || value === null) return '—'
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

async function loadPlots(): Promise<void> {
  try {
    const result = await plotApi.getList({ page: 1, pageSize: 200 })
    plots.value = result.items
  } catch {
    plots.value = []
  }
}

async function reload(): Promise<void> {
  loading.value = true
  try {
    const result = await decisionApi.getPrescriptions({
      ...(query.plotCode ? { plotCode: query.plotCode } : {}),
      ...(query.status ? { status: query.status } : {}),
      page: query.page,
      size: query.size,
    })
    rows.value = result.items
    total.value = result.total
  } finally {
    loading.value = false
  }
}

function resetQuery(): void {
  query.plotCode = ''
  query.status = ''
  query.page = 1
  void reload()
}

async function loadOutcome(id: string): Promise<void> {
  outcomeLoading.value = true
  outcome.value = null
  try {
    outcome.value = await decisionApi.getPrescriptionOutcome(id)
  } catch {
    // 尚未评估时服务端返回 404，作为「可录入」状态处理，不提示错误
    outcome.value = null
  } finally {
    outcomeLoading.value = false
  }
}

async function openDetail(row: PrescriptionRecord): Promise<void> {
  active.value = row
  executions.value = []
  outcome.value = null
  outcomeForm.soilMoistureAfter = 0
  outcomeForm.target = undefined
  outcomeForm.note = ''
  outcomeForm.applySuggestion = false
  drawerVisible.value = true
  try {
    const result = await decisionApi.getPrescriptionExecutions({ prescriptionId: row.id, page: 1, size: 50 })
    executions.value = result.items
  } catch {
    executions.value = []
  }
  await loadOutcome(row.id)
}

async function submitOutcome(): Promise<void> {
  if (!active.value) return
  if (!Number.isFinite(outcomeForm.soilMoistureAfter) || outcomeForm.soilMoistureAfter <= 0) {
    ElMessage.warning('请填写执行后实测墒情')
    return
  }
  outcomeSubmitting.value = true
  try {
    const { outcome: saved } = await decisionApi.evaluatePrescriptionOutcome(active.value.id, {
      soilMoistureAfter: outcomeForm.soilMoistureAfter,
      ...(outcomeForm.target !== undefined ? { target: outcomeForm.target } : {}),
      ...(outcomeForm.note ? { note: outcomeForm.note } : {}),
      applySuggestion: outcomeForm.applySuggestion,
    })
    outcome.value = saved
    ElMessage.success(saved.applied ? '评估已记录，阈值建议已写回规则' : '评估已记录')
  } catch (error) {
    console.error('记录效果评估失败', error)
  } finally {
    outcomeSubmitting.value = false
  }
}

onMounted(() => {
  void loadPlots()
  void reload()
})
</script>

<style scoped>
.prescription-page {
  padding: 12px;
}
.query-bar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.pager {
  justify-content: flex-end;
}
.section {
  margin-top: 16px;
}
.section-title {
  margin-bottom: 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.json-block {
  max-height: 200px;
  overflow: auto;
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.5;
  background: var(--el-fill-color-light);
  border-radius: 4px;
  white-space: pre-wrap;
  word-break: break-all;
}
.outcome-form {
  margin-top: 12px;
}
.outcome-loading {
  height: 60px;
}
.form-hint {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ml-8 {
  margin-left: 8px;
}
</style>
