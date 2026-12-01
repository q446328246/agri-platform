import type {
  AiDetectedPayload,
  CommandTimeoutPayload,
  FertilizationFinishedPayload,
  IrrigationFinishedPayload,
  PestDetectedPayload,
  PlotCreatedPayload,
  PredictionAlertPayload,
  PrescriptionIssuedPayload,
  TractorSafetyEventPayload,
  ServiceDownPayload,
  ServiceRecoveredPayload,
  ThresholdBreachedPayload,
} from "../events/payload.js";
import { EventTopic } from "../events/topic.js";

/**
 * 消息模板与去重键。
 *
 * 事件消费生成的消息，文案与去重规则属于平台级契约而不是某个服务的实现细节：
 * 前端展示、运维告警、测试断言都依赖同一套标题与级别。因此模板放在契约包里，
 * 只做纯函数渲染，不依赖任何能力包，也不负责落库。
 *
 * 去重键分三类：
 * - 越限告警按「地块 + 指标 + 方向 + 小时」聚合，抑制同一场灾害的一小时内刷屏；
 * - 处方通知按来源事件唯一，每份处方都要分别通知；
 * - 指令相关消息（超时收口、灌溉完成、施肥完成）按指令唯一——事件重放或中继重试会换 eventId，
 *   但同一条指令只该提醒一次。
 */

/** 消息类型：ALERT 告警待处置，NOTICE 通知仅提醒 */
export type MessageType = "ALERT" | "NOTICE";

/** 消息级别 */
export type MessageLevel = "INFO" | "WARNING" | "CRITICAL";

/** 级别权重，用于订阅偏好的最低级别过滤 */
export const MESSAGE_LEVEL_RANK: Record<MessageLevel, number> = {
  INFO: 1,
  WARNING: 2,
  CRITICAL: 3,
};

/** 指标中文名，缺省回落到指标编码 */
const METRIC_LABELS: Record<string, string> = {
  soilMoisture: "土壤含水率",
  airTemperature: "空气温度",
  airHumidity: "空气湿度",
  windSpeed: "风速",
  rainfall: "降雨量",
  canopyCoverage: "苗情覆盖度",
  pestCount: "虫口密度",
  diseaseIndex: "病情指数",
};

/** 虫情等级中文名 */
const PEST_LEVEL_LABELS: Record<PestDetectedPayload["level"], string> = {
  1: "轻微",
  2: "中等",
  3: "严重",
};

/** 处方类型中文名 */
const PLAN_LABELS: Record<PrescriptionIssuedPayload["planType"], string> = {
  irrigation: "灌溉",
  fertilization: "施肥",
  pesticide: "植保",
};

/** 预测指标中文名 */
const PREDICTION_METRIC_LABELS: Record<PredictionAlertPayload["metric"], string> = {
  SOIL_MOISTURE: "土壤墒情",
  PEST_RISK: "虫害风险",
  YIELD: "产量",
};

/** 渲染上下文：事件信封中与消息相关的字段 */
export interface MessageTemplateContext {
  eventId: string;
  /** 事件发生时间，缺省用载荷内时间 */
  occurredAt: string;
}

/** 渲染结果，消费侧直接落库 */
export interface MessageDraft {
  type: MessageType;
  level: MessageLevel;
  title: string;
  content: string;
  plotCode: string;
  occurredAt: string;
  /** 去重键，同租户内唯一 */
  dedupeKey: string;
}

/** 单条消息模板 */
export interface MessageTemplate<T> {
  topic: string;
  /** 订阅偏好里的展示名 */
  label: string;
  type: MessageType;
  render(payload: T, context: MessageTemplateContext): MessageDraft;
}

/** 取 ISO 时间的小时前缀，用于告警聚合；不可解析时退回原值 */
function hourOf(value: string): string {
  return value.length >= 13 ? value.slice(0, 13) : value;
}

