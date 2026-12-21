/** 业务文案映射：与桌面端/后端白名单同口径，新增枚举只改这里 */

export const TASK_TYPE_LABELS: Record<string, string> = {
  TILLAGE: '耕整地', SEEDING: '播种', IRRIGATION: '灌溉', WEEDING: '除草', SPRAYING: '喷防', FERTILIZATION: '施肥'
}

export const TASK_STATUS_LABELS: Record<string, string> = {
  PENDING: '待执行', RUNNING: '进行中', COMPLETED: '已完成', CANCELLED: '已取消'
}

/** 生产档案事件：与桌面端 TRACE_EVENT_LABELS 一致 */
export const TRACE_EVENT_LABELS: Record<string, string> = {
  PRESCRIPTION_ISSUED: '处方生成',
  IRRIGATION_FINISHED: '灌溉完成',
  FERTILIZATION_FINISHED: '施肥完成',
  FARM_OPERATION: '农事作业',
  OPERATION_COMPLETED: '作业完成',
  INPUT_MATERIAL: '投入品领用',
  SOWING: '播种',
  HARVEST: '采收'
}

/** 人工补录可选事件：灌溉/施肥完成只认设备结单，移动端同样不提供 */
export const MANUAL_TRACE_EVENTS = Object.keys(TRACE_EVENT_LABELS).filter((event) => event !== 'IRRIGATION_FINISHED' && event !== 'FERTILIZATION_FINISHED')

export const ALERT_LEVEL_LABELS: Record<string, string> = { CRITICAL: '严重', WARNING: '警告', INFO: '提示' }

export const DEVICE_TYPE_LABELS: Record<string, string> = {
  PLC: 'PLC 控制器',
  WEATHER_STATION: '气象站',
  SOIL_SENSOR: '土壤传感器',
  INTEGRATED_STATION: '综合监测站',
  REMOTE_SENSE: '遥感设备',
  INSECT_LAMP: '虫情测报灯',
  FERTILIZER_VALVE: '施肥阀',
  IRRIGATION_VALVE: '灌溉阀',
  IRRIGATION_PUMP: '灌溉泵',
  AGRICULTURAL_DRONE: '植保无人机',
  AUTO_TRACTOR: '无人拖拉机'
}

export const DEVICE_STATUS_LABELS: Record<string, string> = {
  ONLINE: '在线', OFFLINE: '离线', FAULT: '故障', MAINTENANCE: '维护中'
}

/** 移动端常用指标：后端指标全集见 apps/web/src/utils/metric.ts */
export const METRIC_LABELS: Record<string, string> = {
  airTemperature: '空气温度',
  airHumidity: '空气湿度',
  soilTemperature: '土壤温度',
  soilMoisture: '土壤湿度',
  windSpeed: '风速',
  windDirection: '风向',
  rainfall: '降雨量',
  lightIntensity: '光照强度',
  co2Concentration: 'CO₂ 浓度',
  soilPh: '土壤 pH 值',
  batteryLevel: '电池电量',
  signalStrength: '信号强度',
  rtkLongitude: 'RTK 经度',
  rtkLatitude: 'RTK 纬度'
}

export function deviceTypeLabel(type?: string): string {
  if (!type) return '设备'
  return DEVICE_TYPE_LABELS[type] ?? type
}

export function deviceStatusLabel(status?: string): string {
  if (!status) return '未知'
  return DEVICE_STATUS_LABELS[status] ?? status
}

export function metricLabel(metric: string): string {
  return METRIC_LABELS[metric] ?? metric
}

export const PLOT_TYPE_LABELS: Record<string, string> = {
  FIELD: '大田', GREENHOUSE: '大棚', ORCHARD: '果园', AQUACULTURE: '水产养殖'
}

export const PLOT_STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿', ACTIVE: '种植中', FALLOW: '休耕', ARCHIVED: '已归档'
}

export const CONTROL_TYPE_LABELS: Record<string, string> = {
  SEEDING: '播种', IRRIGATION: '灌溉', WEEDING: '除草', FERTILIZATION: '水肥', TILLAGE: '耕整地',
  ESTOP: '急停', PAUSE: '暂停', RESUME: '恢复', RETURN_HOME: '返航', POWER_OFF: '断电',
  TOOL_SWITCH: '切换机具', SYNC_TIME: '校时'
}

