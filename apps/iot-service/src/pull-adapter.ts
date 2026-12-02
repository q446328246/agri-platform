import type { PullSpool } from "./pull-spool.js";
import { FilePullSpool, MemoryPullSpool } from "./pull-spool.js";

/**
 * 第三方 IoT 平台「HTTP 定时拉取」接入适配器。
 *
 * 部分厂商不开放 MQTT 直连，只提供一个 HTTP 接口返回实时数据（JSON）。平台按固定周期
 * 拉取 → 按配置把厂商字段映射成平台遥测字段 → 归一后转发到遥测服务落库，与 MQTT 直连
 * 同一条 report 契约。厂商字段差异全部挡在 `mapping` 里，换品牌只改配置不动业务代码。
 *
 * 拉取源由 `IOT_PULL_SOURCES`（JSON 数组）或编程注入给出；`IOT_PULL_ENABLED=1` 才启动。
 *
 * 断网续传（需求 13.1）：上报中转失败（网络不可达或 5xx）的点先进本地缓存、按采集时间戳暂存，
 * 链路恢复后定时补传；遥测落库按 (deviceId, metric, depthCm, recordedAt) 幂等去重，补传重复不多记。
 */

export interface PullPoint {
  /** 厂商设备序列号，经 resolveDeviceId 换成平台内设备 id */
  deviceNo?: string;
  /** 已知的平台内设备 id，优先于 deviceNo */
  deviceId?: string;
  plotCode?: string;
  metric: string;
  value: number;
  unit?: string;
  recordedAt?: string;
  depthCm?: number;
}

export interface PullSourceConfig {
  /** 日志标识 */
  name: string;
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  /** POST 请求体（method=POST 时使用） */
  body?: unknown;
  /** 拉取周期（毫秒），下限 1000 */
  intervalMs: number;
  /** 响应 JSON 中数据数组的点路径，缺省取根（响应本身即数组） */
  extract?: string;
  /** 厂商字段 → 平台字段映射；未给出的字段按同名取 */
  mapping?: Record<string, string>;
}

export interface PullAdapterLogger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
}

export interface PullAdapterOptions {
  sources: PullSourceConfig[];
  telemetryUrl: string;
  tenantId: string;
  deviceToken?: string;
  /** 厂商序列号 → 平台设备 id；解析不到返回 null（该点跳过） */
  resolveDeviceId: (deviceNo: string) => Promise<string | null>;
  /** 拉取成功时回调（用于点亮设备在线） */
  onDeviceActivity?: (deviceId: string) => void | Promise<void>;
  fetchImpl?: typeof fetch;
  logger?: PullAdapterLogger;
  now?: () => number;
  /** 持久缓存文件路径；未指定时仅使用内存（便于测试），capacity 缺省 5000，0 关闭 */
  spool?: { capacity?: number; filePath?: string };
}

export interface PullAdapter {
  start(): void;
  stop(): Promise<void>;
  /** 立即拉取全部源一轮；返回成功转发的点数，供测试与手动触发 */
  pullOnce(): Promise<number>;
  /** 当前待补传的缓存点数 */
  spoolSize(): number;
  /** 立即补传一轮缓存点；返回成功补传数，网络/5xx 保留待下轮 */
  flush(): Promise<number>;
}

/** 平台字段默认从厂商同名字段取；这些是可直接透传的字段 */
const PASSTHROUGH_FIELDS = ["deviceNo", "deviceId", "plotCode", "metric", "value", "unit", "recordedAt", "depthCm"] as const;
/** 按点路径从响应里取数组：`data.items` → obj.data.items；缺省即根 */
export function extractArray(payload: unknown, path?: string): unknown[] {
  let node: unknown = payload;
  if (path) {
    for (const key of path.split(".").filter(Boolean)) {
      if (node === null || node === undefined || typeof node !== "object") return [];
      node = (node as Record<string, unknown>)[key];
    }
  }
  return Array.isArray(node) ? node : [];
}

/**
 * 把一条厂商数据映射成 PullPoint：先按 mapping 取厂商字段名，再按平台字段名回填。
 * metric/value 为必备；value 必须是有限数值，否则返回 null（脏点跳过，不编造）。
 */
export function mapItem(raw: unknown, mapping: Record<string, string> = {}): PullPoint | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const read = (field: (typeof PASSTHROUGH_FIELDS)[number]): unknown => {
    const vendorKey = mapping[field] ?? field;
    return item[vendorKey];
  };
  const metric = String(read("metric") ?? "").trim();
  const value = Number(read("value"));
  if (!metric || !Number.isFinite(value)) return null;
  const point: PullPoint = { metric, value };
  const deviceNo = read("deviceNo");
  if (typeof deviceNo === "string" && deviceNo.trim()) point.deviceNo = deviceNo.trim();
  const deviceId = read("deviceId");
  if (typeof deviceId === "string" && deviceId.trim()) point.deviceId = deviceId.trim();
  const plotCode = read("plotCode");
  if (typeof plotCode === "string" && plotCode) point.plotCode = plotCode;
  const unit = read("unit");
  if (typeof unit === "string" && unit) point.unit = unit;
  const recordedAt = read("recordedAt");
  if (typeof recordedAt === "string" && recordedAt) point.recordedAt = recordedAt;
  const depthCm = read("depthCm");
  if (Number.isInteger(Number(depthCm)) && depthCm !== undefined && depthCm !== null && depthCm !== "") point.depthCm = Number(depthCm);
  return point;
}

