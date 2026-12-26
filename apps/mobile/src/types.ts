/** 移动端只声明用到的字段子集，与后端返回同口径；完整契约见 apps/web/src/types */

export interface PageResult<T> {
  items: T[]
  total: number
  page: number
  size: number
  pages: number
}

export interface MobileUser {
  id: string
  username: string
  name: string
  roles: string[]
  permissions: string[]
}

export interface LoginResult {
  token: string
  expiresIn: number
  user: MobileUser
}

export interface PlotItem {
  parcelCode: string
  parcelName: string
  areaMu: number
  currentCrop?: string
  geom?: unknown
  boundary?: unknown
  coordinates?: unknown
}

export interface PlotStats {
  totalPlots: number
  totalAreaMu: number
  soilTypes: Array<{ name: string; areaMu: number }>
}

export interface DeviceItem {
  id: string
  name: string
  status: string
  deviceNo?: string
  type?: string
  plotCode?: string
  protocol?: string
  lastSeenAt?: string | null
  installCoords?: { lng: number; lat: number }
}

export interface TelemetryReading {
  deviceId: string
  plotCode?: string
  metric: string
  value: number
  unit?: string
  recordedAt: string
  depthCm?: number
}

export interface WeatherElement {
  key: string
  label: string
  unit: string
  value: number | null
  recordedAt?: string
  deviceId?: string
  plotCode?: string
}

export interface WeatherRealtime {
  location: string
  dataSource: string
  stationStatus: string
  refreshedAt: string
  elements: WeatherElement[]
}

export interface WeatherForecastDay {
  date: string
  weather: string
  tempMin: number
  tempMax: number
  windDirection?: string
  windLevel?: number
  rainProbability?: number
  rainAmount?: number
}

export interface WeatherForecast {
  location?: string
  dataSource?: string
  today?: WeatherForecastDay
  forecast: WeatherForecastDay[]
  headline?: string
}

export interface TelemetryAlert {
  id: string
  deviceId: string
  plotCode: string
  level: string
  metric: string
  message: string
  createdAt: string
  handled: boolean
}

export interface OverviewResult {
  latest: Array<{ deviceId: string; plotCode: string; metric: string; value: number; recordedAt: string }>
  alerts: TelemetryAlert[]
  pests: Array<{ id: string }>
  rules: Array<{ id: string }>
}

export type TaskStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'CANCELLED'
export type TaskType = 'TILLAGE' | 'SEEDING' | 'IRRIGATION' | 'WEEDING' | 'SPRAYING' | 'FERTILIZATION'

export interface TaskResult {
  outcome: 'success' | 'partial' | 'failed'
  finishedAreaMu: number
  notes: string
}

export interface FarmTask {
  id: string
  plotCode: string
  type: TaskType
  name: string
  status: TaskStatus
  priority?: 'HIGH' | 'NORMAL' | 'LOW'
  scheduledAt?: string
  scheduledEndAt?: string
  assigneeName?: string
  deviceId?: string
  createdAt: string
  startedAt?: string
  completedAt?: string
  cancelledAt?: string
  deletedAt?: string
  result?: TaskResult
  version: number
}

export interface TaskWeatherConflict {
  date: string
  weather: string
  level: 'WARNING' | 'CRITICAL'
  reasons: string[]
}

export interface TaskConflict {
  task: { id: string; name: string; plotCode: string; assigneeName?: string; deviceId?: string }
  reasons: string[]
}

export interface TaskCreateResult extends FarmTask {
  conflicts?: TaskConflict[]
  weatherConflicts?: TaskWeatherConflict[]
}

export interface TaskQueueItem extends FarmTask {
  position: number
}

export interface TaskQueueResult {
  deviceId: string
  items: TaskQueueItem[]
}

export interface TaskHistoryItem {
  id: string
  action: string
  summary: string
  actor: string
  createdAt: string
}

export interface TraceRecord {
  id: string
  traceCode: string
  batchCode: string
  plotCode: string
  event: string
  detail: string
  operator: string
  createdAt: string
}

