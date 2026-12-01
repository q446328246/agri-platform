import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import type { ApiResponse, AiEventTypeValue, PageResult } from "@agri/contracts";
import { authorizeRequest, constantTimeEquals, toHttpError, ValidationError } from "@agri/shared";
import { AI_EVENT_TYPES, forwardAiDetection, parseAiDetection } from "./ai-event.js";
import type { AiDetection, ForwardResult } from "./ai-event.js";
import { InMemoryAiEventRepository, toDetection } from "./ai-event.repository.js";
import type { AiEventQuery, AiEventRecord, AiEventRepository } from "./ai-event.repository.js";
import { InMemoryPtzRepository, PTZ_ACTIONS } from "./ptz.repository.js";
import type { PtzAction, PtzCommand, PtzQuery, PtzRepository, PtzStatus } from "./ptz.repository.js";
import { ARCHIVE_SOURCES, ARCHIVE_STATUSES, InMemoryRecordingArchiveRepository, archiveWindow } from "./recording-archive.repository.js";
import type { ArchiveQuery, ArchiveSource, ArchiveStatus, RecordingArchiveRepository } from "./recording-archive.repository.js";
import { CAMERA_STATUSES, InMemoryCameraRepository } from "./camera.repository.js";
import type { CameraQuery, CameraRepository, CameraStatus, UpdateCameraInput } from "./camera.repository.js";
import { UnconfiguredPtzChannel } from "./ptz-channel.js";
import type { PtzChannel } from "./ptz-channel.js";
interface Recording { id: string; tenantId: string; cameraId: string; startedAt: string; endedAt: string; playbackUrl: string }
/** 演示录像索引：回放地址由对象存储签发，这里只给可定位的 key */
const recordings: Recording[] = [
  { id: "rec-demo-001", tenantId: "tenant-demo", cameraId: "camera-001", startedAt: new Date(Date.now() - 26 * 3600000).toISOString(), endedAt: new Date(Date.now() - 25 * 3600000).toISOString(), playbackUrl: "https://example.invalid/vod/rec-demo-001.m3u8" },
  { id: "rec-demo-002", tenantId: "tenant-demo", cameraId: "camera-002", startedAt: new Date(Date.now() - 50 * 3600000).toISOString(), endedAt: new Date(Date.now() - 48 * 3600000).toISOString(), playbackUrl: "https://example.invalid/vod/rec-demo-002.m3u8" },
  { id: "rec-demo-003", tenantId: "tenant-demo", cameraId: "camera-003", startedAt: new Date(Date.now() - 74 * 3600000).toISOString(), endedAt: new Date(Date.now() - 73 * 3600000).toISOString(), playbackUrl: "https://example.invalid/vod/rec-demo-003.m3u8" },
];
function send<T>(res: ServerResponse, status: number, data: T | null, traceId: string, message = ""): void { const body: ApiResponse<T> = { code: status >= 400 ? `VIDEO-${status}` : "OK", message, data, traceId, timestamp: Date.now() }; res.writeHead(status, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); }
function trace(req: IncomingMessage): string { return req.headers["x-request-id"]?.toString() || randomUUID(); }
function page<T>(items: T[], query: URLSearchParams): PageResult<T> { const pageNo = Math.max(1, Number(query.get("page") || 1)); const size = Math.min(200, Math.max(1, Number(query.get("size") || 20))); const start = (pageNo - 1) * size; return { items: items.slice(start, start + size), total: items.length, page: pageNo, size, pages: Math.ceil(items.length / size) }; }
/** 取某个查询参数的去空值，缺省与空串统一视为「不参与筛选」 */
function param(query: URLSearchParams, name: string): string { return (query.get(name) || "").trim(); }
/** 把纯日期（YYYY-MM-DD）扩展为当日 23:59:59.999，使「截止日」含当天全部录像；已是完整 ISO 时原样使用 */
function endOfDay(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;
}
/** 摄像头查询条件：关键词命中名称，地块与状态精确匹配 */
function cameraQuery(query: URLSearchParams): CameraQuery {
  const result: CameraQuery = { page: integer(query.get("page"), 1, 1_000_000), size: integer(query.get("size"), 20, 200) };
  if (param(query, "keyword") !== "") result.keyword = param(query, "keyword");
  if (param(query, "plotCode") !== "") result.plotCode = param(query, "plotCode");
  const status = param(query, "status");
  if (status !== "") {
    if (!CAMERA_STATUSES.includes(status as CameraStatus)) throw new ValidationError(`status 需为 ${CAMERA_STATUSES.join("/")}`);
    result.status = status as CameraStatus;
  }
  return result;
}
/** 录像筛选：按摄像头、地块（经由摄像头归属）与开始时间区间过滤 */
function filterRecordings(query: URLSearchParams, cameraPlotById: Map<string, string>, tenantId: string): Recording[] {
  const cameraId = param(query, "cameraId");
  const plotCode = param(query, "plotCode");
  const from = param(query, "from");
  const to = param(query, "to");
  return recordings.filter((recording) => {
    if (recording.tenantId !== tenantId) return false;
    if (cameraId !== "" && recording.cameraId !== cameraId) return false;
    if (plotCode !== "" && cameraPlotById.get(recording.cameraId) !== plotCode) return false;
    if (from !== "" && recording.startedAt < from) return false;
    if (to !== "" && recording.startedAt > endOfDay(to)) return false;
    return true;
  });
}
async function json(req: IncomingMessage): Promise<Record<string, unknown>> { const chunks: Buffer[] = []; let size = 0; for await (const chunk of req) { size += Buffer.byteLength(chunk); if (size > 1_048_576) throw new ValidationError("请求体过大"); chunks.push(Buffer.from(chunk)); } const value: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError("请求体必须是 JSON 对象"); return value as Record<string, unknown>; }
function integer(value: string | null, fallback: number, max: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) throw new ValidationError("分页参数非法");
  return parsed;
}
function aiQuery(query: URLSearchParams): AiEventQuery {
  const result: AiEventQuery = { page: integer(query.get("page"), 1, 1_000_000), size: integer(query.get("size"), 20, 200) };
  if (param(query, "plotCode") !== "") result.plotCode = param(query, "plotCode");
  const forwarded = param(query, "forwarded");
  if (forwarded === "true") result.forwarded = true;
  else if (forwarded === "false") result.forwarded = false;
  else if (forwarded !== "") throw new ValidationError("forwarded 筛选需为 true 或 false");
  const eventType = param(query, "eventType");
  if (eventType !== "") {
    if (!AI_EVENT_TYPES.includes(eventType as AiEventTypeValue)) throw new ValidationError(`eventType需为 ${AI_EVENT_TYPES.join("/")}`);
    result.eventType = eventType as AiEventTypeValue;
  }
  return result;
}
function ptzQuery(query: URLSearchParams): PtzQuery {
  const result: PtzQuery = { page: integer(query.get("page"), 1, 1_000_000), size: integer(query.get("size"), 20, 200) };
  if (param(query, "cameraId") !== "") result.cameraId = param(query, "cameraId");
  return result;
}
function archiveQuery(query: URLSearchParams): ArchiveQuery {
  const result: ArchiveQuery = { page: integer(query.get("page"), 1, 1_000_000), size: integer(query.get("size"), 20, 200) };
  if (param(query, "cameraId") !== "") result.cameraId = param(query, "cameraId");
  if (param(query, "plotCode") !== "") result.plotCode = param(query, "plotCode");
  const source = param(query, "source");
  if (source !== "") {
    if (!ARCHIVE_SOURCES.includes(source as ArchiveSource)) throw new ValidationError(`source需为 ${ARCHIVE_SOURCES.join("/")}`);
    result.source = source as ArchiveSource;
  }
  const status = param(query, "status");
  if (status !== "") {
    if (!ARCHIVE_STATUSES.includes(status as ArchiveStatus)) throw new ValidationError(`status需为 ${ARCHIVE_STATUSES.join("/")}`);
    result.status = status as ArchiveStatus;
  }
  if (param(query, "from") !== "") result.from = param(query, "from");
  if (param(query, "to") !== "") result.to = endOfDay(param(query, "to"));
  return result;
}
/** 留档前后窗口（秒）：环境变量可配，缺省前 30 后 60，与迁移 057 的 CHECK 同界 */
function secondsEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 600 ? parsed : fallback;
}
/** 内部接口凭证：流媒体服务切片回填使用，不经公网暴露 */
function internalToken(): string { return process.env.INTERNAL_TOKEN ?? "agri-internal"; }
export interface VideoHttpOptions {
  aiEvents?: AiEventRepository;
  ptz?: PtzRepository;
  archives?: RecordingArchiveRepository;
  /** 摄像机台账；缺省空内存实现（仅接口可用，无持久化） */
  cameras?: CameraRepository;
  channel?: PtzChannel;
  forward?: (detection: AiDetection, options: { baseUrl: string; timeoutMs?: number; deviceToken?: string | undefined }) => Promise<ForwardResult>;
}
export function createVideoHttpServer(options: VideoHttpOptions = {}): Server {
  const aiEvents = options.aiEvents ?? new InMemoryAiEventRepository();
  const ptz = options.ptz ?? new InMemoryPtzRepository();
  const archives = options.archives ?? new InMemoryRecordingArchiveRepository();
  const cameras = options.cameras ?? new InMemoryCameraRepository();
  const channel = options.channel ?? new UnconfiguredPtzChannel();
  const forward = options.forward ?? forwardAiDetection;
  const listAllCameras = async (tenantId: string): Promise<Map<string, string>> => {
    const cameraPlotById = new Map<string, string>();
    for (let pageNo = 1; ; pageNo += 1) {
      const result = await cameras.list(tenantId, { page: pageNo, size: 200 });
      for (const camera of result.items) cameraPlotById.set(camera.id, camera.plotCode);
      if (pageNo >= result.pages || result.items.length === 0) return cameraPlotById;
    }
  };
  /** 云台投递后按通道真实结果落状态：未接入硬件通道时留存 QUEUED，不假装下发成功 */
  const deliverPtz = async (tenantId: string, command: PtzCommand): Promise<{ command: PtzCommand; message: string }> => {
    const delivered = await channel.deliver(command);
    const status: PtzStatus = channel.configured ? (delivered.ok ? "SENT" : "FAILED") : "QUEUED";
    const settled = (await ptz.settle(tenantId, command.id, status, delivered.message)) ?? command;
    return { command: settled, message: delivered.message };
  };
  return createServer(async (req, res) => { const traceId = trace(req); const url = new URL(req.url ?? "/", "http://localhost"); try {
  if (req.method === "GET" && url.pathname === "/health") { send(res, 200, { status: "ok", service: "video" }, traceId); return; }
  // 识别上报由算法侧凭 DEVICE_CALLBACK_TOKEN 回调；查询与人工重试仍需设备权限
  const denied = authorizeRequest(req, { read: "device:read", write: "device:control", publicPaths: ["/api/v1/internal/video/recording-archives"], ...(req.method === "POST" ? { callbackPaths: ["/api/v1/video/ai-events"] } : {}) });
  if (denied) { send(res, denied.status, null, traceId, denied.message); return; }
  const tenantId = req.headers["x-tenant-id"]?.toString() || "tenant-demo";
  const forwardOptions = { baseUrl: process.env.TELEMETRY_BASE_URL ?? "http://127.0.0.1:3004", deviceToken: process.env.DEVICE_CALLBACK_TOKEN };
  if (req.method === "GET" && url.pathname === "/api/v1/video/cameras") { send(res, 200, await cameras.list(tenantId, cameraQuery(url.searchParams)), traceId); return; }

  // 建档：名称必填、状态取值受检，地块与流地址可空
  if (req.method === "POST" && url.pathname === "/api/v1/video/cameras") {
    const body = await json(req);
    const name = String(body.name ?? "").trim();
    if (!name) { send(res, 400, null, traceId, "摄像头名称不能为空"); return; }
    const status = String(body.status ?? "").trim().toUpperCase();
    if (!CAMERA_STATUSES.includes(status as CameraStatus)) { send(res, 400, null, traceId, `status 需为 ${CAMERA_STATUSES.join("/")}`); return; }
    const created = await cameras.create(undefined, {
      tenantId,
      name,
      plotCode: String(body.plotCode ?? "").trim(),
      status: status as CameraStatus,
      streamUrl: String(body.streamUrl ?? "").trim(),
    });
    send(res, 201, created, traceId);
    return;
  }

  const cameraMatch = url.pathname.match(/^\/api\/v1\/video\/cameras\/([^/]+)(\/ptz)?$/); const cameraId = cameraMatch?.[1];
  if (cameraId && cameraMatch?.[2] === "/ptz" && req.method === "POST") {
    if (!(await cameras.find(tenantId, cameraId))) { send(res, 404, null, traceId, "摄像头不存在"); return; }
    const body = await json(req);
    const action = String(body.action ?? "").trim().toUpperCase();
    if (!PTZ_ACTIONS.includes(action as PtzAction)) throw new ValidationError("云台动作需为 LEFT/RIGHT/UP/DOWN/ZOOM_IN/ZOOM_OUT/STOP");
    let speed: number | undefined;
    if (body.speed !== undefined && body.speed !== null && body.speed !== "") {
      const parsed = Number(body.speed);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) throw new ValidationError("云台速度需为 1 到 10 的整数");
      speed = parsed;
    }
    const command = await ptz.create({ id: randomUUID(), tenantId, cameraId, action: action as PtzAction, ...(speed !== undefined ? { speed } : {}), status: "QUEUED", message: "", createdAt: new Date().toISOString() });
    const delivered = await deliverPtz(tenantId, command);
    send(res, 202, delivered.command, traceId, delivered.message); return;
  }
  if (cameraId && !cameraMatch?.[2] && req.method === "GET") { send(res, 200, await cameras.find(tenantId, cameraId), traceId); return; }

  // 修改配置：名称、地块、状态、流地址按需更新
  if (cameraId && !cameraMatch?.[2] && req.method === "PUT") {
    const body = await json(req);
    const target = await cameras.find(tenantId, cameraId);
    if (!target) { send(res, 404, null, traceId, "摄像头不存在"); return; }
    const patch: UpdateCameraInput = {};
    if (body.name !== undefined) {
      const name = String(body.name).trim();
      if (!name) { send(res, 400, null, traceId, "摄像头名称不能为空"); return; }
      patch.name = name;
    }
    if (body.status !== undefined) {
      const status = String(body.status).trim().toUpperCase();
      if (!CAMERA_STATUSES.includes(status as CameraStatus)) { send(res, 400, null, traceId, `status 需为 ${CAMERA_STATUSES.join("/")}`); return; }
      patch.status = status as CameraStatus;
    }
    if (body.plotCode !== undefined) patch.plotCode = String(body.plotCode).trim();
    if (body.streamUrl !== undefined) patch.streamUrl = String(body.streamUrl).trim();
    const updated = await cameras.update(undefined, tenantId, target.id, patch);
    if (!updated) { send(res, 404, null, traceId, "摄像头不存在"); return; }
    send(res, 200, updated, traceId);
    return;
  }

  // 删除台账：云台指令、识别事件与留档记录按 cameraId 关联保留，不级联清历史
  if (cameraId && !cameraMatch?.[2] && req.method === "DELETE") {
    const removed = await cameras.remove(undefined, tenantId, cameraId);
    if (!removed) { send(res, 404, null, traceId, "摄像头不存在"); return; }
    send(res, 200, { id: cameraId }, traceId);
    return;
  }
  if (req.method === "GET" && url.pathname === "/api/v1/video/recordings") {
    const cameraPlotById = await listAllCameras(tenantId);
    send(res, 200, page(filterRecordings(url.searchParams, cameraPlotById, tenantId), url.searchParams), traceId);
    return;
  }
  // 录像留档（A13）：告警时刻前后窗口的片段档案；切片本体依赖 B 类流媒体，未接入时保持 PENDING
  if (req.method === "GET" && url.pathname === "/api/v1/video/recording-archives") { send(res, 200, await archives.page(tenantId, archiveQuery(url.searchParams)), traceId); return; }
  if (req.method === "POST" && url.pathname === "/api/v1/video/recording-archives") {
    const body = await json(req);
    const cameraId = String(body.cameraId ?? "").trim();
    const camera = await cameras.find(tenantId, cameraId);
    if (!camera) { send(res, 404, null, traceId, "摄像头不存在"); return; }
    const eventAt = String(body.eventAt ?? "").trim();
    if (!eventAt || Number.isNaN(Date.parse(eventAt))) throw new ValidationError("事件时刻 eventAt 需为可解析的时间字符串");
    const windowOf = (value: unknown, fallback: number, label: string): number => {
      if (value === undefined || value === null || value === "") return fallback;
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 600) throw new ValidationError(`${label}需为 0 到 600 的整数秒`);
      return parsed;
    };
    const preSeconds = windowOf(body.preSeconds, 30, "前置窗口 preSeconds");
    const postSeconds = windowOf(body.postSeconds, 60, "后置窗口 postSeconds");
    const note = String(body.note ?? "").trim();
    if (note.length > 500) throw new ValidationError("备注不能超过 500 字");
    const window = archiveWindow(eventAt, preSeconds, postSeconds);
    const archive = await archives.create({ id: randomUUID(), tenantId, cameraId, plotCode: camera.plotCode ?? "", source: "MANUAL", eventId: "", eventType: "", eventAt: new Date(eventAt).toISOString(), preSeconds, postSeconds, startedAt: window.startedAt, endedAt: window.endedAt, storageKey: "", playbackUrl: "", status: "PENDING", message: "流媒体服务未接入，片段待生成", note, createdAt: new Date().toISOString() });
    send(res, 201, archive, traceId); return;
  }
  // 流媒体侧切片完成后经内部接口回填存储键/回放地址；只认 INTERNAL_TOKEN，不走用户身份
  const archiveSettleMatch = url.pathname.match(/^\/api\/v1\/internal\/video\/recording-archives\/([^/]+)\/settle$/);
  if (archiveSettleMatch && req.method === "POST") {
    if (!constantTimeEquals(req.headers["x-internal-token"]?.toString() ?? "", internalToken())) { send(res, 401, null, traceId, "内部接口凭证无效"); return; }
    const body = await json(req);
    const status = String(body.status ?? "").trim().toUpperCase();
    if (status !== "ARCHIVED" && status !== "FAILED") throw new ValidationError("回填状态需为 ARCHIVED/FAILED");
    const storageKey = String(body.storageKey ?? "").trim();
    const playbackUrl = String(body.playbackUrl ?? "").trim();
    if (status === "ARCHIVED" && storageKey === "" && playbackUrl === "") throw new ValidationError("留档成功需回填存储键或回放地址");
    const archive = await archives.find(tenantId, decodeURIComponent(archiveSettleMatch[1]!));
    if (!archive) { send(res, 404, null, traceId, "留档记录不存在"); return; }
    const updated = await archives.settle(tenantId, archive.id, { status: status as ArchiveStatus, storageKey, playbackUrl, message: String(body.message ?? "").trim() });
    send(res, 200, updated, traceId); return;
  }
  // 视频 AI 联动：先落库再转发，转发失败保留记录并由中继补投，重启不丢识别结果
  if (req.method === "POST" && url.pathname === "/api/v1/video/ai-events") {
    const detection = parseAiDetection(await json(req));
    let record: AiEventRecord = await aiEvents.create({ id: randomUUID(), tenantId, cameraId: detection.cameraId, plotCode: detection.plotCode, eventType: detection.eventType ?? "PEST", pestType: detection.pestType, level: detection.level, confidence: detection.confidence, ...(detection.imageFileId ? { imageFileId: detection.imageFileId } : {}), detectedAt: detection.detectedAt, receivedAt: new Date().toISOString(), forwarded: false, forwardStatus: 0, forwardMessage: "", retryCount: 0 });
    // 告警时刻前后录像自动留档（A13）：登记事件时刻 ± 窗口的片段档案；
    // 切片本体依赖 B 类流媒体，留档失败不阻断识别主链路，只记日志
    try {
      const preSeconds = secondsEnv("VIDEO_ARCHIVE_PRE_SECONDS", 30);
      const postSeconds = secondsEnv("VIDEO_ARCHIVE_POST_SECONDS", 60);
      const window = archiveWindow(detection.detectedAt, preSeconds, postSeconds);
      await archives.create({ id: randomUUID(), tenantId, cameraId: detection.cameraId, plotCode: detection.plotCode, source: "AI_EVENT", eventId: record.id, eventType: detection.eventType ?? "PEST", eventAt: detection.detectedAt, preSeconds, postSeconds, startedAt: window.startedAt, endedAt: window.endedAt, storageKey: "", playbackUrl: "", status: "PENDING", message: "流媒体服务未接入，片段待生成", note: "", createdAt: new Date().toISOString() });
    } catch (archiveError) { console.warn("录像留档登记失败（不阻断识别事件）:", archiveError instanceof Error ? archiveError.message : archiveError); }
    const result = await forward(detection, forwardOptions);
    record = (result.forwarded ? await aiEvents.markForwarded(tenantId, record.id, new Date().toISOString(), result.status, result.message) : await aiEvents.markFailed(tenantId, record.id, result.status, result.message)) ?? record;
    send(res, record.forwarded ? 201 : 202, record, traceId, result.message); return;
  }
  if (req.method === "GET" && url.pathname === "/api/v1/video/ai-events") { send(res, 200, await aiEvents.page(tenantId, aiQuery(url.searchParams)), traceId); return; }
  const aiRetryMatch = url.pathname.match(/^\/api\/v1\/video\/ai-events\/([^/]+)\/retry$/);
  if (aiRetryMatch && req.method === "POST") {
    const event = await aiEvents.find(tenantId, decodeURIComponent(aiRetryMatch[1]!));
    if (!event) { send(res, 404, null, traceId, "识别事件不存在"); return; }
    if (event.forwarded) { send(res, 400, null, traceId, "该识别事件已转发成功，无需重试"); return; }
    const result = await forward(toDetection(event), forwardOptions);
    const updated = (result.forwarded ? await aiEvents.markForwarded(tenantId, event.id, new Date().toISOString(), result.status, result.message) : await aiEvents.markFailed(tenantId, event.id, result.status, result.message)) ?? event;
    send(res, updated.forwarded ? 200 : 202, updated, traceId, result.message); return;
  }
  if (req.method === "GET" && url.pathname === "/api/v1/video/ptz-commands") { send(res, 200, await ptz.page(tenantId, ptzQuery(url.searchParams)), traceId); return; }
  const ptzRetryMatch = url.pathname.match(/^\/api\/v1\/video\/ptz-commands\/([^/]+)\/retry$/);
  if (ptzRetryMatch && req.method === "POST") {
    const command = await ptz.find(tenantId, decodeURIComponent(ptzRetryMatch[1]!));
    if (!command) { send(res, 404, null, traceId, "云台指令不存在"); return; }
    if (command.status === "SENT") { send(res, 400, null, traceId, "该指令已下发成功，无需重试"); return; }
    const delivered = await deliverPtz(tenantId, command);
    send(res, 200, delivered.command, traceId, delivered.message); return;
  }
  send(res, 404, null, traceId, "接口不存在");
} catch (error) { const { status, message } = toHttpError(error); send(res, status, null, traceId, message); } }); }
