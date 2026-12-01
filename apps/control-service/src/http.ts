import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { isDeepStrictEqual } from "node:util";

import { isJobCommandType, type ApiResponse, type PageResult } from "@agri/contracts";
import type { PrismaClientLike, Tx } from "@agri/db";
import type { OutboxService } from "@agri/mq";
import { authorizeRequest, configuredDeviceCallbackTenant, isDeviceCallbackAuthorized, ValidationError } from "@agri/shared";

import { buildFinishedEvent, DEFAULT_FERTILIZER_DENSITY_KG_PER_L } from "./command-finished.js";
import { buildIrrigationPlan, executionPlanOf, validateCommandParameters } from "./command-spec.js";
import type { IrrigationPlanInput } from "./command-spec.js";
import type { ControlAuthorization, ControlAuthorizationRepository } from "./authorization.repository.js";
import { CONTROL_STATUSES, TIMEOUT_ESTOP_IDEMPOTENCY_PREFIX, canTransition, isCommandOverdue, pendingMinutesOf } from "./control.repository.js";
import { InMemoryControlCommandRepository } from "./control.repository.js";
import type { ControlCommand, ControlCommandRepository, ControlCommandStatus, ControlCommandType, ControlOrigin } from "./control.repository.js";

/**
 * 控制指令 HTTP 接口。
 *
 * 人工指令必须同时带操作人身份与二次确认头，自动指令只由事件消费写入，
 * 因此这里不提供「无身份下发」的入口。
 *
 * 指令的生命周期靠 `/api/v1/control/device/*` 这条设备通道推进：网关先轮 `/pending`
 * 拿到本机在途指令，领取即 QUEUED→SENT，设备回执再推 ACKED/DONE/FAILED。该通道与遥测、
 * 视频 AI 回调共用 `DEVICE_CALLBACK_TOKEN`（x-device-token），现场没有设备网络时也允许持
 * device:control 的用户人工回填，避免指令永远停在「已入队」。两个通道的归属都由
 * `tenantOf` 现取，不信任请求体自报的租户。
 *
 * 装配了本地消息表（`outbox` + `withTransaction`）时，灌溉指令的 DONE 回执会在同一事务
 * 里追加一条 `control.irrigation.finished` 待投递事件；没有消息表就没有事件，
 * 状态照常结单——内存模式的事件出不了本进程，不值得为它假装一条闭环。
 */

const COMMAND_TYPES: ControlCommandType[] = [
  "SEEDING", "IRRIGATION", "WEEDING", "FERTILIZATION", "ESTOP",
  "PAUSE", "RESUME", "RETURN_HOME", "POWER_OFF", "TOOL_SWITCH", "TILLAGE", "SYNC_TIME",
];

/** 回执可上报的目标状态；SENT 由 dispatch 负责，不算回执；PAUSED 是设备自主暂停上报 */
const RECEIPT_STATUSES: ControlCommandStatus[] = ["ACKED", "PAUSED", "DONE", "FAILED"];

/** 结单必须带设备侧到位确认的指令类型：急停与断电都是「没人确认就不知道真停没停」的高危动作 */
const CONFIRM_REQUIRED_TYPES: readonly ControlCommandType[] = ["ESTOP", "POWER_OFF"];

/** 超时未回执的默认阈值（分钟），可用 CONTROL_RECEIPT_TIMEOUT_MIN 调整 */
export const DEFAULT_RECEIPT_TIMEOUT_MIN = 15;

/** HTTP JSON 请求体上限，避免超大 zones/curve 参数占用内存与事件循环 */
export const MAX_JSON_BODY_BYTES = 1024 * 1024;

/** 设备时钟允许超前服务端的最大偏差，超出的回执时刻一律拒绝 */
export const DEFAULT_RECEIPT_CLOCK_SKEW_MS = 5 * 60_000;

/** 网关一次轮询最多取多少条在途指令 */
const MAX_PENDING_PAGE_SIZE = 50;

/** 未配置 TENANT_ID 且请求没有可信租户头时的归属租户，与全仓演示租户同字面量 */
export const DEFAULT_TENANT = "tenant-demo";

/**
 * 超时阈值（分钟）：调用方给的覆盖值优先，其次环境变量，最后默认值。
 * 列表标记与定时收口共用这一个函数，避免「页面标红」和「后台改状态」两套口径。
 */
export function resolveReceiptTimeoutMin(override?: number): number {
  return Math.max(1, Number(override ?? process.env.CONTROL_RECEIPT_TIMEOUT_MIN ?? DEFAULT_RECEIPT_TIMEOUT_MIN) || DEFAULT_RECEIPT_TIMEOUT_MIN);
}

/** 回执时钟偏差必须是有限非负数；非法配置回落到默认五分钟 */
export function resolveReceiptClockSkewMs(override?: number): number {
  const value = Number(override ?? process.env.CONTROL_RECEIPT_CLOCK_SKEW_MS ?? DEFAULT_RECEIPT_CLOCK_SKEW_MS);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_RECEIPT_CLOCK_SKEW_MS;
}

/** 列表与回执响应附带的在途信息 */
type CommandView = ControlCommand & { pendingMin?: number; overdue: boolean };

