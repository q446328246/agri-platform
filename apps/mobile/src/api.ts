import { reactive } from 'vue'
import type {
  AskResult,
  BackupRecord,
  BackupRunResult,
  ControlCommand,
  CoveragePlan,
  CropSeason,
  CropSeasonStatus,
  DataAsset,
  DataDictionaryEntry,
  DeadLetterRecord,
  DeadLetterStatus,
  DeviceItem,
  DisasterRecord,
  DisasterStatus,
  DisasterType,
  FarmTask,
  FinanceEntry,
  FinanceReport,
  FinanceSummary,
  GovernanceStatus,
  GrowthGrid,
  GrowthStage,
  InfraLine,
  IrrigationPlan,
  IrrigationPlanInput,
  KnowledgeEntry,
  LoginResult,
  MessageItem,
  MessagePreference,
  MonitorAlert,
  MonitorRule,
  MonitorServiceStatus,
  NavPlan,
  NavStop,
  PageResult,
  PestEvent,
  PlatformRole,
  PlotChangeLog,
  PlotDetail,
  PlotItem,
  PlotStats,
  PlotZone,
  PredictionLevel,
  PredictionMetric,
  PredictionRecord,
  PrescriptionExecution,
  PrescriptionOutcome,
  PrescriptionRecord,
  RecordingArchive,
  SystemUser,
  TaskConflict,
  TaskCreateResult,
  TaskHistoryItem,
  TaskQueueResult,
  TaskResult,
  TaskStatus,
  TaskWeatherConflict,
  TelemetryHistoryPoint,
  TelemetryOverview,
  TelemetryQualityFlag,
  TelemetryQualityLog,
  TelemetryReading,
  TelemetryRule,
  TraceRecord,
  TractorJob,
  VariableRatePlan,
  VariableRatePlanRecord,
  TractorJobDetail,
  TractorSafetyEvent,
  VideoAiEvent,
  VideoCamera,
  WeatherAlertItem,
  WeatherForecastDetail,
  WeatherRealtime
} from './types'

const BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api/v1'
export const TOKEN_KEY = 'agri_mobile_token'
export const USER_KEY = 'agri_mobile_user'

/** 轻量提示条：移动端不引 UI 库，全局一条足以覆盖成功/失败反馈 */
export const toast = reactive<{ text: string; kind: 'ok' | 'err' | 'info'; visible: boolean }>({ text: '', kind: 'info', visible: false })
let toastTimer: ReturnType<typeof setTimeout> | undefined
export function showToast(text: string, kind: 'ok' | 'err' | 'info' = 'info'): void {
  toast.text = text
  toast.kind = kind
  toast.visible = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.visible = false }, 2600)
}

/** 会话失效：清本地身份回登录页；登录请求本身的 401 不跳转，保留服务端提示 */
function onUnauthorized(): void {
  const hadToken = Boolean(localStorage.getItem(TOKEN_KEY))
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  if (hadToken && !window.location.hash.startsWith('#/login')) window.location.hash = '#/login'
}

