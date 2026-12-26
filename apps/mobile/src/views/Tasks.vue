<template>
  <div class="m-page">
    <div class="m-chips">
      <button v-for="chip in statusChips" :key="chip.value" class="m-chip" :class="{ active: filterStatus === chip.value }" @click="setStatus(chip.value)">
        {{ chip.label }}
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">
        农事任务（{{ total }}）
        <span style="display: flex; gap: 12px">
          <button v-if="canWrite" class="m-link" @click="openCreate">新建任务</button>
          <button class="m-link" :disabled="loading" @click="load">{{ loading ? '刷新中…' : '刷新' }}</button>
        </span>
      </div>
      <div v-if="loading && !tasks.length" class="m-loading">加载中…</div>
      <div v-else-if="!tasks.length" class="m-empty">暂无任务</div>
      <div v-for="task in tasks" :key="task.id" class="m-item" @click="openDetail(task)">
        <div class="m-item__head">
          <span class="m-item__title">{{ task.name }}</span>
          <span class="m-tag" :class="statusClass(task.status)">{{ TASK_STATUS_LABELS[task.status] ?? task.status }}</span>
        </div>
        <div class="m-item__meta">
          {{ TASK_TYPE_LABELS[task.type] ?? task.type }} · {{ plotLabel(task.plotCode) }}<br />
          {{ task.assigneeName || '未指派' }} · 计划 {{ shortTime(task.scheduledAt) }}
        </div>
      </div>
    </div>

    <div v-if="current" class="m-sheet-mask" @click.self="closeDetail">
      <div class="m-sheet">
        <div class="m-sheet__title">
          {{ current.name }}
          <button class="m-sheet__close" @click="closeDetail">✕</button>
        </div>
        <div class="m-item__meta" style="margin-bottom: 8px">
          类型：{{ TASK_TYPE_LABELS[current.type] ?? current.type }} · 状态：{{ TASK_STATUS_LABELS[current.status] ?? current.status }} · 优先级：{{ priorityLabel(current.priority) }}<br />
          地块：{{ plotLabel(current.plotCode) }} · 执行人：{{ current.assigneeName || '未指派' }}<br />
          <template v-if="currentPlot">地块面积：{{ currentPlot.areaMu }} 亩 · 当季作物：{{ currentPlot.currentCrop || '未录入' }}<br /></template>
          <template v-if="current.deviceId">执行设备：{{ deviceName(current.deviceId) }}<br /></template>
          计划：{{ shortTime(current.scheduledAt) }} ~ {{ shortTime(current.scheduledEndAt) }}<br />
          <template v-if="current.startedAt">实际开工：{{ shortTime(current.startedAt) }}<br /></template>
          <template v-if="current.completedAt">实际完成：{{ shortTime(current.completedAt) }}<br /></template>
          <template v-if="current.cancelledAt">取消时间：{{ shortTime(current.cancelledAt) }}</template>
        </div>

        <button v-if="canReadPlots" class="m-btn m-btn--ghost m-btn--small" style="margin-bottom: 10px" @click="viewPlot">在地图查看地块</button>

        <div v-if="detailLoading" class="m-loading" style="padding: 8px 0">校验排期与天气…</div>
        <div v-if="conflicts.length" class="m-detail-block">
          <div class="m-detail-block__title">排期冲突</div>
          <div v-for="item in conflicts" :key="item.task.id" class="m-detail-block__line">
            {{ item.task.name }}（{{ item.task.plotCode }}）：{{ item.reasons.join('；') }}
          </div>
        </div>
        <div v-if="weatherConflicts.length" class="m-detail-block">
          <div class="m-detail-block__title">天气风险</div>
          <div v-for="item in weatherConflicts" :key="item.date" class="m-detail-block__line">
            <span class="m-tag" :class="item.level === 'CRITICAL' ? 'm-tag--red' : 'm-tag--amber'">{{ item.date }}</span>
            {{ item.weather }} · {{ item.reasons.join('；') }}
          </div>
        </div>

        <template v-if="current.status === 'RUNNING' && showReceipt">
          <div class="m-field">
            <label class="m-field__label">作业结果</label>
            <select v-model="receipt.outcome" class="m-select">
              <option value="success">成功完成</option>
              <option value="partial">部分完成</option>
              <option value="failed">作业失败</option>
            </select>
          </div>
          <div class="m-field">
            <label class="m-field__label">完成面积（亩）</label>
            <input v-model.number="receipt.finishedAreaMu" class="m-input" type="number" min="0" step="0.1" />
          </div>
          <div class="m-field">
            <label class="m-field__label">回执说明</label>
            <textarea v-model.trim="receipt.notes" class="m-textarea" maxlength="2000" placeholder="作业情况、异常与备注"></textarea>
          </div>
        </template>

        <div v-if="current.result" class="m-item__detail" style="margin-bottom: 10px">
          回执：{{ outcomeLabel(current.result.outcome) }} · 完成 {{ current.result.finishedAreaMu }} 亩<br />
          {{ current.result.notes || '无备注' }}
        </div>

        <div class="m-card__title" style="margin: 12px 0 4px">操作历史</div>
        <div v-if="historyLoading" class="m-loading" style="padding: 4px 0">加载中…</div>
        <div v-else-if="!history.length" class="m-empty" style="padding: 6px 0">暂无变更记录</div>
        <div v-for="log in history" :key="log.id" class="m-item">
          <div class="m-item__head">
            <span class="m-tag m-tag--gray">{{ actionLabel(log.action) }}</span>
            <span class="m-item__title">{{ log.summary }}</span>
          </div>
          <div class="m-item__meta">{{ log.actor }} · {{ shortTime(log.createdAt) }}</div>
        </div>

        <div v-if="canWrite" class="m-actions" style="margin-top: 10px">
          <template v-if="!deleteConfirm">
            <button class="m-btn m-btn--ghost m-btn--small" :disabled="busy" @click="deleteConfirm = true">删除任务（归档）</button>
          </template>
          <template v-else>
            <button class="m-btn m-btn--ghost m-btn--small" :disabled="busy" @click="deleteConfirm = false">取消</button>
            <button class="m-btn m-btn--danger m-btn--small" :disabled="busy" @click="archiveTask">{{ busy ? '删除中…' : '确认删除' }}</button>
          </template>
        </div>

        <div v-if="canWrite && (current.status === 'PENDING' || current.status === 'RUNNING')" class="m-actions">
          <template v-if="current.status === 'PENDING'">
            <button class="m-btn m-btn--danger" :disabled="busy" @click="changeStatus('CANCELLED')">取消任务</button>
            <button class="m-btn" :disabled="busy" @click="changeStatus('RUNNING')">开工</button>
          </template>
          <template v-else-if="!showReceipt">
            <button class="m-btn m-btn--danger" :disabled="busy" @click="changeStatus('CANCELLED')">取消任务</button>
            <button class="m-btn" @click="showReceipt = true">提交回执</button>
          </template>
          <template v-else>
            <button class="m-btn m-btn--ghost" :disabled="busy" @click="showReceipt = false">返回</button>
            <button class="m-btn" :disabled="busy || !receiptValid" @click="submitReceipt">{{ busy ? '提交中…' : '完成并提交' }}</button>
          </template>
        </div>
        <p v-else-if="current.status === 'PENDING' || current.status === 'RUNNING'" class="m-muted" style="margin-top: 10px">当前账号无任务操作权限，仅可查看</p>
      </div>
    </div>

    <div v-if="createVisible" class="m-sheet-mask" @click.self="closeCreate">
      <div class="m-sheet">
        <div class="m-sheet__title">
          新建农事任务
          <button class="m-sheet__close" @click="closeCreate">✕</button>
        </div>
        <div class="m-field">
          <label class="m-field__label">任务名称（必填）</label>
          <input v-model.trim="createForm.name" class="m-input" maxlength="100" placeholder="如 东区一号田灌溉" />
        </div>
        <div class="m-field">
          <label class="m-field__label">地块（必填）</label>
          <select v-if="canReadPlots && plots.length" v-model="createForm.plotCode" class="m-select">
            <option value="" disabled>请选择地块</option>
            <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
          </select>
          <input v-else v-model.trim="createForm.plotCode" class="m-input" placeholder="地块编码" />
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">任务类型</label>
            <select v-model="createForm.type" class="m-select">
              <option v-for="(label, code) in TASK_TYPE_LABELS" :key="code" :value="code">{{ label }}</option>
            </select>
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">优先级</label>
            <select v-model="createForm.priority" class="m-select">
              <option value="HIGH">高</option>
              <option value="NORMAL">普通</option>
              <option value="LOW">低</option>
            </select>
          </div>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">计划开始</label>
            <input v-model="createForm.scheduledAt" class="m-input" type="datetime-local" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">计划结束</label>
            <input v-model="createForm.scheduledEndAt" class="m-input" type="datetime-local" />
          </div>
        </div>
        <div class="m-field">
          <label class="m-field__label">负责人（选填）</label>
          <input v-model.trim="createForm.assigneeName" class="m-input" maxlength="100" placeholder="选填" />
        </div>
        <div class="m-field">
          <label class="m-field__label">执行设备（选填）</label>
          <select v-if="devices.length" v-model="createForm.deviceId" class="m-select">
            <option value="">不绑定设备</option>
            <option v-for="device in devices" :key="device.id" :value="device.id">{{ device.name || device.deviceNo || device.id }}</option>
          </select>
          <input v-else v-model.trim="createForm.deviceId" class="m-input" placeholder="设备 ID（选填）" />
        </div>

        <div v-if="queuePending.length" class="m-detail-block" style="color: #b45309">
          <div class="m-detail-block__title">设备已有在册任务</div>
          <div v-for="item in queuePending" :key="item.id" class="m-detail-block__line">
            「{{ item.name }}」（{{ item.status === 'RUNNING' ? '执行中' : '待执行' }}）
          </div>
          <p class="m-muted" style="margin-top: 4px">同设备任务将按队列顺序执行，确认仍要叠加排程？</p>
        </div>

        <div class="m-actions">
          <button class="m-btn m-btn--ghost" @click="closeCreate">取消</button>
          <button v-if="!queuePending.length" class="m-btn" :disabled="creating" @click="submitCreate">{{ creating ? '提交中…' : '创建任务' }}</button>
          <button v-else class="m-btn" :disabled="creating" @click="doCreate">{{ creating ? '提交中…' : '确认叠加' }}</button>
        </div>
      </div>
    </div>

    <div v-if="issueVisible" class="m-sheet-mask" @click.self="issueVisible = false">
      <div class="m-sheet">
        <div class="m-sheet__title">
          任务已创建，但存在排期/天气提示
          <button class="m-sheet__close" @click="issueVisible = false">✕</button>
        </div>
        <div v-for="line in createdIssues" :key="line" class="m-detail-block" style="color: #b45309">{{ line }}</div>
        <div class="m-actions">
          <button class="m-btn" @click="issueVisible = false">知道了</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, shortTime, showToast } from '../api'
