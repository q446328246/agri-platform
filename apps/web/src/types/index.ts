// 通用分页响应
export interface PageResult<T = unknown> {
  items: T[];
  total: number;
  page: number;
  size: number;
  /** 兼容旧版服务的字段，新增接口统一使用 items/size。 */
  list?: T[];
  pageSize?: number;
}

// 通用API响应
export interface ApiResponse<T = unknown> {
  code: number | string;
  message: string;
  data: T;
  success?: boolean;
  requestId?: string;
  timestamp: number;
}

// 地块状态枚举
export enum PlotStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  FALLOW = 'FALLOW',
  ARCHIVED = 'ARCHIVED'
}

// 地块类型枚举
export enum PlotType {
  FIELD = 'FIELD',
  GREENHOUSE = 'GREENHOUSE',
  ORCHARD = 'ORCHARD',
  AQUACULTURE = 'AQUACULTURE'
}

// 土壤类型
export enum SoilType {
  LOAM = 'LOAM',
  CLAY = 'CLAY',
  SAND = 'SAND',
  SILT = 'SILT',
  PEAT = 'PEAT'
}

// 设备状态
export enum DeviceStatus {
  OFFLINE = 'OFFLINE',
  ONLINE = 'ONLINE',
  FAULT = 'FAULT',
  MAINTENANCE = 'MAINTENANCE'
}

// 农事任务状态
export enum FarmTaskStatus {
  PENDING = 'PENDING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED'
}

// 事件主题
export enum EventTopic {
  PLOT_CREATED = 'plot.created',
  PLOT_UPDATED = 'plot.updated',
  DEVICE_DATA_REPORTED = 'device.data.reported',
  FARM_TASK_CREATED = 'farm.task.created'
}

// 地块信息
export interface Plot {
  id: string;
  parcelCode: string;
  name: string;
  regionCode: string;
  regionName: string;
  villageCode: string;
  villageName: string;
  type: PlotType;
  status: PlotStatus;
  areaMu: number;
  gridCode: string;
  soilType?: SoilType;
  ownerName?: string;
  ownerPhone?: string;
  coordinates?: [number, number][];
  boundary?: unknown;
  currentCrop?: string;
  currentSeasonId?: string;
  remark?: string;
  createdAt: string;
  updatedAt: string;
  /** 地块边界几何，CGCS2000 GeoJSON Polygon */
  geom?: unknown;
  /** 所属片区编码（plot_zones.zone_code），未划分时为空 */
  zoneCode?: string;
}

// 地块查询参数
export interface PlotQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  regionCode?: string;
  villageCode?: string;
  type?: PlotType | undefined;
  status?: PlotStatus | undefined;
  soilType?: SoilType | undefined;
  /** 当前作物模糊匹配 */
  currentCrop?: string;
  /** 按片区过滤 */
  zoneCode?: string;
}

// 创建/编辑地块参数
export interface PlotForm {
  name: string;
  regionCode: string;
  villageCode: string;
  type: PlotType;
  /** 地块状态，迁移 011 后可在编辑页维护 */
  status?: PlotStatus;
  areaMu: number;
  soilType?: SoilType | undefined;
  ownerName?: string;
  ownerPhone?: string;
  coordinates?: [number, number][];
  currentCrop?: string;
  remark?: string;
}

// 一张图形状编辑：管线、地块与片区都支持新建和改边界
export type MapShapeKind = 'line' | 'plot' | 'zone';
export type MapShapeMode = 'create' | 'edit';

/** 管线类型：灌水管、施肥管、电力线、机耕道、通信网线 */
export type InfraLineType = 'IRRIGATION_PIPE' | 'FERTILIZATION_PIPE' | 'ELECTRIC_LINE' | 'ROAD' | 'TELECOM';

/** 种植季状态：计划中 / 种植中 / 已采收 */
export type CropSeasonStatus = 'planned' | 'growing' | 'harvested';

/** 地块变更动作：建档 / 更新 / 删除 / 合并生成 / 拆分生成 */
export type PlotChangeAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'MERGE' | 'SPLIT' | 'TRANSFER';

/** 地块变更历史条目（追加式留痕） */
export interface PlotChangeLog {
  id: string;
  parcelCode: string;
  action: PlotChangeAction;
  summary: string;
  actor: string;
  createdAt: string;
}

