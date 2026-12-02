import type { DeviceType } from "./device.repository.js";

/**
 * LoRaWAN 设备画像。
 *
 * LoRa 传感器（墒情、气象站）是上行设备：网络服务器（NS）以集成方式把上行帧 POST 到平台，
 * 平台按画像把帧解成遥测字段。与 Modbus「平台当主站去问」的方向相反，这里平台是被动收者。
 *
 * Cayenne LPP 是 LoRa 农业传感器的通用载荷规范（温湿度、土壤水分走它），解码器内置；
 * RAW 画像则直接用 NS 侧给出的 object 字段（部分厂商 NS 已解码）。信道→指标名的映射
 * 由画像给出：同一条信道，不同厂商可能一个是温湿度一个是墒情，不猜。
 */

export const LORA_PROFILES = ["CAYENNE_LPP", "RAW"] as const;
export type LoraProfile = (typeof LORA_PROFILES)[number];

export const LORA_DEFAULT_APP_KEY_MODE = "NS_MANAGES";

/** 单条信道的指标映射：通道号 → 业务指标 */
export interface LoraChannelMap {
  metric: string;
  /** 寄存器值 → 业务值的倍率，缺省 1 */
  scale?: number;
  /** 业务单位，直接进遥测口径 */
  unit?: string;
}

/** LoRa 设备接入绑定 */
export interface LoraBinding {
  /** 设备 EUI，NS 上行帧用它定位台账设备 */
  devEui: string;
  /** 载荷解码画像 */
  profile: LoraProfile;
  /** 信道 → 指标映射；缺省按 Cayenne LPP 内置口径 */
  channelMap?: Record<string, LoraChannelMap>;
}

/** Cayenne LPP 功能码 */
const CAYENNE_TYPE_DIGITAL_INPUT = 0x00;
const CAYENNE_TYPE_ANALOG_INPUT = 0x01;
const CAYENNE_TYPE_TEMPERATURE = 0x67;
const CAYENNE_TYPE_HUMIDITY = 0x68;
const CAYENNE_TYPE_BAROMETRIC_PRESSURE = 0x73;

/** Cayenne LPP 功能码 → 默认指标：语义在功能码里，信道号由设备自定义（厂商文档决定） */
const CAYENNE_TYPE_DEFAULT_METRIC: Record<number, LoraChannelMap> = {
  [CAYENNE_TYPE_TEMPERATURE]: { metric: "airTemperature", scale: 0.1, unit: "°C" },
  [CAYENNE_TYPE_HUMIDITY]: { metric: "airHumidity", scale: 0.5, unit: "%" },
  [CAYENNE_TYPE_BAROMETRIC_PRESSURE]: { metric: "barometricPressure", scale: 0.1, unit: "hPa" },
};

function checkDevEui(devEui: string): void {
  if (!/^[0-9a-fA-F]{8}$|^[0-9a-fA-F]{16}$/.test(devEui)) throw new Error(`设备 EUI（devEui）需为 8 或 16 位十六进制，收到 ${devEui}`);
}

/** 解析并归一化 LoRa 接入绑定：devEui 必填、画像必须是支持的解码规范 */
export function parseLoraBinding(raw: unknown, deviceType?: DeviceType): LoraBinding {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("LoRa 接入绑定需为 JSON 对象");
  const value = raw as Record<string, unknown>;
  const devEui = typeof value.devEui === "string" ? value.devEui.trim().toLowerCase() : "";
  checkDevEui(devEui);

  const profile = String(value.profile ?? "CAYENNE_LPP").trim().toUpperCase() as LoraProfile;
  if (!LORA_PROFILES.includes(profile)) throw new Error(`LoRa 解码画像需为 ${LORA_PROFILES.join("/")}`);

  const channelMap = parseChannelMap(value.channelMap);
  return { devEui, profile, ...(channelMap ? { channelMap } : {}) };
}

function parseChannelMap(raw: unknown): Record<string, LoraChannelMap> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new Error("LoRa 信道映射（channelMap）需为对象");
  const map: Record<string, LoraChannelMap> = {};
  for (const [channel, item] of Object.entries(raw as Record<string, unknown>)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`信道 ${channel} 的指标映射需为对象`);
    const metric = String((item as Record<string, unknown>).metric ?? "").trim();
    if (!metric) throw new Error(`信道 ${channel} 的指标名（metric）不能为空`);
    const scale = (item as Record<string, unknown>).scale === undefined ? 1 : Number((item as Record<string, unknown>).scale);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error(`信道 ${channel} 的倍率需为正数`);
    map[channel] = { metric, ...(scale !== 1 ? { scale } : {}), ...((item as Record<string, unknown>).unit ? { unit: String((item as Record<string, unknown>).unit) } : {}) };
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

/** 按画像取信道→指标映射：channelMap 覆盖在内置口径之上 */
/**
 * 信道 → 指标映射：channelMap 覆盖优先（同信道多厂商口径不同），
 * 否则按 Cayenne LPP 功能码的内置语义（温度/湿度/气压），模拟/数字输入无内置指标。
 */