import { hasPerm } from '../auth'
import { TASK_STATUS_LABELS, TASK_TYPE_LABELS } from '../labels'
import type { DeviceItem, FarmTask, PlotItem, TaskConflict, TaskHistoryItem, TaskStatus, TaskWeatherConflict } from '../types'

const statusChips: Array<{ value: TaskStatus | ''; label: string }> = [
  { value: '', label: '全部' },
  { value: 'PENDING', label: '待执行' },
  { value: 'RUNNING', label: '进行中' },
  { value: 'COMPLETED', label: '已完成' },
  { value: 'CANCELLED', label: '已取消' }
]

const router = useRouter()
const tasks = ref<FarmTask[]>([])
const total = ref(0)
const loading = ref(false)
const filterStatus = ref<TaskStatus | ''>('')
const current = ref<FarmTask | null>(null)
const showReceipt = ref(false)
const busy = ref(false)
const detailLoading = ref(false)
const conflicts = ref<TaskConflict[]>([])
const weatherConflicts = ref<TaskWeatherConflict[]>([])
const plots = ref<PlotItem[]>([])
const devices = ref<DeviceItem[]>([])
const deviceNames = ref<Record<string, string>>({})
const receipt = reactive<{ outcome: 'success' | 'partial' | 'failed'; finishedAreaMu: number; notes: string }>({ outcome: 'success', finishedAreaMu: 0, notes: '' })
const history = ref<TaskHistoryItem[]>([])
const historyLoading = ref(false)
const deleteConfirm = ref(false)

