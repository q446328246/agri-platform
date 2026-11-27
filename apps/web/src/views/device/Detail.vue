<template>
  <div class="page-container">
    <div class="page-header">
      <div>
        <div class="title-row">
          <h3>{{ device?.name || '设备详情' }}</h3>
          <el-tag v-if="device" :type="getDeviceStatusType(device.status)" effect="dark">{{ getDeviceStatusText(device.status) }}</el-tag>
        </div>
        <p class="subtitle">{{ device?.deviceNo || deviceId }}</p>
      </div>
      <div class="header-actions">
        <el-button @click="goBack">返回</el-button>
        <el-button :loading="loading" @click="loadAll">刷新</el-button>
      </div>
    </div>

    <el-alert v-if="loadError" :title="loadError" type="error" show-icon class="mb-16" />

    <template v-if="device">
      <div class="card-container">
        <div class="flex-between mb-16">
          <h4>设备档案</h4>
          <el-button link type="primary" @click="goCommands">查看全部控制指令</el-button>
        </div>
        <el-descriptions :column="3" border>
          <el-descriptions-item label="设备编号">{{ device.deviceNo }}</el-descriptions-item>
          <el-descriptions-item label="设备名称">{{ device.name }}</el-descriptions-item>
          <el-descriptions-item label="设备类型">{{ deviceTypeLabel(device.type) }}</el-descriptions-item>
          <el-descriptions-item label="所属地块">{{ device.plotCode || '未绑定' }}</el-descriptions-item>
          <el-descriptions-item label="接入协议">{{ protocolLabel || device.protocol || '未知' }}</el-descriptions-item>
          <el-descriptions-item label="驱动">{{ protocol?.driverLabel || device.driverId || '未知' }}</el-descriptions-item>
          <el-descriptions-item label="运行方式">{{ runtimeLabel || '未知' }}</el-descriptions-item>
          <el-descriptions-item label="最后在线">{{ formatDateTime(device.lastSeenAt) }}</el-descriptions-item>
          <el-descriptions-item label="最后上报">{{ formatDateTime(device.lastReportAt) }}</el-descriptions-item>
        </el-descriptions>
      </div>

      <div class="card-container">
        <div class="section-heading">
          <div>
            <h4>协议与连接参数</h4>
            <p class="section-hint">{{ protocol?.description || '当前设备使用的协议连接配置；密码与证书只显示配置状态，不回显内容。' }}</p>
          </div>
          <el-tag v-if="protocol" effect="plain">{{ protocol.connectionKind }}</el-tag>
        </div>
        <el-alert v-if="catalogueError" :title="catalogueError" type="warning" show-icon class="mb-16" />
        <el-table :data="parameterRows" border stripe size="small" empty-text="该协议无需额外连接参数">
          <el-table-column prop="label" label="参数" width="180" />
          <el-table-column label="当前值" min-width="240">
            <template #default="{ row }">
              <span :class="{ 'secret-state': isSecretRow(row) }">{{ row.value }}</span>
            </template>
          </el-table-column>
          <el-table-column label="说明" min-width="240" show-overflow-tooltip>
            <template #default="{ row }">{{ row.hint || (row.required ? '必填参数' : '选填参数') }}</template>
          </el-table-column>
        </el-table>
      </div>

      <div class="card-container">
        <div class="section-heading">
          <div>
            <h4>最新上传遥测</h4>
            <p class="section-hint">展示该设备最近一次上报的全部有效指标，质量异常读数已由遥测服务剔除。</p>
          </div>
          <el-button link type="primary" :loading="telemetryLoading" @click="loadTelemetry">刷新遥测</el-button>
        </div>
        <el-alert v-if="telemetryError" :title="telemetryError" type="warning" show-icon class="mb-16" />
        <el-table v-loading="telemetryLoading" :data="latestReadings" border stripe size="small" empty-text="暂无设备上报数据">
          <el-table-column label="指标" min-width="180">
            <template #default="{ row }">{{ metricLabel(row.metric) }}</template>
          </el-table-column>
          <el-table-column label="最新读数" width="180" align="right">
            <template #default="{ row }"><strong class="reading-value">{{ row.value }}</strong> {{ row.unit }}</template>
          </el-table-column>
          <el-table-column label="埋深" width="110" align="right">
            <template #default="{ row }">{{ row.depthCm !== undefined ? `${row.depthCm} cm` : '—' }}</template>
          </el-table-column>
          <el-table-column label="上报时间" width="180">
            <template #default="{ row }">{{ formatDateTime(row.recordedAt) }}</template>
          </el-table-column>
          <el-table-column label="质量标记" min-width="140">
            <template #default="{ row }">
              <el-tag v-if="row.qualityFlags?.length" v-for="flag in row.qualityFlags" :key="flag" type="danger" size="small" effect="plain" class="mr-4">{{ flag }}</el-tag>
              <span v-else>正常</span>
            </template>
          </el-table-column>
        </el-table>
      </div>

      <div class="card-container">
        <div class="section-heading">
          <div>
            <h4>最近下发指令</h4>
            <p class="section-hint">按下达时间倒序展示最近 10 条指令及回执。</p>
          </div>
          <el-button link type="primary" @click="goCommands">查看全部指令</el-button>
        </div>
        <el-alert v-if="commandsError" :title="commandsError" type="warning" show-icon class="mb-16" />
        <el-table v-loading="commandsLoading" :data="recentCommands" border stripe size="small" empty-text="暂无控制指令">
          <el-table-column label="指令类型" width="110">
            <template #default="{ row }">{{ getControlTypeText(row.type) }}</template>
          </el-table-column>
          <el-table-column label="状态" width="110" align="center">
            <template #default="{ row }"><el-tag :type="getControlStatusType(row.status)" size="small">{{ getControlStatusText(row.status) }}</el-tag></template>
          </el-table-column>
          <el-table-column label="来源" width="90" align="center">
            <template #default="{ row }">{{ getControlOriginText(row.origin) }}</template>
          </el-table-column>
          <el-table-column prop="reason" label="指令缘由" min-width="200" show-overflow-tooltip />
          <el-table-column label="下达时间" width="170">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="下发 / 接收 / 完成" min-width="230">
            <template #default="{ row }">
              <div class="timeline-text">{{ lifecycleText(row) }}</div>
            </template>
          </el-table-column>
          <el-table-column prop="receiptMessage" label="回执说明" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">{{ row.receiptMessage || '—' }}</template>
          </el-table-column>
          <el-table-column prop="operatorId" label="操作人" width="130" show-overflow-tooltip />
        </el-table>
      </div>
    </template>

    <el-empty v-else-if="!loading && !loadError" description="未找到该设备" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { controlApi, iotApi, telemetryApi } from '@/api'