export const CONTROL_STATUS_LABELS: Record<string, string> = {
  QUEUED: '已入队', SENT: '已下发', ACKED: '设备已接收', PAUSED: '已暂停', DONE: '执行到位', FAILED: '失败', CANCELLED: '已取消'
}

export const CONTROL_ORIGIN_LABELS: Record<string, string> = { EVENT: '自动', MANUAL: '人工' }

export const FINANCE_KIND_LABELS: Record<string, string> = { INPUT: '投入', OUTPUT: '产出' }

export const TRACTOR_STATUS_LABELS: Record<string, string> = {
  PLANNED: '已排程', RUNNING: '作业中', PAUSED: '已暂停', SAFETY_UNKNOWN: '安全状态未知',
  COMPLETED: '已完成', FAILED: '失败', ESTOPPED: '已急停'
}

export const TRACTOR_OPERATION_LABELS: Record<string, string> = {
  SEEDING: '播种', TILLAGE: '整地', WEEDING: '除草', IRRIGATION: '灌溉', FERTILIZATION: '施肥', SPRAYING: '喷防'
}

export const TRACTOR_STAGE_LABELS: Record<string, string> = {
  TOOL_SWITCH: '换具', OPERATION: '作业', RETURN_HOME: '返航',
  PENDING: '待下发', SENT: '已下发', DONE: '已完成', FAILED: '失败', SKIPPED: '跳过'
}

export const TRACTOR_SAFETY_KIND_LABELS: Record<string, string> = {
  PRECHECK_FAIL: '预检失败', GEOFENCE_BREACH: '围栏越界', RTK_QUALITY: 'RTK 质量',
  COMM_LOSS: '通信失联', ESTOP: '急停', TRAJECTORY_DEVIATION: '轨迹偏离'
}

export const WEATHER_ALERT_TYPE_LABELS: Record<string, string> = {
  RAINSTORM: '暴雨', WIND: '大风', HIGH_TEMP: '高温', LOW_TEMP: '低温', DROUGHT: '干旱', THUNDER: '雷电', FOG: '大雾'
}

export function plotTypeLabel(type?: string): string {
  return (type && PLOT_TYPE_LABELS[type]) || type || '—'
}

export function plotStatusLabel(status?: string): string {
  return (status && PLOT_STATUS_LABELS[status]) || status || '—'
}

export function controlTypeLabel(type: string): string {
  return CONTROL_TYPE_LABELS[type] ?? type
}

export function controlStatusLabel(status: string): string {
  return CONTROL_STATUS_LABELS[status] ?? status
}

export function tractorStatusLabel(status: string): string {
  return TRACTOR_STATUS_LABELS[status] ?? status
}

export function tractorOperationLabel(operation: string): string {
  return TRACTOR_OPERATION_LABELS[operation] ?? operation
}

export function tractorStageLabel(stage: string): string {
  return TRACTOR_STAGE_LABELS[stage] ?? stage
}

export function tractorSafetyKindLabel(kind: string): string {
  return TRACTOR_SAFETY_KIND_LABELS[kind] ?? kind
}
export const KNOWLEDGE_CATEGORY_LABELS: Record<string, string> = {
  CROP: '作物', INDICATOR: '指标', DISPOSAL: '处置', CRITERIA: '判定准则'
}

export const PREDICTION_METRIC_LABELS: Record<string, string> = {
  SOIL_MOISTURE: '土壤墒情', PEST_RISK: '病虫害风险', YIELD: '产量'
}

export const PREDICTION_LEVEL_LABELS: Record<string, string> = {
  NORMAL: '正常', WARNING: '预警', CRITICAL: '严重', INSUFFICIENT_DATA: '数据不足'
}

export const PRESCRIPTION_STATUS_LABELS: Record<string, string> = {
  RECOMMENDED: '有建议', NO_ACTION: '无需处置'
}

export function knowledgeCategoryLabel(category: string): string {
  return KNOWLEDGE_CATEGORY_LABELS[category] ?? category
}

export function predictionMetricLabel(metric: string): string {
  return PREDICTION_METRIC_LABELS[metric] ?? metric
}

export function predictionLevelLabel(level: string): string {
  return PREDICTION_LEVEL_LABELS[level] ?? level
}