const createVisible = ref(false)
const creating = ref(false)
const queuePending = ref<Array<{ id: string; name: string; status: TaskStatus }>>([])
const issueVisible = ref(false)
const createdIssues = ref<string[]>([])
const createForm = reactive({
  name: '',
  plotCode: '',
  type: 'IRRIGATION' as string,
  priority: 'NORMAL' as string,
  scheduledAt: '',
  scheduledEndAt: '',
  assigneeName: '',
  deviceId: ''
})

const canWrite = hasPerm('operation:write')
const canReadPlots = hasPerm('plot:read')
const receiptValid = computed(() => Number.isFinite(receipt.finishedAreaMu) && receipt.finishedAreaMu >= 0)
const plotByCode = computed(() => new Map(plots.value.map((plot) => [plot.parcelCode, plot])))
const currentPlot = computed(() => (current.value ? plotByCode.value.get(current.value.plotCode) : undefined))

function statusClass(status: TaskStatus): string {
  if (status === 'COMPLETED') return 'm-tag--green'
  if (status === 'RUNNING') return 'm-tag--blue'
  if (status === 'CANCELLED') return 'm-tag--gray'
  return 'm-tag--amber'
}

function priorityLabel(priority?: string): string {
  if (priority === 'HIGH') return '高'
  if (priority === 'LOW') return '低'
  return '普通'
}