/** 种植季/茬口档案：某地块某季种了什么，用于还原轮作序列 */
export interface CropSeason {
  seasonCode: string;
  plotCode: string;
  crop: string;
  variety: string;
  seasonYear: number;
  seasonIndex: number;
  /** YYYY-MM-DD，空串表示未定 */
  plantDate: string;
  harvestDate: string;
  status: CropSeasonStatus;
  yieldKg: number | null;
  note: string;
  createdAt: string;
}

export interface MapShapeActive {
  kind: MapShapeKind;
  mode: MapShapeMode;
  /** 管线所属图层分类，用于高亮对应菜单项；机耕道常显无分类开关，单独表示 */
  cat?: 'WATER' | 'ELECTRIC' | 'NET' | 'ROAD';
}

/** 线路适用机型白名单（与 @agri/contracts 的 MachineType 一致） */
export type MachineType = 'TRACTOR' | 'HARVESTER' | 'DRONE' | 'FERTILIZER_MACHINE' | 'TRANSPORT' | 'OTHER'

/** 进入编辑态的既有图形，points 为 [经度, 纬度] 开环 */
export interface MapShapeTarget {
  code: string;
  name: string;
  points: [number, number][];
  plotType?: PlotType | undefined;
  zoneCode?: string | null | undefined;
  color?: string | undefined;
  lineType?: InfraLineType | undefined;
  /** 管线归属地块编码（plots.parcelCode），空/缺省表示未绑定 */
  plotCode?: string | undefined;
  /** 线路宽度（米），未登记缺省 */
  widthM?: number | undefined;
  /** 限速（公里/小时），未登记缺省 */
  speedLimitKmh?: number | undefined;
  /** 适用机型白名单 */
  applicableMachines?: MachineType[] | undefined;
  /** 启用状态，缺省视为启用 */
  enabled?: boolean | undefined;
  /** 模板标记，编辑时回传避免误清模板身份 */
  isTemplate?: boolean | undefined;
}

export interface MapShapeSaved {
  kind: MapShapeKind;
  mode: MapShapeMode;
  code: string;
}

// 设备信息
export interface Device {
  id: string;
  deviceNo: string;
  name: string;
  type: string;
  model: string;
  manufacturer: string;
  status: DeviceStatus;
  parcelCode?: string;
  parcelName?: string;
  installLocation?: string;
  installCoords?: { lng: number; lat: number };
  lastOnlineTime?: string;
  firmwareVersion?: string;
  protocol?: string;
  driverId?: string;
  connection?: DeviceModbusBinding | DeviceMqttConfig | Record<string, never>;
  binding?: DeviceModbusBinding;
  mqtt?: DeviceMqttConfig;
  createdAt: string;
}

// 设备查询参数
export interface DeviceQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  status?: DeviceStatus | undefined;
  /** 设备类型，与 iot-service 台账 type 字段同源（WEATHER_STATION / SOIL_SENSOR 等） */
  type?: string | undefined;
  /** 所属地块编码，精确匹配 */
  plotCode?: string | undefined;
  /** 接入协议：HTTP 为设备回调，MODBUS_TCP 由平台侧现场网关主动轮询 */
  protocol?: string | undefined;
}

/**
 * 现场接入绑定（Modbus TCP）。
 *
 * 端口、单元标识、超时都可以省略，服务端按 `DeviceFieldAccess.defaults` 补齐——
 * 前端不写这些数，才不会和网关各按一份口径连设备。
 */
export interface DeviceModbusBinding {
  host: string;
  port?: number;
  unitId?: number;
  /** 寄存器剖面 key，取值见 DeviceFieldAccess.profiles */
  profile: string;
  timeoutMs?: number;
}

/** MQTT 设备自带连接配置；密码只在保存时提交，平台不返回明文或密文 */
export interface DeviceMqttConfig {
  username: string;
  brokerUrl: string;
  hasPassword: boolean;
  hasCaCertificate: boolean;
}

export interface DeviceMqttConfigInput {
  username: string;
  password?: string;
  brokerUrl: string;
  caCertificate?: string;
}

export interface DeviceConnectionParameter {
  key: string;
  label: string;
  input: 'text' | 'password' | 'number' | 'select' | 'certificate';
  required: boolean;
  requiredOnCreate?: boolean;
  requiredWhen?: { key: string; startsWith?: string };
  secret?: boolean;
  defaultValue?: number | string;
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  placeholder?: string;
  hint?: string;
  options?: Array<{ value: string; label: string; disabled?: boolean }>;
}

