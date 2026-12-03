import { isJobCommandType } from "@agri/contracts";
import { diffAlarmWord, type AlarmBitChange } from "./alarm-word.js";
import { fieldGatewayProtocols, getModbusProfile, isPlcProtocol, readModbusBinding } from "./device-binding.js";
import type { ModbusBinding } from "./device-binding.js";
import { ModbusRtuClient } from "./modbus-rtu.js";
import { ModbusTcpClient, combineUint32 } from "./modbus-tcp.js";
import { DEFAULT_TENANT } from "./device.repository.js";
import type { Device, DeviceRepository } from "./device.repository.js";
import type { MqttConfigCipher } from "./mqtt-config.js";
import { createPlcClient, plcMeterFor } from "./plc-clients.js";
import type { PlcClientLike } from "./plc-clients.js";
import { getPlcProfile, readPlcConfig } from "./plc-binding.js";
import type { PlcDeviceConfig, PlcMeter, PlcPoint } from "./plc-binding.js";

/**
 * 现场协议网关：把控制指令落到 Modbus TCP 的执行机构上。
 *
 * 平台原本只有一条下发路——指令躺在 control-service 的队列里，等设备自己回调
 * `/device/dispatch` 与 `/device/receipt`。泵、阀、水肥机这些真正在执行动作的从站不会回调：
 * Modbus 里主站问、从站答，从站永远不主动说话。所以这一侧必须由平台开口：
 * 网关按设备轮询 `/device/pending`，领到指令后写线圈，再回读运行/故障反馈把状态推到底。
 *
 * 状态机仍然是唯一的账本：网关只是又一个回执方，走的是与设备回调完全相同的两个接口，
 * 因此人工回填、超时收口、结单事件都不需要为它改口径。
 *
 * 「开多久」只认指令里已有的权威数值，不猜：
 * - 水肥指令在入队时带上由分区参数现算的 `parameters.plan`（时长 + 计划水量）；
 * - 其它指令可显式给 `parameters.durationMin`；
 * - 两个都没有就不碰硬件，直接 FAILED 说清原因——把阀门开到一个没人规定的时刻再收，
 *   比拒绝执行更危险。
 * 计量口径：有累计寄存器时按计划水量提前收口，且回执上报**作业期间的增量**而非表计读数；
 * 网关重启后拿不到基线，就只报时长，水量留给控制侧按方案回退，不拿累计读数冒充用量。
 */

/** 保留旧常量供既有调用方判断；实际网关按驱动目录扫描全部现场协议 */
export const FIELD_GATEWAY_PROTOCOL = "MODBUS_TCP";

/** control-service 缺省地址，与网关服务的 `CONTROL_SERVICE_URL` 同一口径 */
export const DEFAULT_CONTROL_BASE_URL = "http://127.0.0.1:3008";

/** 轮询间隔缺省值：现场阀门动作以分钟计，五秒一轮足够跟上，又不会把从站问爆 */
export const DEFAULT_FIELD_GATEWAY_INTERVAL_MS = 5_000;

/** control-service HTTP 调用超时，避免一台设备或服务挂起阻塞其它设备的急停 */
export const DEFAULT_CONTROL_TIMEOUT_MS = 5_000;
/** 回执 result 里作业量的键名按计量单位取，灌溉的立方米正是下游要的那个字段 */
const METER_RESULT_KEY: Record<PlcMeter["unit"], string> = {
  "m³": "waterVolumeM3",
  // 剖面量出的是出液升数；投肥量（千克）需要料液密度，平台没有这个权威值，因此不换算成 kg
  L: "fertilizerLiters",
};

/** 指令的最小可读形状（control-service 的 CommandView 在本服务里只用到这些字段） */
export interface FieldCommand {
  id: string;
  deviceId: string;
  type: string;
  status: "QUEUED" | "SENT" | "ACKED" | "PAUSED" | "DONE" | "FAILED";
  /** 归属地块，电子围栏（B4）据此校验设备绑定地块与指令地块一致 */
  plotCode?: string;
  parameters: Record<string, unknown>;
  sentAt?: string;
  ackedAt?: string;
  pausedAt?: string;
  resumedAt?: string;
  result?: Record<string, unknown>;
  createdAt: string;
}

/** 网关判一次作业何时收口所需的执行包络 */
interface JobSpec {
  /** 时长上限（分钟），到时即关阀收口 */
  durationMin?: number;
  /** 计划作业量（与剖面计量单位同量纲），先于时长达成即收口 */
  targetVolume?: number;
  /** 急停：不看计划量也不看时长，只等「停到位」 */
  stopOnly: boolean;
}

export interface FieldGatewayOptions {
  devices: DeviceRepository;
  /** 台账租户，与设备服务同一个进程配置 */
  tenantId?: string;
  controlBaseUrl?: string;
  /** 设备回调共享凭证（DEVICE_CALLBACK_TOKEN）；未配置时按 control-service 的用户身份通道放行 */
  deviceToken?: string;
  intervalMs?: number;
  /** control-service HTTP 超时（毫秒），缺省 5 秒 */
  controlTimeoutMs?: number;
  /** HTTP 注入点，测试用；缺省取全局 fetch */
  fetchImpl?: typeof fetch;
  /** Modbus 客户端注入点，测试用 */
  clientFor?: (device: Device, binding: ModbusBinding) => ModbusClientLike;
  /** PLC 客户端注入点，测试用；缺省按设备连接配置建立真实协议连接 */
  plcClientFor?: (device: Device, config: PlcDeviceConfig) => PlcClientLike | Promise<PlcClientLike>;
  /** MQTT 配置加密器，同时用于解密 PLC 的 OPC UA 登录密码 */
  configCipher?: MqttConfigCipher;
  /** 单条指令执行失败的回调，缺省只在控制台留一行；不影响其它设备与其它指令 */
  onError?: (device: Device, command: FieldCommand, error: Error) => void;
  now?: () => number;
  /** MQTT 指令下发（A2）：领取指令后向设备 command topic 补发一条，与 Modbus 线圈下发并存；缺省不发 */
  publishCommand?: ((deviceNo: string, command: unknown) => void) | undefined;
  /** 报警字变化回调：某位 0→1/1→0 时触发，供上层转告警/消息；缺省在控制台留一行 */
  onAlarmChange?: (device: Device, change: AlarmBitChange) => void;
}