import { DeviceStatus, type DeviceConnectionParameter, type DeviceFieldAccess } from '@/types'
import {
  formatDateTime,
  getControlOriginText,
  getControlStatusText,
  getControlStatusType,
  getControlTypeText,
  getDeviceStatusText,
  getDeviceStatusType
} from '@/utils'
import { deviceTypeLabel } from '@/utils/device'

interface DeviceRecord {
  id: string
  deviceNo: string
  name: string
  type: string
  status: DeviceStatus
  plotCode?: string
  protocol?: string
  driverId?: string
  connection?: Record<string, unknown> | null
  lastSeenAt?: string
  lastReportAt?: string
}

interface LatestReading {
  metric: string
  value: number
  unit: string
  recordedAt: string
  depthCm?: number
  qualityFlags?: string[]
}

interface CommandRecord {
  id: string
  type: string
  status: string
  origin: string
  reason?: string
  receiptMessage?: string
  operatorId?: string
  createdAt: string
  sentAt?: string | null
  ackedAt?: string | null
  finishedAt?: string | null
}

const route = useRoute()
const router = useRouter()
const deviceId = computed(() => String(route.params.id ?? '').trim())
const loading = ref(false)
const loadError = ref('')
const device = ref<DeviceRecord | null>(null)
const fieldAccess = ref<DeviceFieldAccess | null>(null)
const catalogueError = ref('')
const latestReadings = ref<LatestReading[]>([])
const telemetryLoading = ref(false)
const telemetryError = ref('')
const recentCommands = ref<CommandRecord[]>([])
const commandsLoading = ref(false)
const commandsError = ref('')

const protocol = computed(() => fieldAccess.value?.protocols.find((item) => item.value === device.value?.protocol) ?? null)
const protocolLabel = computed(() => protocol.value?.label ?? '')
const runtimeLabel = computed(() => {
  const labels: Record<string, string> = {
    DEVICE_CALLBACK: '设备主动回调',
    FIELD_GATEWAY: '现场网关接入',
    MQTT_BROKER: 'MQTT Broker 接入',
    PLC_DRIVER: 'PLC 驱动接入'
  }
  return protocol.value ? labels[protocol.value.runtime] ?? protocol.value.runtime : ''
})

const parameterRows = computed(() => {
  if (!device.value) return []
  const parameters = protocol.value?.parameters ?? []
  const connection = device.value.connection ?? {}
  if (parameters.length === 0 && Object.keys(connection).length > 0) {
    return Object.entries(connection)
      .filter(([key]) => key !== 'hasPassword' && key !== 'hasCaCertificate')
      .map(([key, value]) => ({
      key,
      label: key,
      value: displayConnectionValue(key, value, connection),
      input: 'text' as const,
      required: false,
      secret: false,
      hint: '协议目录暂不可用，按台账字段展示'
    }))
  }
  return parameters.map((parameter) => ({
    ...parameter,
    value: parameterValue(parameter, connection)
  }))
})