/** 地块档案详情：后端同时保留 name/parcelName 与 type/plotType 两套字段 */
export interface PlotDetail {
  parcelCode: string
  name?: string
  parcelName?: string
  areaMu: number
  type?: string
  plotType?: string
  status?: string
  plotStatus?: string
  regionName?: string
  villageName?: string
  gridCode?: string
  soilType?: string
  currentCrop?: string
  ownerName?: string
  ownerPhone?: string
  remark?: string
  createdAt?: string
  updatedAt?: string
  geom?: unknown
  boundary?: unknown
  coordinates?: unknown
}

export interface PlotChangeLog {
  id: string
  action: string
  summary: string
  actor: string
  createdAt: string
}

export interface MessageItem {
  id: string
  type: 'ALERT' | 'NOTICE'
  title: string
  content?: string
  level: 'INFO' | 'WARNING' | 'CRITICAL'
  read: boolean
  ignored: boolean
  dispatched: boolean
  dispatchedBy?: string
  dispatchNote?: string
  dispatchedAt?: string
  plotCode?: string
  createdAt: string
}

export interface MessagePreference {
  topic: string
  label: string
  type: 'ALERT' | 'NOTICE'
  enabled: boolean
  minLevel: 'INFO' | 'WARNING' | 'CRITICAL'
}

export interface WeatherHourly {
  hourAt: string
  weather: string
  temperature: number
  humidity: number
  windSpeed: number
  rainProbability: number
}

export interface WeatherJudge {
  operation: string
  label: string
  suitable: boolean
}

export interface WeatherForecastDetail extends WeatherForecast {
  judges?: WeatherJudge[]
  hourly?: WeatherHourly[]
}

export interface WeatherAlertItem {
  id: string
  alertType: string
  title: string
  level: 'INFO' | 'WARNING' | 'CRITICAL'
  color?: string
  description?: string
  plotCode?: string
  issuedAt?: string
  expiresAt?: string
  active?: boolean
}

export interface ControlCommand {
  id: string
  deviceId: string
  plotCode?: string
  type: string
  origin: 'EVENT' | 'MANUAL'
  status: 'QUEUED' | 'SENT' | 'ACKED' | 'PAUSED' | 'DONE' | 'FAILED' | 'CANCELLED'
  reason?: string
  sourceEventId?: string
  scheduledAt?: string
  createdAt: string
  sentAt?: string
  ackedAt?: string
  finishedAt?: string
  receiptMessage?: string
  operatorId?: string
  overdue?: boolean
  pendingMin?: number
}

export interface AskResult {
  answer: string
  sources: string[]
  confidence: number
  mode?: 'ai' | 'rule'
}

export interface FinanceEntry {
  id: string
  plotCode: string
  kind: 'INPUT' | 'OUTPUT'
  category: string
  amount: number
  unit: string
  season: string
  note?: string
  createdAt: string
  createdBy?: string
}

export interface FinanceSummary {
  input: number
  output: number
  profit: number
  currency: string
}

export interface FinanceReport {
  months: Array<{ month: string; input: number; output: number; profit: number }>
  categories: Array<{ kind: 'INPUT' | 'OUTPUT'; category: string; amount: number }>
  plots: Array<{ plotCode: string; input: number; output: number; profit: number }>
}

export interface TractorJob {
  id: string
  plotCode: string
  deviceId: string
  operationType: string
  status: string
  /** 已完成分步数 */
  currentStage: number
  operator?: string
  reason?: string
  startedAt?: string
  finishedAt?: string
  createdAt: string
  updatedAt?: string
}

export interface TractorJobStage {
  id: string
  stage: string
  commandType: string
  commandId?: string | null
  status: string
  detail?: string
  createdAt?: string
  updatedAt?: string
}

export interface TractorJobDetail {
  job?: TractorJob
  stages: TractorJobStage[]
  trajectory?: { source: string; totalDistanceM: number; durationMin: number; warnings: string[]; path?: number[][] } | null
}

export interface TractorSafetyEvent {
  id: string
  kind: string
  level: string
  plotCode?: string
  deviceId?: string
  message: string
  lng?: number
  lat?: number
  createdAt: string
}
// 决策：农艺知识库
export type KnowledgeCategory = 'CROP' | 'INDICATOR' | 'DISPOSAL' | 'CRITERIA'