/** 越限事件：告警消息，涉及作业安全的风速按严重处理 */
const thresholdTemplate: MessageTemplate<ThresholdBreachedPayload> = {
  topic: EventTopic.TelemetryThresholdBreached,
  label: "遥测越限告警",
  type: "ALERT",
  render(payload, _context) {
    const label = METRIC_LABELS[payload.metric] ?? payload.metric;
    const direction = payload.direction === "below" ? "低于下限" : "高于上限";
    const plotCode = payload.parcelId || "未绑定地块";
    return {
      type: "ALERT",
      level: payload.metric === "windSpeed" ? "CRITICAL" : "WARNING",
      title: `${label}越限：${plotCode}`,
      content: `${label}实测 ${payload.value}，${direction}阈值 ${payload.threshold}，发生时间 ${payload.occurredAt}。请核查设备与地块处置措施。`,
      plotCode: payload.parcelId,
      occurredAt: payload.occurredAt,
      dedupeKey: `${EventTopic.TelemetryThresholdBreached}:${payload.parcelId}:${payload.metric}:${payload.direction}:${hourOf(payload.occurredAt)}`,
    };
  },
};

/** 处方事件：通知消息，提示执行建议 */
const prescriptionTemplate: MessageTemplate<PrescriptionIssuedPayload> = {
  topic: EventTopic.DecisionPrescriptionIssued,
  label: "处方生成通知",
  type: "NOTICE",
  render(payload, context) {
    const plan = PLAN_LABELS[payload.planType];
    const plotCode = payload.parcelId || "未绑定地块";
    const first = payload.items[0];
    const detail = first
      ? `首项建议：${first.materialCode} 用量 ${first.dosage}，时间窗 ${first.windowStart} 至 ${first.windowEnd}。`
      : "本次评估未产生需要执行的作业建议。";
    return {
      type: "NOTICE",
      level: "INFO",
      title: `${plan}处方已生成：${plotCode}`,
      content: `共 ${payload.items.length} 项作业建议。${detail}`,
      plotCode: payload.parcelId,
      occurredAt: context.occurredAt,
      dedupeKey: `${EventTopic.DecisionPrescriptionIssued}:${context.eventId}`,
    };
  },
};

/**
 * 预测预警：墒情/虫害预测达到预警或严重级别，提示提前处置而非等越限再补。
 * 去重按「地块 + 指标 + 预测时点小时前缀」——同一预测窗口只提醒一次，
 * 扫描器重跑或事件重放不会重复刷屏。
 */
const predictionAlertTemplate: MessageTemplate<PredictionAlertPayload> = {
  topic: EventTopic.DecisionPredictionAlert,
  label: "预测预警",
  type: "ALERT",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const metric = PREDICTION_METRIC_LABELS[payload.metric] ?? payload.metric;
    const threshold = payload.threshold === undefined ? "" : `，判定阈值 ${payload.threshold}`;
    const occurredAt = payload.predictedAt || context.occurredAt;
    return {
      type: "ALERT",
      level: payload.level,
      title: `预测预警：${metric}·${plotCode}`,
      content: `${metric}预测 ${payload.predictedValue}${payload.unit}（${payload.horizonHours} 小时后时点 ${occurredAt}）${threshold}，级别 ${payload.level}。推算依据：${payload.basis}。请提前安排处置。`,
      plotCode: payload.parcelId,
      occurredAt,
      dedupeKey: `${EventTopic.DecisionPredictionAlert}:${payload.parcelId}:${payload.metric}:${hourOf(occurredAt)}`,
    };
  },
};

/**
 * 拖拉机作业安全事件：作业前预检失败、作业中围栏越界、RTK 质量劣化、
 * 通信失联、急停。安全事件必须让作业侧立即看到，一律按告警处理；
 * 去重按「地块 + 设备 + 类型 + 小时」聚合，同一现场一小时内同类事件只提醒一次。
 */
const TRACTOR_SAFETY_LABELS: Record<TractorSafetyEventPayload["kind"], string> = {
  PRECHECK_FAIL: "作业前预检失败",
  GEOFENCE_BREACH: "电子围栏越界",
  RTK_QUALITY: "RTK 定位质量劣化",
  COMM_LOSS: "通信失联",
  ESTOP: "急停触发",
  TRAJECTORY_DEVIATION: "轨迹跟随偏离",
};