/** 网关用到的 Modbus 主站能力，`ModbusTcpClient` 的子集，便于测试替身 */
export interface ModbusClientLike {
  readDiscreteInputs(address: number, quantity: number): Promise<boolean[]>;
  readHoldingRegisters(address: number, quantity: number): Promise<number[]>;
  writeCoil(address: number, on: boolean): Promise<void>;
  /** 写多个保持寄存器（校时用）；替身可不实现，写时间时会降级为「无点位写入」 */
  writeRegisters?(address: number, values: number[]): Promise<void>;
  close(): Promise<void>;
}

interface FieldProfile {
  switchPoint: PlcPoint;
  switchLabel: string;
  runFeedbackPoint: PlcPoint;
  faultPoint: PlcPoint;
  faultLabel: string;
  meter: (PlcMeter & { point: PlcPoint }) | null;
  /** 报警字（可选）：离散输入起始地址与位数，用于按位异或检测报警位变化 */
  alarmWord: { point: PlcPoint; bits: number } | null;
  /** 校时点位（可选）：保持寄存器起始地址，SYNC_TIME 把当前时间写入 */
  timePoint: PlcPoint | null;
}

interface FieldClientLike {
  writeBoolean(point: PlcPoint, value: boolean): Promise<void>;
  readBoolean(point: PlcPoint): Promise<boolean>;
  readMeter(point: PlcPoint, meter: PlcMeter): Promise<number>;
  /** 读报警字：从起始离散输入读 bits 位打包成 bitmask */
  readAlarmWord(point: PlcPoint, bits: number): Promise<number>;
  /** 写设备时间（秒级时间戳）：返回写入的时间戳，无可写点位时返回 null 表示降级确认 */
  writeTime(point: PlcPoint, epochSec: number): Promise<number | null>;
  close(): Promise<void>;
}

class ModbusFieldClient implements FieldClientLike {
  constructor(private readonly client: ModbusClientLike) {}

  async writeBoolean(point: PlcPoint, value: boolean): Promise<void> {
    await this.client.writeCoil(Number(point), value);
  }

  async readBoolean(point: PlcPoint): Promise<boolean> {
    const bits = await this.client.readDiscreteInputs(Number(point), 1);
    return bits[0] ?? false;
  }

  async readMeter(point: PlcPoint, meter: PlcMeter): Promise<number> {
    const words = await this.client.readHoldingRegisters(Number(point), 2);
    const high = meter.wordOrder === "HIGH_FIRST" ? (words[0] ?? 0) : (words[1] ?? 0);
    const low = meter.wordOrder === "HIGH_FIRST" ? (words[1] ?? 0) : (words[0] ?? 0);
    return combineUint32(high, low) * meter.scale;
  }

  async readAlarmWord(point: PlcPoint, bits: number): Promise<number> {
    const inputs = await this.client.readDiscreteInputs(Number(point), bits);
    let word = 0;
    for (let bit = 0; bit < bits; bit += 1) if (inputs[bit]) word |= 1 << bit;
    return word >>> 0;
  }