export interface KnowledgeEntry {
  id: string
  category: KnowledgeCategory
  title: string
  keywords: string
  content: string
  source?: string
  enabled: boolean
  sort: number
  createdAt: string
  updatedAt: string
}

// 决策：预测台账
export type PredictionMetric = 'SOIL_MOISTURE' | 'PEST_RISK' | 'YIELD'
export type PredictionLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'INSUFFICIENT_DATA'

export interface PredictionRecord {
  id: string
  plotCode: string
  metric: PredictionMetric
  predictedAt: string
  horizonHours: number
  predictedValue: number
  level: PredictionLevel
  unit: string
  basis?: string
  inputs?: Record<string, unknown>
  threshold?: number
  direction?: 'above' | 'below'
  createdAt: string
}

// 决策：处方台账
export type PrescriptionStatus = 'RECOMMENDED' | 'NO_ACTION'

export interface PrescriptionMatchedRule {
  id: string
  name: string
  expression: string
  action?: Record<string, unknown>
}

export interface PrescriptionAction {
  gridCode?: string
  areaMu?: number
  targetMm?: number
  materialCode: string
  dosage: number
  windowStart: string
  windowEnd: string
}

export interface PrescriptionRecord {
  id: string
  plotCode: string
  plotName?: string
  status: PrescriptionStatus
  soilMoisture?: number
  rainProbability?: number
  growthStage?: string
  inputs: Record<string, unknown>
  matchedRules: PrescriptionMatchedRule[]
  actions: PrescriptionAction[]
  generatedAt: string
  issuedAt?: string
}

export interface PrescriptionExecution {
  id: string
  prescriptionId: string
  commandId: string
  plotCode: string
  planType: 'irrigation' | 'fertilization'
  deviceId: string
  waterVolume?: number
  fertilizerKg?: number
  durationMin: number
  finishedAt: string
  recordedAt: string
}

export interface PrescriptionOutcome {
  id: string
  prescriptionId: string
  plotCode: string
  ruleId?: string
  soilMoistureBefore: number
  soilMoistureAfter: number
  target: number
  delta: number
  effective: boolean
  suggestion?: { ruleId: string; suggestedThreshold: number; reason?: string }
  applied: boolean
  note: string
  evaluatedAt: string
}

// 四情：虫情、灾情、生育期、阈值规则
export type GovernanceStatus = 'pending' | 'planned' | 'dispatched' | 'archived'

export interface PestEvent {
  id: string
  plotCode: string
  deviceId: string
  pestType: string
  level: 1 | 2 | 3
  confidence: number
  imageFileId?: string
  detectedAt: string
  handled: boolean
  governanceStatus: GovernanceStatus
  measure: string
  pesticide: string
  dosage: string
  dispatchNote: string
  governedBy: string
  governedAt?: string
  taskId?: string
}

export type DisasterType = 'drought' | 'flood' | 'frost' | 'wind' | 'hail' | 'pest'
export type DisasterSeverity = 1 | 2 | 3 | 4
export type DisasterStatus = 'REPORTED' | 'ASSESSED' | 'HANDLED' | 'ARCHIVED'

export interface DisasterRecord {
  id: string
  disasterType: DisasterType
  plotCode: string
  affectedAreaMu: number
  severity: DisasterSeverity
  occurredAt: string
  suggestion: string
  status: DisasterStatus
  lossAssessment: string
  imageFileIds: string[]
  reportedBy: string
  handledBy: string
  handledAt?: string
  createdAt: string
  updatedAt: string
}

export interface GrowthStage {
  id: string
  plotCode: string
  stage: string
  plannedStartAt?: string
  plannedEndAt?: string
  actualStartAt?: string
  actualEndAt?: string
  note: string
  updatedAt: string
}

export type RuleDirection = 'above' | 'below'
export type RuleLevel = 'INFO' | 'WARNING' | 'CRITICAL'

export interface TelemetryRule {
  id: string
  metric: string
  plotCode: string
  direction: RuleDirection
  threshold: number
  level: RuleLevel
  message: string
  enabled: boolean
  updatedAt: string
}

export type TelemetryQualityFlag = 'OUT_OF_RANGE' | 'STUCK_VALUE' | 'TIMESTAMP_ANOMALY'