function send<T>(res: ServerResponse, status: number, data: T | null, traceId: string, message = ""): void {
  const body: ApiResponse<T> = {
    code: status >= 400 ? `CONTROL-${status}` : "OK",
    message,
    data,
    traceId,
    timestamp: Date.now(),
  };
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function trace(req: IncomingMessage): string {
  return req.headers["x-request-id"]?.toString() || randomUUID();
}

/** 回调凭证校验失败，按认证错误响应，不能退回到请求头自报租户。 */
class DeviceCallbackAuthorizationError extends Error {
  constructor(readonly status: 401 | 403, message: string) {
    super(message);
  }
}

/** HTTP 请求体错误保留状态码，不能把超限误报成普通 JSON 400 */
class JsonBodyTooLargeError extends Error {
  readonly status = 413;

  constructor() {
    super(`请求体不能超过 ${MAX_JSON_BODY_BYTES} 字节`);
  }
}

/** 设备回调租户由凭证反查；租户头只能与凭证一致，不能用来扩大凭证范围。 */
function callbackTenantOf(req: IncomingMessage): string | undefined {
  const token = req.headers["x-device-token"]?.toString();
  if (!token) return undefined;
  if (!isDeviceCallbackAuthorized(token)) throw new DeviceCallbackAuthorizationError(401, "设备回调凭证无效");
  const tenantId = configuredDeviceCallbackTenant(token)!;
  const suppliedTenant = req.headers["x-tenant-id"]?.toString().trim();
  if (suppliedTenant !== undefined && suppliedTenant !== tenantId) {
    throw new DeviceCallbackAuthorizationError(403, "回调凭证不属于该租户");
  }
  return tenantId;
}

/**
 * 指令台账按租户隔离。
 * 租户只认网关透传的可信身份头（客户端自报的 x-tenant-id 已在网关丢弃），请求体里的
 * tenantId 一律忽略；设备回调从令牌反查租户，避免共享令牌跨租户冒用。
 */
function tenantOf(req: IncomingMessage): string {
  const callbackTenant = callbackTenantOf(req);
  const suppliedTenant = req.headers["x-tenant-id"]?.toString().trim();
  return callbackTenant ?? (suppliedTenant || process.env.TENANT_ID?.trim() || DEFAULT_TENANT);
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  const declaredLength = Number(req.headers["content-length"]);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BODY_BYTES) throw new JsonBodyTooLargeError();
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_JSON_BODY_BYTES) throw new JsonBodyTooLargeError();
    chunks.push(buffer);
  }
  const value: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ValidationError("请求体必须是 JSON 对象");
  return value as Record<string, unknown>;
}

/** 把纯日期（YYYY-MM-DD）扩展为当日 23:59:59.999，使「截止日」含当天全部指令 */
function endOfDay(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;
}

/** 取必填文本字段；抛错由外层统一回 400 */
function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new ValidationError(`${field} 不能为空`);
  return value.trim();
}

function hasExplicitReceiptAt(value: unknown): boolean {
  return value !== undefined && value !== null && value !== "";
}

/** 回执时间：普通回执缺省取服务端当前时间；显式时刻只允许在允许的时钟偏差内 */
function receiptAt(value: unknown, nowMs: number, clockSkewMs: number): string {
  if (!hasExplicitReceiptAt(value)) return new Date(nowMs).toISOString();
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new ValidationError("at 需为 ISO 时间字符串");
  const atMs = Date.parse(value);
  if (atMs > nowMs + clockSkewMs) throw new ValidationError(`at 不能晚于服务端当前时间（允许时钟偏差 ${clockSkewMs} 毫秒`);
  return new Date(atMs).toISOString();
}

/**
 * 回执时刻必须顺着生命周期走（迁移 031 的 receipt_order_check）。
 * 这条校验放在入口而不是靠数据库约束：SQL 模式撞 CHECK 会变成 500，内存模式却照收，
 * 两套部署对同一个错报文给出不同答复。
 */
function assertReceiptOrder(command: ControlCommand, status: ControlCommandStatus, at: string): void {
  const previous = [command.ackedAt, command.sentAt, command.pausedAt, command.resumedAt]
    .filter((value): value is string => value !== undefined)
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0];
  const label = status === "DONE" ? "结单" : status === "PAUSED" ? "暂停" : status === "ACKED" ? "接收" : "失败收口";
  if (["ACKED", "PAUSED", "DONE", "FAILED"].includes(status) && previous !== undefined && Date.parse(at) < Date.parse(previous)) {
    throw new ValidationError(`${label}回执的时刻（${at}）早于上一次状态推进（${previous}）`);
  }
}

function receiptText(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new ValidationError(`${field} 需为文本`);
  return value.trim();
}

function receiptResult(value: unknown): Record<string, unknown> | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object" || Array.isArray(value)) throw new ValidationError("result 需为 JSON 对象");
  return value as Record<string, unknown>;
}

/** 给指令附加在途信息：终态没有 pendingMin，超阈值即标记 overdue */
function toView(command: ControlCommand, timeoutMin: number, nowMs: number): CommandView {
  const waited = pendingMinutesOf(command, nowMs);
  return { ...command, ...(waited === undefined ? {} : { pendingMin: waited }), overdue: isCommandOverdue(command, nowMs, timeoutMin) };
}

function sameIdempotentRequest(existing: ControlCommand, requested: ControlCommand): boolean {
  return existing.deviceId === requested.deviceId
    && existing.plotCode === requested.plotCode
    && existing.type === requested.type
    && existing.scheduledAt === requested.scheduledAt
    && isDeepStrictEqual(existing.parameters, requested.parameters);
}