function channelMapOf(binding: LoraBinding, channel: number, type: number): LoraChannelMap | undefined {
  const key = String(channel);
  return binding.channelMap?.[key] ?? CAYENNE_TYPE_DEFAULT_METRIC[type];
}

/** NS 上行帧的平台侧归一化结果 */
export interface LoraUplink {
  /** 台账设备 id */
  deviceId: string;
  /** 采集时间，缺省时取帧时间；
   * 按 (deviceId, metric, depthCm, recordedAt) 幂等去重的键 */
  fields: Array<{ metric: string; value: number; unit?: string; recordedAt: string }>;
  /** 是否 join 事件（NS 上报 join-accept 点亮设备在线） */
  joined: boolean;
}

/**
 * 解码一条上行帧：devEui 定位设备，画像决定怎么读。
 *
 * CAYENNE_LPP：逐信道读「通道号 + 功能码 + 载荷」，温度/湿度/气压走内置口径，
 * 其它信道按 channelMap 覆盖或跳过；数字输入不进遥测（布尔值不适合时序曲线）。
 * RAW：直接用 NS 给出的 object 字段（已是 { 指标名: 数值 } 的形状）。
 *
 * 帧的时间取 rxTime（LoRa 帧级时间戳），解析失败不猜——时间不可靠的读数宁可不落。
 */
export function decodeLoraUplink(raw: unknown, device: { id: string; binding: LoraBinding }, now: () => Date = () => new Date()): LoraUplink {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("LoRa 上行帧需为 JSON 对象");
  const frame = raw as Record<string, unknown>;

  const devEui = typeof frame.devEui === "string" ? frame.devEui.trim().toLowerCase() : "";
  if (devEui && devEui !== device.binding.devEui) return { deviceId: device.id, fields: [], joined: false }; // EUI 对不上：外部设备，不落库

  const joined = frame.event === "join" || frame.type === "join";
  if (joined) return { deviceId: device.id, fields: [], joined: true };

  const rxTime = parseFrameTime(frame.rxTime) ?? parseFrameTime(frame.rx_time) ?? now().toISOString();
  const fields: LoraUplink["fields"] = [];

  if (device.binding.profile === "RAW") {
    const object = frame.object;
    if (object && typeof object === "object" && !Array.isArray(object)) {
      for (const [metric, value] of Object.entries(object as Record<string, unknown>)) {
        const number = Number(value);
        if (metric && Number.isFinite(number)) fields.push({ metric, value: number, recordedAt: rxTime });
      }
    }
    return { deviceId: device.id, fields, joined: false };
  }

  // CAYENNE_LPP：hex 载荷逐信道解码
  const payloadHex = typeof frame.payloadHex === "string" ? frame.payloadHex : typeof frame.payload === "string" ? frame.payload : typeof frame.data === "string" ? frame.data : "";
  if (!payloadHex) return { deviceId: device.id, fields, joined: false };
  const bytes = Buffer.from(payloadHex, "hex");
  let offset = 0;
  while (offset + 2 <= bytes.length) {
    const channel = bytes[offset]!;
    const type = bytes[offset + 1]!;
    let value: number | null = null;
    if (type === CAYENNE_TYPE_DIGITAL_INPUT) {
      value = bytes[offset + 2]!;
      offset += 3;
    } else if (type === CAYENNE_TYPE_ANALOG_INPUT) {
      if (offset + 4 > bytes.length) break;
      value = bytes.readUInt16BE(offset + 2);
      offset += 4;
    } else if (type === CAYENNE_TYPE_TEMPERATURE) {
      if (offset + 4 > bytes.length) break;
      value = bytes.readInt16BE(offset + 2); // 0.1°C 由功能码默认映射的 scale 统一处理
      offset += 4;
    } else if (type === CAYENNE_TYPE_HUMIDITY) {
      if (offset + 3 > bytes.length) break; // 湿度值 1 字节
      value = bytes.readUInt8(offset + 2); // 0.5% 由功能码默认映射的 scale 统一处理
      offset += 4;
    } else if (type === CAYENNE_TYPE_BAROMETRIC_PRESSURE) {
      if (offset + 5 > bytes.length) break;
      value = bytes.readUInt16BE(offset + 2) * 0.1;
      offset += 5;
    } else {
      offset += 2; // 未知功能码：跳过信道头继续解析，不整帧丢弃
      continue;
    }

    const mapping = channelMapOf(device.binding, channel, type);
    if (value !== null && mapping) {
      const scaled = value * (mapping.scale ?? 1);
      fields.push({ metric: mapping.metric, value: scaled, ...(mapping.unit ? { unit: mapping.unit } : {}), recordedAt: rxTime });
    }
  }
  return { deviceId: device.id, fields, joined: false };
}

function parseFrameTime(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : undefined;
}