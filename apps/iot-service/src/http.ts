import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { ApiResponse } from "@agri/contracts";
import { authorizeRequest } from "@agri/shared";

import { DEVICE_STATUSES, DEVICE_TYPES, DEFAULT_TENANT, InMemoryDeviceRepository } from "./device.repository.js";
import type { Device, DeviceRepository, DeviceStatus, DeviceType, UpdateDeviceInput } from "./device.repository.js";
import { DEFAULT_DEVICE_PROTOCOL, DEVICE_PROTOCOLS, fieldAccessCatalogue, isPlcProtocol, normalizeBinding, resolveDeviceProtocolDriver } from "./device-binding.js";
import type { DeviceProtocol, DeviceProtocolDriver, ModbusBinding } from "./device-binding.js";
import type { LoraBinding } from "./lora-binding.js";
import { decodeLoraUplink, parseLoraBinding } from "./lora-binding.js";
import { normalizePlcConfig, publicPlcConfig } from "./plc-binding.js";
import type { PlcDeviceConfig } from "./plc-binding.js";
import { parseMqttConfig, publicMqttConfig } from "./mqtt-config.js";
import type { MqttConfigCipher, MqttDeviceConfig } from "./mqtt-config.js";
import { MqttProvisioningError } from "./emqx-device-provisioner.js";
import type { MqttDeviceProvisioner } from "./emqx-device-provisioner.js";

/**
 * 设备台账 HTTP 接口。
 *
 * 台账按租户隔离（迁移 035）：列表、详情、编辑、指令下发与新增的撞号校验都只在
 * `tenantOf` 现取的租户内进行，租户只认网关透传的可信身份头，请求体自报的 tenantId 一律忽略。
 * 没有会话身份的内部调用落到进程配置的 `TENANT_ID`——一套部署对一个现场。
 */

/** 台账一屏最多取多少条，导出与下拉都按这个上限取全量 */
const MAX_PAGE_SIZE = 200;

/** LoRa 上行字段的转发结果 */
export interface IotDependencies {
  devices?: DeviceRepository;
  mqttConfigCipher?: MqttConfigCipher;
  mqttProvisioner?: MqttDeviceProvisioner;
  mqttCaPath?: string;
  /** LoRa 上行转发到遥测服务的注入点（测试替换；缺省打 TELEMETRY_SERVICE_URL 的 report 契约） */
  forwardLoraUplink?: (deviceId: string, fields: Array<{ metric: string; value: number; unit?: string; recordedAt: string }>) => Promise<number>;
}