const tractorSafetyTemplate: MessageTemplate<TractorSafetyEventPayload> = {
  topic: EventTopic.TractorSafetyEvent,
  label: "拖拉机安全告警",
  type: "ALERT",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const kind = TRACTOR_SAFETY_LABELS[payload.kind] ?? payload.kind;
    const position = payload.lng !== undefined && payload.lat !== undefined ? `，位置（${payload.lng}, ${payload.lat}）` : "";
    const occurredAt = payload.occurredAt || context.occurredAt;
    return {
      type: "ALERT",
      level: payload.level,
      title: `拖拉机安全告警：${plotCode} ${kind}`,
      content: `拖拉机 ${payload.deviceId} ${kind}（级别 ${payload.level}）：${payload.message}${position}。请立即核查现场与拖拉机作业状态。`,
      plotCode: payload.parcelId,
      occurredAt,
      dedupeKey: `${EventTopic.TractorSafetyEvent}:${payload.parcelId}:${payload.deviceId}:${payload.kind}:${hourOf(occurredAt)}`,
    };
  },
};

/** 虫情识别事件：严重级按告警处理，轻微级仅通知 */
const pestDetectedTemplate: MessageTemplate<PestDetectedPayload> = {
  topic: EventTopic.TelemetryPestDetected,
  label: "虫情识别告警",
  type: "ALERT",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const levelLabel = PEST_LEVEL_LABELS[payload.level] ?? `${payload.level} 级`;
    const occurredAt = payload.detectedAt || context.occurredAt;
    const image = payload.imageFileId ? `，现场影像 ${payload.imageFileId}` : "";
    return {
      type: payload.level >= 2 ? "ALERT" : "NOTICE",
      level: payload.level >= 3 ? "CRITICAL" : payload.level === 2 ? "WARNING" : "INFO",
      title: `虫情识别：${plotCode} ${levelLabel}`,
      content: `识别到 ${payload.pestType}，发生等级 ${levelLabel}，置信度 ${(payload.confidence * 100).toFixed(1)}%，识别时间 ${occurredAt}${image}。请安排田间核查与防治。`,
      plotCode: payload.parcelId,
      occurredAt,
      dedupeKey: `${EventTopic.TelemetryPestDetected}:${payload.parcelId}:${payload.pestType}:${payload.level}:${hourOf(occurredAt)}`,
    };
  },
};

/** AI 事件类型中文名，缺省回落到类型编码 */
const AI_EVENT_TYPE_LABELS: Record<string, string> = {
  PEST: "虫情",
  PERSON_INTRUSION: "人员闯入",
  MACHINE_STATUS: "农机状态",
  FLOOD: "涝情",
  LODGING: "倒伏",
  FIRE: "火情",
  SMOKE: "烟雾",
};

/**
 * 非虫情类 AI 识别事件：农机状态是运行提醒只发通知；
 * 其余类型中等以上按告警处理，火情/烟雾的严重级直接拉到 CRITICAL。
 * 去重按「地块 + 摄像头 + 类型 + 小时」聚合，抑制同一现场一小时内刷屏。
 */
