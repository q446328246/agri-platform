import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createPullAdapter, extractArray, mapItem, parsePullSources } from "../src/pull-adapter.js";

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | undefined;
}

function fakeFetch(responses: Array<{ ok?: boolean; status?: number; json?: unknown }>) {
  const calls: Captured[] = [];
  let index = 0;
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers as Record<string, string>) ?? {})) headers[k.toLowerCase()] = v;
    calls.push({
      url: String(input),
      method: (init?.method ?? "GET").toUpperCase(),
      headers,
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined,
    });
    const spec = responses[Math.min(index, responses.length - 1)]!;
    index += 1;
    const status = spec.status ?? (spec.ok === false ? 500 : 200);
    return new Response(spec.json === undefined ? null : JSON.stringify(spec.json), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const baseOptions = {
  telemetryUrl: "http://telemetry.test:3004",
  tenantId: "tenant-demo",
  deviceToken: "device-secret",
  resolveDeviceId: async (deviceNo: string) => (deviceNo === "VENDOR-1" ? "device-abc" : null),
};

describe("extractArray", () => {
  it("缺省取根数组，按点路径取嵌套数组，非法路径返回空", () => {
    expect(extractArray([{ a: 1 }])).toEqual([{ a: 1 }]);
    expect(extractArray({ data: { items: [1, 2] } }, "data.items")).toEqual([1, 2]);
    expect(extractArray({ data: null }, "data.items")).toEqual([]);
    expect(extractArray({ notArray: 1 }, "notArray")).toEqual([]);
  });
});

describe("mapItem", () => {
  it("同名字段直取；mapping 改写厂商字段名", () => {
    expect(mapItem({ metric: "soilMoisture", value: 30, unit: "%" })).toMatchObject({ metric: "soilMoisture", value: 30, unit: "%" });
    const mapped = mapItem({ sensorType: "temp", reading: "12.5", sn: "VENDOR-1" }, { metric: "sensorType", value: "reading", deviceNo: "sn" });
    expect(mapped).toMatchObject({ metric: "temp", value: 12.5, deviceNo: "VENDOR-1" });
  });

  it("缺 metric 或 value 非数值返回 null（脏点不编造）", () => {
    expect(mapItem({ value: 1 })).toBeNull();
    expect(mapItem({ metric: "x", value: "NaN" })).toBeNull();
    expect(mapItem(null)).toBeNull();
    expect(mapItem([1, 2])).toBeNull();
  });

  it("识别整数深度，非整数忽略", () => {
    expect(mapItem({ metric: "m", value: 1, depthCm: 20 })).toMatchObject({ depthCm: 20 });
    expect(mapItem({ metric: "m", value: 1, depthCm: 20.5 })?.depthCm).toBeUndefined();
  });
});

describe("createPullAdapter.pullOnce", () => {
  it("拉取源 → 映射 → 上报遥测，带租户与设备凭证头，点亮设备在线", async () => {
    const { impl, calls } = fakeFetch([{ json: [{ metric: "soilMoisture", value: 33, unit: "%", deviceNo: "VENDOR-1", recordedAt: "2026-12-01T00:00:00Z" }] }]);
    const activity = vi.fn();
    const adapter = createPullAdapter({
      ...baseOptions,
      sources: [{ name: "vendor", url: "http://vendor.test/api/latest", intervalMs: 60000 }],
      fetchImpl: impl,
      onDeviceActivity: activity,
    });
    const forwarded = await adapter.pullOnce();
    expect(forwarded).toBe(1);
    const report = calls.find((c) => c.url.includes("/api/v1/telemetry/report"))!;
    expect(report.method).toBe("POST");
    expect(report.headers).toMatchObject({ "x-tenant-id": "tenant-demo", "x-device-token": "device-secret" });
    expect(report.body).toMatchObject({ deviceId: "device-abc", metric: "soilMoisture", value: 33, unit: "%", recordedAt: "2026-12-01T00:00:00Z" });
    expect(activity).toHaveBeenCalledWith("device-abc");
  });

  it("按 extract 路径取嵌套数组，未匹配设备与脏点跳过、不阻断其余点", async () => {
    const { impl, calls } = fakeFetch([{ json: { data: { items: [
      { metric: "a", value: 1, deviceNo: "VENDOR-1" },
      { metric: "b", value: 2, deviceNo: "UNKNOWN" },
      { metric: "c", value: "bad", deviceNo: "VENDOR-1" },
    ] } } }]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000, extract: "data.items" }], fetchImpl: impl });
    expect(await adapter.pullOnce()).toBe(1);
    expect(calls.filter((c) => c.url.includes("/report"))).toHaveLength(1);
  });

  it("拉取源非 2xx 时本轮不转发，不抛异常", async () => {
    const { impl, calls } = fakeFetch([{ status: 503 }]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }], fetchImpl: impl });
    expect(await adapter.pullOnce()).toBe(0);
    expect(calls.some((c) => c.url.includes("/report"))).toBe(false);
  });

  it("mapping 把厂商字段名改写成平台字段", async () => {
    const { impl, calls } = fakeFetch([{ json: [{ sensor: "temp", reading: 12, sn: "VENDOR-1" }] }]);
    const adapter = createPullAdapter({
      ...baseOptions,
      sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000, mapping: { metric: "sensor", value: "reading", deviceNo: "sn" } }],
      fetchImpl: impl,
    });
    expect(await adapter.pullOnce()).toBe(1);
    expect(calls.find((c) => c.url.includes("/report"))!.body).toMatchObject({ metric: "temp", value: 12, deviceId: "device-abc" });
  });
});