const metricLabels: Record<string, string> = {
  airTemperature: '空气温度',
  airHumidity: '空气湿度',
  soilMoisture: '土壤含水率',
  soilTemperature: '土壤温度',
  soilPh: '土壤 pH 值',
  soilEc: '土壤 EC',
  lightIntensity: '光照强度',
  co2Concentration: 'CO₂ 浓度',
  windSpeed: '风速',
  windDirection: '风向',
  rainfall: '降雨量',
  batteryLevel: '电池电量',
  signalStrength: '信号强度',
  canopyCoverage: '苗情覆盖度',
  pestCount: '虫口密度',
  diseaseIndex: '病情指数'
}

function metricLabel(metric: string): string {
  return metricLabels[metric] ?? metric
}

function displayConnectionValue(key: string, raw: unknown, connection: Record<string, unknown>): string {
  const suffix = key.charAt(0).toUpperCase() + key.slice(1)
  if (/password|secret|certificate|privatekey|token|ciphertext/i.test(key) || connection[`has${suffix}`] === true) {
    return connection[`has${suffix}`] === true || (typeof raw === 'string' && raw.length > 0) ? '已配置（不回显）' : '未配置'
  }
  if (raw === undefined || raw === null || raw === '') return '未配置'
  if (typeof raw === 'boolean') return raw ? '是' : '否'
  return String(raw)
}

function parameterValue(parameter: DeviceConnectionParameter, connection: Record<string, unknown>): string {
  const raw = connection[parameter.key]
  if (parameter.secret || parameter.input === 'password' || parameter.input === 'certificate') {
    const suffix = parameter.key.charAt(0).toUpperCase() + parameter.key.slice(1)
    const configured = connection[`has${suffix}`] === true || (typeof raw === 'string' && raw.length > 0)
    return configured ? '已配置（不回显）' : '未配置'
  }
  if (raw === undefined || raw === null || raw === '') return '未配置'
  if (typeof raw === 'boolean') return raw ? '是' : '否'
  const option = parameter.options?.find((item) => item.value === String(raw))
  return option?.label ?? String(raw)
}

function isSecretRow(row: DeviceConnectionParameter & { value: string }): boolean {
  return row.value === '已配置（不回显）' || row.value === '未配置'
}

async function loadDevice() {
  loading.value = true
  loadError.value = ''
  catalogueError.value = ''
  fieldAccess.value = null
  try {
    if (!deviceId.value) throw new Error('缺少设备 ID')
    device.value = await iotApi.getDevice(deviceId.value) as DeviceRecord
  } catch (error) {
    device.value = null
    loadError.value = error instanceof Error ? error.message : '设备信息加载失败'
    loading.value = false
    return
  }
  try {
    fieldAccess.value = await iotApi.getFieldAccess()
  } catch (error) {
    catalogueError.value = error instanceof Error ? error.message : '协议目录加载失败，已按台账字段展示连接配置'
  } finally {
    loading.value = false
  }
}

async function loadTelemetry() {
  if (!deviceId.value) return
  telemetryLoading.value = true
  telemetryError.value = ''
  try {
    latestReadings.value = await telemetryApi.getLatest(deviceId.value)
  } catch (error) {
    latestReadings.value = []
    telemetryError.value = error instanceof Error ? error.message : '最新遥测加载失败'
  } finally {
    telemetryLoading.value = false
  }
}

async function loadCommands() {
  if (!deviceId.value) return
  commandsLoading.value = true
  commandsError.value = ''
  try {
    const result = await controlApi.getCommands({ deviceId: deviceId.value, page: 1, size: 10 })
    recentCommands.value = result.items
  } catch (error) {
    recentCommands.value = []
    commandsError.value = error instanceof Error ? error.message : '控制指令加载失败'
  } finally {
    commandsLoading.value = false
  }
}

async function loadAll() {
  await Promise.all([loadDevice(), loadTelemetry(), loadCommands()])
}

function goBack() {
  if (window.history.length > 1) router.back()
  else void router.push({ name: 'DeviceList' })
}

function goCommands() {
  void router.push({ name: 'DeviceCommands', query: { deviceId: deviceId.value } })
}

function lifecycleText(row: CommandRecord): string {
  return [
    row.sentAt ? `下发 ${formatDateTime(row.sentAt)}` : '',
    row.ackedAt ? `接收 ${formatDateTime(row.ackedAt)}` : '',
    row.finishedAt ? `完成 ${formatDateTime(row.finishedAt)}` : ''
  ].filter(Boolean).join('\n') || '—'
}

onMounted(() => {
  void loadAll()
})
</script>

<style scoped>
.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}
.title-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.title-row h3,
.section-heading h4 {
  margin: 0;
}
.subtitle,
.section-hint {
  margin: 6px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.header-actions {
  display: flex;
  gap: 8px;
}
.section-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 16px;
}
.reading-value {
  font-size: 16px;
  font-variant-numeric: tabular-nums;
}
.secret-state {
  color: var(--el-text-color-secondary);
}
.timeline-text {
  white-space: pre-line;
  line-height: 1.6;
}
.mr-4 {
  margin-right: 4px;
}
</style>