export function createPullAdapter(options: PullAdapterOptions): PullAdapter {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const logger = options.logger ?? {
    info: (message, meta) => console.log(`[pull-adapter] ${message}`, meta ?? {}),
    warn: (message, meta) => console.warn(`[pull-adapter] ${message}`, meta ?? {}),
  };
  const now = options.now ?? Date.now;
  const telemetryBase = options.telemetryUrl.replace(/\/+$/, "");
  const timers: Array<ReturnType<typeof setInterval>> = [];
  let stopping = false;
  const active = new Set<Promise<unknown>>();
  const spoolCapacity = Math.max(0, options.spool?.capacity ?? 5000);
  let spool: PullSpool;
  try {
    spool = options.spool?.filePath
      ? new FilePullSpool(options.spool.filePath, spoolCapacity)
      : new MemoryPullSpool(spoolCapacity);
  } catch (error) {
    // 缓存文件损坏或目录不可写时降级内存队列：拉取接入不该阻断服务启动，且内存队列仍能扛本轮断网
    logger.warn("边缘缓存文件不可用，回退内存队列", { error: error instanceof Error ? error.message : String(error) });
    spool = new MemoryPullSpool(spoolCapacity);
  }
  let flushing: Promise<number> | undefined;

  const headers = (extra?: Record<string, string>): Record<string, string> => ({
    "content-type": "application/json",
    "x-tenant-id": options.tenantId,
    ...(options.deviceToken ? { "x-device-token": options.deviceToken } : {}),
    ...(extra ?? {}),
  });

  /**
   * 上报一个点，返回三分结果：sent 成功、retry 值得补传（网络中断或 5xx）、drop 永久拒绝（4xx 脏数据）。
   * 只有 retry 才进本地缓存，脏点不占缓存也不反复重试。
   */
  async function deliver(point: PullPoint, deviceId: string): Promise<"sent" | "retry" | "drop"> {
    let response: Response;
    try {
      response = await fetchImpl(`${telemetryBase}/api/v1/telemetry/report`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          deviceId,
          metric: point.metric,
          value: point.value,
          ...(point.plotCode !== undefined ? { plotCode: point.plotCode } : {}),
          ...(point.unit !== undefined ? { unit: point.unit } : {}),
          ...(point.recordedAt !== undefined ? { recordedAt: point.recordedAt } : {}),
          ...(point.depthCm !== undefined ? { depthCm: point.depthCm } : {}),
        }),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return "retry";
    }
    if (response.ok) return "sent";
    return [400, 404].includes(response.status) ? "drop" : "retry";
  }

  /** 冻结采集时间：没有 recordedAt 的先补一个，补传时才反映真实采集时刻而非补传时刻 */
  function freeze(point: PullPoint): PullPoint {
    return point.recordedAt !== undefined ? point : { ...point, recordedAt: new Date(now()).toISOString() };
  }

  function enqueue(entries: Array<{ point: PullPoint; deviceId: string }>): void {
    try {
      const dropped = spool.enqueue(entries.map(({ point, deviceId }) => ({ point: freeze(point), deviceId })));
      if (dropped > 0) {
        logger.warn("边缘缓存已满，淘汰最旧点", { dropped, pending: spool.size });
      }
    } catch (error) {
      // 快照写失败时保留队列表征丢失风险：降级告警而非中断本轮拉取
      logger.warn("边缘缓存暂存写入失败", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  async function forwardPoint(point: PullPoint, deviceId: string): Promise<"sent" | "retry" | "drop"> {
    const result = await deliver(point, deviceId);
    if (result === "sent" && options.onDeviceActivity) {
      await Promise.resolve(options.onDeviceActivity(deviceId)).catch(() => undefined);
    }
    return result;
  }

  async function pullSource(source: PullSourceConfig): Promise<number> {
    let payload: unknown;
    try {
      const response = await fetchImpl(source.url, {
        method: source.method ?? "GET",
        headers: headers(source.headers),
        ...(source.method === "POST" && source.body !== undefined ? { body: JSON.stringify(source.body) } : {}),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) { logger.warn("拉取源返回非 2xx", { source: source.name, status: response.status }); return 0; }
      payload = await response.json();
    } catch (error) {
      logger.warn("拉取源请求失败", { source: source.name, error: error instanceof Error ? error.message : String(error) });
      return 0;
    }
    const queued: Array<{ point: PullPoint; deviceId: string }> = [];
    for (const raw of extractArray(payload, source.extract)) {
      const point = mapItem(raw, source.mapping);
      if (!point) continue;
      let deviceId = point.deviceId ?? null;
      if (!deviceId && point.deviceNo) deviceId = await options.resolveDeviceId(point.deviceNo).catch(() => null);
      if (!deviceId) { logger.warn("拉取点未匹配到台账设备，已跳过", { source: source.name, deviceNo: point.deviceNo }); continue; }
      queued.push({ point, deviceId });
    }
    if (spoolCapacity === 0) return deliverDirectly(queued);
    enqueue(queued);
    if (spool.size > 0) logger.info("遥测已暂存待投递", { source: source.name, pending: spool.size });
    return flush();
  }

  /** 零容量即不缓冲：直接在线投递，失败即丢（与启用前的行为一致） */
  async function deliverDirectly(queued: Array<{ point: PullPoint; deviceId: string }>): Promise<number> {
    let forwarded = 0;
    for (const { point, deviceId } of queued) {
      if ((await forwardPoint(point, deviceId)) === "sent") forwarded += 1;
    }
    return forwarded;
  }

  async function pullOnce(): Promise<number> {
    let total = 0;
    for (const source of options.sources) total += await pullSource(source);
    return total;
  }

  function rememberQueueState(): void {
    try {
      spool.persist();
    } catch (error) {
      // 队列已从内存移除但快照写失败：最坏是下轮重发一个点，遥测幂等去重兜底
      logger.warn("边缘缓存快照写入失败", { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** 按 FIFO 补传缓存点：成功或永久拒绝后持久移除队头，网络/5xx 保留等待下轮 */
  async function flushQueue(): Promise<number> {
    let sent = 0;
    while (spool.size > 0 && !stopping) {
      const head = spool.peek()!;
      const result = await forwardPoint(head.point, head.deviceId);
      if (result === "retry") break;
      spool.removeHead();
      rememberQueueState();
      if (result === "sent") sent += 1;
    }
    if (sent > 0) logger.info("边缘缓存补传完成", { sent, pending: spool.size });
    return sent;
  }

  function flush(): Promise<number> {
    if (flushing) return flushing;
    flushing = flushQueue().finally(() => { flushing = undefined; });
    return flushing;
  }

  return {
    start(): void {
      if (stopping) return;
      for (const source of options.sources) {
        const interval = Math.max(1000, source.intervalMs);
        // 启动即拉一轮，缩短首次数据延迟
        const initial = pullSource(source).catch((error) => logger.warn("拉取源首轮失败", { source: source.name, error: String(error) }));
        active.add(initial);
        void initial.finally(() => active.delete(initial));
        const timer = setInterval(() => {
          const task = pullSource(source).catch((error) => logger.warn("拉取源轮询失败", { source: source.name, error: String(error) }));
          active.add(task);
          void task.finally(() => active.delete(task));
        }, interval);
        timer.unref();
        timers.push(timer);
        logger.info("拉取源已启动", { source: source.name, intervalMs: interval });
      }
      // 补传定时器：与拉取解耦，链路恢复后按固定节拍回放缓存
      if (options.sources.length > 0 && spoolCapacity > 0) {
        const flushTimer = setInterval(() => {
          const task = flush().catch((error) => logger.warn("边缘缓存补传失败", { error: String(error) }));
          active.add(task);
          void task.finally(() => active.delete(task));
        }, 5000);
        flushTimer.unref();
        timers.push(flushTimer);
      }
    },
    async stop(): Promise<void> {
      stopping = true;
      for (const timer of timers) clearInterval(timer);
      timers.length = 0;
      await Promise.allSettled([...active]);
    },
    pullOnce,
    flush,
    spoolSize: () => spool.size,
  };
}

/** 从 IOT_PULL_SOURCES 环境变量解析配置：非法整体忽略并由调用方告警，不因配置错误让服务崩溃 */
export function parsePullSources(raw: string | undefined): PullSourceConfig[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sources: PullSourceConfig[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const value = entry as Record<string, unknown>;
      const url = typeof value.url === "string" ? value.url.trim() : "";
      if (!url) continue;
      const intervalMs = Number(value.intervalMs);
      const source: PullSourceConfig = {
        name: typeof value.name === "string" && value.name.trim() ? value.name.trim() : url,
        url,
        method: value.method === "POST" ? "POST" : "GET",
        intervalMs: Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 60_000,
        ...(value.headers && typeof value.headers === "object" && !Array.isArray(value.headers) ? { headers: value.headers as Record<string, string> } : {}),
        ...(value.body !== undefined ? { body: value.body } : {}),
        ...(typeof value.extract === "string" ? { extract: value.extract } : {}),
        ...(value.mapping && typeof value.mapping === "object" && !Array.isArray(value.mapping) ? { mapping: value.mapping as Record<string, string> } : {}),
      };
      sources.push(source);
    }
    return sources;
  } catch {
    return [];
  }
}