describe("createPullAdapter 断网续传（边缘本地缓存）", () => {
  /** 按调用序号返回预设响应的 fetch：用于模拟「先断网、后恢复」 */
  function stagedFetch(steps: Array<{ throw?: boolean; status?: number; json?: unknown }>) {
    const reports: Captured[] = [];
    let index = 0;
    const impl = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const step = steps[Math.min(index, steps.length - 1)]!;
      index += 1;
      if (step.throw) throw new Error("ECONNREFUSED");
      if (url.includes("/api/v1/telemetry/report")) {
        const body: Record<string, unknown> = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        reports.push({ url, method: (init?.method ?? "GET").toUpperCase(), headers: {}, body });
      }
      return new Response(step.json === undefined ? null : JSON.stringify(step.json), { status: step.status ?? 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    return { impl, reports };
  }

  it("上报中断时点进缓存不丢，恢复后 flush 按原采集时间戳补传", async () => {
    const { impl, reports } = stagedFetch([
      { json: [{ metric: "soilMoisture", value: 33, deviceNo: "VENDOR-1", recordedAt: "2026-12-01T00:00:00Z" }] }, // source 拉取
      { throw: true }, // report 首次断网
      { status: 200 }, // flush 补传成功
    ]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }], fetchImpl: impl });
    expect(await adapter.pullOnce()).toBe(0);
    expect(adapter.spoolSize()).toBe(1);
    expect(await adapter.flush()).toBe(1);
    expect(adapter.spoolSize()).toBe(0);
    expect(reports[0]!.body).toMatchObject({ deviceId: "device-abc", metric: "soilMoisture", value: 33, recordedAt: "2026-12-01T00:00:00Z" });
  });

  it("缺 recordedAt 的点入缓存时冻结采集时间，补传用冻结值而非补传时刻", async () => {
    let clock = Date.parse("2026-12-01T05:00:00.000Z");
    const { impl, reports } = stagedFetch([
      { json: [{ metric: "temp", value: 20, deviceNo: "VENDOR-1" }] },
      { status: 500 }, // report 5xx
      { status: 200 }, // flush
    ]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }], fetchImpl: impl, now: () => clock });
    await adapter.pullOnce();
    expect(adapter.spoolSize()).toBe(1);
    clock = Date.parse("2026-12-01T06:30:00.000Z"); // 补传时钟已推进
    await adapter.flush();
    // 首次 5xx 那次用的是原始点（无 recordedAt），补传那次才带冻结时间
    expect(reports.at(-1)!.body).toMatchObject({ recordedAt: "2026-12-01T05:00:00.000Z" });
  });

  it("进程重启后从磁盘恢复缓存并补传，发送成功后持久移除", async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), "agri-pull-spool-"));
    const filePath = path.join(directory, "spool.json");
    try {
      const firstFetch = stagedFetch([
        { json: [{ metric: "soilMoisture", value: 31, deviceNo: "VENDOR-1", recordedAt: "2026-12-01T04:00:00Z" }] },
        { throw: true },
      ]);
      const firstProcess = createPullAdapter({
        ...baseOptions,
        sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }],
        fetchImpl: firstFetch.impl,
        spool: { filePath, capacity: 10 },
      });
      await firstProcess.pullOnce();
      expect(firstProcess.spoolSize()).toBe(1);
      await firstProcess.stop();

      const recoveryFetch = stagedFetch([{ status: 200 }]);
      const restartedProcess = createPullAdapter({
        ...baseOptions,
        sources: [],
        fetchImpl: recoveryFetch.impl,
        spool: { filePath, capacity: 10 },
      });
      expect(restartedProcess.spoolSize()).toBe(1);
      expect(await restartedProcess.flush()).toBe(1);
      expect(restartedProcess.spoolSize()).toBe(0);
      expect(recoveryFetch.reports[0]?.body).toMatchObject({
        deviceId: "device-abc",
        metric: "soilMoisture",
        value: 31,
        recordedAt: "2026-12-01T04:00:00Z",
      });
      await restartedProcess.stop();

      const nextRestart = createPullAdapter({
        ...baseOptions,
        sources: [],
        fetchImpl: recoveryFetch.impl,
        spool: { filePath, capacity: 10 },
      });
      expect(nextRestart.spoolSize()).toBe(0);
      await nextRestart.stop();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("4xx 永久拒绝的点不进缓存，避免脏数据反复重试占满缓存", async () => {
    const { impl } = stagedFetch([
      { json: [{ metric: "soilMoisture", value: 33, deviceNo: "VENDOR-1", recordedAt: "2026-12-01T00:00:00Z" }] },
      { status: 400 }, // report 被业务侧拒绝
    ]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }], fetchImpl: impl });
    expect(await adapter.pullOnce()).toBe(0);
    expect(adapter.spoolSize()).toBe(0);
  });

  it("缓存满仓淘汰最旧点，保留最近数据", async () => {
    const { impl } = stagedFetch([
      { json: [
        { metric: "m1", value: 1, deviceNo: "VENDOR-1" },
        { metric: "m2", value: 2, deviceNo: "VENDOR-1" },
        { metric: "m3", value: 3, deviceNo: "VENDOR-1" },
      ] },
      { throw: true }, { throw: true }, { throw: true }, // 全部断网
    ]);
    const adapter = createPullAdapter({ ...baseOptions, sources: [{ name: "v", url: "http://vendor.test/x", intervalMs: 60000 }], fetchImpl: impl, spool: { capacity: 2 } });
    await adapter.pullOnce();
    expect(adapter.spoolSize()).toBe(2);
  });
});

describe("parsePullSources", () => {
  it("解析合法配置，缺省周期与 GET 方法", () => {
    const sources = parsePullSources(JSON.stringify([
      { name: "v1", url: "http://v1/api" },
      { url: "http://v2/api", method: "POST", intervalMs: 5000, headers: { "x-key": "k" }, body: { q: 1 }, extract: "data", mapping: { metric: "m" } },
    ]));
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatchObject({ name: "v1", url: "http://v1/api", method: "GET", intervalMs: 60000 });
    expect(sources[1]).toMatchObject({ url: "http://v2/api", method: "POST", intervalMs: 5000, extract: "data" });
  });

  it("空串/非法 JSON/缺 url 一律返回空，不抛错", () => {
    expect(parsePullSources(undefined)).toEqual([]);
    expect(parsePullSources("not-json")).toEqual([]);
    expect(parsePullSources(JSON.stringify([{ name: "no-url" }]))).toEqual([]);
  });
});