const aiDetectedTemplate: MessageTemplate<AiDetectedPayload> = {
  topic: EventTopic.TelemetryAiDetected,
  label: "AI 识别告警",
  type: "ALERT",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const typeLabel = AI_EVENT_TYPE_LABELS[payload.eventType] ?? payload.eventType;
    const levelLabel = PEST_LEVEL_LABELS[payload.level] ?? `${payload.level} 级`;
    const occurredAt = payload.detectedAt || context.occurredAt;
    const image = payload.imageFileId ? `，现场影像 ${payload.imageFileId}` : "";
    const isMachineStatus = payload.eventType === "MACHINE_STATUS";
    const isFireSmoke = payload.eventType === "FIRE" || payload.eventType === "SMOKE";
    return {
      type: isMachineStatus ? "NOTICE" : payload.level >= 2 ? "ALERT" : "NOTICE",
      level: isMachineStatus
        ? "INFO"
        : isFireSmoke && payload.level >= 3
          ? "CRITICAL"
          : payload.level >= 2
            ? "WARNING"
            : "INFO",
      title: `${typeLabel}识别：${plotCode} ${levelLabel}`,
      content: `摄像头 ${payload.cameraId} 识别到${typeLabel}，发生等级 ${levelLabel}，置信度 ${(payload.confidence * 100).toFixed(1)}%，识别时间 ${occurredAt}${image}。请安排现场核查与处置。`,
      plotCode: payload.parcelId,
      occurredAt,
      dedupeKey: `${EventTopic.TelemetryAiDetected}:${payload.parcelId}:${payload.cameraId}:${payload.eventType}:${hourOf(occurredAt)}`,
    };
  },
};

/** 土壤类型编码中文名，未登记的回落到原编码 */
const SOIL_LABELS: Record<string, string> = {
  PADDY_SOIL: "水稻土",
  FLUVO_AQUIC_SOIL: "潮土",
  RED_SOIL: "红壤",
  YELLOW_SOIL: "黄壤",
  PURPLE_SOIL: "紫色土",
};

/** 地块建档事件：通知消息，提示新地块已进入平台 */
const plotCreatedTemplate: MessageTemplate<PlotCreatedPayload> = {
  topic: EventTopic.PlotCreated,
  label: "地块建档通知",
  type: "NOTICE",
  render(payload, context) {
    const soil = payload.soilType ? (SOIL_LABELS[payload.soilType] ?? payload.soilType) : "未登记";
    return {
      type: "NOTICE",
      level: "INFO",
      title: `新地块已建档：${payload.parcelCode}`,
      content: `${payload.parcelName}（${payload.parcelCode}）已完成建档，面积 ${payload.areaMu} 亩，土壤类型 ${soil}，归属农场 ${payload.farmId}。可前往地块详情完善边界与档案。`,
      plotCode: payload.parcelCode,
      occurredAt: context.occurredAt,
      dedupeKey: `${EventTopic.PlotCreated}:${context.eventId}`,
    };
  },
};

/** 指令类型中文名，缺省回落到类型编码；十一码与迁移 050 的 CHECK 同源 */
const COMMAND_TYPE_LABELS: Record<CommandTimeoutPayload["commandType"], string> = {
  SEEDING: "播种",
  IRRIGATION: "灌溉",
  WEEDING: "除草",
  FERTILIZATION: "施肥",
  ESTOP: "急停",
  PAUSE: "暂停",
  RESUME: "恢复",
  RETURN_HOME: "返航",
  POWER_OFF: "断电",
  TOOL_SWITCH: "切换机具",
  TILLAGE: "耕整地",
  SYNC_TIME: "校时",
};

/**
 * 指令超时未回执：系统将指令收口为失败，提示人工核查。
 * 去重按指令唯一——FAILED 是终态，同一指令不会被收口两次。
 */
const commandTimeoutTemplate: MessageTemplate<CommandTimeoutPayload> = {
  topic: EventTopic.ControlCommandTimeout,
  label: "指令超时未回执",
  type: "ALERT",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const type = COMMAND_TYPE_LABELS[payload.commandType] ?? payload.commandType;
    return {
      type: "ALERT",
      // 急停/断电收口意味着「没人确认设备停下来」，级别高于普通作业指令
      level: payload.commandType === "ESTOP" || payload.commandType === "POWER_OFF" ? "CRITICAL" : "WARNING",
      title: `指令超时未回执：${plotCode} ${type}`,
      content:
        `设备 ${payload.deviceId} 的${type}指令已等待 ${payload.pendingMin} 分钟，超过 ${payload.timeoutMin} 分钟未收到回执，系统已收口为失败。` +
        `请现场确认设备是否实际执行，必要时人工重新下发。`,
      plotCode: payload.parcelId,
      occurredAt: payload.failedAt || context.occurredAt,
      dedupeKey: `${EventTopic.ControlCommandTimeout}:${payload.commandId}`,
    };
  },
};