  async writeTime(point: PlcPoint, epochSec: number): Promise<number | null> {
    // 无写寄存器能力的替身/主站降级为「无点位写入」，调用方据此仅确认不落值
    if (!this.client.writeRegisters) return null;
    const seconds = Math.max(0, Math.floor(epochSec)) >>> 0;
    const high = (seconds >>> 16) & 0xffff;
    const low = seconds & 0xffff;
    await this.client.writeRegisters(Number(point), [high, low]);
    return seconds;
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

class PlcFieldClient implements FieldClientLike {
  constructor(private readonly client: PlcClientLike) {}

  writeBoolean(point: PlcPoint, value: boolean): Promise<void> {
    return this.client.writeBoolean(point, value);
  }

  readBoolean(point: PlcPoint): Promise<boolean> {
    return this.client.readBoolean(point);
  }

  readMeter(point: PlcPoint, meter: PlcMeter): Promise<number> {
    return this.client.readMeter(point, meter);
  }

  async readAlarmWord(): Promise<number> {
    // PLC 驱动暂无多报警字读取通道，返回 0 表示不参与报警字异或
    return 0;
  }

  async writeTime(): Promise<number | null> {
    // PLC 驱动暂无通用校时写点通道，降级为确认不落值
    return null;
  }

  close(): Promise<void> {
    return this.client.close();
  }
}

/** 执行现场状态；启动时间与计量基线同时写入 ACKED result，进程重启后可保守重建 */
interface JobState {
  startedAtMs: number;
  /** 已累计的暂停时长；当前暂停区间单独记在 pausedAtMs */
  pausedMs: number;
  pausedAtMs: number | null;
  /** 写入时刻的累计计数原始值，null 表示这台设备没有计量或网关重启后没赶上取基线 */
  baselineCounts: number | null;
}

type StopResolution = "FAILED" | "DONE" | "CONTINUE";

interface StopIntent {
  reason: string;
  at: string;
  resolution: StopResolution;
  message?: string;
  persisted: boolean;
}

interface ApiEnvelope<T> {
  code: string;
  message: string;
  data: T;
}

/** control-service 设备通道的最小客户端：只认队列、领取、回执三件事 */
class ControlChannel {
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly baseUrl: string,
    private readonly tenantId: string,
    deviceToken: string | undefined,
    fetchImpl?: typeof fetch,
    private readonly timeoutMs = DEFAULT_CONTROL_TIMEOUT_MS,
  ) {
    this.fetchImpl = fetchImpl ?? fetch;
    this.headers = { "content-type": "application/json", "x-tenant-id": tenantId, ...(deviceToken ? { "x-device-token": deviceToken } : {}) };
  }

  private readonly headers: Record<string, string>;

  private async call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}${path}`;
    const response = await this.fetchImpl(url, { method, headers: this.headers, signal: AbortSignal.timeout(this.timeoutMs), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const payload = (await response.json().catch(() => null)) as ApiEnvelope<T> | null;
    if (!response.ok || !payload || payload.code !== "OK") {
      throw new Error(`控制服务 ${path} 失败：${response.status} ${payload?.message ?? "无响应体"}`);
    }
    return payload.data;
  }

  async pending(deviceId: string): Promise<FieldCommand[]> {
    const page = await this.call<{ items: FieldCommand[] }>("GET", `/api/v1/control/device/pending?deviceId=${encodeURIComponent(deviceId)}`);
    return page.items;
  }

  dispatch(commandId: string, deviceId: string): Promise<unknown> {
    return this.call("POST", "/api/v1/control/device/dispatch", { commandId, deviceId });
  }

  receipt(commandId: string, deviceId: string, status: "ACKED" | "DONE" | "FAILED", message: string, result?: Record<string, unknown>, at?: string): Promise<unknown> {
    return this.call("POST", "/api/v1/control/device/receipt", {
      commandId,
      deviceId,
      status,
      message,
      ...(result === undefined ? {} : { result }),
      ...(at === undefined ? {} : { at }),
    });
  }
}

/** 从指令参数里取执行包络；算不出收口条件时返回 undefined，调用方据此拒绝动硬件 */
function jobSpecOf(command: FieldCommand): JobSpec | undefined {
  if (command.type === "ESTOP" || command.type === "POWER_OFF") return { stopOnly: true };
  const parameters = command.parameters ?? {};
  const plan = parameters.plan;
  const planRecord = plan && typeof plan === "object" && !Array.isArray(plan) ? (plan as Record<string, unknown>) : {};
  const positive = (value: unknown): number | undefined => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  };
  const durationMin = positive(parameters.durationMin) ?? positive(planRecord.totalDurationMin);
  const targetVolume = positive(planRecord.totalWaterVolume);
  // 只给目标水量而没有硬时长上限的旧指令不得启动；已在途的旧指令由 execute 先停并确认。
  if (durationMin === undefined && targetVolume !== undefined) return undefined;
  if (durationMin === undefined && targetVolume === undefined) return undefined;
  return {
    stopOnly: false,
    ...(durationMin === undefined ? {} : { durationMin }),
    ...(targetVolume === undefined ? {} : { targetVolume }),
  };
}

export class FieldGateway {
  private readonly devices: DeviceRepository;
  private readonly tenantId: string;
  private readonly channel: ControlChannel;
  private readonly intervalMs: number;
  private readonly clientFor: (device: Device, binding: ModbusBinding) => ModbusClientLike;
  private readonly plcClientFor: (device: Device, config: PlcDeviceConfig) => PlcClientLike | Promise<PlcClientLike>;
  private readonly configCipher: MqttConfigCipher | undefined;
  private readonly onError: (device: Device, command: FieldCommand, error: Error) => void;
  private readonly now: () => number;
  private readonly publishCommand: ((deviceNo: string, command: unknown) => void) | undefined;
  private readonly clients = new Map<string, FieldClientLike>();
  private readonly clientSignatures = new Map<string, string>();
  private readonly jobs = new Map<string, JobState>();
  /** 每台设备上一次的报警字，用于按位异或求变化位 */
  private readonly alarmWords = new Map<string, number>();
  private readonly onAlarmChange: (device: Device, change: AlarmBitChange) => void;
  private readonly stopIntents = new Map<string, StopIntent>();
  private readonly activeDevices = new Map<string, Promise<void>>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(options: FieldGatewayOptions) {
    this.devices = options.devices;
    this.tenantId = options.tenantId?.trim() || process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
    const configuredTimeout = options.controlTimeoutMs ?? Number(process.env.CONTROL_HTTP_TIMEOUT_MS ?? DEFAULT_CONTROL_TIMEOUT_MS);
    this.channel = new ControlChannel(
      options.controlBaseUrl?.trim() || process.env.CONTROL_SERVICE_URL?.trim() || DEFAULT_CONTROL_BASE_URL,
      this.tenantId,
      options.deviceToken ?? process.env.DEVICE_CALLBACK_TOKEN,
      options.fetchImpl,
      Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : DEFAULT_CONTROL_TIMEOUT_MS,
    );
    this.intervalMs = Math.max(500, Number(options.intervalMs ?? process.env.FIELD_GATEWAY_INTERVAL_MS ?? DEFAULT_FIELD_GATEWAY_INTERVAL_MS) || DEFAULT_FIELD_GATEWAY_INTERVAL_MS);
    this.clientFor =
      options.clientFor ??
      ((device, binding) => {
        if (device.protocol === "MODBUS_RTU" || binding.serialPort) {
          if (!binding.serialPort) throw new Error("Modbus RTU 设备缺少串口参数（serialPort）");
          return new ModbusRtuClient({
            serialPort: binding.serialPort,
            ...(binding.baudRate !== undefined ? { baudRate: binding.baudRate } : {}),
            ...(binding.dataBits !== undefined ? { dataBits: binding.dataBits } : {}),
            ...(binding.parity !== undefined ? { parity: binding.parity } : {}),
            ...(binding.stopBits !== undefined ? { stopBits: binding.stopBits } : {}),
            unitId: binding.unitId,
            timeoutMs: binding.timeoutMs,
          });
        }
        return new ModbusTcpClient({ host: binding.host!, port: binding.port!, unitId: binding.unitId, timeoutMs: binding.timeoutMs });
      });
    this.plcClientFor = options.plcClientFor ?? ((_device, config) => createPlcClient(config, this.configCipher));
    this.configCipher = options.configCipher;
    this.onError = options.onError ?? ((device, command, error) => console.warn(`[field-gateway] ${device.deviceNo} 指令 ${command.id} 失败：${error.message}`));
    this.now = options.now ?? Date.now;
    this.publishCommand = options.publishCommand;
    this.onAlarmChange = options.onAlarmChange ?? ((device, change) => console.warn(`[field-gateway] ${device.deviceNo} 报警位 ${change.bit} ${change.active ? "触发" : "解除"}`));
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick().catch((error) => console.warn(`[field-gateway] 轮询失败：${String(error)}`)), this.intervalMs);
    // 立刻跑一轮，否则启动后第一秒内下发的指令要等到下个周期才被看见
    void this.tick().catch((error) => console.warn(`[field-gateway] 轮询失败：${String(error)}`));
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await Promise.allSettled([...this.activeDevices.values()]);
    await this.closeClients();
  }

  /** 释放全部现场连接：网关重启或测试收尾时调用，别留半开的 socket */
  async closeClients(): Promise<void> {
    const clients = [...this.clients.values()];
    this.clients.clear();
    this.clientSignatures.clear();
    await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
  }

  /** 一台设备的连接复用；出错后由调用方丢弃重建 */
  private async context(device: Device): Promise<{ client: FieldClientLike; profile: FieldProfile }> {
    if (!isPlcProtocol(device.protocol) && device.protocol !== "LORAWAN") {
      const binding = readModbusBinding(device.binding as ModbusBinding | null | undefined, device.type);
      const signature = JSON.stringify({ protocol: device.protocol, binding });
      const cached = this.clients.get(device.id);
      if (cached && this.clientSignatures.get(device.id) === signature) {
        const selected = getModbusProfile(binding.profile);
        return {
          client: cached,
          profile: {
            switchPoint: selected.switchCoil,
            switchLabel: hex(selected.switchCoil),
            runFeedbackPoint: selected.runFeedbackInput,
            faultPoint: selected.faultInput,
            faultLabel: hex(selected.faultInput),
            meter: selected.meter ? { ...selected.meter, dataType: "UINT32", point: selected.meter.register } : null,
            alarmWord: binding.alarmWord ? { point: binding.alarmWord.point, bits: binding.alarmWord.bits } : null,
            timePoint: binding.timePoint !== undefined ? binding.timePoint : null,
          },
        };
      }
      if (cached) await cached.close().catch(() => undefined);
      const client = new ModbusFieldClient(this.clientFor(device, binding));
      this.clients.set(device.id, client);
      this.clientSignatures.set(device.id, signature);
      const selected = getModbusProfile(binding.profile);
      return {
        client,
        profile: {
          switchPoint: selected.switchCoil,
          switchLabel: hex(selected.switchCoil),
          runFeedbackPoint: selected.runFeedbackInput,
          faultPoint: selected.faultInput,
          faultLabel: hex(selected.faultInput),
          meter: selected.meter ? { ...selected.meter, dataType: "UINT32", point: selected.meter.register } : null,
          alarmWord: binding.alarmWord ? { point: binding.alarmWord.point, bits: binding.alarmWord.bits } : null,
          timePoint: binding.timePoint !== undefined ? binding.timePoint : null,
        },
      };
    }
    if (device.protocol === "LORAWAN") throw new Error("LoRa 上行设备不经现场网关，请走 lora-uplink 上行链路");
    const config = readPlcConfig(device.protocol, device.plc, device.type, this.configCipher);
    const selected = getPlcProfile(device.protocol, config.profile);
    const signature = JSON.stringify({ protocol: device.protocol, config });
    let client = this.clients.get(device.id);
    if (client && this.clientSignatures.get(device.id) !== signature) {
      await client.close().catch(() => undefined);
      this.clients.delete(device.id);
      this.clientSignatures.delete(device.id);
      client = undefined;
    }
    if (!client) {
      client = new PlcFieldClient(await this.plcClientFor(device, config));
      this.clients.set(device.id, client);
      this.clientSignatures.set(device.id, signature);
    }
    const meter = plcMeterFor(config);
    return {
      client,
      profile: {
        switchPoint: config.switchPoint,
        switchLabel: String(config.switchPoint),
        runFeedbackPoint: config.runFeedbackPoint,
        faultPoint: config.faultPoint,
        faultLabel: String(config.faultPoint),
        meter: meter ? { ...meter, point: config.meterPoint! } : null,
        alarmWord: null,
        timePoint: null,
      },
    };
  }

  /**
   * 轮询一轮：取全部现场协议设备，逐台把在途指令往前推一步。
   * 一轮里每条指令至多推进一步（写入或结单），因此同一个指令不会既写线圈又立刻结单。
   * 单台设备的台账问题（缺连接、剖面写错）只影响它自己，不把整轮带走。
   */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const devices = await this.devices.list(this.tenantId, { protocols: fieldGatewayProtocols() });
      await Promise.all(devices.map((device) => this.tickDevice(device)));
    } finally {
      this.ticking = false;
    }
  }

  private tickDevice(device: Device): Promise<void> {
    const running = this.activeDevices.get(device.id);
    if (running) return running;
    const task = this.processDevice(device).finally(() => {
      if (this.activeDevices.get(device.id) === task) this.activeDevices.delete(device.id);
    });
    this.activeDevices.set(device.id, task);
    return task;
  }

  private async processDevice(device: Device): Promise<void> {
    try {
      const commands = await this.channel.pending(device.id);
      for (const command of commands) {
        let client: FieldClientLike | undefined;
        try {
          const context = await this.context(device);
          client = context.client;
          await this.execute(device, context.client, context.profile, command, commands);
          // 上报即在线：网关成功与设备交互（写线圈/读反馈/收口回执）即点亮在线，
          // Modbus 设备不主动上报，平台侧只能从主站交互感知活跃——与 MQTT/拉取口径一致
          await this.devices.markActive(this.tenantId, device.id, new Date().toISOString()).catch(() => undefined);
        } catch (error) {
          await client?.close().catch(() => undefined);
          this.clients.delete(device.id);
          this.clientSignatures.delete(device.id);
          this.onError(device, command, error instanceof Error ? error : new Error(String(error)));
        }
      }
    } catch (error) {
      this.onError(device, { id: "", deviceId: device.id, type: "", status: "QUEUED", parameters: {}, createdAt: "" }, error instanceof Error ? error : new Error(String(error)));
    }
  }

  private async execute(device: Device, client: FieldClientLike, profile: FieldProfile, command: FieldCommand, pending: FieldCommand[]): Promise<void> {
    // 报警字观测：连上设备就读一次报警字，按位异或出变化位上报（不替代单故障位收口，是叠加信号）
    await this.observeAlarms(device, client, profile);
    // 校时：把当前时间写入设备校时点位（若配置），无点位则直接确认，放主流程最前、不占作业包络
    if (command.type === "SYNC_TIME") {
      await this.executeSyncTime(device, client, profile, command);
      return;
    }
    if (command.type === "PAUSE" || command.type === "RESUME") {
      await this.executeLinkedControl(device, client, profile, command, pending);
      return;
    }
    const spec = jobSpecOf(command);
    const stopIntent = this.stopIntentOf(command);
    if (stopIntent) {
      if (!await this.stopAndConfirm(device, client, profile, command, stopIntent.reason, stopIntent.resolution, stopIntent.message)) return;
      if (stopIntent.resolution === "FAILED") {
        this.jobs.delete(command.id);
        await this.channel.receipt(
          command.id,
          command.deviceId,
          "FAILED",
          stopIntent.message ?? `${stopIntent.reason}；已关闭启停点位并确认停止`,
          withoutStopIntent(command.result),
        );
        return;
      }
      if (stopIntent.resolution === "DONE") {
        if (!spec) {
          await this.channel.receipt(command.id, command.deviceId, "FAILED", "停止保护已确认，但指令缺少作业包络", withoutStopIntent(command.result));
          return;
        }
        await this.finishJob(device, client, profile, command, spec, true);
        return;
      }
      await this.clearStopIntent(command);
      if (command.status === "QUEUED" || command.status === "SENT") {
        await this.channel.receipt(command.id, command.deviceId, "FAILED", "停止保护已确认，但指令尚未进入可继续执行的状态", withoutStopIntent(command.result));
        return;
      }
    }
    // 作业联锁与电子围栏（B4）：作业类指令执行前先过安全校验，判不过直接失败收口，不碰硬件。
    // 控制类指令（急停/断电/暂停等）不受此约束——它们是对在途作业的处置动作，急停必须能下达。
    if (isJobCommandType(command.type)) {
      if (device.status === "OFFLINE") {
        await this.channel.receipt(command.id, command.deviceId, "FAILED", "设备离线（作业联锁）：设备未在线，禁止执行作业指令", withoutStopIntent(command.result));
        return;
      }
      if (device.plotCode && command.plotCode && device.plotCode !== command.plotCode) {
        await this.channel.receipt(command.id, command.deviceId, "FAILED", `电子围栏拦截：指令地块 ${command.plotCode} 与设备绑定地块 ${device.plotCode} 不一致`, withoutStopIntent(command.result));
        return;
      }
    }
    // 判不出收口条件就不领取、不碰硬件：QUEUED 可以直接收口成 FAILED，
    // 先把指令领成 SENT 再失败，等于把「没人规定开多久」的责任推给超时收口
    if (!spec) {
      // 上游算不出包络时会写明原因（处方缺面积、施肥缺定额、越限只带阈值），照实回给台账
      const blocked = command.parameters?.envelopeBlocked;
      const reason = typeof blocked === "string" && blocked.trim() !== "" ? blocked : "指令未给出作业时长或计划作业量，现场网关不猜该开多久";
      if (command.status !== "QUEUED") {
        const message = `${reason}；已关闭启停点位并确认停止`;
        if (await this.stopAndConfirm(device, client, profile, command, reason, "FAILED", message)) {
          await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
        }
        return;
      }
      await this.channel.receipt(command.id, command.deviceId, "FAILED", reason);
      return;
    }
    if (command.status === "QUEUED") {
      await this.channel.dispatch(command.id, command.deviceId);
      // MQTT 指令通道（A2）：与 Modbus 线圈下发并存，领取后补发一条给订阅 command topic 的设备
      this.publishCommand?.(device.deviceNo, command);
      await this.startJob(device, client, profile, command, spec);
      return;
    }
    if (command.status === "SENT") {
      // 上一轮领取后没写成功（掉线、从站忙）：重发一次线圈写入，Modbus 的写线圈本身可重复执行
      await this.startJob(device, client, profile, command, spec);
      return;
    }
    if (command.status === "ACKED") {
      await this.finishJob(device, client, profile, command, spec);
    }
  }

  private async executeLinkedControl(device: Device, client: FieldClientLike, profile: FieldProfile, command: FieldCommand, pending: FieldCommand[]): Promise<void> {
    const stopIntent = this.stopIntentOf(command);
    if (stopIntent) {
      if (!await this.stopAndConfirm(device, client, profile, command, stopIntent.reason, stopIntent.resolution, stopIntent.message)) return;
      await this.channel.receipt(
        command.id,
        command.deviceId,
        "FAILED",
        stopIntent.message ?? `${stopIntent.reason}；已关闭启停点位并确认停止，禁止${command.type === "RESUME" ? "恢复运行" : "继续执行"}`,
        withoutStopIntent(command.result),
      );
      return;
    }
    const targetId = typeof command.parameters?.targetCommandId === "string" ? command.parameters.targetCommandId : "";
    const target = pending.find((item) => item.id === targetId && item.deviceId === command.deviceId);
    const expected = command.type === "PAUSE" ? ["SENT", "ACKED", "PAUSED"] : ["PAUSED", "ACKED"];
    if (!target || !expected.includes(target.status)) {
      await this.channel.receipt(command.id, command.deviceId, "FAILED", `目标指令不存在或当前状态为 ${target?.status ?? "不存在"}，无法${command.type === "PAUSE" ? "暂停" : "恢复"}`);
      return;
    }
    if (command.status === "QUEUED") await this.channel.dispatch(command.id, command.deviceId);
    if (command.status !== "QUEUED" && command.status !== "SENT" && command.status !== "ACKED") {
      await this.channel.receipt(command.id, command.deviceId, "FAILED", `联动指令状态 ${command.status} 不支持现场执行`);
      return;
    }

    const previousAt = command.type === "PAUSE" ? target.resumedAt : target.pausedAt;
    const previousMs = previousAt === undefined ? NaN : Date.parse(previousAt);
    const targetStopIntent = this.stopIntentOf(target);
    if (targetStopIntent && targetStopIntent.resolution !== "CONTINUE") {
      if (!await this.stopAndConfirm(device, client, profile, target, targetStopIntent.reason, targetStopIntent.resolution, targetStopIntent.message)) return;
      if (targetStopIntent.resolution === "FAILED") {
        await this.channel.receipt(target.id, target.deviceId, "FAILED", targetStopIntent.message ?? `${targetStopIntent.reason}；已确认停止`, withoutStopIntent(target.result));
      }
      await this.channel.receipt(command.id, command.deviceId, "FAILED", "目标指令处于停止保护状态，禁止暂停或恢复运行", withoutStopIntent(command.result));
      return;
    }
    const state = this.jobs.get(targetId) ?? restoredJobState(target, this.now());
    this.jobs.set(targetId, state);
    const atMs = Math.max(this.now(), Number.isFinite(previousMs) ? previousMs + 1 : 0);
    const at = new Date(atMs).toISOString();
    if (command.type === "PAUSE") {
      if (!await this.stopAndConfirm(device, client, profile, target, "暂停指令", "CONTINUE")) return;
      await this.clearStopIntent(target);
      if (state.pausedAtMs === null) state.pausedAtMs = atMs;
      await this.channel.receipt(command.id, command.deviceId, "DONE", "已关闭启停点位并确认停止，暂停指令完成", undefined, at);
      return;
    }

    if (targetStopIntent) {
      if (!await this.stopAndConfirm(device, client, profile, target, targetStopIntent.reason, targetStopIntent.resolution, targetStopIntent.message)) return;
      await this.clearStopIntent(target);
    }
    if (await this.isFaulted(client, profile)) {
      if (await this.stopAndConfirm(device, client, profile, command, "设备故障，禁止恢复运行", "FAILED", `设备故障输入置位（${profile.faultLabel}），已关闭启停点位并确认停止，禁止恢复运行`)) {
        await this.channel.receipt(command.id, command.deviceId, "FAILED", `设备故障输入置位（${profile.faultLabel}），已关闭启停点位并确认停止，禁止恢复运行`, withoutStopIntent(command.result));
      }
      return;
    }
    await client.writeBoolean(profile.switchPoint, true);
    if (state.pausedAtMs !== null) {
      state.pausedMs += Math.max(0, atMs - state.pausedAtMs);
      state.pausedAtMs = null;
    }
    await this.channel.receipt(command.id, command.deviceId, "DONE", "已写入启停点位，恢复指令完成", undefined, at);
  }

  /** 关停点位并回读运行反馈；没有确认停机就绝不把原指令报成终态 */
  private async stopAndConfirm(
    device: Device,
    client: FieldClientLike,
    profile: FieldProfile,
    command: FieldCommand,
    reason: string,
    resolution: StopResolution = "CONTINUE",
    message?: string,
  ): Promise<boolean> {
    let intent = this.stopIntentOf(command);
    if (!intent) {
      intent = { reason, at: new Date(this.now()).toISOString(), resolution, ...(message === undefined ? {} : { message }), persisted: false };
      this.stopIntents.set(command.id, intent);
    }
    const persisted = await this.persistStopIntent(device, command, intent);
    try {
      await client.writeBoolean(profile.switchPoint, false);
      const running = await client.readBoolean(profile.runFeedbackPoint);
      if (!running) {
        if (!persisted) return false;
        this.stopIntents.delete(command.id);
        return true;
      }
      this.onError(device, command, new Error(`${reason}：已写关停点位，但运行反馈仍为真`));
      return false;
    } catch (error) {
      this.onError(device, command, new Error(`${reason}：关停或反馈确认失败：${error instanceof Error ? error.message : String(error)}`));
      return false;
    }
  }

  private stopIntentOf(command: FieldCommand): StopIntent | undefined {
    const cached = this.stopIntents.get(command.id);
    if (cached) {
      if (command.result?.stopRequired === true) cached.persisted = true;
      return cached;
    }
    if (command.result?.stopRequired !== true) return undefined;
    const reason = typeof command.result.stopReason === "string" && command.result.stopReason.trim() !== "" ? command.result.stopReason : "关停未确认";
    const rawAt = typeof command.result.stopRequiredAt === "string" ? Date.parse(command.result.stopRequiredAt) : NaN;
    const at = Number.isFinite(rawAt) ? command.result.stopRequiredAt as string : new Date(this.now()).toISOString();
    const rawResolution = command.result.stopResolution;
    const resolution: StopResolution = rawResolution === "FAILED" || rawResolution === "DONE" || rawResolution === "CONTINUE"
      ? rawResolution
      : command.type === "ESTOP" || command.type === "POWER_OFF"
        ? "DONE"
        : command.status === "QUEUED" || command.status === "SENT" ? "FAILED" : "CONTINUE";
    const message = typeof command.result.stopMessage === "string" ? command.result.stopMessage : undefined;
    const intent: StopIntent = { reason, at, resolution, ...(message === undefined ? {} : { message }), persisted: true };
    this.stopIntents.set(command.id, intent);
    return intent;
  }

  private async persistStopIntent(device: Device, command: FieldCommand, intent: StopIntent): Promise<boolean> {
    if (intent.persisted) return true;
    const result = stopResult(command.result, intent);
    if (result.startedAt === undefined) result.startedAt = new Date(startedAtMs(command)).toISOString();
    try {
      await this.channel.receipt(command.id, command.deviceId, "ACKED", `${intent.reason}：停止保护意图已持久化`, result, intent.at);
      intent.persisted = true;
      command.status = "ACKED";
      command.ackedAt ??= intent.at;
      command.result = result;
      return true;
    } catch (error) {
      this.onError(device, command, new Error(`${intent.reason}：停止保护意图持久化失败：${error instanceof Error ? error.message : String(error)}`));
      return false;
    }
  }

  private async clearStopIntent(command: FieldCommand): Promise<void> {
    const intent = this.stopIntentOf(command);
    if (!intent) return;
    const result = withoutStopIntent(command.result);
    try {
      await this.channel.receipt(command.id, command.deviceId, "ACKED", "运行反馈已确认停止，清除停止保护", result, intent.at);
      this.stopIntents.delete(command.id);
      command.result = result;
    } catch (error) {
      this.stopIntents.set(command.id, { ...intent, persisted: command.result?.stopRequired === true });
      throw error;
    }
  }

  /** 第二步：写入启停点位，读一眼故障输入，没问题就报「设备已接收」 */
  private async startJob(device: Device, client: FieldClientLike, profile: FieldProfile, command: FieldCommand, spec: JobSpec): Promise<void> {
    const on = !spec.stopOnly;
    const startedAt = this.now();
    const previous = this.jobs.get(command.id) ?? restoredJobState(command, startedAt);
    let hardwareReady = false;
    try {
      await client.writeBoolean(profile.switchPoint, on);
      const faulted = await this.isFaulted(client, profile);
      if (faulted) {
        const message = `设备故障输入置位（${profile.faultLabel}），已关闭启停点位并确认停止`;
        if (await this.stopAndConfirm(device, client, profile, command, "启动后检测到设备故障", "FAILED", message)) {
          this.jobs.delete(command.id);
          hardwareReady = true;
          await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
        }
        return;
      }
      let baselineCounts = previous.baselineCounts;
      if (!spec.stopOnly && profile.meter && baselineCounts === null) {
        baselineCounts = (await this.readMeterValue(client, profile.meter, null)) ?? null;
      }
      this.jobs.set(command.id, { ...previous, startedAtMs: previous.startedAtMs || startedAt, baselineCounts });
      hardwareReady = true;
      if (command.status !== "ACKED") {
        await this.channel.receipt(
          command.id,
          command.deviceId,
          "ACKED",
          `已写入${on ? "启" : "停"}点位 ${profile.switchLabel}`,
          { startedAt: new Date(this.jobs.get(command.id)!.startedAtMs).toISOString(), meterBaselineCounts: baselineCounts },
        );
      }
    } catch (error) {
      if (!hardwareReady) {
        const detail = error instanceof Error ? error.message : String(error);
        const message = `启动或基线读取失败，已关闭启停点位并确认停止：${detail}`;
        if (await this.stopAndConfirm(device, client, profile, command, `启动或基线读取失败：${detail}`, "FAILED", message)) {
          this.jobs.delete(command.id);
          await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
        }
      }
      throw error;
    }
  }

  /** 第三步：读反馈判收口，够了就关点位并带上实测作业量结单 */
  private async finishJob(device: Device, client: FieldClientLike, profile: FieldProfile, command: FieldCommand, spec: JobSpec, stopConfirmed = false): Promise<void> {
    const state = this.jobs.get(command.id) ?? restoredJobState(command, this.now());
    this.jobs.set(command.id, state);
    let faulted: boolean;
    try {
      faulted = await this.isFaulted(client, profile);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      const message = `故障反馈读取失败，已关闭启停点位并确认停止：${detail}`;
      if (await this.stopAndConfirm(device, client, profile, command, `故障反馈读取失败：${detail}`, "FAILED", message)) {
        this.jobs.delete(command.id);
        await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
      }
      return;
    }
    if (faulted) {
      const message = `作业中故障输入置位（${profile.faultLabel}），已关闭启停点位并确认停止`;
      if (await this.stopAndConfirm(device, client, profile, command, "作业中检测到设备故障", "FAILED", message)) {
        this.jobs.delete(command.id);
        await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
      }
      return;
    }
    if (command.status === "PAUSED") return;

    const nowMs = this.now();
    const pausedMs = state.pausedMs + (state.pausedAtMs === null ? 0 : Math.max(0, nowMs - state.pausedAtMs));
    const elapsedMs = Math.max(0, nowMs - state.startedAtMs - pausedMs);
    const elapsedMin = Math.floor(elapsedMs / 60_000);
    let measured: number | undefined;
    if (profile.meter && state.baselineCounts !== null) {
      try {
        measured = await this.readMeterValue(client, profile.meter, state.baselineCounts);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        const message = `作业计量读取失败，已关闭启停点位并确认停止：${detail}`;
        if (await this.stopAndConfirm(device, client, profile, command, `作业计量读取失败：${detail}`, "FAILED", message)) {
          this.jobs.delete(command.id);
          await this.channel.receipt(command.id, command.deviceId, "FAILED", message, withoutStopIntent(command.result));
        }
        return;
      }
    }

    if (spec.stopOnly) {
      if (!stopConfirmed && !await this.stopAndConfirm(device, client, profile, command, command.type === "POWER_OFF" ? "断电指令" : "急停指令", "DONE")) return;
      this.jobs.delete(command.id);
      const result: Record<string, unknown> = { confirmed: true };
      if (command.type === "POWER_OFF") result.powerIsolated = false;
      await this.channel.receipt(
        command.id,
        command.deviceId,
        "DONE",
        command.type === "POWER_OFF" ? "运行反馈已消失，启停机构已确认停止；未配置断电隔离点位" : "运行反馈已消失，急停到位",
        result,
      );
      return;
    }

    const volumeReached = measured !== undefined && spec.targetVolume !== undefined && measured >= spec.targetVolume;
    const durationReached = spec.durationMin !== undefined && elapsedMs >= spec.durationMin * 60_000;
    if (!volumeReached && !durationReached) return;

    if (!stopConfirmed && !await this.stopAndConfirm(device, client, profile, command, "作业收口", "DONE")) return;
    let finalMeasured = measured;
    if (profile.meter && state.baselineCounts !== null) {
      try {
        finalMeasured = await this.readMeterValue(client, profile.meter, state.baselineCounts);
      } catch (error) {
        this.onError(device, command, error instanceof Error ? error : new Error(String(error)));
        return;
      }
    }
    this.jobs.delete(command.id);
    const result: Record<string, unknown> = { durationMin: elapsedMin };
    if (finalMeasured !== undefined && profile.meter) {
      result[METER_RESULT_KEY[profile.meter.unit]] = round(finalMeasured, profile.meter.unit === "m³" ? 3 : 1);
    }
    await this.channel.receipt(
      command.id,
      command.deviceId,
      "DONE",
      volumeReached ? `计划作业量达成（实测 ${finalMeasured ?? 0} ${profile.meter?.unit ?? ""}），已关闭启停点位并确认停止` : `作业满 ${elapsedMin} 分钟，已关闭启停点位并确认停止`,
      result,
    );
  }

  private async isFaulted(client: FieldClientLike, profile: FieldProfile): Promise<boolean> {
    return client.readBoolean(profile.faultPoint);
  }

  /** 读报警字并与上次值异或，逐位上报变化（0→1 告警、1→0 解除）；未配置报警字则跳过 */
  private async observeAlarms(device: Device, client: FieldClientLike, profile: FieldProfile): Promise<void> {
    if (!profile.alarmWord) return;
    let current: number;
    try {
      current = await client.readAlarmWord(profile.alarmWord.point, profile.alarmWord.bits);
    } catch {
      // 读报警字失败不阻断作业指令，交给单故障位与超时收口兜底
      return;
    }
    const previous = this.alarmWords.get(device.id);
    const changes = diffAlarmWord(previous, current, profile.alarmWord.bits);
    this.alarmWords.set(device.id, current);
    for (const change of changes) this.onAlarmChange(device, change);
  }

  /** 校时：写入当前秒级时间到设备校时点位；无点位时只确认不落值，快速应答不阻塞主流程 */
  private async executeSyncTime(device: Device, client: FieldClientLike, profile: FieldProfile, command: FieldCommand): Promise<void> {
    const epochSec = Math.floor(this.now() / 1000);
    const written = profile.timePoint !== null ? await client.writeTime(profile.timePoint, epochSec) : null;
    await this.channel.receipt(
      command.id,
      command.deviceId,
      "DONE",
      written === null ? "设备未配置校时点位，已确认校时请求" : `已将设备时间校准为 ${new Date(epochSec * 1000).toISOString()}`,
      { syncedAt: epochSec, written: written !== null },
    );
  }

  /** 表计读数换算成业务量；没有基线就不报作业量，免得把出厂累计值当成这一轮的用量 */
  private async readMeterValue(client: FieldClientLike, meter: PlcMeter & { point: PlcPoint }, baseline: number | null): Promise<number | undefined> {
    const value = await client.readMeter(meter.point, meter);
    if (baseline === null) return value;
    return Math.max(0, value - baseline);
  }
}

function hex(address: number): string {
  return `0x${address.toString(16).toUpperCase().padStart(4, "0")}`;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function withoutStopIntent(result: Record<string, unknown> | undefined): Record<string, unknown> {
  const cleaned = { ...result };
  delete cleaned.stopRequired;
  delete cleaned.stopReason;
  delete cleaned.stopRequiredAt;
  delete cleaned.stopResolution;
  delete cleaned.stopMessage;
  return cleaned;
}

function stopResult(result: Record<string, unknown> | undefined, intent: StopIntent): Record<string, unknown> {
  return {
    ...withoutStopIntent(result),
    stopRequired: true,
    stopReason: intent.reason,
    stopRequiredAt: intent.at,
    stopResolution: intent.resolution,
    ...(intent.message === undefined ? {} : { stopMessage: intent.message }),
  };
}

function startedAtMs(command: FieldCommand): number {
  const at = command.ackedAt ?? command.sentAt ?? command.createdAt;
  const parsed = Date.parse(at);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

/** 网关重启后从已持久化的 ACKED result 重建作业状态；历史暂停时长未知时按零计，宁可早收口 */
function restoredJobState(command: FieldCommand, nowMs: number): JobState {
  const result = command.result ?? {};
  const persistedStart = typeof result.startedAt === "string" ? Date.parse(result.startedAt) : NaN;
  const startedAt = Number.isFinite(persistedStart) ? persistedStart : startedAtMs(command);
  const rawBaseline = result.meterBaselineCounts;
  const baselineCounts = typeof rawBaseline === "number" && Number.isFinite(rawBaseline) ? rawBaseline : null;
  const pausedAt = command.pausedAt === undefined ? NaN : Date.parse(command.pausedAt);
  return {
    startedAtMs: Math.min(startedAt, nowMs),
    pausedMs: 0,
    pausedAtMs: command.status === "PAUSED" && Number.isFinite(pausedAt) ? Math.min(pausedAt, nowMs) : null,
    baselineCounts,
  };
}