export interface DeviceProtocolOption {
  value: string;
  label: string;
  driverId: string;
  driverLabel: string;
  description: string;
  connectionKind: 'NONE' | 'MODBUS_TCP' | 'MODBUS_RTU' | 'MQTT' | 'PLC';
  runtime: 'DEVICE_CALLBACK' | 'FIELD_GATEWAY' | 'MQTT_BROKER' | 'PLC_DRIVER';
  requiresBinding: boolean;
  parameters: DeviceConnectionParameter[];
}

/** 现场接入目录：由 iot-service 的协议驱动模块直接给出，配置弹窗按参数 schema 渲染 */
export interface DeviceFieldAccess {
  protocols: DeviceProtocolOption[];
  defaultProtocol: string;
  profiles: Array<{
    key: string;
    label: string;
    protocol: string;
    /** 可配用的台账类型：只有执行类设备能被网关写线圈 */
    applicableTypes: string[];
    meter: { register: number; wordOrder: string; wordOrderLabel: string; scale: number; unit: string } | null;
  }>;
  plcProfiles: Array<{
    key: string;
    label: string;
    protocol: string;
    applicableTypes: string[];
    pointHint: string;
    meterPointHint: string;
    meter: { dataType: string; wordOrder: string; wordOrderLabel: string; scale: number; unit: string } | null;
  }>;
  defaults: { port: number; unitId: number; timeoutMs: number };
}
export interface DeviceRealtimeData {
  deviceId: string;
  deviceNo: string;
  deviceName: string;
  timestamp: string;
  metrics: {
    airTemperature?: number;
    airHumidity?: number;
    soilTemperature?: number;
    soilHumidity?: number;
    lightIntensity?: number;
    co2Concentration?: number;
    windSpeed?: number;
    windDirection?: number;
    rainfall?: number;
    soilPh?: number;
  };
  batteryLevel?: number;
  signalStrength?: number;
}

// 农事任务
export interface FarmTask {
  id: string;
  taskName: string;
  taskType: string;
  parcelCode: string;
  parcelName: string;
  status: FarmTaskStatus;
  /** 优先级：HIGH 高 / NORMAL 普通（缺省）/ LOW 低 */
  priority?: 'HIGH' | 'NORMAL' | 'LOW';
  assigneeId?: string;
  assigneeName?: string;
  planStartDate: string;
  planEndDate: string;
  actualStartDate?: string;
  actualEndDate?: string;
  description?: string;
  operatorName?: string;
  operatorPhone?: string;
  materials?: string;
  result?: string;
  createdAt: string;
  updatedAt: string;
  /** 归档时刻。在册任务没有这一列，与地块/片区软删同一口径 */
  deletedAt?: string;
  /** 地块边界几何，CGCS2000 GeoJSON Polygon */
  geom?: unknown;
}

// 农事任务查询参数
export interface FarmTaskQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  parcelCode?: string | undefined;
  status?: FarmTaskStatus | undefined;
  taskType?: string | undefined;
  priority?: 'HIGH' | 'NORMAL' | 'LOW' | undefined;
  startDate?: string;
  endDate?: string;
  /** 归档筛选：NONE 只看在册（缺省）、ONLY 只看已归档、ALL 两者都看 */
  archived?: 'NONE' | 'ONLY' | 'ALL';
}

// 农事任务变更历史（追加式留痕）：建档、状态跃迁、归档各一行
export interface FarmTaskChangeLog {
  id: string;
  taskId: string;
  tenantId: string;
  action: 'CREATE' | 'TRANSITION' | 'ARCHIVE';
  summary: string;
  /** 操作人：网关注入的 x-user-id，系统内部触发时为 system */
  actor: string;
  traceId?: string;
  createdAt: string;
}

// 看板统计数据
export interface DashboardStats {
  totalPlots: number;
  totalAreaMu: number;
  onlineDeviceRate: number;
  pendingAlerts: number;
  areaTrend: { date: string; plantingArea: number }[];
  plotTypeDistribution: { type: PlotType; count: number; area: number }[];
  cropDistribution: { crop: string; count: number; area: number }[];
  latestAlerts: {
    id: string;
    level: 'HIGH' | 'MEDIUM' | 'LOW';
    type: string;
    content: string;
    parcelName?: string;
    deviceName?: string;
    occurredAt: string;
    handled: boolean;
  }[];
}

