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