/** 剥掉 undefined/null/空串，与桌面端 cleanParams 同口径，避免发空条件 */
function queryString(params?: Record<string, unknown>): string {
  if (!params) return ''
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

async function request<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY)
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'x-request-id': `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      ...headers
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  })
  if (response.status === 401) {
    onUnauthorized()
    throw new Error('登录已失效，请重新登录')
  }
  const payload = (await response.json().catch(() => null)) as { code?: string; message?: string; data?: T } | null
  if (!response.ok || !payload || payload.code !== 'OK') {
    throw new Error(payload?.message || `请求失败（${response.status}）`)
  }
  return payload.data as T
}

const get = <T>(path: string, params?: Record<string, unknown>): Promise<T> => request<T>('GET', `${path}${queryString(params)}`)
const post = <T>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body ?? {})
/** 控制类写操作须带二次确认头，服务端据此拒绝误触 */
const postConfirm = <T>(path: string, body?: unknown): Promise<T> => request<T>('POST', path, body ?? {}, { 'X-Confirm-Action': 'CONFIRM' })
const put = <T>(path: string, body?: unknown): Promise<T> => request<T>('PUT', path, body ?? {})
const del = <T>(path: string): Promise<T> => request<T>('DELETE', path, {})

export const api = {
  login: (username: string, password: string): Promise<LoginResult> => post<LoginResult>('/auth/login', { username, password }),
  logout: (): Promise<void> => post<void>('/auth/logout'),

  // 地块
  plotStats: (): Promise<PlotStats> => get<PlotStats>('/plots/stats'),
  plots: (params?: { keyword?: string; page?: number; size?: number }): Promise<PageResult<PlotItem>> =>
    get<PageResult<PlotItem>>('/plots', { page: 1, size: 100, ...params }),
  plotById: (code: string): Promise<PlotDetail> => get<PlotDetail>(`/plots/${encodeURIComponent(code)}`),
  plotHistory: (code: string): Promise<PlotChangeLog[]> => get<PlotChangeLog[]>(`/plots/${encodeURIComponent(code)}/history`),
  plotCreate: (data: { parcelName: string; areaMu: number; plotType?: string; plotStatus?: string; soilType?: string; currentCrop?: string; ownerName?: string; ownerPhone?: string; remark?: string }): Promise<PlotDetail> =>
    post<PlotDetail>('/plots', {
      ...data,
      region: '511723',
      farm: '000001',
      area: '01',
      parcel: String(Date.now() % 100000).padStart(5, '0'),
      farmId: 'farm-kaijiang-01'
    }),
  plotUpdate: (code: string, data: { parcelName?: string; areaMu?: number; plotType?: string; plotStatus?: string; soilType?: string; currentCrop?: string; ownerName?: string; ownerPhone?: string; remark?: string }): Promise<PlotDetail> =>
    put<PlotDetail>(`/plots/${encodeURIComponent(code)}`, data),
  plotTransfer: (code: string, data: { ownerName: string; ownerPhone?: string; reason?: string }): Promise<PlotDetail> =>
    post<PlotDetail>(`/plots/${encodeURIComponent(code)}/transfer`, data),

  // 设备与遥测
  devices: (params?: { keyword?: string; type?: string; status?: string; plotCode?: string }): Promise<PageResult<DeviceItem>> =>
    get<PageResult<DeviceItem>>('/devices', { page: 1, size: 200, ...params }),
  overview: (params?: { plotCode?: string; metric?: string; level?: string; pestType?: string }): Promise<TelemetryOverview> =>
    get<TelemetryOverview>('/telemetry/overview', params),
  latestTelemetry: (deviceId: string, metric: string): Promise<Array<{ value: number }>> => get<Array<{ value: number }>>('/telemetry/latest', { deviceId, metric }),
  handleAlert: (id: string): Promise<void> => post<void>(`/telemetry/alerts/${encodeURIComponent(id)}/handle`),
  deviceLatest: (deviceId: string): Promise<TelemetryReading[]> => get<TelemetryReading[]>('/telemetry/latest', { deviceId }),

  // 四情：虫情
  pests: (params?: { plotCode?: string; pendingOnly?: boolean; size?: number; pestType?: string; level?: 1 | 2 | 3 }): Promise<PestEvent[]> =>
    get<PestEvent[]>('/telemetry/pests', params),
  reportPest: (data: { plotCode: string; deviceId: string; pestType: string; level: 1 | 2 | 3; confidence: number; imageFileId?: string }): Promise<{ event: PestEvent; alert: unknown }> =>
    post<{ event: PestEvent; alert: unknown }>('/telemetry/pest-events', data),
  handlePest: (id: string): Promise<void> => post<void>(`/telemetry/pests/${encodeURIComponent(id)}/handle`),
  governPest: (id: string, data: { status: Exclude<GovernanceStatus, 'pending'>; measure?: string; pesticide?: string; dosage?: string; dispatchNote?: string; governedBy?: string; taskId?: string }): Promise<PestEvent> =>
    post<PestEvent>(`/telemetry/pests/${encodeURIComponent(id)}/govern`, data),

  // 四情：灾情
  disasters: (params?: { plotCode?: string; disasterType?: DisasterType; status?: DisasterStatus; size?: number }): Promise<DisasterRecord[]> =>
    get<DisasterRecord[]>('/telemetry/disasters', params),
  reportDisaster: (data: { disasterType: DisasterType; plotCode?: string; severity: number; affectedAreaMu: number; occurredAt: string; suggestion?: string; reportedBy?: string; imageFileIds?: string[] }): Promise<DisasterRecord> =>
    post<DisasterRecord>('/telemetry/disasters', data),
  supplementDisaster: (id: string, data: { status?: DisasterStatus; handledBy?: string; suggestion?: string; lossAssessment?: string; affectedAreaMu?: number }): Promise<DisasterRecord> =>
    post<DisasterRecord>(`/telemetry/disasters/${encodeURIComponent(id)}/supplement`, data),

  // 四情：生育期
  growthStages: (plotCode?: string): Promise<GrowthStage[]> => get<GrowthStage[]>('/telemetry/growth-stages', plotCode ? { plotCode } : undefined),
  saveGrowthStage: (data: { plotCode: string; stage: string; plannedStartAt?: string; plannedEndAt?: string; actualStartAt?: string; actualEndAt?: string; note?: string }): Promise<GrowthStage> =>
    post<GrowthStage>('/telemetry/growth-stages', data),
  deleteGrowthStage: (id: string): Promise<void> => del<void>(`/telemetry/growth-stages/${encodeURIComponent(id)}`),

  // 遥测曲线与质量日志
  telemetrySeries: (params: { deviceId: string; metric: string; plotCode?: string; from?: string; to?: string; size?: number; includeSuspicious?: boolean }): Promise<TelemetryHistoryPoint[]> =>
    get<TelemetryHistoryPoint[]>('/telemetry/history/series', params),
  qualityLogs: (params?: { deviceId?: string; metric?: string; flag?: TelemetryQualityFlag; size?: number }): Promise<TelemetryQualityLog[]> =>
    get<TelemetryQualityLog[]>('/telemetry/quality-logs', params),
  telemetryRules: (plotCode?: string): Promise<TelemetryRule[]> => get<TelemetryRule[]>('/telemetry/rules', plotCode ? { plotCode } : undefined),

  // 控制指令
  commands: (params?: { status?: ControlCommand['status']; deviceId?: string; page?: number; size?: number }): Promise<PageResult<ControlCommand>> =>
    get<PageResult<ControlCommand>>('/control/commands', { page: 1, size: 30, ...params }),
  cancelCommand: (id: string, reason?: string): Promise<ControlCommand> =>
    post<ControlCommand>(`/control/commands/${encodeURIComponent(id)}/cancel`, reason ? { reason } : {}),
  buildIrrigationPlan: (data: IrrigationPlanInput): Promise<IrrigationPlan> => postConfirm<IrrigationPlan>('/control/irrigation-plans', data),
  sendCommand: (data: { deviceId: string; plotCode?: string; type: string; parameters?: Record<string, unknown>; reason?: string; idempotencyKey: string }): Promise<ControlCommand> =>
    postConfirm<ControlCommand>('/control/commands', data),

  // 气象
  weatherRealtime: (): Promise<WeatherRealtime> => get<WeatherRealtime>('/weather/realtime'),
  weatherForecast: (days = 1, hours?: number): Promise<WeatherForecastDetail> =>
    get<WeatherForecastDetail>('/weather/forecast', { days, hours }),
  weatherAlerts: (params?: { level?: string; alertType?: string; plotCode?: string; active?: boolean; page?: number; size?: number }): Promise<PageResult<WeatherAlertItem>> =>
    get<PageResult<WeatherAlertItem>>('/weather/alerts', { page: 1, size: 20, ...params }),

  // 智能问答
  ask: (question: string): Promise<AskResult> => post<AskResult>('/decision/ask', { question }),

  // 决策：农艺知识库
  knowledge: (params?: { page?: number; size?: number }): Promise<PageResult<KnowledgeEntry>> =>
    get<PageResult<KnowledgeEntry>>('/decision/knowledge', { page: 1, size: 50, ...params }),
  saveKnowledge: (data: { category: KnowledgeEntry['category']; title: string; keywords: string; content: string; source?: string; enabled?: boolean; sort?: number }, id?: string): Promise<KnowledgeEntry> =>
    id ? put<KnowledgeEntry>(`/decision/knowledge/${encodeURIComponent(id)}`, data) : post<KnowledgeEntry>('/decision/knowledge', data),
  deleteKnowledge: (id: string): Promise<{ removed: string }> => del<{ removed: string }>(`/decision/knowledge/${encodeURIComponent(id)}`),

  // 决策：预测台账
  predictions: (params?: { plotCode?: string; metric?: PredictionMetric; level?: PredictionLevel; page?: number; size?: number }): Promise<PageResult<PredictionRecord>> =>
    get<PageResult<PredictionRecord>>('/decision/predictions', { page: 1, size: 20, ...params }),
  runPredictions: (): Promise<{ status: string }> => post<{ status: string }>('/decision/predictions/run'),

  // 决策：处方台账
  prescriptions: (params?: { plotCode?: string; status?: PrescriptionRecord['status']; page?: number; size?: number }): Promise<PageResult<PrescriptionRecord>> =>
    get<PageResult<PrescriptionRecord>>('/decision/prescriptions', { page: 1, size: 20, ...params }),
  prescriptionExecutions: (params: { prescriptionId?: string; plotCode?: string; page?: number; size?: number }): Promise<PageResult<PrescriptionExecution>> =>
    get<PageResult<PrescriptionExecution>>('/decision/executions', { page: 1, size: 20, ...params }),
  prescriptionOutcome: (id: string): Promise<PrescriptionOutcome> => get<PrescriptionOutcome>(`/decision/prescriptions/${encodeURIComponent(id)}/outcome`),

  // 任务
  tasks: (params?: { status?: TaskStatus; keyword?: string; page?: number; size?: number }): Promise<PageResult<FarmTask>> =>
    get<PageResult<FarmTask>>('/farm-tasks', { page: 1, size: 50, ...params }),
  taskConflicts: (id: string): Promise<TaskConflict[]> => get<TaskConflict[]>(`/farm-tasks/${encodeURIComponent(id)}/conflicts`),
  taskWeatherConflicts: (id: string): Promise<TaskWeatherConflict[]> => get<TaskWeatherConflict[]>(`/farm-tasks/${encodeURIComponent(id)}/weather-conflicts`),
  taskStatus: (id: string, status: TaskStatus, version: number, result?: TaskResult): Promise<FarmTask> =>
    post<FarmTask>(`/farm-tasks/${encodeURIComponent(id)}/status`, { status, version, ...(result ? { result } : {}) }),
  createTask: (data: { plotCode: string; type: string; name: string; scheduledAt?: string; scheduledEndAt?: string; assigneeName?: string; deviceId?: string; priority?: string }): Promise<TaskCreateResult> =>
    post<TaskCreateResult>('/farm-tasks', data),
  taskQueue: (deviceId: string): Promise<TaskQueueResult> => get<TaskQueueResult>('/farm-tasks/queue', { deviceId }),
  taskHistory: (id: string): Promise<TaskHistoryItem[]> => get<TaskHistoryItem[]>(`/farm-tasks/${encodeURIComponent(id)}/history`),
  deleteTask: (id: string): Promise<unknown> => del<unknown>(`/farm-tasks/${encodeURIComponent(id)}`),

  // 拖拉机作业
  tractorJobs: (params?: { plotCode?: string; deviceId?: string; status?: string; page?: number; size?: number }): Promise<PageResult<TractorJob>> =>
    get<PageResult<TractorJob>>('/tractor/jobs', { page: 1, size: 30, ...params }),
  tractorJobDetail: (id: string): Promise<TractorJobDetail> => get<TractorJobDetail>(`/tractor/jobs/${encodeURIComponent(id)}`),
  tractorStop: (id: string, emergency = false): Promise<TractorJob> => post<TractorJob>(`/tractor/jobs/${encodeURIComponent(id)}/stop`, { emergency }),
  tractorResume: (id: string): Promise<TractorJob> => post<TractorJob>(`/tractor/jobs/${encodeURIComponent(id)}/resume`, {}),
  tractorSafetyEvents: (params?: { jobId?: string; plotCode?: string; kind?: string; page?: number; size?: number }): Promise<PageResult<TractorSafetyEvent>> =>
    get<PageResult<TractorSafetyEvent>>('/tractor/safety-events', { page: 1, size: 20, ...params }),

  // 投入产出
  financeEntries: (params?: { plotCode?: string; kind?: 'INPUT' | 'OUTPUT'; category?: string; season?: string; keyword?: string; from?: string; to?: string }): Promise<FinanceEntry[]> =>
    get<FinanceEntry[]>('/finance/entries', params),
  financeSummary: (params?: { plotCode?: string }): Promise<FinanceSummary> => get<FinanceSummary>('/finance/summary', params),
  financeReport: (params?: { plotCode?: string }): Promise<FinanceReport> => get<FinanceReport>('/finance/report', params),
  createFinanceEntry: (data: { plotCode?: string; kind: 'INPUT' | 'OUTPUT'; category: string; amount: number; unit: string; season: string; note?: string }): Promise<FinanceEntry> =>
    post<FinanceEntry>('/finance/entries', data),

  // 消息
  messages: (params?: { type?: 'ALERT' | 'NOTICE'; read?: boolean; ignored?: boolean; level?: string; keyword?: string; plotCode?: string; from?: string; to?: string; page?: number; size?: number }): Promise<PageResult<MessageItem>> =>
    get<PageResult<MessageItem>>('/messages', { page: 1, size: 30, ...params }),
  messageUnread: (): Promise<{ unread: number }> => get<{ unread: number }>('/messages/unread-count'),
  markMessageRead: (id: string): Promise<MessageItem> => post<MessageItem>(`/messages/${encodeURIComponent(id)}/read`),
  ignoreMessage: (id: string): Promise<MessageItem> => post<MessageItem>(`/messages/${encodeURIComponent(id)}/ignore`),
  dispatchMessage: (id: string, note: string): Promise<MessageItem> => post<MessageItem>(`/messages/${encodeURIComponent(id)}/dispatch`, { note }),
  messagePreferences: (): Promise<MessagePreference[]> => get<{ items: MessagePreference[] }>('/messages/preferences').then((result) => result.items),
  updateMessagePreference: (topic: string, data: { enabled?: boolean; minLevel?: MessagePreference['minLevel'] }): Promise<MessagePreference> =>
    put<MessagePreference>(`/messages/preferences/${encodeURIComponent(topic)}`, data),
  createMessage: (data: { type: 'ALERT' | 'NOTICE'; title: string; content?: string; level?: 'INFO' | 'WARNING' | 'CRITICAL'; plotCode?: string }): Promise<MessageItem> =>
    post<MessageItem>('/messages', data),

  // 生产溯源（农事记录与溯源共用同一档案端点）
  traceRecords: (params?: { plotCode?: string; event?: string; batchCode?: string; keyword?: string; from?: string; to?: string; page?: number; size?: number }): Promise<PageResult<TraceRecord>> =>
    get<PageResult<TraceRecord>>('/trace/records', { page: 1, size: 20, ...params }),
  traceChain: (batchCode: string): Promise<TraceRecord[]> => get<TraceRecord[]>(`/trace/chain/${encodeURIComponent(batchCode)}`),
  createTrace: (data: { plotCode: string; event: string; detail: string; operator: string; batchCode?: string }): Promise<TraceRecord> => post<TraceRecord>('/trace/records', data),

  // 田间导航
  pathPlan: (data: { start: NavStop; stops: NavStop[]; speedKmh?: number; returnToStart?: boolean }): Promise<NavPlan> =>
    post<NavPlan>('/operations/path-plan', data),
  coveragePlan: (data: { plotCode: string; boundary: { type: 'Polygon'; coordinates: number[][][]; srid: number }; implementWidthM: number; overlapM?: number; headingDeg?: number; speedKmh?: number; areaMu?: number }): Promise<CoveragePlan> =>
    post<CoveragePlan>('/operations/coverage-plan', data),
  growthGrid: (params: { plotCode: string; metric: string; cellSizeM?: number }): Promise<GrowthGrid> =>
    get<GrowthGrid>('/telemetry/growth-grid', params),
  variableRatePlan: (data: { plotCode: string; boundary: { type: 'Polygon'; coordinates: number[][][]; srid: number }; implementWidthM: number; overlapM?: number; headingDeg?: number; speedKmh?: number; areaMu?: number; operationType: 'SEEDING' | 'FERTILIZATION'; metric: string; baseRateKgMu: number; minRateKgMu: number; maxRateKgMu: number; invert: boolean; rateGrid: { cellSizeM: number; minValue?: number | null; maxValue?: number | null; cells: Array<{ center: number[]; value: number }> } }): Promise<VariableRatePlan> =>
    post<VariableRatePlan>('/operations/variable-rate-plan', data),
  variableRatePlans: (): Promise<VariableRatePlanRecord[]> => get<VariableRatePlanRecord[]>('/operations/variable-rate-plans'),
  infraLines: (params?: { lineType?: string; plotCode?: string; enabled?: boolean }): Promise<InfraLine[]> => get<InfraLine[]>('/plots/infra-lines', params),

  // 片区
  zones: (): Promise<PlotZone[]> => get<PlotZone[]>('/zones'),
  zoneDetail: (code: string): Promise<PlotZone> => get<PlotZone>(`/zones/${encodeURIComponent(code)}`),
  createZone: (data: { zoneCode?: string; zoneName: string; color?: string; description?: string }): Promise<PlotZone> => post<PlotZone>('/zones', data),
  updateZone: (code: string, data: { zoneName?: string; color?: string; description?: string }): Promise<PlotZone> => put<PlotZone>(`/zones/${encodeURIComponent(code)}`, data),
  deleteZone: (code: string): Promise<void> => del<void>(`/zones/${encodeURIComponent(code)}`),
  assignZonePlot: (code: string, parcelCode: string): Promise<PlotItem> => post<PlotItem>(`/zones/${encodeURIComponent(code)}/plots`, { parcelCode }),
  removeZonePlot: (code: string, parcelCode: string): Promise<PlotItem> => del<PlotItem>(`/zones/${encodeURIComponent(code)}/plots/${encodeURIComponent(parcelCode)}`),

  // 种植季档案
  seasons: (params?: { plotCode?: string; crop?: string; year?: string; status?: CropSeasonStatus }): Promise<CropSeason[]> => get<CropSeason[]>('/plots/seasons', params),
  createSeason: (data: { plotCode: string; crop: string; seasonYear: number; variety?: string; seasonIndex?: number; plantDate?: string; harvestDate?: string; status?: CropSeasonStatus; yieldKg?: number | null; note?: string }): Promise<CropSeason> => post<CropSeason>('/plots/seasons', data),
  updateSeason: (code: string, data: { plotCode?: string; crop?: string; variety?: string; seasonYear?: number; seasonIndex?: number; plantDate?: string; harvestDate?: string; status?: CropSeasonStatus; yieldKg?: number | null; note?: string }): Promise<CropSeason> => put<CropSeason>(`/plots/seasons/${encodeURIComponent(code)}`, data),
  deleteSeason: (code: string): Promise<void> => del<void>(`/plots/seasons/${encodeURIComponent(code)}`),

  // 视频监控
  videoCameras: (params?: { keyword?: string; plotCode?: string; status?: string; page?: number; size?: number }): Promise<PageResult<VideoCamera>> =>
    get<PageResult<VideoCamera>>('/video/cameras', { page: 1, size: 100, ...params }),
  sendPtz: (cameraId: string, data: { action: string; speed?: number }): Promise<void> => post<void>(`/video/cameras/${encodeURIComponent(cameraId)}/ptz`, data),
  videoAiEvents: (params?: { plotCode?: string; forwarded?: boolean; page?: number; size?: number }): Promise<PageResult<VideoAiEvent>> =>
    get<PageResult<VideoAiEvent>>('/video/ai-events', { page: 1, size: 20, ...params }),
  videoArchives: (params?: { cameraId?: string; plotCode?: string; status?: string; page?: number; size?: number }): Promise<PageResult<RecordingArchive>> =>
    get<PageResult<RecordingArchive>>('/video/recording-archives', { page: 1, size: 20, ...params }),

  // 系统：用户
  users: (params?: { keyword?: string; status?: 'ACTIVE' | 'DISABLED'; page?: number; size?: number }): Promise<PageResult<SystemUser>> =>
    get<PageResult<SystemUser>>('/auth/users', { page: 1, size: 50, ...params }),
  createUser: (data: { username: string; name: string; phone?: string; password?: string; roles: string[]; status?: 'ACTIVE' | 'DISABLED' }): Promise<SystemUser> => post<SystemUser>('/auth/users', data),
  updateUser: (id: string, data: { name?: string; phone?: string; roles?: string[]; status?: 'ACTIVE' | 'DISABLED' }): Promise<SystemUser> => put<SystemUser>(`/auth/users/${encodeURIComponent(id)}`, data),
  resetUserPassword: (id: string, password: string): Promise<void> => post<void>(`/auth/users/${encodeURIComponent(id)}/password`, { password }),
  deleteUser: (id: string): Promise<void> => del<void>(`/auth/users/${encodeURIComponent(id)}`),

  // 系统：角色
  roles: (params?: { keyword?: string; page?: number; size?: number }): Promise<PageResult<PlatformRole>> =>
    get<PageResult<PlatformRole>>('/platform/roles', { page: 1, size: 100, ...params }),

  // 系统：备份
  backups: (): Promise<BackupRecord[]> => get<BackupRecord[]>('/platform/backups'),
  runBackup: (data?: { dbOnly?: boolean; codeOnly?: boolean; includeSecrets?: boolean; keep?: number }): Promise<BackupRunResult> => post<BackupRunResult>('/platform/backups/run', data ?? {}),
  restoreBackup: (id: string, data?: { only?: 'code' | 'db' }): Promise<BackupRunResult> => post<BackupRunResult>(`/platform/backups/${encodeURIComponent(id)}/restore`, data ?? {}),
  deleteBackup: (id: string): Promise<void> => del<void>(`/platform/backups/${encodeURIComponent(id)}`),

  // 系统：数据目录
  dataAssets: (params?: { keyword?: string; category?: DataAsset['category']; page?: number; size?: number }): Promise<PageResult<DataAsset>> =>
    get<PageResult<DataAsset>>('/platform/data-assets', { page: 1, size: 30, ...params }),
  dataDictionary: (params?: { assetCode?: string; keyword?: string; page?: number; size?: number }): Promise<PageResult<DataDictionaryEntry>> =>
    get<PageResult<DataDictionaryEntry>>('/platform/data-dictionary', { page: 1, size: 30, ...params }),

  // 系统：运维监控与死信
  monitorStatus: (): Promise<MonitorServiceStatus[]> => get<MonitorServiceStatus[]>('/platform/monitor/status'),
  monitorRules: (): Promise<MonitorRule[]> => get<MonitorRule[]>('/platform/monitor/rules'),
  updateMonitorRule: (id: string, data: { thresholdMs?: number; consecutive?: number; enabled?: boolean }): Promise<MonitorRule> =>
    put<MonitorRule>(`/platform/monitor/rules/${encodeURIComponent(id)}`, data),
  runMonitorCheck: (): Promise<MonitorServiceStatus[]> => post<MonitorServiceStatus[]>('/platform/monitor/check', {}),
  monitorAlerts: (params?: { status?: 'FIRING' | 'RESOLVED'; target?: string; page?: number; size?: number }): Promise<PageResult<MonitorAlert>> =>
    get<PageResult<MonitorAlert>>('/platform/monitor/alerts', { page: 1, size: 20, ...params }),
  deadLetters: (params?: { consumerGroup?: string; topic?: string; status?: DeadLetterStatus; page?: number; size?: number }): Promise<PageResult<DeadLetterRecord>> =>
    get<PageResult<DeadLetterRecord>>('/platform/event-dead-letters', { page: 1, size: 20, ...params }),
  replayDeadLetter: (id: string): Promise<DeadLetterRecord> => post<DeadLetterRecord>(`/platform/event-dead-letters/${encodeURIComponent(id)}/replay`, {})
}

/** 农事日期（YYYY-MM-DD）按东八区零点转 ISO，与桌面端 farmDateToIso 同口径 */
export function farmDateToIso(date: string): string {
  const at = new Date(`${date}T00:00:00+08:00`)
  return Number.isNaN(at.getTime()) ? new Date().toISOString() : at.toISOString()
}

/** 时间展示：ISO → 本地 MM-DD HH:mm，列表里够用且省宽度 */
export function shortTime(iso?: string): string {
  if (!iso) return '—'
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return iso
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`
}