// 用户信息
export interface UserInfo {
  id: string;
  username: string;
  name: string;
  avatar?: string;
  phone?: string;
  email?: string;
  roles: string[];
  permissions: string[];
}

// 登录参数
export interface LoginParams {
  username: string;
  password: string;
  captcha?: string;
}

// 登录响应
export interface LoginResult {
  token: string;
  expiresIn: number;
  user: UserInfo;
}

/** 看板地块统计 */
export interface PlotStats {
  totalPlots: number;
  totalAreaMu: number;
  soilTypes: Array<{ name: string; areaMu: number }>;
}

/** 遥测历史读数点（时间升序） */
export interface TelemetryHistoryPoint {
  recordedAt: string
  value: number
}

/** 遥测告警（与 telemetry-service 返回一致） */
export interface TelemetryAlert {
  id: string
  deviceId: string
  plotCode: string
  level: string
  metric: string
  message: string
  createdAt: string
  handled: boolean
  handledAt?: string
}
// 视频监控
export type CameraStatus = 'ONLINE' | 'OFFLINE'

export interface Camera {
  id: string
  name: string
  plotCode?: string
  status: CameraStatus
  streamUrl: string
}

export interface Recording {
  id: string
  cameraId: string
  startedAt: string
  endedAt: string
  playbackUrl: string
}

export type ArchiveSource = 'AI_EVENT' | 'ALERT' | 'MANUAL'
export type ArchiveStatus = 'PENDING' | 'ARCHIVED' | 'FAILED'

/** 录像留档档案（A13）：告警时刻前后窗口的片段登记；切片本体依赖流媒体服务，PENDING 为未接入时的诚实状态 */
export interface RecordingArchive {
  id: string
  cameraId: string
  plotCode: string
  source: ArchiveSource
  eventId: string
  eventType: string
  eventAt: string
  preSeconds: number
  postSeconds: number
  startedAt: string
  endedAt: string
  storageKey: string
  playbackUrl: string
  status: ArchiveStatus
  message: string
  note: string
  createdAt: string
  settledAt?: string
}

export type PtzAction = 'LEFT' | 'RIGHT' | 'UP' | 'DOWN' | 'ZOOM_IN' | 'ZOOM_OUT' | 'STOP'
export type PtzStatus = 'QUEUED' | 'SENT' | 'FAILED'

/** 云台指令台账：QUEUED 表示通道未接入或待下发，SENT/FAILED 为摄像机网关真实回执 */
export interface PtzCommand {
  id: string
  cameraId: string
  action: PtzAction
  speed?: number
  status: PtzStatus
  message: string
  createdAt: string
  deliveredAt?: string
}

/** AI 事件类型（与 @agri/contracts 的 AiEventType 一致）；存量记录缺省视为 PEST */
export type AiEventType = 'PEST' | 'PERSON_INTRUSION' | 'MACHINE_STATUS' | 'FLOOD' | 'LODGING' | 'FIRE' | 'SMOKE'

/** 视频 AI 识别事件：转发失败保留记录，可人工重试 */
export interface VideoAiEvent {
  id: string
  cameraId: string
  plotCode: string
  /** 事件类型；缺省视为 PEST，非虫情类型 pestType 为空串 */
  eventType?: AiEventType
  pestType: string
  level: 1 | 2 | 3
  confidence: number
  imageFileId?: string
  detectedAt: string
  receivedAt: string
  forwarded: boolean
  forwardStatus: number
  forwardMessage: string
  retryCount: number
  lastError?: string
  forwardedAt?: string
}

/** 消息级别（与 @agri/contracts 一致） */
export type MessageLevel = 'INFO' | 'WARNING' | 'CRITICAL'

/** 消息订阅偏好：按来源主题控制是否接收与最低级别 */
export interface MessagePreference {
  topic: string
  label: string
  type: 'ALERT' | 'NOTICE'
  enabled: boolean
  minLevel: MessageLevel
  updatedAt: string
}
// 系统用户（auth-service 返回，不含密码）
export interface SystemUser {
  id: string
  username: string
  name: string
  phone: string
  roles: string[]
  permissions: string[]
  tenantId: string
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
  updatedAt: string
}

// 平台角色（platform-service 返回）
export interface PlatformRole {
  id: string
  name: string
  code: string
  description: string
  permissions: string[]
  status: 'ACTIVE' | 'DISABLED'
  createdAt: string
  updatedAt: string
}