export interface TelemetryQualityLog {
  id: string
  readingId: string
  deviceId: string
  plotCode: string
  metric: string
  value: number
  unit: string
  recordedAt: string
  flags: TelemetryQualityFlag[]
  createdAt: string
}

export interface TelemetryHistoryPoint {
  recordedAt: string
  value: number
}

export interface TelemetryOverview {
  latest: Array<{ deviceId: string; plotCode: string; metric: string; value: number; unit: string; recordedAt: string; depthCm?: number }>
  alerts: TelemetryAlert[]
  pests: PestEvent[]
  rules: TelemetryRule[]
}

// 水肥灌溉
export interface IrrigationPlanInput {
  plotCode?: string
  zones: Array<{ zoneCode?: string; areaMu: number; targetMm: number }>
  flowM3h?: number
  recipe?: { nitrogen: number; phosphorus: number; potassium: number }
  stir?: { durationMin: number; rpm: number }
}

export interface IrrigationPlanZone {
  zoneCode: string
  areaMu: number
  targetMm: number
  waterVolume: number
  startMin: number
  endMin: number
  durationMin: number
}

export interface IrrigationPlan {
  plotCode?: string
  flowM3h: number
  totalAreaMu: number
  totalWaterVolume: number
  totalDurationMin: number
  zones: IrrigationPlanZone[]
  curve: Array<{ minute: number; cumulativeM3: number; flowM3h: number }>
  recipe?: { nitrogen: number; phosphorus: number; potassium: number; totalKg: number }
  stir?: { durationMin: number; rpm: number }
  warnings: string[]
  plan?: Record<string, unknown>
}

// 视频监控
export interface VideoCamera {
  id: string
  name: string
  plotCode?: string
  status: 'ONLINE' | 'OFFLINE'
  streamUrl: string
}

export type PtzAction = 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'ZOOM_IN' | 'ZOOM_OUT' | 'STOP'

export interface PtzCommand {
  id: string
  cameraId: string
  action: PtzAction
  speed?: number
  status: 'QUEUED' | 'SENT' | 'FAILED'
  message: string
  createdAt: string
  deliveredAt?: string
}

export interface VideoAiEvent {
  id: string
  cameraId: string
  plotCode: string
  eventType?: string
  pestType: string
  level: 1 | 2 | 3
  confidence: number
  imageFileId?: string
  detectedAt: string
  receivedAt: string
  forwarded: boolean
  forwardStatus: string
  forwardMessage: string
  retryCount: number
}

export interface RecordingArchive {
  id: string
  cameraId: string
  plotCode: string
  source: string
  eventId?: string
  eventType?: string
  eventAt: string
  preSeconds: number
  postSeconds: number
  startedAt: string
  endedAt: string
  storageKey: string
  playbackUrl: string
  status: string
  message: string
  note: string
  createdAt: string
  settledAt?: string
}

// 片区与种植季
export interface PlotZone {
  id: string
  zoneCode: string
  zoneName: string
  color: string
  description?: string
  plotCount?: number
  areaMu?: number
  plots?: PlotItem[]
  createdAt?: string
  updatedAt?: string
}

export type CropSeasonStatus = 'planned' | 'growing' | 'harvested'

export interface CropSeason {
  id: string
  seasonCode: string
  plotCode: string
  crop: string
  variety: string
  seasonYear: number
  seasonIndex: number
  plantDate: string
  harvestDate: string
  status: CropSeasonStatus
  yieldKg: number | null
  note: string
  createdAt: string
}

// 田间导航
export interface NavStop {
  code: string
  name?: string
  lng: number
  lat: number
}

export interface NavPlan {
  planId: string
  order: string[]
  distanceM: number
  durationMin: number
  legs: Array<{ fromCode: string; toCode: string; distanceM: number; durationMin: number }>
  polyline: { type: 'LineString'; coordinates: number[][]; srid: number }
  warnings: string[]
}