function outcomeLabel(outcome: string): string {
  if (outcome === 'success') return '成功完成'
  if (outcome === 'partial') return '部分完成'
  return '作业失败'
}

function plotLabel(code: string): string {
  const plot = plotByCode.value.get(code)
  return plot?.parcelName ? `${plot.parcelName}（${code}）` : code
}

function deviceName(id: string): string {
  return deviceNames.value[id] ?? id
}

/** 地块名与设备名是锦上添花：无权限或失败时保留编码展示 */
async function loadReference(): Promise<void> {
  const requests: Array<Promise<void>> = []
  if (canReadPlots) {
    requests.push(api.plots({ size: 200 }).then((result) => { plots.value = result.items }).catch(() => undefined))
  }
  if (hasPerm('device:read')) {
    requests.push(api.devices().then((result) => {
      devices.value = result.items
      deviceNames.value = Object.fromEntries(result.items.map((device: DeviceItem) => [device.id, device.name || device.deviceNo || device.id]))
    }).catch(() => undefined))
  }
  await Promise.all(requests)
}

async function load(): Promise<void> {
  loading.value = true
  try {
    const result = await api.tasks(filterStatus.value ? { status: filterStatus.value } : undefined)
    tasks.value = result.items
    total.value = result.total
    // 弹层开着时同步最新版本号；状态变化后被当前筛选过滤掉也保持弹层，不打断刚完成的流转
    if (current.value) {
      const fresh = result.items.find((task) => task.id === current.value?.id)
      if (fresh) current.value = fresh
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加载失败', 'err')
  } finally {
    loading.value = false
  }
}

function setStatus(value: TaskStatus | ''): void {
  filterStatus.value = value
  void load()
}

function openDetail(task: FarmTask): void {
  current.value = task
  showReceipt.value = false
  deleteConfirm.value = false
  history.value = []
  receipt.outcome = 'success'
  receipt.finishedAreaMu = 0
  receipt.notes = ''
  void loadDetail(task)
  void loadHistory(task.id)
}

async function loadHistory(id: string): Promise<void> {
  historyLoading.value = true
  try {
    const result = await api.taskHistory(id)
    if (current.value?.id === id) history.value = result
  } catch {
    if (current.value?.id === id) history.value = []
  } finally {
    if (current.value?.id === id) historyLoading.value = false
  }
}

/** 仅待执行/进行中任务校验排期与天气；单项失败不打扰用户 */
async function loadDetail(task: FarmTask): Promise<void> {
  conflicts.value = []
  weatherConflicts.value = []
  if (task.status !== 'PENDING' && task.status !== 'RUNNING') return
  detailLoading.value = true
  try {
    const [conflictResult, weatherResult] = await Promise.allSettled([
      api.taskConflicts(task.id),
      api.taskWeatherConflicts(task.id)
    ])
    if (current.value?.id !== task.id) return
    if (conflictResult.status === 'fulfilled') conflicts.value = conflictResult.value
    if (weatherResult.status === 'fulfilled') weatherConflicts.value = weatherResult.value
  } finally {
    if (current.value?.id === task.id) detailLoading.value = false
  }
}

function closeDetail(): void {
  current.value = null
  showReceipt.value = false
  conflicts.value = []
  weatherConflicts.value = []
  detailLoading.value = false
  history.value = []
  historyLoading.value = false
  deleteConfirm.value = false
}

function viewPlot(): void {
  if (!current.value) return
  void router.push({ path: '/cockpit', query: { plot: current.value.plotCode } })
}

/** 状态流转失败（含 409 版本冲突）统一提示并重载，弹层内版本号随之刷新 */
async function changeStatus(status: TaskStatus): Promise<void> {
  if (!current.value) return
  busy.value = true
  try {
    const updated = await api.taskStatus(current.value.id, status, current.value.version)
    showToast(status === 'RUNNING' ? '已开工' : '任务已取消', 'ok')
    current.value = updated
    if (status === 'CANCELLED') {
      conflicts.value = []
      weatherConflicts.value = []
    }
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '操作失败，已刷新最新状态', 'err')
    await load()
  } finally {
    busy.value = false
  }
}