// 数据字典与资产目录（platform-service，方案 11.4）：五类数据分类与后端白名单同源
export type DataAssetCategory = 'SPATIAL' | 'DEVICE' | 'TELEMETRY' | 'BUSINESS' | 'STATS'

export interface DataAsset {
  id: string
  tenantId: string
  code: string
  name: string
  category: DataAssetCategory
  description: string
  sourceService: string
  storage: string
  updateFrequency: string
  plotLinked: boolean
  createdAt: string
  updatedAt: string
}

export interface DataDictionaryEntry {
  id: string
  tenantId: string
  assetCode: string
  metricKey: string
  label: string
  definition: string
  unit: string
  dataType: string
  source: string
  updateFrequency: string
  createdAt: string
  updatedAt: string
}

// 任务天气冲突提示（operation-service，方案 8.4/8.7）：计划窗内命中日的预报与不宜缘由
export interface TaskWeatherConflict {
  date: string
  weather: string
  level: 'WARNING' | 'CRITICAL'
  reasons: string[]
}

// 系统备份（platform-service 备份接口，与 scripts/backup-system.mjs 的 manifest 对应）
export interface BackupPart {
  name: string
  path: string
  bytes: number
  sha256: string
  secrets?: boolean
}

export interface BackupRecord {
  id: string
  createdAt: string
  root: string
  host: string
  tag: string
  commit: string | null
  branch: string | null
  dirty: boolean | null
  codeMode: string | null
  includeSecrets: boolean
  parts: BackupPart[]
  database: { name: string; mode: string } | null
}

/** 备份/恢复脚本执行结果 */
export interface BackupRunResult {
  exitCode: number
  stdout: string
  stderr: string
  command: string
}

// 运维监控（platform-service，F3）：巡检状态、告警规则与告警台账
export type MonitorAlertKind = 'SERVICE_DOWN' | 'SERVICE_SLOW' | 'INFRA_DOWN'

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
  kind: MonitorAlertKind
  thresholdMs: number
  consecutive: number
  enabled: boolean
  updatedAt: string
}

export interface MonitorAlert {
  id: string
  target: string
  kind: MonitorAlertKind
  level: 'WARNING' | 'CRITICAL'
  status: 'FIRING' | 'RESOLVED'
  message: string
  firedAt: string
  resolvedAt?: string
}

// 事件死信（@agri/mq）：重试耗尽后落库、等待人工重放
export type DeadLetterStatus = 'PENDING' | 'REPLAY_REQUESTED' | 'REPLAYED'

export interface DeadLetterEvent {
  eventId: string
  topic: string
  version: number
  occurredAt: string
  producer: string
  tenantId: string
  traceId?: string
  payload?: unknown
}

export interface DeadLetterRecord {
  id: string
  consumerGroup: string
  event: DeadLetterEvent
  errorMessage: string
  attempts: number
  status: DeadLetterStatus
  replayCount: number
  createdAt: string
  updatedAt: string
  replayOwner?: string
  replayUntil?: string
  replayRequestedAt?: string
  replayRequestedBy?: string
  replayedAt?: string
}

// 决策处方台账（decision-service）：处方留痕、执行回流与效果评估
export type PrescriptionStatus = 'RECOMMENDED' | 'NO_ACTION'

/** 处方明细，与契约 PrescriptionItem 同源；materialCode 取自农资字典 */
export interface PrescriptionItem {
  gridCode?: string
  areaMu?: number
  targetMm?: number
  materialCode: string
  dosage: number
  windowStart: string
  windowEnd: string
}

export interface PrescriptionMatchedRule {
  id: string
  name: string
  expression: string
  action: unknown
}

export interface PrescriptionRecord {
  id: string
  plotCode: string
  plotName: string
  status: PrescriptionStatus
  soilMoisture?: number
  rainProbability?: number
  growthStage: string
  inputs: Record<string, unknown>
  matchedRules: PrescriptionMatchedRule[]
  actions: PrescriptionItem[]
  generatedAt: string
  issuedAt?: string
}

/** 处方执行回流：结单指令实际用水/肥量与作业时长 */
export type PrescriptionPlanType = 'irrigation' | 'fertilization'

