<template>
  <div class="page-container">
    <el-row :gutter="20">
      <el-col :span="6" v-for="item in monitorData" :key="item.metric">
        <div class="monitor-card">
          <div class="monitor-label">{{ item.name }}</div>
          <div class="monitor-value">{{ item.value }} <span class="unit">{{ item.unit }}</span></div>
          <div class="monitor-status" :class="item.status">
            {{ item.status === 'normal' ? '正常' : item.status === 'warning' ? '预警' : '异常' }}
          </div>
        </div>
      </el-col>
    </el-row>

    <div class="card-container mt-20">
      <div class="flex-between mb-16">
        <h4>历史趋势（最近 24 小时）</h4>
        <div class="history-controls">
          <el-select v-model="selectedMetric" style="width: 150px" @change="reloadHistory">
            <el-option v-for="metric in metricOptions" :key="metric.value" :label="metric.label" :value="metric.value" />
          </el-select>
          <el-select v-model="selectedDeviceId" placeholder="选择设备" style="width: 240px" @change="switchDevice">
            <el-option v-for="device in devices" :key="device.id" :label="device.name || device.id" :value="device.id" />
          </el-select>
        </div>
      </div>
      <el-empty v-if="!historyLoaded" description="暂无历史读数，等待设备上报" />
      <v-chart v-else class="chart" :option="chartOption" autoresize />
    </div>

    <div class="card-container mt-20">
      <div class="flex-between mb-16">
        <h4>质量异常日志</h4>
        <div class="history-controls">
          <el-select v-model="qualityFlag" placeholder="全部标记" clearable style="width: 160px" @change="loadQualityLogs">
            <el-option v-for="opt in qualityFlagOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
          </el-select>
          <el-button @click="loadQualityLogs">刷新</el-button>
        </div>
      </div>
      <p class="quality-hint">超量程/连续不变/时间戳异常的可疑读数在此留痕；曲线与最新值已自动剔除，不触发阈值告警。当前按所选设备过滤。</p>
      <el-table v-loading="qualityLoading" :data="qualityLogs" size="small" border max-height="320" empty-text="暂无质量异常记录">
        <el-table-column prop="deviceId" label="设备" min-width="140" show-overflow-tooltip />
        <el-table-column label="指标" width="140">
          <template #default="{ row }">{{ metricLabels.get(row.metric) ?? row.metric }}</template>
        </el-table-column>
        <el-table-column label="读数" width="120" align="right">
          <template #default="{ row }">{{ row.value }} {{ row.unit }}</template>
        </el-table-column>
        <el-table-column label="异常标记" min-width="200">
          <template #default="{ row }">
            <el-tag v-for="flag in row.flags" :key="flag" type="danger" size="small" effect="plain" style="margin-right: 4px">{{ qualityFlagLabel(flag) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="读数时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.recordedAt) }}</template>
        </el-table-column>
        <el-table-column label="留痕时间" width="170">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </el-table-column>
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { ElMessage } from 'element-plus'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { LineChart } from 'echarts/charts'
import { TooltipComponent, LegendComponent, GridComponent } from 'echarts/components'
import { iotApi, telemetryApi } from '@/api'
import { formatDateTime } from '@/utils'
import type { TelemetryHistoryPoint, TelemetryQualityFlag, TelemetryQualityLog } from '@/api'

use([CanvasRenderer, LineChart, TooltipComponent, LegendComponent, GridComponent])

const metricLabels = new Map([
  ['water_meter', '累计用水量'],
  ['flowRate', '瞬时流量'],
  ['outletPressure', '出口压力'],
  ['motorCurrent', '电机电流'],
  ['voltage', '电压'],
  ['motorTemperature', '电机温度'],
  ['vibration', '振动'],
  ['pumpSpeed', '泵速'],
  ['airTemperature', '空气温度'],
  ['airHumidity', '空气湿度'],
  ['soilMoisture', '土壤湿度'],
  ['soilPh', '土壤pH值'],
  ['soilEc', '土壤EC'],
  ['lightIntensity', '光照强度'],
  ['co2Concentration', 'CO₂浓度'],
  ['windSpeed', '风速'],
  ['rainfall', '降雨量'],
])

interface TelemetryReading {
  metric: string
  value: number
  unit: string
  recordedAt: string
  qualityFlags?: string[]
}

const monitorData = ref<Array<{ metric: string; name: string; value: string | number; unit: string; status: string }>>([])
const metricOptions = computed(() => monitorData.value.map((item) => ({
  value: item.metric,
  label: `${item.name}${item.unit ? ` (${item.unit})` : ''}`,
})))

const devices = ref<Array<{ id: string; name?: string }>>([])
const selectedDeviceId = ref('')
const selectedMetric = ref('soilMoisture')
const historyLoaded = ref(false)
const historyTimes = ref<string[]>([])
const historyValues = ref<number[]>([])
let timer: number | null = null

const chartOption = computed(() => ({
  tooltip: { trigger: 'axis' },
  legend: { data: [metricLabels.get(selectedMetric.value) ?? selectedMetric.value], bottom: 0 },
  grid: { left: '3%', right: '4%', bottom: '15%', containLabel: true },
  xAxis: { type: 'category', boundaryGap: false, data: historyTimes.value },
  yAxis: { type: 'value' },
  series: [{ name: metricLabels.get(selectedMetric.value) ?? selectedMetric.value, type: 'line', smooth: true, data: historyValues.value }]
}))

async function updateLatest() {
  try {
    const readings = await telemetryApi.getLatest(selectedDeviceId.value || undefined) as TelemetryReading[]
    const flagged = new Set(readings.filter((reading) => (reading.qualityFlags ?? []).length > 0).map((reading) => reading.metric))
    const latestByMetric = new Map<string, TelemetryReading>()
    for (const reading of readings) {
      const previous = latestByMetric.get(reading.metric)
      if (!previous || reading.recordedAt >= previous.recordedAt) latestByMetric.set(reading.metric, reading)
    }
    monitorData.value = [...latestByMetric.values()].map((reading) => ({
      metric: reading.metric,
      name: metricLabels.get(reading.metric) ?? reading.metric,
      value: reading.value,
      unit: reading.unit,
      status: flagged.has(reading.metric) ? 'abnormal' : 'normal',
    }))
  } catch {
    // 最新读数失败不影响历史曲线
  }
}

function ensureMetricSelected() {
  if (!metricOptions.value.some((option) => option.value === selectedMetric.value)) {
    selectedMetric.value = metricOptions.value[0]?.value ?? ''
  }
}

/** 按设备与指标加载历史读数序列（时间升序），供趋势图直接绑定 */
async function loadHistory() {
  if (!selectedMetric.value) {
    historyTimes.value = []
    historyValues.value = []
    historyLoaded.value = false
    return
  }
  try {
    const points = await telemetryApi.getHistorySeries(selectedDeviceId.value, selectedMetric.value, {
      from: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      size: 2000,
    })
    // 直接切 ISO 字符串会拿到 UTC 时分秒，与页面其它时间差 8 小时；跨天序列还必须带日期，否则轴标签看着像乱序
    const first = points[0]
    const last = points[points.length - 1]
    const crossDay = !!first && !!last && formatDateTime(first.recordedAt, 'YYYY-MM-DD') !== formatDateTime(last.recordedAt, 'YYYY-MM-DD')
    historyTimes.value = points.map((point: TelemetryHistoryPoint) => formatDateTime(point.recordedAt, crossDay ? 'MM-DD HH:mm' : 'HH:mm:ss'))
    historyValues.value = points.map((point: TelemetryHistoryPoint) => point.value)
    historyLoaded.value = points.length > 0
  } catch {
    historyTimes.value = []
    historyValues.value = []
    historyLoaded.value = false
  }
}

async function reloadHistory() {
  await loadHistory()
  if (!historyLoaded.value) ElMessage.info('所选设备暂无该指标历史读数')
  await loadQualityLogs()
}

async function switchDevice() {
  historyLoaded.value = false
  monitorData.value = []
  await updateLatest()
  ensureMetricSelected()
  await reloadHistory()
}

// —— 质量异常日志（迁移 049）：可疑读数留痕，随设备切换重查 ——
const qualityFlagOptions: Array<{ value: TelemetryQualityFlag; label: string }> = [
  { value: 'OUT_OF_RANGE', label: '超量程' },
  { value: 'STUCK_VALUE', label: '连续不变' },
  { value: 'TIMESTAMP_ANOMALY', label: '时间戳异常' },
]
function qualityFlagLabel(flag: TelemetryQualityFlag): string {
  return qualityFlagOptions.find((opt) => opt.value === flag)?.label ?? flag
}
const qualityLogs = ref<TelemetryQualityLog[]>([])
const qualityLoading = ref(false)
const qualityFlag = ref<TelemetryQualityFlag | ''>('')

async function loadQualityLogs() {
  qualityLoading.value = true
  try {
    qualityLogs.value = await telemetryApi.getQualityLogs({
      ...(selectedDeviceId.value ? { deviceId: selectedDeviceId.value } : {}),
      ...(qualityFlag.value ? { flag: qualityFlag.value } : {}),
      size: 100,
    })
  } catch {
    qualityLogs.value = []
  } finally {
    qualityLoading.value = false
  }
}

async function loadMonitor() {
  try {
    const list = await iotApi.getDevices()
    devices.value = list.items.map((device: { id: string; name?: string | undefined }) => ({ id: device.id, ...(device.name ? { name: device.name } : {}) }))
    if (!selectedDeviceId.value) {
      selectedDeviceId.value = devices.value.find((device) => device.id === 'device-soil-003')?.id ?? devices.value[0]?.id ?? ''
    }
    await updateLatest()
    ensureMetricSelected()
    await loadHistory()
    await loadQualityLogs()
    timer = window.setInterval(() => void updateLatest(), 3000)
  } catch {
    ElMessage.error('实时监控数据加载失败')
  }
}

onMounted(() => {
  void loadMonitor()
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<style scoped>
.monitor-card {
  margin-bottom: 20px;
  padding: 16px 18px;
  background: #fff;
  border-left: 3px solid var(--el-color-primary);
  border-radius: 8px;
  box-shadow: 0 1px 4px rgba(0, 21, 41, 0.06);
}
.monitor-label { font-size: 13px; color: var(--el-text-color-secondary); }
.monitor-value {
  margin: 6px 0 8px;
  font-size: 26px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.monitor-value .unit { margin-left: 4px; font-size: 13px; font-weight: 400; color: var(--el-text-color-secondary); }
.monitor-status { display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; }
.monitor-status.normal { color: var(--el-color-success); background: var(--el-color-success-light-9); }
.monitor-status.warning { color: var(--el-color-warning); background: var(--el-color-warning-light-9); }
.monitor-status.abnormal { color: var(--el-color-danger); background: var(--el-color-danger-light-9); }
.history-controls { display: flex; gap: 12px; }
.quality-hint { margin: 0 0 12px; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.6; }
/* vue-echarts 的根节点没有 intrinsic 高度，不给高度图表会塌成 0 像素 */
.chart { height: 320px; }
</style>