export interface CoveragePlan {
  planId: string
  plotCode: string
  headingDeg: number
  headingAuto: boolean
  implementWidthM: number
  overlapM: number
  laneSpacingM: number
  laneCount: number
  turnCount: number
  lanes: Array<{ index: number; pass: number; coordinates: number[][]; lengthM: number }>
  workDistanceM: number
  transferDistanceM: number
  totalDistanceM: number
  durationMin: number
  areaMu: number
  coverageRatio: number
  path: { type: 'LineString'; coordinates: number[][]; srid: number }
  warnings: string[]
}

export interface GrowthGrid {
  plotCode: string
  metric: string
  cellSizeM: number
  rows: number
  cols: number
  cells: Array<{ center: number[]; corners?: number[][]; value: number }>
  minValue: number | null
  maxValue: number | null
  warnings: string[]
}

export interface VariableRateLane {
  index: number
  pass: number
  lengthM: number
  rateKgMu: number
  areaMu: number
  amountKg: number
  avgGridValue: number | null
}

export interface VariableRatePlan {
  planId: string
  plotCode: string
  operationType: 'SEEDING' | 'FERTILIZATION'
  metric: string
  invert: boolean
  baseRateKgMu: number
  minRateKgMu: number
  maxRateKgMu: number
  coverage: CoveragePlan
  lanes: VariableRateLane[]
  totalAmountKg: number
  avgRateKgMu: number
  workDistanceM: number
  transferDistanceM: number
  totalDistanceM: number
  durationMin: number
  warnings: string[]
}

export interface VariableRatePlanRecord {
  id: string
  tenantId: string
  plotCode: string
  operationType: 'SEEDING' | 'FERTILIZATION'
  metric: string
  plan: VariableRatePlan
  createdAt: string
}

export interface InfraLine {
  id: string
  lineCode: string
  lineName: string
  lineType: string
  geom: { type: 'LineString'; coordinates: number[][]; srid: number }
  lengthM: number
  plotCode: string
  enabled?: boolean
}

// 系统管理
export interface SystemUser {
  id: string
  username: string
  name: string
  phone?: string
  roles: string[]
  permissions: string[]
  tenantId: string
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
  updatedAt: string
}

export interface PlatformRole {
  id: string
  name: string
  code: string
  description?: string
  permissions: string[]
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
  updatedAt: string
}

export interface BackupRecord {
  id: string
  createdAt: string
  root: string
  host: string
  tag: string
  commit: string
  branch: string
  dirty: boolean
  codeMode: string
  includeSecrets: boolean
  parts: string[]
  database: { name: string; sizeBytes?: number; format?: string } | null
}

export interface BackupRunResult {
  exitCode: number
  stdout: string
  stderr: string
  command: string
}

export interface DataAsset {
  id: string
  code: string
  name: string
  category: 'SPATIAL' | 'DEVICE' | 'TELEMETRY' | 'BUSINESS' | 'STATS'
  description?: string
  sourceService?: string
  storage?: string
  updateFrequency?: string
  plotLinked?: boolean
}

export interface DataDictionaryEntry {
  id: string
  assetCode: string
  metricKey: string
  label: string
  definition?: string
  unit?: string
  dataType?: string
  source?: string
  updateFrequency?: string
}

export interface MonitorServiceStatus {
  target: string
  kind: 'SERVICE' | 'INFRA'
  label: string
  status: 'UP' | 'DOWN' | 'UNKNOWN'
  latencyMs?: number
  lastError?: string
  consecutiveFailures: number
  lastCheckedAt?: string
  lastUpAt?: string
  lastDownAt?: string
  updatedAt: string
}

export interface MonitorRule {
  id: string
  kind: string
  thresholdMs: number
  consecutive: number
  enabled: boolean
  updatedAt: string
}

export interface MonitorAlert {
  id: string
  target: string
  kind: string
  level: string
  status: 'FIRING' | 'RESOLVED'
  message: string
  firedAt: string
  resolvedAt?: string
}

export type DeadLetterStatus = 'PENDING' | 'REPLAY_REQUESTED' | 'REPLAYED'

export interface DeadLetterRecord {
  id: string
  consumerGroup: string
  event: { eventId: string; topic: string; version: number; occurredAt: string; producer: string; tenantId: string; traceId?: string; payload?: unknown }
  errorMessage: string
  attempts: number
  status: DeadLetterStatus
  replayCount: number
  createdAt: string
  updatedAt: string
}
