<template>
  <div class="page-container">
    <div class="card-container">
      <div class="search-bar">
        <el-form :inline="true" :model="queryForm">
          <el-form-item label="任务名称">
            <el-input v-model="queryForm.keyword" placeholder="请输入任务名称" clearable style="width: 200px" />
          </el-form-item>
          <el-form-item label="任务状态">
            <el-select v-model="queryForm.status" placeholder="请选择" clearable style="width: 150px">
              <el-option label="待执行" value="PENDING" />
              <el-option label="进行中" value="IN_PROGRESS" />
              <el-option label="已完成" value="COMPLETED" />
              <el-option label="已取消" value="CANCELLED" />
            </el-select>
          </el-form-item>
          <el-form-item label="归档状态">
            <el-select v-model="queryForm.archived" style="width: 120px">
              <el-option label="在册" value="NONE" />
              <el-option label="已归档" value="ONLY" />
              <el-option label="全部" value="ALL" />
            </el-select>
          </el-form-item>
          <el-form-item label="任务类型">
            <el-select v-model="queryForm.taskType" placeholder="请选择" clearable style="width: 130px">
              <el-option
                v-for="item in taskTypeOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="优先级">
            <el-select v-model="queryForm.priority" placeholder="全部" clearable style="width: 110px">
              <el-option label="高" value="HIGH" />
              <el-option label="普通" value="NORMAL" />
              <el-option label="低" value="LOW" />
            </el-select>
          </el-form-item>
          <el-form-item label="地块编码">
            <el-input v-model="queryForm.parcelCode" placeholder="地块编码" clearable style="width: 160px" />
          </el-form-item>
          <el-form-item label="计划时间">
            <el-date-picker
              v-model="planRange"
              type="daterange"
              value-format="YYYY-MM-DD"
              range-separator="至"
              start-placeholder="开始日期"
              end-placeholder="结束日期"
              clearable
              style="width: 240px"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="handleSearch">查询</el-button>
            <el-button @click="handleReset">重置</el-button>
          </el-form-item>
        </el-form>
      </div>

      <div class="table-toolbar">
        <el-button type="primary" @click="handleCreate">
          <el-icon><Plus /></el-icon>新建任务
        </el-button>
        <el-button @click="openQueue">设备任务队列</el-button>
      </div>

      <el-table v-loading="loading" :data="tableData" border stripe>
        <el-table-column prop="taskName" label="任务名称" min-width="180" />
        <el-table-column prop="parcelName" label="所属地块" width="150" />
        <el-table-column prop="taskType" label="任务类型" width="120" align="center">
          <template #default="{ row }">
            <el-tag size="small">{{ getTaskTypeText(row.taskType) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="priority" label="优先级" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="getPriorityType(row.priority)" size="small" effect="plain">{{ getPriorityText(row.priority) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="status" label="状态" width="150" align="center">
          <template #default="{ row }">
            <el-tag :type="getTaskStatusType(row.status)" size="small">
              {{ getTaskStatusText(row.status) }}
            </el-tag>
            <el-tag v-if="row.deletedAt" type="info" size="small" style="margin-left: 4px">已归档</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="assigneeName" label="负责人" width="120" />
        <el-table-column prop="deviceId" label="执行设备" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.deviceId || '—' }}</template>
        </el-table-column>
        <el-table-column prop="planStartDate" label="计划开始时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.planStartDate) }}</template>
        </el-table-column>
        <el-table-column prop="planEndDate" label="计划结束时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.planEndDate) }}</template>
        </el-table-column>
        <el-table-column v-if="queryForm.archived !== 'NONE'" prop="deletedAt" label="归档时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.deletedAt) }}</template>
        </el-table-column>
        <el-table-column label="操作" width="280" align="center" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click="showDetail(row)">详情</el-button>
            <!-- 归档行只读：状态跃迁与删除在服务端都带 deleted_at IS NULL，这里不给按了会 404 的按钮 -->
            <template v-if="!row.deletedAt">
              <el-button v-if="row.status === 'PENDING'" link type="success" size="small" @click="handleStatus(row, 'RUNNING')">开始</el-button>
              <el-button v-if="row.status === 'IN_PROGRESS'" link type="success" size="small" @click="openComplete(row)">完成</el-button>
              <el-button v-if="row.status === 'PENDING' || row.status === 'IN_PROGRESS'" link type="danger" size="small" @click="handleCancel(row)">取消</el-button>
              <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
            </template>
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-container">
        <el-pagination
          v-model:current-page="queryForm.page"
          v-model:page-size="queryForm.pageSize"
          :page-sizes="[10, 20, 50, 100]"
          :total="total"
          layout="total, sizes, prev, pager, next"
          @current-change="fetchList"
          @size-change="fetchList"
        />
      </div>
    </div>

    <el-dialog v-model="createVisible" title="新建农事任务" width="520px">
      <el-form :model="createForm" label-width="90px">
        <el-form-item label="任务名称" required><el-input v-model="createForm.name" /></el-form-item>
        <el-form-item label="地块编码" required><el-input v-model="createForm.plotCode" /></el-form-item>
        <el-form-item label="任务类型"><el-select v-model="createForm.type" style="width: 100%"><el-option label="翻耕" value="TILLAGE" /><el-option label="播种" value="SEEDING" /><el-option label="灌溉" value="IRRIGATION" /><el-option label="除草" value="WEEDING" /><el-option label="植保" value="SPRAYING" /><el-option label="施肥" value="FERTILIZATION" /></el-select></el-form-item>
        <el-form-item label="优先级"><el-select v-model="createForm.priority" style="width: 100%"><el-option label="高" value="HIGH" /><el-option label="普通" value="NORMAL" /><el-option label="低" value="LOW" /></el-select></el-form-item>
        <el-form-item label="计划开始"><el-date-picker v-model="createForm.scheduledAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ssZ" style="width: 100%" /></el-form-item>
        <el-form-item label="计划结束"><el-date-picker v-model="createForm.scheduledEndAt" type="datetime" value-format="YYYY-MM-DDTHH:mm:ssZ" style="width: 100%" /></el-form-item>
        <el-form-item label="负责人"><el-input v-model="createForm.assigneeName" maxlength="100" placeholder="选填" /></el-form-item>
        <el-form-item label="执行设备"><el-input v-model="createForm.deviceId" maxlength="100" placeholder="选填，设备 ID；同设备重叠任务按队列顺序执行" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="createVisible = false">取消</el-button><el-button type="primary" :loading="creating" @click="submitCreate">创建</el-button></template>
    </el-dialog>
    <el-dialog v-model="completeVisible" title="完成农事任务" width="480px">
      <el-form :model="completeForm" label-width="110px">
        <el-form-item label="任务名称"><span>{{ completeTask?.name }}</span></el-form-item>
        <el-form-item label="作业结果" required>
          <el-select v-model="completeForm.outcome" style="width: 100%">
            <el-option label="成功" value="success" />
            <el-option label="部分完成" value="partial" />
            <el-option label="失败" value="failed" />
          </el-select>
        </el-form-item>
        <el-form-item label="实际作业面积" required>
          <el-input-number v-model="completeForm.finishedAreaMu" :min="0" :precision="2" :step="1" style="width: 200px" /><span style="margin-left: 8px">亩</span>
        </el-form-item>
        <el-form-item label="作业说明">
          <el-input v-model="completeForm.notes" type="textarea" :rows="3" maxlength="2000" show-word-limit placeholder="选填，记录作业情况与异常" />
        </el-form-item>
      </el-form>
      <template #footer><el-button @click="completeVisible = false">取消</el-button><el-button type="primary" :loading="completing" @click="submitComplete">确认完成</el-button></template>
    </el-dialog>
    <el-dialog v-model="detailVisible" title="农事任务详情" width="760px">
      <div v-loading="detailLoading">
        <el-descriptions v-if="taskDetail" :column="2" border>
          <el-descriptions-item label="任务名称">{{ taskDetail.name }}</el-descriptions-item>
          <el-descriptions-item label="任务类型">{{ getTaskTypeText(taskDetail.type) }}</el-descriptions-item>
          <el-descriptions-item label="优先级">
            <el-tag :type="getPriorityType(taskDetail.priority)" size="small" effect="plain">{{ getPriorityText(taskDetail.priority) }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="状态">
            <el-tag :type="getTaskStatusType(displayStatus(taskDetail.status))" size="small">
              {{ getTaskStatusText(displayStatus(taskDetail.status)) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item label="所属地块">{{ taskPlot ? `${taskPlot.parcelName}（${taskDetail.plotCode}）` : taskDetail.plotCode || '-' }}</el-descriptions-item>
          <el-descriptions-item label="地块面积">{{ taskPlot ? `${taskPlot.areaMu.toFixed(2)} 亩` : '-' }}</el-descriptions-item>
          <el-descriptions-item label="计划开始">{{ formatDateTime(taskDetail.scheduledAt) }}</el-descriptions-item>
          <el-descriptions-item label="计划结束">{{ formatDateTime(taskDetail.scheduledEndAt) }}</el-descriptions-item>
          <el-descriptions-item label="负责人">{{ taskDetail.assigneeName || '-' }}</el-descriptions-item>
          <el-descriptions-item label="执行设备">{{ taskDetail.deviceId || '-' }}</el-descriptions-item>
          <el-descriptions-item label="开始作业">{{ formatDateTime(taskDetail.startedAt) }}</el-descriptions-item>
          <el-descriptions-item label="完成作业">{{ formatDateTime(taskDetail.completedAt) }}</el-descriptions-item>
          <el-descriptions-item label="取消时间">{{ formatDateTime(taskDetail.cancelledAt) }}</el-descriptions-item>
          <el-descriptions-item label="作业结果">{{ taskDetail.result ? `${getOutcomeText(taskDetail.result.outcome)} · 实际 ${taskDetail.result.finishedAreaMu.toFixed(2)} 亩` : '-' }}</el-descriptions-item>
          <el-descriptions-item label="创建时间">{{ formatDateTime(taskDetail.createdAt) }}</el-descriptions-item>
          <el-descriptions-item v-if="taskDetail.deletedAt" label="归档时间">{{ formatDateTime(taskDetail.deletedAt) }}</el-descriptions-item>
          <el-descriptions-item label="任务编号">{{ taskDetail.id }}</el-descriptions-item>
          <el-descriptions-item v-if="taskDetail.result?.notes" label="作业说明" :span="2">{{ taskDetail.result.notes }}</el-descriptions-item>
        </el-descriptions>

        <div class="detail-subtitle">天气适宜性</div>
        <div v-if="taskWeather.length" class="history-list">
          <div v-for="item in taskWeather" :key="item.date" class="history-item">
            <el-tag size="small" :type="item.level === 'CRITICAL' ? 'danger' : 'warning'">{{ item.date }} {{ item.weather }}</el-tag>
            <span class="history-summary">{{ item.reasons.join('；') }}</span>
          </div>
        </div>
        <el-empty v-else :description="taskDetail?.scheduledAt ? '计划窗内无不宜天气（或预报未覆盖/缺测）' : '任务未排时间，无窗可判'" :image-size="60" />

        <div class="detail-subtitle">该地块控制指令</div>
        <el-table v-if="taskCommands.length" :data="taskCommands" size="small" border>
          <el-table-column label="类型" width="80">
            <template #default="{ row }">{{ getControlTypeText(row.type) }}</template>
          </el-table-column>
          <el-table-column label="来源" width="80" align="center">
            <template #default="{ row }">
              <el-tag :type="getControlOriginType(row.origin)" size="small" effect="dark">{{ getControlOriginText(row.origin) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="90" align="center">
            <template #default="{ row }">
              <el-tag :type="getControlStatusType(row.status)" size="small">{{ getControlStatusText(row.status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="deviceId" label="执行设备" min-width="150" show-overflow-tooltip />
          <el-table-column prop="reason" label="缘由" min-width="200" show-overflow-tooltip />
          <el-table-column label="下达时间" width="160">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </el-table-column>
        </el-table>
        <el-empty v-else :description="taskDetail?.plotCode ? '该地块暂无控制指令' : '任务未绑定地块，无从关联指令'" :image-size="60" />

        <div class="detail-subtitle">操作历史</div>
        <div v-if="taskHistory.length" class="history-list">
          <div v-for="log in taskHistory" :key="log.id" class="history-item">
            <el-tag size="small" :type="getTaskChangeActionType(log.action)">{{ getTaskChangeActionText(log.action) }}</el-tag>
            <span class="history-summary">{{ log.summary }}</span>
            <span class="history-actor">操作人：{{ log.actor }}</span>
            <span class="history-time">{{ formatDateTime(log.createdAt) }}</span>
          </div>
        </div>
        <el-empty v-else description="该任务暂无变更记录" :image-size="60" />
      </div>
      <template #footer>
        <el-button v-if="taskDetail && taskDetail.plotCode" @click="goCommands">查看全部指令</el-button>
        <el-button type="primary" @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="queueVisible" title="设备任务队列" width="760px">
      <div class="queue-controls">
        <el-input v-model="queueDeviceId" placeholder="设备 ID" clearable style="width: 260px" @keyup.enter="loadQueue" />
        <el-button type="primary" :loading="queueLoading" @click="loadQueue">查询队列</el-button>
      </div>
      <p class="queue-hint">在册未结束（待执行/进行中）的任务按 优先级 → 计划开始 → 建档时间 排序，同设备重叠不阻断、按位次依次执行。</p>
      <el-table v-loading="queueLoading" :data="queueItems" size="small" border empty-text="该设备暂无排队任务">
        <el-table-column prop="position" label="位次" width="70" align="center" />
        <el-table-column prop="name" label="任务名称" min-width="160" show-overflow-tooltip />
        <el-table-column label="类型" width="90" align="center">
          <template #default="{ row }">{{ getTaskTypeText(row.type) }}</template>
        </el-table-column>
        <el-table-column label="优先级" width="90" align="center">
          <template #default="{ row }">
            <el-tag :type="getPriorityType(row.priority)" size="small" effect="plain">{{ getPriorityText(row.priority) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag :type="getTaskStatusType(displayStatus(row.status))" size="small">{{ getTaskStatusText(displayStatus(row.status)) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="计划开始" width="170">
          <template #default="{ row }">{{ row.scheduledAt ? formatDateTime(row.scheduledAt) : '未排时间' }}</template>
        </el-table-column>
      </el-table>
      <template #footer><el-button type="primary" @click="queueVisible = false">关闭</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { FarmTaskQuery, FarmTaskStatus, TaskWeatherConflict } from '@/types'
import { formatDateTime, getControlOriginText, getControlOriginType, getControlStatusText, getControlStatusType, getControlTypeText, getTaskStatusText, getTaskStatusType } from '@/utils'
import { controlApi, operationApi, plotApi } from '@/api'

const getTaskTypeText = (type: string) => {
  const map: Record<string, string> = {
    'TILLAGE': '翻耕',
    'SEEDING': '播种',
    'IRRIGATION': '灌溉',
    'WEEDING': '除草',
    'SPRAYING': '植保',
    'FERTILIZATION': '施肥'
  }
  return map[type] || type
}

const getOutcomeText = (outcome: string) => {
  const map: Record<string, string> = { success: '成功', partial: '部分完成', failed: '失败' }
  return map[outcome] || outcome
}

const getPriorityText = (priority?: string) => {
  const map: Record<string, string> = { HIGH: '高', NORMAL: '普通', LOW: '低' }
  return map[priority ?? 'NORMAL'] ?? '普通'
}

const getPriorityType = (priority?: string): 'danger' | '' | 'info' => {
  if (priority === 'HIGH') return 'danger'
  return priority === 'LOW' ? 'info' : ''
}

const getTaskChangeActionText = (action: string) => {
  const map: Record<string, string> = { CREATE: '新建', TRANSITION: '状态流转', ARCHIVE: '归档' }
  return map[action] || action
}

const getTaskChangeActionType = (action: string) => {
  const map: Record<string, '' | 'success' | 'info' | 'warning' | 'danger'> = { CREATE: '', TRANSITION: 'success', ARCHIVE: 'info' }
  return map[action] || ''
}

const loading = ref(false)
const tableData = ref<any[]>([])
const total = ref(0)
const createVisible = ref(false)
const creating = ref(false)
const createForm = reactive({ name: '', plotCode: '', type: 'IRRIGATION', priority: 'NORMAL', scheduledAt: '', scheduledEndAt: '', assigneeName: '', deviceId: '' })

const queryForm = reactive<FarmTaskQuery>({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: undefined,
  taskType: undefined,
  priority: undefined,
  parcelCode: '',
  archived: 'NONE'
})

// 计划时间区间（operation-service 按 scheduledAt/createdAt 命中）
const planRange = ref<[string, string] | null>(null)

const taskTypeOptions = [
  { label: '翻耕', value: 'TILLAGE' },
  { label: '播种', value: 'SEEDING' },
  { label: '灌溉', value: 'IRRIGATION' },
  { label: '除草', value: 'WEEDING' },
  { label: '植保', value: 'SPRAYING' },
  { label: '施肥', value: 'FERTILIZATION' }
]

async function fetchList() {
  loading.value = true
  try {
    const result = await operationApi.getTasks({
      page: queryForm.page ?? 1,
      size: queryForm.pageSize ?? 20,
      keyword: queryForm.keyword,
      status: queryForm.status,
      type: queryForm.taskType,
      priority: queryForm.priority,
      plotCode: queryForm.parcelCode,
      archived: queryForm.archived,
      from: planRange.value?.[0],
      to: planRange.value?.[1]
    })
    tableData.value = result.items.map((task) => ({
      ...task,
      taskName: task.name,
      taskType: task.type,
      parcelName: task.plotCode,
      status: task.status === 'RUNNING' ? 'IN_PROGRESS' : task.status,
      planStartDate: task.scheduledAt,
      planEndDate: task.scheduledEndAt
    }))
    total.value = result.total
  } catch (error) {
    console.error(error)
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  queryForm.page = 1
  fetchList()
}

function handleReset() {
  queryForm.keyword = ''
  queryForm.status = undefined
  queryForm.taskType = undefined
  queryForm.priority = undefined
  queryForm.parcelCode = ''
  queryForm.archived = 'NONE'
  planRange.value = null
  queryForm.page = 1
  fetchList()
}

function handleCreate() {
  Object.assign(createForm, { name: '', plotCode: '', type: 'IRRIGATION', priority: 'NORMAL', scheduledAt: '', scheduledEndAt: '', assigneeName: '', deviceId: '' })
  createVisible.value = true
}

async function submitCreate() {
  if (!createForm.name.trim() || !createForm.plotCode.trim()) { ElMessage.warning('请填写任务名称和地块编码'); return }
  if (createForm.scheduledEndAt && (!createForm.scheduledAt || createForm.scheduledEndAt <= createForm.scheduledAt)) { ElMessage.warning('计划结束时间必须晚于开始时间'); return }
  // 排程预防：绑定设备已有在册（未结束）任务时先穿透确认，避免多机/多任务叠加撞期
  const deviceId = createForm.deviceId.trim()
  if (deviceId) {
    try {
      const queue = await operationApi.getTaskQueue(deviceId)
      const pending = (queue.items ?? []).filter((t: any) => t.status === 'PENDING' || t.status === 'RUNNING')
      if (pending.length > 0) {
        const names = pending.map((t: any) => `「${t.name}」（${t.status === 'RUNNING' ? '执行中' : '待执行'}）`).join('、')
        try {
          await ElMessageBox.confirm(`设备已有在册任务：${names}。确认仍要叠加排程？`, '排程冲突确认', { type: 'warning', confirmButtonText: '确认叠加', cancelButtonText: '取消' })
        } catch {
          return
        }
      }
    } catch { /* 队列查询失败不阻断建档 */ }
  }
  creating.value = true
  try {
    // 空/空白设备号是「不绑设备」，整键从请求体去掉（服务端按选填非空串校验）
    const { deviceId, ...rest } = createForm
    const created = await operationApi.createTask({
      ...rest,
      ...(deviceId.trim() ? { deviceId: deviceId.trim() } : {}),
    })
    createVisible.value = false
    await fetchList()
    // 冲突只提示不阻断：把命中的任务与缘由、计划窗内恶劣天气摆出来，由调度人权衡抢排或改期
    const conflicts: Array<{ task: any; reasons: string[] }> = created?.conflicts ?? []
    const weatherConflicts: TaskWeatherConflict[] = created?.weatherConflicts ?? []
    if (conflicts.length || weatherConflicts.length) {
      const lines = conflicts.map((c) => `「${c.task.name}」（${c.task.plotCode}${c.task.assigneeName ? ` · ${c.task.assigneeName}` : ''}${c.task.deviceId ? ` · ${c.task.deviceId}` : ''}）：${c.reasons.join('、')}`)
      const weatherLines = weatherConflicts.map((w) => `${w.date} ${w.weather}：${w.reasons.join('、')}`)
      ElMessageBox.alert([...lines, ...weatherLines].join('；'), '任务已创建，但存在排期/天气冲突', { type: 'warning', confirmButtonText: '知道了' }).catch(() => {})
    } else {
      ElMessage.success('任务已创建')
    }
  } catch (error) { console.error('任务创建失败', error) } finally { creating.value = false }
}

/* ---------------- 任务详情 ---------------- */

const router = useRouter()
const detailVisible = ref(false)
const detailLoading = ref(false)
const taskDetail = ref<any | null>(null)
const taskPlot = ref<{ parcelCode: string; parcelName: string; areaMu: number } | null>(null)
const taskCommands = ref<any[]>([])
const taskHistory = ref<any[]>([])
const taskWeather = ref<TaskWeatherConflict[]>([])

/** 服务端用 RUNNING，页面与筛选统一显示「进行中」，与列表同口径 */
function displayStatus(status: string): FarmTaskStatus {
  return (status === 'RUNNING' ? 'IN_PROGRESS' : status) as FarmTaskStatus
}

async function showDetail(row: { id: string; deletedAt?: string }) {
  detailVisible.value = true
  detailLoading.value = true
  taskDetail.value = null
  taskPlot.value = null
  taskCommands.value = []
  taskHistory.value = []
  taskWeather.value = []
  try {
    const task = await operationApi.getTask(row.id, Boolean(row.deletedAt))
    taskDetail.value = task
    // 地块档案与指令分属地块、控制两个服务，任一侧取不到只让对应区块显示空态，不影响任务本身
    const [plots, commands] = await Promise.all([
      task.plotCode ? plotApi.getBounds().catch(() => []) : Promise.resolve([]),
      task.plotCode ? controlApi.getCommands({ plotCode: task.plotCode, size: 50 }).catch(() => ({ items: [] as any[] })) : Promise.resolve({ items: [] as any[] })
    ])
    taskPlot.value = plots.find((plot) => plot.parcelCode === task.plotCode) ?? null
    taskCommands.value = commands.items
    // 操作历史是审计对象，归档任务也要能回查；取不到只让历史区块显示空态
    taskHistory.value = await operationApi.getTaskHistory(row.id).catch(() => [])
    // 天气适宜性（方案 8.4/8.7）：未排时间的任务无窗可判不请求；预报缺测时后端诚实返回空
    taskWeather.value = task.scheduledAt ? await operationApi.getTaskWeatherConflicts(row.id).catch(() => []) : []
  } catch (error) {
    console.error('任务详情加载失败', error)
  } finally {
    detailLoading.value = false
  }
}

function goCommands() {
  void router.push('/device/commands')
}
async function handleStatus(row: { id: string; status: string; version: number }, status: string) {
  try {
    await operationApi.updateStatus(row.id, status, { version: row.version })
    ElMessage.success('任务状态已更新')
    await fetchList()
  } catch (error) {
    console.error('任务状态更新失败', error)
    // 409 说明任务已被他人更新，刷新列表拿最新状态与 version
    await fetchList()
  }
}

async function handleCancel(row: { id: string; name: string; version: number }) {
  try {
    await ElMessageBox.confirm(`确定取消任务「${row.name}」吗？取消后不可恢复执行`, '取消任务', { type: 'warning' })
  } catch { return }
  try {
    await operationApi.updateStatus(row.id, 'CANCELLED', { version: row.version })
    ElMessage.success('任务已取消')
    await fetchList()
  } catch (error) {
    console.error('任务取消失败', error)
    await fetchList()
  }
}

async function handleDelete(row: { id: string; name: string }) {
  try {
    await ElMessageBox.confirm(`确定删除任务「${row.name}」吗？删除是归档：任务从在册列表消失，作业记录仍留在台账里，可用「归档状态=已归档」回查`, '删除任务', { type: 'warning' })
  } catch { return }
  try {
    await operationApi.deleteTask(row.id)
    ElMessage.success('任务已归档删除')
    await fetchList()
  } catch (error) {
    console.error('任务删除失败', error)
    // 404 说明任务刚被其他操作删掉，刷新列表让对方视角的结果呈现出来
    await fetchList()
  }
}

/* ---------------- 完成任务：必须登记实际作业结果 ---------------- */

const completeVisible = ref(false)
const completing = ref(false)
const completeTask = ref<any | null>(null)
const completeForm = reactive<{ outcome: 'success' | 'partial' | 'failed'; finishedAreaMu: number; notes: string }>({ outcome: 'success', finishedAreaMu: 0, notes: '' })

function openComplete(row: any) {
  completeTask.value = row
  Object.assign(completeForm, { outcome: 'success', finishedAreaMu: 0, notes: '' })
  completeVisible.value = true
}

async function submitComplete() {
  if (!completeTask.value) return
  if (typeof completeForm.finishedAreaMu !== 'number' || !Number.isFinite(completeForm.finishedAreaMu) || completeForm.finishedAreaMu < 0) { ElMessage.warning('请填写非负的实际作业面积'); return }
  completing.value = true
  try {
    await operationApi.updateStatus(completeTask.value.id, 'COMPLETED', {
      version: completeTask.value.version,
      result: { outcome: completeForm.outcome, finishedAreaMu: completeForm.finishedAreaMu, notes: completeForm.notes }
    })
    ElMessage.success('任务已完成，作业结果已登记')
    completeVisible.value = false
    await fetchList()
  } catch (error) {
    console.error('任务完成登记失败', error)
    await fetchList()
  } finally {
    completing.value = false
  }
}

onMounted(() => {
  fetchList()
})

/* ---------------- 设备任务队列（A5 自动排队） ---------------- */

const queueVisible = ref(false)
const queueLoading = ref(false)
const queueDeviceId = ref('')
const queueItems = ref<Array<any & { position: number }>>([])

function openQueue() {
  queueVisible.value = true
  if (queueDeviceId.value.trim()) void loadQueue()
}

async function loadQueue() {
  const deviceId = queueDeviceId.value.trim()
  if (!deviceId) { ElMessage.warning('请输入设备 ID'); return }
  queueLoading.value = true
  try {
    const result = await operationApi.getTaskQueue(deviceId)
    queueItems.value = result.items
  } catch (error) {
    console.error('设备任务队列加载失败', error)
    queueItems.value = []
  } finally {
    queueLoading.value = false
  }
}
</script>

<style scoped>
.detail-subtitle {
  margin: 16px 0 8px;
  color: #303133;
  font-size: 14px;
  font-weight: 600;
}
.history-list {
  max-height: 240px;
  overflow-y: auto;
}
.history-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid #f0f0f0;
  font-size: 13px;
}
.history-item:last-child {
  border-bottom: none;
}
.history-summary {
  color: #303133;
}
.history-actor {
  color: #909399;
}
.history-time {
  margin-left: auto;
  color: #909399;
  white-space: nowrap;
}
.queue-controls {
  display: flex;
  gap: 12px;
  margin-bottom: 8px;
}
.queue-hint {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
}
</style>