async function submitReceipt(): Promise<void> {
  if (!current.value) return
  busy.value = true
  try {
    const updated = await api.taskStatus(current.value.id, 'COMPLETED', current.value.version, {
      outcome: receipt.outcome,
      finishedAreaMu: receipt.finishedAreaMu,
      notes: receipt.notes
    })
    showToast('回执已提交，任务完成', 'ok')
    current.value = updated
    showReceipt.value = false
    conflicts.value = []
    weatherConflicts.value = []
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '提交失败，已刷新最新状态', 'err')
    await load()
  } finally {
    busy.value = false
  }
}

function actionLabel(action: string): string {
  const map: Record<string, string> = { CREATE: '新建', TRANSITION: '状态流转', ARCHIVE: '归档' }
  return map[action] ?? action
}

async function archiveTask(): Promise<void> {
  if (!current.value) return
  busy.value = true
  try {
    await api.deleteTask(current.value.id)
    showToast('任务已归档删除', 'ok')
    closeDetail()
    await load()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  } finally {
    busy.value = false
  }
}

function openCreate(): void {
  Object.assign(createForm, {
    name: '',
    plotCode: '',
    type: 'IRRIGATION',
    priority: 'NORMAL',
    scheduledAt: '',
    scheduledEndAt: '',
    assigneeName: '',
    deviceId: ''
  })
  queuePending.value = []
  createVisible.value = true
}

function closeCreate(): void {
  if (creating.value) return
  createVisible.value = false
  queuePending.value = []
}

async function submitCreate(): Promise<void> {
  const name = createForm.name.trim()
  const plotCode = createForm.plotCode.trim()
  if (!name || !plotCode) {
    showToast('请填写任务名称和地块', 'err')
    return
  }
  if (createForm.scheduledEndAt && (!createForm.scheduledAt || createForm.scheduledEndAt <= createForm.scheduledAt)) {
    showToast('计划结束时间必须晚于开始时间', 'err')
    return
  }
  const deviceId = createForm.deviceId.trim()
  if (deviceId) {
    try {
      const queue = await api.taskQueue(deviceId)
      queuePending.value = (queue.items ?? [])
        .filter((item) => item.status === 'PENDING' || item.status === 'RUNNING')
        .map((item) => ({ id: item.id, name: item.name, status: item.status }))
      if (queuePending.value.length) return
    } catch {
      // 队列查询失败不阻断建档
    }
  }
  await doCreate()
}

async function doCreate(): Promise<void> {
  creating.value = true
  try {
    const deviceId = createForm.deviceId.trim()
    const created = await api.createTask({
      name: createForm.name.trim(),
      plotCode: createForm.plotCode.trim(),
      type: createForm.type,
      priority: createForm.priority,
      ...(createForm.scheduledAt ? { scheduledAt: new Date(createForm.scheduledAt).toISOString() } : {}),
      ...(createForm.scheduledEndAt ? { scheduledEndAt: new Date(createForm.scheduledEndAt).toISOString() } : {}),
      ...(createForm.assigneeName.trim() ? { assigneeName: createForm.assigneeName.trim() } : {}),
      ...(deviceId ? { deviceId } : {})
    })
    createVisible.value = false
    queuePending.value = []
    await load()
    const lines = [
      ...(created.conflicts ?? []).map((item) => `「${item.task.name}」（${item.task.plotCode}${item.task.assigneeName ? ` · ${item.task.assigneeName}` : ''}${item.task.deviceId ? ` · ${item.task.deviceId}` : ''}）：${item.reasons.join('；')}`),
      ...(created.weatherConflicts ?? []).map((item) => `${item.date} ${item.weather}：${item.reasons.join('；')}`)
    ]
    if (lines.length) {
      createdIssues.value = lines
      issueVisible.value = true
    } else {
      showToast('任务已创建', 'ok')
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : '创建失败', 'err')
  } finally {
    creating.value = false
  }
}

onMounted(() => {
  void loadReference()
  void load()
})
</script>