export interface PrescriptionExecution {
  id: string
  prescriptionId: string
  commandId: string
  plotCode: string
  planType: PrescriptionPlanType
  deviceId: string
  waterVolume?: number
  waterVolumeSource?: 'DEVICE' | 'PLAN'
  fertilizerKg?: number
  fertilizerSource?: 'DEVICE' | 'PLAN'
  durationMin: number
  durationSource: 'DEVICE' | 'RUNTIME'
  finishedAt: string
  eventId: string
  recordedAt: string
}

/** 处方效果评估：执行后实测含水率与是否达到目标，可按建议调优阈值 */
export interface ThresholdSuggestion {
  ruleId: string
  ruleName: string
  currentThreshold: number
  suggestedThreshold: number
  reason: string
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
  suggestion?: ThresholdSuggestion
  applied: boolean
  note: string
  evaluatedAt: string
}

// 预测指标（C3）：墒情趋势、虫害风险、产量估算
export type PredictionMetric = 'SOIL_MOISTURE' | 'PEST_RISK' | 'YIELD'

// 预测等级：正常、预警、严重、数据不足（无依据时不编预测值）
export type PredictionLevel = 'NORMAL' | 'WARNING' | 'CRITICAL' | 'INSUFFICIENT_DATA'

// 决策预测台账记录（迁移 063 decision_predictions）
export interface PredictionRecord {
  id: string
  tenantId: string
  plotCode: string
  seasonId: string
  metric: PredictionMetric
  /** 预测时点（ISO 8601 UTC） */
  predictedAt: string
  horizonHours: number
  predictedValue: number
  level: PredictionLevel
  unit: string
  basis: string
  inputs: Record<string, unknown>
  threshold?: number
  direction?: 'above' | 'below'
  createdAt: string
}

// 拖拉机作业（B2）：一次作业的编排留痕与分步指令
export type TractorOperationType = 'SEEDING' | 'TILLAGE' | 'WEEDING'

export type TractorJobStatus = 'PLANNED' | 'RUNNING' | 'PAUSED' | 'SAFETY_UNKNOWN' | 'COMPLETED' | 'FAILED' | 'ESTOPPED'

export type TractorStageKind = 'TOOL_SWITCH' | 'OPERATION' | 'RETURN_HOME'

export type TractorStageStatus = 'PENDING' | 'SENT' | 'DONE' | 'FAILED' | 'SKIPPED'

export interface TractorJob {
  id: string
  tenantId: string
  plotCode: string
  deviceId: string
  operationType: TractorOperationType
  parameters: Record<string, unknown>
  status: TractorJobStatus
  currentStage: number
  operator: string
  reason: string
  startedAt?: string
  finishedAt?: string
  createdAt: string
  updatedAt: string
}

export interface TractorJobStage {
  id: string
  jobId: string
  stage: TractorStageKind
  commandType: string
  commandId?: string
  status: TractorStageStatus
  detail: string
  createdAt: string
  updatedAt: string
}

export type TractorSafetyKind = 'PRECHECK_FAIL' | 'GEOFENCE_BREACH' | 'RTK_QUALITY' | 'COMM_LOSS' | 'ESTOP' | 'TRAJECTORY_DEVIATION'

export interface TractorSafetyEvent {
  id: string
  tenantId: string
  jobId?: string
  plotCode: string
  deviceId: string
  kind: TractorSafetyKind
  level: 'WARNING' | 'CRITICAL'
  message: string
  lng?: number
  lat?: number
  createdAt: string
}

// 拖拉机作业轨迹（A 类）：一次作业一条轨迹，随作业级联删除
export type TrajectorySource = 'AUTO' | 'MANUAL'

export interface TrajectoryLane {
  index: number
  pass: number
  coordinates: [number, number][]
  lengthM: number
}

export interface Trajectory {
  id: string
  jobId: string
  plotCode: string
  source: TrajectorySource
  path: [number, number][]
  lanes?: TrajectoryLane[]
  headingDeg?: number
  implementWidthM?: number
  totalDistanceM: number
  durationMin: number
  warnings: string[]
  createdAt: string
  updatedAt: string
}

export interface TractorJobDetail {
  job: TractorJob
  stages: TractorJobStage[]
  trajectory: Trajectory | null
}

// 权限目录分组
export interface PermissionGroup {
  group: string
  items: Array<{ code: string; name: string }>
}

// 菜单项
export interface MenuItem {
  path: string;
  name: string;
  title: string;
  icon?: string;
  children?: MenuItem[];
  meta?: {
    title?: string;
    icon?: string;
    hidden?: boolean;
    requiresAuth?: boolean;
    roles?: string[];
  };
}