/** 解析分页与过滤条件，页码与条数在边界内被修正 */
function query(search: URLSearchParams, timeoutMin: number): {
  plotCode?: string;
  origin?: ControlOrigin;
  type?: ControlCommandType;
  status?: ControlCommandStatus;
  deviceId?: string;
  from?: string;
  to?: string;
  pending?: boolean;
  pendingOverMin?: number;
  page: number;
  size: number;
} {
  const page = Math.max(1, Number(search.get("page") || 1));
  const size = Math.min(200, Math.max(1, Number(search.get("size") || 20)));
  const plotCode = search.get("plotCode");
  const origin = search.get("origin");
  const type = search.get("type");
  const status = search.get("status");
  const deviceId = search.get("deviceId");
  const from = search.get("from");
  const to = search.get("to");
  const pending = search.get("pending") === "true";
  const overdue = search.get("overdue") === "true";
  return {
    ...(plotCode ? { plotCode } : {}),
    ...(origin === "EVENT" || origin === "MANUAL" ? { origin } : {}),
    ...(type && COMMAND_TYPES.includes(type as ControlCommandType) ? { type: type as ControlCommandType } : {}),
    ...(status && (CONTROL_STATUSES as readonly string[]).includes(status) ? { status: status as ControlCommandStatus } : {}),
    ...(deviceId ? { deviceId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to: endOfDay(to) } : {}),
    ...(pending || overdue ? { pending: true } : {}),
    ...(overdue ? { pendingOverMin: timeoutMin } : {}),
    page,
    size,
  };
}

/** HTTP 装配参数：`outbox` 与 `withTransaction` 必须成对给出 */
export interface ControlHttpOptions {
  receiptTimeoutMin?: number;
  /** 设备回执时钟允许超前服务端的毫秒数；缺省五分钟 */
  receiptClockSkewMs?: number;
  /** 料液密度（kg/L）：升计量设备回执换算施肥千克数用；缺省 1.0，按现场配方调整 */
  fertilizerDensityKgPerL?: number;
  /** 本地消息表；配置后灌溉结单同事务推一条完成事件 */
  outbox?: OutboxService;
  /** 事务句柄；配了消息表就必须给，否则状态改了事件却没落库 */
  withTransaction?: PrismaClientLike["$transaction"];
  /** 作业授权仓储（A8 范围管控）；不装配则不做范围校验，空表同样放行 */
  authorizations?: ControlAuthorizationRepository;
}