async function defaultForwardLoraUplink(deviceId: string, fields: Array<{ metric: string; value: number; unit?: string; recordedAt: string }>): Promise<number> {
  if (fields.length === 0) return 0;
  const base = (process.env.TELEMETRY_SERVICE_URL ?? "http://127.0.0.1:3004").replace(/\/+$/, "");
  const headers = { "content-type": "application/json", "x-tenant-id": process.env.TENANT_ID ?? "tenant-demo", ...(process.env.DEVICE_CALLBACK_TOKEN ? { "x-device-token": process.env.DEVICE_CALLBACK_TOKEN } : {}) };
  let forwarded = 0;
  for (const field of fields) {
    const response = await fetch(`${base}/api/v1/telemetry/report`, {
      method: "POST",
      headers,
      body: JSON.stringify({ deviceId, ...field }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) forwarded += 1;
    else logForwardFailure(response.status, field.metric);
  }
  return forwarded;
}

function logForwardFailure(status: number, metric: string): void {
  console.warn(`[lora-uplink] 遥测转发被拒 ${status}（metric=${metric}），检查 DEVICE_CALLBACK_TOKEN 与遥测服务可达性`);
}

function send<T>(res: ServerResponse, status: number, data: T | null, traceId: string, message = ""): void {
  const body: ApiResponse<T> = { code: status >= 400 ? `IOT-${status}` : "OK", message, data, traceId, timestamp: Date.now() };
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function sendCertificate(res: ServerResponse, certificate: string, traceId: string): void {
  const body = Buffer.from(certificate, "utf8");
  res.writeHead(200, {
    "content-type": "application/x-x509-ca-cert; charset=utf-8",
    "content-disposition": 'attachment; filename="mqtt-ca.crt"',
    "content-length": body.length,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(body);
}

function trace(req: IncomingMessage): string {
  return req.headers["x-request-id"]?.toString() || randomUUID();
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 台账归属租户：可信身份头 > 进程配置 > 演示租户 */
function tenantOf(req: IncomingMessage): string {
  return req.headers["x-tenant-id"]?.toString().trim() || process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
}

class HttpError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

function publicDevice(device: Device) {
  const { mqtt, plc, ...rest } = device;
  const installCoords = device.installLng !== undefined && device.installLat !== undefined ? { lng: device.installLng, lat: device.installLat } : undefined;
  const driver = resolveDeviceProtocolDriver(device.protocol, device.driverId);
  const connection = driver.connectionKind === "MQTT"
    ? mqtt ? publicMqttConfig(mqtt) : null
    : driver.connectionKind === "MODBUS_TCP" || driver.connectionKind === "MODBUS_RTU" || driver.connectionKind === "LORAWAN"
      ? device.binding ?? null
      : driver.connectionKind === "PLC"
        ? plc ? publicPlcConfig(plc) : null
        : {};
  return { ...rest, connection, installCoords, ...(mqtt ? { mqtt: publicMqttConfig(mqtt) } : {}) };
}

interface NormalizedConnection {
  binding: ModbusBinding | LoraBinding | null;
  mqtt: MqttDeviceConfig | null;
  plc: PlcDeviceConfig | null;
  mqttPassword?: string;
}

function legacyConnection(body: Record<string, unknown>, driver: DeviceProtocolDriver): unknown {
  if (driver.connectionKind !== "PLC" && body.plc !== undefined && body.plc !== null) throw new HttpError("只有 PLC 协议使用 plc 连接配置");
  if (driver.connectionKind === "PLC") {
    if (body.binding !== undefined && body.binding !== null) throw new HttpError("PLC 协议使用 connection 连接配置，不使用 Modbus binding");
    if (body.mqtt !== undefined && body.mqtt !== null) throw new HttpError("PLC 协议不使用 MQTT 连接配置");
    return body.plc;
  }
  if (driver.connectionKind === "MQTT") {
    if (body.binding !== undefined && body.binding !== null) throw new HttpError("只有现场总线协议需要现场绑定");
    return body.mqtt;
  }
  if (driver.connectionKind === "MODBUS_TCP" || driver.connectionKind === "MODBUS_RTU") {
    if (body.mqtt !== undefined && body.mqtt !== null) throw new HttpError("只有 MQTT 协议需要 MQTT 连接配置");
    return body.binding;
  }
  if (driver.connectionKind === "LORAWAN") {
    if (body.mqtt !== undefined && body.mqtt !== null) throw new HttpError("只有 MQTT 协议需要 MQTT 连接配置");
    return body.binding;
  }
  if ((body.binding !== undefined && body.binding !== null) || (body.mqtt !== undefined && body.mqtt !== null) || (body.plc !== undefined && body.plc !== null)) {
    throw new HttpError(`${driver.protocol} 回调式接入没有连接参数`);
  }
  return undefined;
}

function normalizeConnection(
  driver: DeviceProtocolDriver,
  raw: unknown,
  current: Device | undefined,
  deviceType: DeviceType,
  cipher: MqttConfigCipher | undefined,
): NormalizedConnection {
  if (driver.connectionKind === "NONE") {
    if (raw !== undefined && raw !== null) throw new HttpError(`${driver.protocol} 回调式接入没有连接参数`);
    return { binding: null, mqtt: null, plc: null };
  }
  if (raw === undefined || raw === null) throw new HttpError(`${driver.protocol} 接入必须提供连接参数${["MODBUS_TCP", "MODBUS_RTU"].includes(driver.connectionKind) ? "（现场绑定）" : ""}`);
  if (driver.connectionKind === "PLC" && isPlcProtocol(driver.protocol)) {
    const parsed = normalizePlcConfig(driver.protocol, raw, deviceType, current?.plc, cipher);
    return { binding: null, mqtt: null, plc: parsed.config };
  }
  if (driver.connectionKind === "MODBUS_TCP" || driver.connectionKind === "MODBUS_RTU") {
    const value = raw as Record<string, unknown>;
    const merged = current?.binding && typeof raw === "object" && !Array.isArray(raw) ? { ...current.binding, ...value } : raw;
    return { binding: normalizeBinding(driver.protocol, merged, deviceType), mqtt: null, plc: null };
  }
  if (driver.connectionKind === "LORAWAN") {
    const value = raw as Record<string, unknown>;
    const merged = current?.binding && typeof raw === "object" && !Array.isArray(raw) ? { ...current.binding, ...value } : raw;
    try {
      return { binding: parseLoraBinding(merged), mqtt: null, plc: null };
    } catch (error) {
      throw new HttpError(error instanceof Error ? error.message : "LoRa 接入绑定非法");
    }
  }
  if (!cipher) throw new HttpError("MQTT 配置加密密钥未配置", 503);
  const parsed = parseMqttConfig(raw, current?.mqtt, cipher);
  return { binding: null, plc: null, mqtt: parsed.config, ...(parsed.password ? { mqttPassword: parsed.password } : {}) };
}

/** 解析安装坐标：WGS84 经度 -180~180、纬度 -90~90，两位以上小数；给一个则两个必须同给 */
function parseInstallCoords(raw: unknown): { installLng?: number; installLat?: number } {
  if (raw === undefined || raw === null) return {};
  const value = raw as Record<string, unknown>;
  const hasLng = value.lng !== undefined && value.lng !== null && value.lng !== "";
  const hasLat = value.lat !== undefined && value.lat !== null && value.lat !== "";
  if (!hasLng && !hasLat) return {};
  if (!hasLng || !hasLat) throw new HttpError("安装坐标需成对给出 lng 与 lat");
  const lng = Number(value.lng);
  const lat = Number(value.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) throw new HttpError("安装坐标需为数字");
  if (lng < -180 || lng > 180) throw new HttpError("安装经度需在 -180~180 之间");
  if (lat < -90 || lat > 90) throw new HttpError("安装纬度需在 -90~90 之间");
  if (Math.round(lng * 1e6) / 1e6 !== lng || Math.round(lat * 1e6) / 1e6 !== lat) throw new HttpError("安装坐标精度不能超过小数点后 6 位");
  return { installLng: lng, installLat: lat };
}

async function configuredCa(dependencies: IotDependencies): Promise<string> {
  if (!dependencies.mqttCaPath) throw new HttpError("CA 证书未配置", 404);
  try {
    return await readFile(dependencies.mqttCaPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new HttpError("CA 证书文件不存在", 404);
    throw new HttpError("CA 证书读取失败", 500);
  }
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  const value: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("请求体必须是 JSON 对象");
  return value as Record<string, unknown>;
}

export function createIotHttpServer(dependencies: IotDependencies = {}): Server {
  const devices = dependencies.devices ?? new InMemoryDeviceRepository();

  return createServer(async (req, res) => {
    const traceId = trace(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/health") { send(res, 200, { status: "ok", service: "iot" }, traceId); return; }
      const denied = authorizeRequest(req, {
        read: "device:read",
        write: "device:control",
        callbackPaths: ["/api/v1/device/heartbeat", "/api/v1/telemetry/lora-uplink"],
        publicPaths: ["/api/v1/internal/devices/activity"],
      });
      if (denied) { send(res, denied.status, null, traceId, denied.message); return; }
      // 内部接口只靠 x-internal-token 保护，不走用户身份；缺省与 platform-service 同口径
      if (url.pathname === "/api/v1/internal/devices/activity" && req.method === "POST") {
        if (req.headers["x-internal-token"]?.toString() !== (process.env.INTERNAL_TOKEN ?? "agri-internal")) { send(res, 401, null, traceId, "内部令牌无效"); return; }
      }
      // 台账的读写都在这一租户内进行
      const tenantId = tenantOf(req);

      // 设备活动通知（内部）：telemetry-service 收到 HTTP 回调设备上报后回调点亮在线。
      // HTTP 回调设备不走 MQTT-presence 与拉取通道，只在这里把「上报即在线」口径补齐。
      if (req.method === "POST" && url.pathname === "/api/v1/internal/devices/activity") {
        const body = await json(req);
        const deviceId = text(body.deviceId);
        if (!deviceId) throw new HttpError("deviceId 不能为空");
        if (!(await devices.markActive(tenantId, deviceId, new Date().toISOString()))) throw new HttpError("设备不存在", 404);
        send(res, 200, { deviceId, status: "ONLINE" }, traceId);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/device/heartbeat") {
        const body = await json(req);
        const deviceId = text(body.deviceId);
        if (!deviceId.startsWith("device-demo-sim-")) throw new HttpError("心跳接口仅用于协议模拟设备", 403);
        const status = text(body.status) || "ONLINE";
        if (!DEVICE_STATUSES.includes(status as DeviceStatus)) throw new HttpError(`status 需为 ${DEVICE_STATUSES.join("/")}`);
        if (!(await devices.recordHeartbeat(tenantId, deviceId, status as DeviceStatus, new Date().toISOString()))) throw new HttpError("设备不存在", 404);
        send(res, 200, { deviceId, status }, traceId);
        return;
      }

      // LoRaWAN 网关集成上行：NS 把上行帧 POST 过来，按设备画像解码后转发遥测落库。
      // 设备定位按 binding.devEui；join 事件只点亮在线不进时序。
      if (req.method === "POST" && url.pathname === "/api/v1/telemetry/lora-uplink") {
        const body = await json(req);
        const loraDevices = await devices.list(tenantId, { protocols: ["LORAWAN"] });
        const target = loraDevices.find((item) => {
          const lora = item.binding as LoraBinding | null;
          return lora && "devEui" in lora && text(lora.devEui).toLowerCase() === text(body.devEui).toLowerCase();
        });
        if (!target) throw new HttpError("LoRa 设备未在台账登记该 devEui", 404);
        const decoded = decodeLoraUplink(body, { id: target.id, binding: target.binding as LoraBinding });
        // 上报即在线：数据帧转发成功即点亮设备（不只是 join 事件），扫描器据此判断活跃
        if (decoded.joined) {
          await devices.markActive(tenantId, target.id, new Date().toISOString());
          send(res, 200, { deviceId: target.id, joined: true }, traceId);
          return;
        }
        const forwarded = await (dependencies.forwardLoraUplink ?? defaultForwardLoraUplink)(decoded.deviceId, decoded.fields);
        if (decoded.fields.length > 0) await devices.markActive(tenantId, target.id, new Date().toISOString());
        send(res, 200, { deviceId: target.id, forwarded }, traceId);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/devices") {
        const pageNo = Math.max(1, Number(url.searchParams.get("page") || 1));
        const size = Math.min(MAX_PAGE_SIZE, Math.max(1, Number(url.searchParams.get("size") || 20) || 20));
        const filtered = await devices.list(tenantId, {
          keyword: url.searchParams.get("keyword")?.trim() || undefined,
          type: url.searchParams.get("type")?.trim() || undefined,
          status: url.searchParams.get("status")?.trim() || undefined,
          plotCode: url.searchParams.get("plotCode")?.trim() || undefined,
          protocol: url.searchParams.get("protocol")?.trim() || undefined,
        });
        const start = (pageNo - 1) * size;
        send(res, 200, { items: filtered.slice(start, start + size).map(publicDevice), total: filtered.length, page: pageNo, size, pages: Math.ceil(filtered.length / size) }, traceId);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/devices") {
        const body = await json(req);
        const deviceNo = text(body.deviceNo);
        const name = text(body.name);
        const type = text(body.type);
        const status = text(body.status) || "OFFLINE";
        const plotCode = text(body.plotCode);
        const install = parseInstallCoords(body.installCoords ?? body.coords);

        if (!deviceNo) { send(res, 400, null, traceId, "设备编号不能为空"); return; }
        if (!name) { send(res, 400, null, traceId, "设备名称不能为空"); return; }
        if (!DEVICE_TYPES.includes(type as DeviceType)) { send(res, 400, null, traceId, `设备类型需为 ${DEVICE_TYPES.join("/")}`); return; }
        if (!DEVICE_STATUSES.includes(status as DeviceStatus)) { send(res, 400, null, traceId, `设备状态需为 ${DEVICE_STATUSES.join("/")}`); return; }
        const protocol = (text(body.protocol) || DEFAULT_DEVICE_PROTOCOL) as DeviceProtocol;
        if (!DEVICE_PROTOCOLS.includes(protocol)) { send(res, 400, null, traceId, `接入协议需为 ${DEVICE_PROTOCOLS.join("/")}`); return; }
        const driver = resolveDeviceProtocolDriver(protocol, text(body.driverId) || undefined);
        if (body.connection !== undefined && legacyConnection(body, driver) !== undefined) {
          throw new HttpError("connection 与 binding/mqtt/plc 不能同时提交");
        }
        const connection = normalizeConnection(driver, body.connection !== undefined ? body.connection : legacyConnection(body, driver), undefined, type as DeviceType, dependencies.mqttConfigCipher);
        if (await devices.findByDeviceNo(tenantId, deviceNo)) { send(res, 409, null, traceId, `设备编号 ${deviceNo} 已存在`); return; }
        if (dependencies.mqttProvisioner && connection.mqtt && connection.mqttPassword) {
          await dependencies.mqttProvisioner.provision({ tenantId, deviceNo, username: connection.mqtt.username, password: connection.mqttPassword });
        }

        const created = await devices.create(tenantId, {
          deviceNo,
          name,
          type: type as DeviceType,
          status: status as DeviceStatus,
          ...(plotCode ? { plotCode } : {}),
          protocol,
          driverId: driver.id,
          ...(connection.binding ? { binding: connection.binding } : {}),
          ...(connection.mqtt ? { mqtt: connection.mqtt } : {}),
          ...(connection.plc ? { plc: connection.plc } : {}),
          ...install,
        });
        send(res, 201, publicDevice(created), traceId);
        return;
      }

      // 现场接入目录：协议、剖面与缺省值只有服务端一份定义，配置弹窗按它渲染，不在前端复写点位与常量
      if (req.method === "GET" && url.pathname === "/api/v1/devices/field-access") {
        send(res, 200, fieldAccessCatalogue(), traceId);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/v1/devices/mqtt-ca") {
        sendCertificate(res, await configuredCa(dependencies), traceId);
        return;
      }
      const caMatch = url.pathname.match(/^\/api\/v1\/devices\/([^/]+)\/mqtt-ca$/);
      if (caMatch?.[1] && req.method === "GET") {
        const device = await devices.find(tenantId, caMatch[1]);
        if (!device) { send(res, 404, null, traceId, "设备不存在"); return; }
        if (device.protocol !== "MQTT") { send(res, 400, null, traceId, "该设备未使用 MQTT 协议"); return; }
        const certificate = device.mqtt?.caCertificate || await configuredCa(dependencies);
        sendCertificate(res, certificate, traceId);
        return;
      }

      const match = url.pathname.match(/^\/api\/v1\/devices\/([^/]+)(\/commands|\/firmware)?$/);
      const id = match?.[1];
      // OTA 升级登记：记录目标固件版本并回写当前版本；真正的刷写由设备/厂商通道完成（B 类）
      if (id && match?.[2] === "/firmware" && req.method === "POST") {
        const current = await devices.find(tenantId, id);
        if (!current) { send(res, 404, null, traceId, "设备不存在"); return; }
        const body = await json(req);
        const targetVersion = text(body.targetVersion ?? body.firmwareVersion);
        if (!targetVersion || targetVersion.length > 64) { send(res, 400, null, traceId, "目标固件版本需为 1~64 个字符"); return; }
        // 登记即把台账版本推进到目标版本：平台侧如实记下「已按此版本下发」，真机刷写结果由设备回执核实
        const updated = await devices.update(tenantId, id, { firmwareVersion: targetVersion });
        send(res, 202, { deviceId: id, targetVersion, previousVersion: current.firmwareVersion ?? null, ...(updated ? { device: publicDevice(updated) } : {}) }, traceId);
        return;
      }
      if (id && match?.[2] === "/commands" && req.method === "POST") {
        // 在册校验按租户查：别家农场的设备号在这里等同于不存在
        if (!(await devices.find(tenantId, id))) { send(res, 404, null, traceId, "设备不存在"); return; }
        const command = await json(req);
        send(res, 202, { commandId: randomUUID(), deviceId: id, status: "QUEUED", command }, traceId);
        return;
      }
      if (id && !match?.[2] && req.method === "GET") {
        const device = await devices.find(tenantId, id);
        // 与同文件的 PUT/commands 一个口径：不在本租户台账里就是不存在，不返回 200 + null
        if (!device) { send(res, 404, null, traceId, "设备不存在"); return; }
        send(res, 200, publicDevice(device), traceId);
        return;
      }
      // 台账配置编辑：只改台账字段，编号、归属租户与最后上报时间不接受手工写入
      if (id && !match?.[2] && req.method === "PUT") {
        const current = await devices.find(tenantId, id);
        if (!current) { send(res, 404, null, traceId, "设备不存在"); return; }
        const body = await json(req);
        const input: UpdateDeviceInput = {};
        let nextType = current.type;
        if (body.name !== undefined) {
          const name = text(body.name);
          if (!name) { send(res, 400, null, traceId, "设备名称不能为空"); return; }
          input.name = name;
        }
        if (body.type !== undefined) {
          const type = text(body.type);
          if (!DEVICE_TYPES.includes(type as DeviceType)) { send(res, 400, null, traceId, `设备类型需为 ${DEVICE_TYPES.join("/")}`); return; }
          input.type = type as DeviceType;
          nextType = type as DeviceType;
        }
        if (body.status !== undefined) {
          const status = text(body.status);
          if (!DEVICE_STATUSES.includes(status as DeviceStatus)) { send(res, 400, null, traceId, `设备状态需为 ${DEVICE_STATUSES.join("/")}`); return; }
          input.status = status as DeviceStatus;
        }
        if (body.plotCode !== undefined) {
          if (typeof body.plotCode !== "string") { send(res, 400, null, traceId, "地块编码需为字符串，空串表示解绑地块"); return; }
          input.plotCode = body.plotCode.trim();
        }
        if (body.firmwareVersion !== undefined) {
          const version = text(body.firmwareVersion);
          if (!version || version.length > 64) { send(res, 400, null, traceId, "固件版本需为 1~64 个字符"); return; }
          input.firmwareVersion = version;
        }
        // 安装坐标：{installCoords:{lng,lat}} 设置，{installCoords:null} 清除（改回仅绑地块）
        if (body.installCoords !== undefined || body.coords !== undefined) {
          const parsed = parseInstallCoords(body.installCoords ?? body.coords);
          if (body.installCoords === null || body.coords === null) {
            input.installLng = null;
            input.installLat = null;
          } else {
            input.installLng = parsed.installLng ?? null;
            input.installLat = parsed.installLat ?? null;
          }
        }
        const nextProtocol = body.protocol === undefined ? current.protocol : (text(body.protocol) as DeviceProtocol);
        if (!DEVICE_PROTOCOLS.includes(nextProtocol)) { send(res, 400, null, traceId, `接入协议需为 ${DEVICE_PROTOCOLS.join("/")}`); return; }
        const driver = resolveDeviceProtocolDriver(nextProtocol, text(body.driverId) || (nextProtocol === current.protocol ? current.driverId : undefined));
        const legacy = legacyConnection(body, driver);
        if (body.connection !== undefined && legacy !== undefined) throw new HttpError("connection 与 binding/mqtt/plc 不能同时提交");
        const connectionChanged = body.connection !== undefined || legacy !== undefined || nextProtocol !== current.protocol || driver.id !== current.driverId;
        if (connectionChanged) {
          const rawConnection = body.connection !== undefined ? body.connection : legacy !== undefined ? legacy : undefined;
          const connection = normalizeConnection(driver, rawConnection, nextProtocol === current.protocol ? current : undefined, nextType, dependencies.mqttConfigCipher);
          if (dependencies.mqttProvisioner && current.mqtt && connection.mqtt && current.mqtt.username !== connection.mqtt.username && !connection.mqttPassword) {
            throw new HttpError("测试自动开户模式下，修改 MQTT 账号必须同时填写密码");
          }
          input.protocol = nextProtocol;
          input.driverId = driver.id;
          input.binding = connection.binding;
          input.mqtt = connection.mqtt;
          input.plc = connection.plc;
          if (dependencies.mqttProvisioner && connection.mqtt && connection.mqttPassword) {
            await dependencies.mqttProvisioner.provision({ tenantId, deviceNo: current.deviceNo, username: connection.mqtt.username, password: connection.mqttPassword });
          }
        }
        if (Object.keys(input).length === 0) { send(res, 400, null, traceId, "没有需要修改的台账字段"); return; }
        const updated = await devices.update(tenantId, id, input);
        send(res, 200, updated ? publicDevice(updated) : null, traceId, updated ? "" : "设备不存在");
        return;
      }

      send(res, 404, null, traceId, "接口不存在");
    } catch (error) {
      const status = error instanceof HttpError || error instanceof MqttProvisioningError ? error.status : 400;
      send(res, status, null, traceId, error instanceof Error ? error.message : "请求处理失败");
    }
  });
}

export type { Device };