/**
 * 结单事件的时长文案。灌溉与施肥共用同一套口径，
 * 设备实测与按回执时间推算的置信度不同，来源必须写在文案里。
 */
function durationText(payload: { durationMin: number; durationSource: "DEVICE" | "RUNTIME" }): string {
  return `历时 ${payload.durationMin} 分钟${payload.durationSource === "DEVICE" ? "（设备实测）" : "（按回执时间推算）"}`;
}

/** 结单事件的用量来源文案：DEVICE 恒为设备实测，PLAN 由各事件说明自己的推算依据 */
function amountSourceLabel(source: "DEVICE" | "PLAN" | undefined, planLabel: string): string {
  return source === "DEVICE" ? "设备实测" : planLabel;
}

/**
 * 灌溉执行完成：DONE 回执回流的通知消息。
 * 用水量与时长都标注来源——设备实测与方案推算的置信度不同，混在一起会把估算当成计量。
 */
const irrigationFinishedTemplate: MessageTemplate<IrrigationFinishedPayload> = {
  topic: EventTopic.ControlIrrigationFinished,
  label: "灌溉执行完成",
  type: "NOTICE",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const water =
      payload.waterVolume === undefined
        ? "用水量未上报"
        : `用水 ${payload.waterVolume} 立方米（${amountSourceLabel(payload.waterVolumeSource, "按分区方案推算")}）`;
    return {
      type: "NOTICE",
      level: "INFO",
      title: `灌溉执行完成：${plotCode}`,
      content: `设备 ${payload.deviceId} 已完成 ${plotCode} 的灌溉指令，${water}，${durationText(payload)}。可在生产档案与指令台账中核对。`,
      plotCode: payload.parcelId,
      occurredAt: payload.finishedAt || context.occurredAt,
      dedupeKey: `${EventTopic.ControlIrrigationFinished}:${payload.commandId}`,
    };
  },
};

/**
 * 施肥执行完成：与灌溉同一台水肥机，但账算在肥料上。
 * 施肥量按配方与面积现算的是「计划投了多少肥」，设备回执才是「实际投了多少肥」，
 * 两者都拿不到时说明未上报，不拿配方量冒充实测值。
 */
const fertilizationFinishedTemplate: MessageTemplate<FertilizationFinishedPayload> = {
  topic: EventTopic.ControlFertilizationFinished,
  label: "施肥执行完成",
  type: "NOTICE",
  render(payload, context) {
    const plotCode = payload.parcelId || "未绑定地块";
    const amount =
      payload.fertilizerKg === undefined
        ? "施肥量未上报"
        : `施氮磷钾合计 ${payload.fertilizerKg} 千克（${amountSourceLabel(payload.fertilizerSource, "按配方与面积推算")}）`;
    return {
      type: "NOTICE",
      level: "INFO",
      title: `施肥执行完成：${plotCode}`,
      content: `设备 ${payload.deviceId} 已完成 ${plotCode} 的施肥指令，${amount}，${durationText(payload)}。可在生产档案与指令台账中核对。`,
      plotCode: payload.parcelId,
      occurredAt: payload.finishedAt || context.occurredAt,
      dedupeKey: `${EventTopic.ControlFertilizationFinished}:${payload.commandId}`,
    };
  },
};

/**
 * 运维告警：巡检发现服务或基础设施异常。平台级消息不绑定地块；
 * 响应过慢是劣化提醒发 WARNING，不可用意味着功能中断发 CRITICAL。
 * 去重按「目标 + 触发时间」——同一异常持续期间巡检只触发一次告警事件，
 * 事件重放靠这个键兜住。
 */