export function createControlHttpServer(
  repository: ControlCommandRepository = new InMemoryControlCommandRepository(),
  options: ControlHttpOptions = {},
): Server {
  if (options.outbox && !options.withTransaction) {
    throw new Error("灌溉完成事件要落消息表时必须配置事务句柄，避免状态与事件分家");
  }
  const timeoutMin = resolveReceiptTimeoutMin(options.receiptTimeoutMin);
  const receiptClockSkewMs = resolveReceiptClockSkewMs(options.receiptClockSkewMs);
  const fertilizerDensityKgPerL = options.fertilizerDensityKgPerL ?? DEFAULT_FERTILIZER_DENSITY_KG_PER_L;
  const outbox = options.outbox;
  const withTransaction = options.withTransaction;
  const authorizations = options.authorizations;
  const authorizedAt = async (tenantId: string, deviceId: string, plotCode: string, atIso: string): Promise<boolean> =>
    !authorizations || await authorizations.count(tenantId) === 0 || await authorizations.covers(tenantId, deviceId, plotCode, atIso);
  return createServer(async (req, res) => {
    const traceId = trace(req);
    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        send(res, 200, { status: "ok", service: "control" }, traceId);
        return;
      }
      // 查指令需要设备查看权限，下发指令需要设备控制权限；设备通道另认 x-device-token
      const denied = authorizeRequest(req, {
        read: "device:read",
        write: "device:control",
        callbackPaths: ["/api/v1/control/device"],
      });
      if (denied) { send(res, denied.status, null, traceId, denied.message); return; }

      if (req.method === "GET" && url.pathname === "/api/v1/control/commands/by-idempotency-key") {
        const idempotencyKey = url.searchParams.get("key")?.trim();
        if (!idempotencyKey || idempotencyKey.length > 200) {
          send(res, 400, null, traceId, "idempotencyKey 需为 1~200 个字符");
          return;
        }
        const command = await repository.findByIdempotencyKey(tenantOf(req), idempotencyKey);
        send(res, 200, command ? toView(command, timeoutMin, Date.now()) : null, traceId);
        return;
      }

      const commandMatch = url.pathname.match(/^\/api\/v1\/control\/commands\/([^/]+)$/);
      if (commandMatch && req.method === "GET") {
        const nowMs = Date.now();
        const command = await repository.find(tenantOf(req), decodeURIComponent(commandMatch[1]!));
        if (!command) { send(res, 404, null, traceId, "指令不存在"); return; }
        send(res, 200, toView(command, timeoutMin, nowMs), traceId);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/control/commands") {
        const nowMs = Date.now();
        const page: PageResult<ControlCommand> = await repository.page(tenantOf(req), query(url.searchParams, timeoutMin));
        send(res, 200, { ...page, items: page.items.map((item) => toView(item, timeoutMin, nowMs)) }, traceId);
        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/control/commands") {
        const confirmed = req.headers["x-confirm-action"]?.toString() === "CONFIRM";
        const operatorId = req.headers["x-user-id"]?.toString();
        if (!operatorId || !confirmed) {
          send(res, 409, null, traceId, "控制指令需要操作人身份和二次确认");
          return;
        }
        const body = await json(req);
        const type = body.type as ControlCommandType;
        if (!COMMAND_TYPES.includes(type)) {
          send(res, 400, null, traceId, "控制指令类型非法");
          return;
        }
        const parameters = body.parameters && typeof body.parameters === "object" ? { ...body.parameters as Record<string, unknown> } : {};
        let idempotencyKey: string | undefined;
        if (body.idempotencyKey !== undefined) {
          if (typeof body.idempotencyKey !== "string" || body.idempotencyKey.trim() === "" || body.idempotencyKey.trim().length > 200) {
            send(res, 400, null, traceId, "idempotencyKey 需为 1~200 个字符");
            return;
          }
          idempotencyKey = body.idempotencyKey.trim();
          if (idempotencyKey.startsWith(TIMEOUT_ESTOP_IDEMPOTENCY_PREFIX)) {
            send(res, 400, null, traceId, "idempotencyKey 使用系统保留前缀");
            return;
          }
        }
        // 水肥类指令的参数会直接决定用水量与配比，下发前必须校验，避免脏参数进入执行队列
        const parameterErrors = validateCommandParameters(type, parameters);
        if (parameterErrors.length > 0) {
          send(res, 400, null, traceId, parameterErrors.join("；"));
          return;
        }
        // 定时执行（方案 8.1 定时浇水）：可选的未来时刻，到点前设备网关领不走这条指令
        let scheduledAt: string | undefined;
        if (body.scheduledAt !== undefined && body.scheduledAt !== null && body.scheduledAt !== "") {
          if (typeof body.scheduledAt !== "string" || !Number.isFinite(Date.parse(body.scheduledAt))) {
            send(res, 400, null, traceId, "scheduledAt 需为 ISO 时间字符串");
            return;
          }
          if (Date.parse(body.scheduledAt) <= Date.now()) {
            send(res, 400, null, traceId, "定时执行时刻必须晚于当前时间，立即执行请不要传 scheduledAt");
            return;
          }
          scheduledAt = new Date(body.scheduledAt).toISOString();
        }
        // 把执行包络随指令一起入队：现场网关据此判断开多久、开到多少，不必自己重算方案
        const plan = executionPlanOf(type, parameters);
        const command: ControlCommand = {
          id: randomUUID(),
          // 归属只由可信身份头决定，请求体自报的 tenantId 不参与
          tenantId: tenantOf(req),
          deviceId: String(body.deviceId ?? ""),
          plotCode: typeof body.plotCode === "string" ? body.plotCode : "",
          operatorId,
          confirmedAt: new Date().toISOString(),
          type,
          parameters: plan === undefined ? parameters : { ...parameters, plan },
          status: "QUEUED",
          origin: "MANUAL",
          ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
          reason: typeof body.reason === "string" && body.reason !== "" ? body.reason : "人工确认执行",
          ...(scheduledAt === undefined ? {} : { scheduledAt }),
          version: 1,
          createdAt: new Date().toISOString(),
        };
        if (!command.deviceId) {
          send(res, 400, null, traceId, "控制指令需要设备标识");
          return;
        }
        if (idempotencyKey !== undefined) {
          const existing = await repository.findByIdempotencyKey(command.tenantId, idempotencyKey);
          if (existing) {
            if (!sameIdempotentRequest(existing, command)) {
              send(res, 409, null, traceId, "幂等键已用于不同指令内容");
              return;
            }
            send(res, 200, toView(existing, timeoutMin, Date.now()), traceId);
            return;
          }
        }
        // 作业联锁（B4）：同一设备同时只允许一条在途作业指令，两条作业抢同一台设备等于互相踩踏。
        // 控制类指令（急停/断电/暂停等）不在此列——它们是对在途作业的处置动作，不是新的作业。
        if (isJobCommandType(type) && await repository.hasActiveJob(command.tenantId, command.deviceId)) {
          send(res, 409, null, traceId, `作业联锁：设备 ${command.deviceId} 已有在途作业指令，完成或取消后再下发新作业指令`);
          return;
        }
        // PAUSE/RESUME 是指向另一条指令的联动指令：目标必须存在、同设备、且处在可暂停/可恢复的状态，
        // 否则入队一条永远联动不上的孤儿指令，现场设备也不知道该停谁
        if (type === "PAUSE" || type === "RESUME") {
          const targetId = typeof parameters.targetCommandId === "string" ? parameters.targetCommandId.trim() : "";
          if (!targetId) {
            send(res, 400, null, traceId, `${type} 指令需要 parameters.targetCommandId 指向目标指令`);
            return;
          }
          parameters.targetCommandId = targetId;
          const linkedTarget = await repository.find(command.tenantId, targetId);
          if (!linkedTarget) { send(res, 404, null, traceId, "目标指令不存在"); return; }
          if (linkedTarget.deviceId !== command.deviceId) {
            send(res, 400, null, traceId, "目标指令不属于该设备，不能跨设备暂停/恢复");
            return;
          }
          const allowed: readonly ControlCommandStatus[] = type === "PAUSE" ? ["SENT", "ACKED"] : ["PAUSED"];
          if (!allowed.includes(linkedTarget.status)) {
            send(res, 409, null, traceId, `目标指令当前状态为 ${linkedTarget.status}，${type === "PAUSE" ? "只有已下发/设备已接收的指令可以暂停" : "只有已暂停的指令可以恢复"}`);
            return;
          }
        }
        // 范围管控（方案 14.3）：启用后人工下发必须命中「设备 + 地块 + 当前时刻」的授权窗口。
        // 空表 = 未启用（放行）；事件自动指令不走这条入口，不受此约束
        if (!await authorizedAt(command.tenantId, command.deviceId, command.plotCode, scheduledAt ?? new Date().toISOString())) {
          send(res, 403, null, traceId, "超出作业授权范围：该设备/地块在计划执行时刻没有有效授权，请先在「作业授权」里建档或改期执行");
          return;
        }
        const created = await repository.create(command);
        if (!created) {
          if (idempotencyKey !== undefined) {
            const existing = await repository.findByIdempotencyKey(command.tenantId, idempotencyKey);
            if (existing && sameIdempotentRequest(existing, command)) {
              send(res, 200, toView(existing, timeoutMin, Date.now()), traceId);
              return;
            }
          }
          send(res, 409, null, traceId, "指令创建冲突，请刷新后重试");
          return;
        }
        send(res, 202, toView(created, timeoutMin, Date.now()), traceId);
        return;
      }

      // 人工取消：只撤尚未被网关领取的 QUEUED 指令，与墒情上限自动停灌同一跃迁。
      // 已领取的指令平台远程关不了阀，取消不了就明说，让操作人走急停而不是以为撤回了。
      const cancelMatch = url.pathname.match(/^\/api\/v1\/control\/commands\/([^/]+)\/cancel$/);
      if (cancelMatch?.[1] && req.method === "POST") {
        const operatorId = req.headers["x-user-id"]?.toString();
        if (!operatorId) { send(res, 409, null, traceId, "取消指令需要操作人身份"); return; }
        const body = await json(req);
        const tenantId = tenantOf(req);
        const target = await repository.find(tenantId, decodeURIComponent(cancelMatch[1]));
        if (!target) { send(res, 404, null, traceId, "指令不存在"); return; }
        if (target.status !== "QUEUED") { send(res, 409, null, traceId, `指令当前状态为 ${target.status}，只有未领取（QUEUED）的指令可以取消，在途指令请走急停`); return; }
        const reason = receiptText(body.reason, "reason");
        const updated = await repository.transition(tenantId, {
          id: target.id,
          status: "CANCELLED",
          at: new Date().toISOString(),
          version: target.version,
          message: `${operatorId} 人工取消${reason ? `：${reason}` : ""}`,
        });
        if (!updated) { send(res, 409, null, traceId, "指令已被网关领取或状态已变化，请刷新后重试"); return; }
        send(res, 200, toView(updated, timeoutMin, Date.now()), traceId);
        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/control/device/in-transit") {
        const deviceId = url.searchParams.get("deviceId")?.trim();
        if (!deviceId) { send(res, 400, null, traceId, "查询在途作业需要设备标识 deviceId"); return; }
        const excludeCommandId = url.searchParams.get("excludeCommandId")?.trim() || undefined;
        send(res, 200, { inTransit: await repository.hasActiveJob(tenantOf(req), deviceId, excludeCommandId) }, traceId);
        return;
      }

      // 设备通道 ①：网关轮询本机还在途的指令。领取接口只认 commandId，而现场网关手里
      // 只有设备编号和回调令牌——没有它就只能靠人告诉它「该干活了」。
      // 返回 QUEUED/SENT/ACKED/PAUSED 四态：崩在两次轮询之间的网关要能接着把已领取、
      // 已写入但未结单的指令做完，而不是干等到超时被收口。定时指令未到点不可领取（dueOnly），
      // 到点后自然进入轮询结果，不需要独立的定时下发器。
      if (req.method === "GET" && url.pathname === "/api/v1/control/device/pending") {
        const deviceId = url.searchParams.get("deviceId")?.trim();
        if (!deviceId) { send(res, 400, null, traceId, "轮询待执行指令需要设备标识 deviceId"); return; }
        const nowMs = Date.now();
        const page: PageResult<ControlCommand> = await repository.page(tenantOf(req), {
          deviceId,
          pending: true,
          dueOnly: true,
          // 按下发先后执行：倒序翻页会让最早的指令永远排在下一页
          ascending: true,
          page: Math.max(1, Number(url.searchParams.get("page") || 1)),
          size: Math.min(MAX_PENDING_PAGE_SIZE, Math.max(1, Number(url.searchParams.get("size") || MAX_PENDING_PAGE_SIZE) || MAX_PENDING_PAGE_SIZE)),
        });
        send(res, 200, { ...page, items: page.items.map((item) => toView(item, timeoutMin, nowMs)) }, traceId);
        return;
      }

      // 设备通道 ②：网关领取指令，把入队推进为已下发。已推进过的指令按幂等返回，
      // 免得网关重试时拿到 409 再猜自己有没有领到过。
      if (req.method === "POST" && url.pathname === "/api/v1/control/device/dispatch") {
        const body = await json(req);
        const nowMs = Date.now();
        const callbackTenant = callbackTenantOf(req);
        const tenantId = callbackTenant ?? tenantOf(req);
        const target = await repository.find(tenantId, requiredText(body.commandId, "commandId"));
        if (!target) { send(res, 404, null, traceId, "指令不存在"); return; }
        const deviceId = callbackTenant ? requiredText(body.deviceId, "deviceId") : receiptText(body.deviceId, "deviceId");
        if (deviceId && deviceId !== target.deviceId) { send(res, 409, null, traceId, "指令不属于该设备，不能下发"); return; }
        if (target.status === "FAILED" && body.requireQueued !== true) { send(res, 409, null, traceId, "指令已标记失败，不能再次下发"); return; }
        if (target.status !== "QUEUED") {
          // MQTT 出站队列恢复时只允许补发 SENT；其余状态统一返回 dispatchable:false，供中继清理 outbox。
          // 普通网关重试仍按原口径幂等返回，避免网络重试改变 HTTP/Modbus 通道行为。
          if (body.requireQueued === true) send(res, 200, { ...toView(target, timeoutMin, nowMs), dispatchable: target.status === "SENT" }, traceId);
          else send(res, 200, toView(target, timeoutMin, nowMs), traceId);
          return;
        }
        if (target.scheduledAt !== undefined && Date.parse(target.scheduledAt) > nowMs) {
          send(res, 409, null, traceId, "定时指令尚未到执行时间，不能提前下发");
          return;
        }
        // 建单时的目标状态可能已过期，领取前必须按当前状态重新校验暂停/恢复联动。
        if (target.type === "PAUSE" || target.type === "RESUME") {
          const targetId = typeof target.parameters.targetCommandId === "string" ? target.parameters.targetCommandId.trim() : "";
          const linkedTarget = targetId ? await repository.find(tenantId, targetId) : null;
          if (!linkedTarget) { send(res, 409, null, traceId, "目标指令不存在，不能下发暂停/恢复指令"); return; }
          if (linkedTarget.deviceId !== target.deviceId) { send(res, 409, null, traceId, "目标指令不属于该设备，不能下发暂停/恢复指令"); return; }
          const allowed: readonly ControlCommandStatus[] = target.type === "PAUSE" ? ["SENT", "ACKED"] : ["PAUSED"];
          if (!allowed.includes(linkedTarget.status)) {
            send(res, 409, null, traceId, `目标指令当前状态为 ${linkedTarget.status}，不能下发${target.type === "PAUSE" ? "暂停" : "恢复"}指令`);
            return;
          }
        }
        if (isJobCommandType(target.type) && await repository.hasActiveJob(tenantId, target.deviceId, target.id)) {
          send(res, 409, null, traceId, "作业联锁：设备已有其它在途作业指令");
          return;
        }
        // 建单校验计划时刻，领取时再校验当前授权；窗口已撤销或到点后无授权都不得下发。
        if (!await authorizedAt(tenantId, target.deviceId, target.plotCode, new Date(nowMs).toISOString())) {
          send(res, 403, null, traceId, "超出作业授权范围：该设备/地块当前时刻没有有效授权，不能下发指令");
          return;
        }
        const message = receiptText(body.message, "message");
        const updated = await repository.transition(tenantId, {
          id: target.id,
          status: "SENT",
          at: receiptAt(body.at, nowMs, receiptClockSkewMs),
          version: target.version,
          ...(message === undefined ? {} : { message }),
        });
        if (!updated) { send(res, 409, null, traceId, "指令状态已被其它回执推进或尚未到执行时间，请刷新后重试"); return; }
        send(res, 200, { ...toView(updated, timeoutMin, Date.now()), ...(body.requireQueued === true ? { dispatchable: true } : {}) }, traceId);
        return;
      }

      // 设备通道 ③：执行回执。SENT/ACKED → ACKED/DONE，任一在途状态都可被 FAILED 收口；
      // 急停指令的 DONE 必须带 result.confirmed=true，否则视为「没确认到位」不予结单。
      if (req.method === "POST" && url.pathname === "/api/v1/control/device/receipt") {
        const body = await json(req);
        const receivedAtMs = Date.now();
        const receivedAt = new Date(receivedAtMs).toISOString();
        const callbackTenant = callbackTenantOf(req);
        const tenantId = callbackTenant ?? tenantOf(req);
        const status = requiredText(body.status, "status") as ControlCommandStatus;
        if (!RECEIPT_STATUSES.includes(status)) {
          send(res, 400, null, traceId, `status 需为 ${RECEIPT_STATUSES.join("/")} 之一，下发确认请用 /device/dispatch`);
          return;
        }
        const message = receiptText(body.message, "message");
        const result = receiptResult(body.result);
        // 报文本身先验完再查状态机：`at` 不合法属于请求体错误，不该因为指令恰好在别的状态被报成 409
        const explicitAt = hasExplicitReceiptAt(body.at);
        const at = receiptAt(body.at, receivedAtMs, receiptClockSkewMs);
        if (status === "FAILED" && message === undefined) throw new ValidationError("FAILED 回执必须说明失败原因（message）");
        const target = await repository.find(tenantId, requiredText(body.commandId, "commandId"));
        if (!target) { send(res, 404, null, traceId, "指令不存在"); return; }
        const deviceId = callbackTenant ? requiredText(body.deviceId, "deviceId") : receiptText(body.deviceId, "deviceId");
        if (deviceId && deviceId !== target.deviceId) { send(res, 409, null, traceId, "回执设备与指令设备不一致"); return; }
        // 急停/断电的 DONE 必须有到位确认，否则等于「没人确认设备真的停了」就结单
        if (CONFIRM_REQUIRED_TYPES.includes(target.type) && status === "DONE" && result?.confirmed !== true) {
          send(res, 400, null, traceId, `${target.type === "ESTOP" ? "急停" : "断电"}指令的执行完成回执必须带到位确认（result.confirmed=true）`);
          return;
        }
        if (status === "ACKED" && target.status === "PAUSED") {
          if (!explicitAt) {
            send(res, 400, null, traceId, "解除暂停的 ACKED 回执必须显式提供 at，不能把迟到回执当作新恢复");
            return;
          }
          if (target.pausedAt !== undefined && Date.parse(at) <= Date.parse(target.pausedAt)) {
            send(res, 409, null, traceId, "解除暂停的 ACKED 回执时刻必须晚于最近一次暂停，拒绝跨周期陈旧回执");
            return;
          }
        }
        if (status === "PAUSED" && target.status === "ACKED" && target.resumedAt !== undefined
          && Date.parse(at) <= Date.parse(target.resumedAt)) {
          send(res, 409, null, traceId, "暂停回执时刻必须晚于目标最近一次恢复，拒绝跨周期陈旧回执");
          return;
        }
        // 同态回执幂等返回先于联动校验：重复投递的 DONE 不该因目标状态已推进而被误报 409
        if (target.status === status) { send(res, 200, toView(target, timeoutMin, Date.now()), traceId); return; }
        // PAUSE/RESUME 结单联动目标指令：目标必须仍处在可暂停/可恢复的状态，
        // 联动与本体结单同事务提交，要么两条一起推进要么都不动，不留「暂停指令已完成但目标还在跑」的分家状态
        let linked: { id: string; status: ControlCommandStatus; version: number } | undefined;
        if (status === "DONE" && (target.type === "PAUSE" || target.type === "RESUME")) {
          const targetId = typeof target.parameters.targetCommandId === "string" ? target.parameters.targetCommandId : "";
          const linkedTarget = targetId ? await repository.find(tenantId, targetId) : null;
          if (!linkedTarget) { send(res, 409, null, traceId, "目标指令不存在，无法联动结单，请核实后改报 FAILED"); return; }
          const desired: ControlCommandStatus = target.type === "PAUSE" ? "PAUSED" : "ACKED";
          if (target.type === "RESUME" && linkedTarget.status === "PAUSED" && !explicitAt) {
            send(res, 400, null, traceId, "解除暂停的 RESUME 结单回执必须显式提供 at，不能把迟到回执当作新恢复");
            return;
          }
          const staleBefore = target.type === "PAUSE" ? linkedTarget.resumedAt : linkedTarget.pausedAt;
          if (staleBefore !== undefined && Date.parse(at) <= Date.parse(staleBefore)) {
            send(res, 409, null, traceId, `${target.type} 指令结单时刻必须晚于目标最近一次${target.type === "PAUSE" ? "恢复" : "暂停"}，拒绝陈旧联动`);
            return;
          }
          try {
            assertReceiptOrder(linkedTarget, desired, at);
          } catch (error) {
            send(res, 400, null, traceId, error instanceof Error ? error.message : "目标指令回执时序非法");
            return;
          }
          // 目标已处在期望状态（重复回执/设备自主上报先到）时跳过联动，不空转推高版本
          if (linkedTarget.status !== desired) {
            if (!canTransition(linkedTarget.status, desired)) {
              send(res, 409, null, traceId, `目标指令当前状态为 ${linkedTarget.status}，不接受联动${desired === "PAUSED" ? "暂停" : "恢复"}，请刷新后重试`);
              return;
            }
            linked = { id: linkedTarget.id, status: desired, version: linkedTarget.version };
          }
        }
        if (!canTransition(target.status, status)) {
          send(res, 409, null, traceId, `指令当前状态为 ${target.status}，不接受 ${status} 回执`);
          return;
        }
        assertReceiptOrder(target, status, at);
        const transition = {
          id: target.id,
          status,
          at,
          version: target.version,
          ...(message === undefined ? {} : { message }),
          ...(result === undefined ? {} : { result }),
        };
        // 水肥类指令结单回流一条完成事件：灌溉记用水量，施肥记配方总投肥量，
        // 口径分主题——把施肥的肥料量算进灌溉用水会虚报，两类各说各的账。
        const finished = status === "DONE" ? buildFinishedEvent(target, at, result, fertilizerDensityKgPerL) : undefined;
        const linkedTransition = linked ? {
          id: linked.id,
          status: linked.status,
          at,
          version: linked.version,
          message: `由 ${target.type} 指令 ${target.id} 结单联动${linked.status === "PAUSED" ? "暂停" : "恢复"}`,
        } : undefined;
        const apply = async (tx?: Tx): Promise<ControlCommand | null> => {
          // 先跃迁再入队：跃迁被版本拦住时不留一条没人结单的事件
          const updated = await repository.transition(tenantId, transition, tx);
          if (!updated) return null;
          // 联动跃迁失败（目标被其它回执抢先推进）时整体回滚，本体结单也不落，设备重试回执即可
          if (linkedTransition) {
            const linkedUpdated = await repository.transition(tenantId, linkedTransition, tx);
            if (!linkedUpdated) throw new Error("联动指令状态已被其它回执推进，本次结单整体回滚");
          }
          if (status === "DONE" && result?.confirmed === true && CONFIRM_REQUIRED_TYPES.includes(target.type)
            && target.idempotencyKey?.startsWith(TIMEOUT_ESTOP_IDEMPOTENCY_PREFIX) !== true) {
            await repository.failActiveJobs(
              tenantId,
              target.deviceId,
              target.id,
              // 安全收口使用服务端接收时间，不回写设备可能迟报的历史 at；仓储再逐行取安全时序下限。
              receivedAt,
              `设备已由${target.type === "ESTOP" ? "急停" : "断电"}指令 ${target.id} 确认停车，原作业指令收口为失败`,
              tx,
            );
          }
          if (finished && outbox) {
            await outbox.enqueue(tx, finished.topic, finished.payload, {
              tenantId,
              traceId: `control-finished:${target.id}`,
              producer: "control",
            });
          }
          return updated;
        };
        const updated = withTransaction
          ? await withTransaction(apply)
          : linkedTransition && repository.transitionPair
            ? (await repository.transitionPair(tenantId, transition, linkedTransition))?.command ?? null
            : await apply(undefined);
        if (!updated) { send(res, 409, null, traceId, "指令状态已被其它回执推进，请刷新后重试"); return; }
        send(res, 200, toView(updated, timeoutMin, Date.now()), traceId);
        return;
      }

      // 方案预演：只算不执行，用于前端确认用水量与阀门时序，不写指令表
      if (req.method === "POST" && url.pathname === "/api/v1/control/irrigation-plans") {
        const confirmed = req.headers["x-confirm-action"]?.toString() === "CONFIRM";
        const operatorId = req.headers["x-user-id"]?.toString();
        if (!operatorId || !confirmed) {
          send(res, 409, null, traceId, "灌溉方案需要操作人身份和二次确认");
          return;
        }
        const body = await json(req);
        const zones = Array.isArray(body.zones) ? body.zones : undefined;
        if (!zones) {
          send(res, 400, null, traceId, "灌溉方案需要 zones 分区列表");
          return;
        }
        const input: IrrigationPlanInput = {
          ...(typeof body.plotCode === "string" ? { plotCode: body.plotCode } : {}),
          zones: zones as IrrigationPlanInput["zones"],
          ...(body.flowM3h !== undefined ? { flowM3h: Number(body.flowM3h) } : {}),
          ...(body.recipe && typeof body.recipe === "object" ? { recipe: body.recipe as NonNullable<IrrigationPlanInput["recipe"]> } : {}),
          ...(body.stir && typeof body.stir === "object" ? { stir: body.stir as NonNullable<IrrigationPlanInput["stir"]> } : {}),
        };
        send(res, 200, buildIrrigationPlan(input), traceId);
        return;
      }

      // 作业授权管理（A8）：列表/建档/删除。网关按 /api/v1/control 前缀映射 device:read/device:control，
      // 无需新增权限码。未装配仓储时回 501，避免前端以为管控已启用却实际没有校验
      if (url.pathname === "/api/v1/control/authorizations" && req.method === "GET") {
        if (!authorizations) { send(res, 501, null, traceId, "作业授权仓储未装配"); return; }
        send(res, 200, await authorizations.list(tenantOf(req)), traceId);
        return;
      }
      if (url.pathname === "/api/v1/control/authorizations" && req.method === "POST") {
        if (!authorizations) { send(res, 501, null, traceId, "作业授权仓储未装配"); return; }
        const operatorId = req.headers["x-user-id"]?.toString();
        if (!operatorId) { send(res, 409, null, traceId, "建档作业授权需要操作人身份"); return; }
        const body = await json(req);
        const validFrom = receiptText(body.validFrom, "validFrom");
        const validTo = receiptText(body.validTo, "validTo");
        if (!validFrom || !validTo || !Number.isFinite(Date.parse(validFrom)) || !Number.isFinite(Date.parse(validTo))) {
          send(res, 400, null, traceId, "授权窗口需给出 validFrom/validTo 两个 ISO 时间");
          return;
        }
        if (Date.parse(validTo) <= Date.parse(validFrom)) {
          send(res, 400, null, traceId, "授权结束时刻必须晚于开始时刻");
          return;
        }
        const deviceId = receiptText(body.deviceId, "deviceId");
        const plotCode = receiptText(body.plotCode, "plotCode");
        const note = receiptText(body.note, "note");
        if (note !== undefined && note.length > 200) { send(res, 400, null, traceId, "授权依据不能超过 200 字"); return; }
        const record: ControlAuthorization = {
          id: randomUUID(),
          tenantId: tenantOf(req),
          ...(deviceId ? { deviceId } : {}),
          ...(plotCode ? { plotCode } : {}),
          validFrom: new Date(validFrom).toISOString(),
          validTo: new Date(validTo).toISOString(),
          ...(note ? { note } : {}),
          createdBy: operatorId,
          createdAt: new Date().toISOString(),
        };
        send(res, 201, await authorizations.create(record), traceId);
        return;
      }
      const authorizationMatch = url.pathname.match(/^\/api\/v1\/control\/authorizations\/([^/]+)$/);
      if (authorizationMatch?.[1] && req.method === "DELETE") {
        if (!authorizations) { send(res, 501, null, traceId, "作业授权仓储未装配"); return; }
        const operatorId = req.headers["x-user-id"]?.toString();
        if (!operatorId) { send(res, 409, null, traceId, "删除作业授权需要操作人身份"); return; }
        const removed = await authorizations.remove(tenantOf(req), decodeURIComponent(authorizationMatch[1]));
        send(res, removed ? 200 : 404, null, traceId, removed ? "" : "授权不存在");
        return;
      }

      send(res, 404, null, traceId, "接口不存在");
    } catch (error) {
      if (error instanceof DeviceCallbackAuthorizationError || error instanceof JsonBodyTooLargeError) {
        send(res, error.status, null, traceId, error.message);
        return;
      }
      send(res, 400, null, traceId, error instanceof Error ? error.message : "请求处理失败");
    }
  });
}