export function prescriptionStatusLabel(status: string): string {
  return PRESCRIPTION_STATUS_LABELS[status] ?? status
}

export const GROWTH_STAGE_LABELS: Record<string, string> = {
  seedling: '出苗期', tillering: '分蘖期', jointing: '拔节期',
  heading: '抽穗期', filling: '灌浆期', maturity: '成熟期'
}

export function growthStageLabel(stage: string): string {
  return GROWTH_STAGE_LABELS[stage] ?? stage
}

export const PEST_LEVEL_LABELS: Record<number, string> = { 1: '轻度', 2: '中度', 3: '重度' }

export const GOVERNANCE_STATUS_LABELS: Record<string, string> = {
  pending: '待处置', planned: '已列计划', dispatched: '已派工', archived: '已归档'
}

export const DISASTER_TYPE_LABELS: Record<string, string> = {
  drought: '干旱', flood: '洪涝', frost: '霜冻', wind: '风灾', hail: '冰雹', pest: '病虫害'
}

export const DISASTER_SEVERITY_LABELS: Record<number, string> = { 1: '轻微', 2: '一般', 3: '较重', 4: '严重' }

export const DISASTER_STATUS_LABELS: Record<string, string> = {
  REPORTED: '已上报', ASSESSED: '已评估', HANDLED: '已处置', ARCHIVED: '已归档'
}

export const QUALITY_FLAG_LABELS: Record<string, string> = {
  OUT_OF_RANGE: '超量程', STUCK_VALUE: '数值僵死', TIMESTAMP_ANOMALY: '时间异常'
}

export const CROP_SEASON_STATUS_LABELS: Record<string, string> = {
  planned: '计划中', growing: '生长中', harvested: '已收获'
}

export const PTZ_ACTION_LABELS: Record<string, string> = {
  LEFT: '左转', RIGHT: '右转', UP: '上抬', DOWN: '下压',
  ZOOM_IN: '拉近', ZOOM_OUT: '拉远', STOP: '停止'
}

export const PTZ_STATUS_LABELS: Record<string, string> = { QUEUED: '排队中', SENT: '已下发', FAILED: '下发失败' }

export const MONITOR_STATUS_LABELS: Record<string, string> = { UP: '正常', DOWN: '异常', UNKNOWN: '未知' }

export const DEAD_LETTER_STATUS_LABELS: Record<string, string> = {
  PENDING: '待处理', REPLAY_REQUESTED: '已请求重放', REPLAYED: '已重放'
}

export const DATA_ASSET_CATEGORY_LABELS: Record<string, string> = {
  SPATIAL: '空间数据', DEVICE: '设备数据', TELEMETRY: '遥测数据', BUSINESS: '业务数据', STATS: '统计数据'
}

export function pestLevelLabel(level: number): string {
  return PEST_LEVEL_LABELS[level] ?? String(level)
}

export function governanceStatusLabel(status: string): string {
  return GOVERNANCE_STATUS_LABELS[status] ?? status
}

export function disasterTypeLabel(type: string): string {
  return DISASTER_TYPE_LABELS[type] ?? type
}

export function disasterSeverityLabel(severity: number): string {
  return DISASTER_SEVERITY_LABELS[severity] ?? String(severity)
}

export function disasterStatusLabel(status: string): string {
  return DISASTER_STATUS_LABELS[status] ?? status
}

export function qualityFlagLabel(flag: string): string {
  return QUALITY_FLAG_LABELS[flag] ?? flag
}

export function cropSeasonStatusLabel(status: string): string {
  return CROP_SEASON_STATUS_LABELS[status] ?? status
}

export function ptzActionLabel(action: string): string {
  return PTZ_ACTION_LABELS[action] ?? action
}

export function ptzStatusLabel(status: string): string {
  return PTZ_STATUS_LABELS[status] ?? status
}

export function monitorStatusLabel(status: string): string {
  return MONITOR_STATUS_LABELS[status] ?? status
}

export function deadLetterStatusLabel(status: string): string {
  return DEAD_LETTER_STATUS_LABELS[status] ?? status
}

export function dataAssetCategoryLabel(category: string): string {
  return DATA_ASSET_CATEGORY_LABELS[category] ?? category
}