const serviceDownTemplate: MessageTemplate<ServiceDownPayload> = {
  topic: EventTopic.PlatformServiceDown,
  label: "运维监控告警",
  type: "ALERT",
  render(payload, context) {
    const latency = payload.latencyMs === undefined ? "" : `，最近响应 ${payload.latencyMs} 毫秒`;
    return {
      type: "ALERT",
      level: payload.alertKind === "SERVICE_SLOW" ? "WARNING" : "CRITICAL",
      title: `运维告警：${payload.label}`,
      content: `${payload.label}（${payload.target}）连续 ${payload.consecutiveFailures} 轮巡检异常${latency}：${payload.reason}。请检查服务进程与依赖，恢复后系统会自动撤销告警。`,
      plotCode: "",
      occurredAt: payload.occurredAt || context.occurredAt,
      dedupeKey: `${EventTopic.PlatformServiceDown}:${payload.target}:${payload.occurredAt || context.occurredAt}`,
    };
  },
};

/** 运维恢复：异常目标恢复的通知消息，与告警成对出现 */
const serviceRecoveredTemplate: MessageTemplate<ServiceRecoveredPayload> = {
  topic: EventTopic.PlatformServiceRecovered,
  label: "运维恢复通知",
  type: "NOTICE",
  render(payload, context) {
    const downtime =
      payload.downtimeMs === undefined ? "" : `，异常持续约 ${Math.max(1, Math.round(payload.downtimeMs / 60000))} 分钟`;
    return {
      type: "NOTICE",
      level: "INFO",
      title: `运维恢复：${payload.label}`,
      content: `${payload.label}（${payload.target}）已恢复正常${downtime}，对应告警已自动撤销。`,
      plotCode: "",
      occurredAt: payload.occurredAt || context.occurredAt,
      dedupeKey: `${EventTopic.PlatformServiceRecovered}:${payload.target}:${payload.occurredAt || context.occurredAt}`,
    };
  },
};

/** 主题到模板的映射，新增消费主题时在这里登记 */
export const MESSAGE_TEMPLATES = {
  [EventTopic.TelemetryThresholdBreached]: thresholdTemplate,
  [EventTopic.TelemetryPestDetected]: pestDetectedTemplate,
  [EventTopic.TelemetryAiDetected]: aiDetectedTemplate,
  [EventTopic.DecisionPrescriptionIssued]: prescriptionTemplate,
  [EventTopic.DecisionPredictionAlert]: predictionAlertTemplate,
  [EventTopic.TractorSafetyEvent]: tractorSafetyTemplate,
  [EventTopic.PlotCreated]: plotCreatedTemplate,
  [EventTopic.ControlCommandTimeout]: commandTimeoutTemplate,
  [EventTopic.ControlIrrigationFinished]: irrigationFinishedTemplate,
  [EventTopic.ControlFertilizationFinished]: fertilizationFinishedTemplate,
  [EventTopic.PlatformServiceDown]: serviceDownTemplate,
  [EventTopic.PlatformServiceRecovered]: serviceRecoveredTemplate,
} as const;

/** 已登记模板的主题 */
export type MessageTemplateTopic = keyof typeof MESSAGE_TEMPLATES;

/** 已登记模板的主题列表，供偏好设置遍历 */
export const MESSAGE_TEMPLATE_TOPICS = Object.keys(MESSAGE_TEMPLATES) as MessageTemplateTopic[];

/** 判断主题是否有模板 */
export function isMessageTemplateTopic(topic: string): topic is MessageTemplateTopic {
  return Object.prototype.hasOwnProperty.call(MESSAGE_TEMPLATES, topic);
}

/**
 * 渲染某主题的消息草稿。
 * @param topic 事件主题
 * @param payload 事件载荷
 * @param context 事件标识与发生时间
 * @returns 未登记模板的主题返回 null，消费侧应跳过
 */
export function buildMessageDraft(
  topic: string,
  payload: unknown,
  context: MessageTemplateContext,
): MessageDraft | null {
  // 直接按主题从模板目录取渲染函数：漏登记只会是「模板没写」，不会出现
  // 模板已注册、渲染分支却忘了加主题，消息静默丢失的情况。
  if (!isMessageTemplateTopic(topic)) return null;
  const render = MESSAGE_TEMPLATES[topic].render as (payload: unknown, context: MessageTemplateContext) => MessageDraft;
  return render(payload, context);
}
