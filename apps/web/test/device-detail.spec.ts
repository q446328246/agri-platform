import { readFileSync } from "node:fs";
import dayjs from "dayjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as types from "../src/types/index.js";
import { evaluateTs, flushView, mountView } from "./view-harness.js";

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const DEVICE = {
  id: "dev-1",
  deviceNo: "DZ-P-001",
  name: "一号泵站",
  type: "PUMP",
  status: "ONLINE",
  plotCode: "P-1",
  protocol: "BUS",
  driverId: "BUS_DRIVER",
  connection: {
    host: "10.1.2.3",
    port: 1502,
    unitId: 9,
    profile: "METER",
    password: "must-not-render",
    passwordCiphertext: "ciphertext-must-not-render",
    hasPassword: true,
    hasCaCertificate: false,
  },
  lastSeenAt: "2026-11-27T01:00:00.000Z",
  lastReportAt: "2026-11-27T01:00:00.000Z",
};

const CATALOGUE = {
  protocols: [{
    value: "BUS",
    label: "总线式",
    driverId: "BUS_DRIVER",
    driverLabel: "现场总线驱动",
    description: "通过现场网关读写设备",
    connectionKind: "MODBUS_TCP",
    runtime: "FIELD_GATEWAY",
    requiresBinding: true,
    parameters: [
      { key: "host", label: "地址", input: "text", required: true },
      { key: "port", label: "端口", input: "number", required: false, defaultValue: 1502 },
      { key: "unitId", label: "单元标识", input: "number", required: false, defaultValue: 9 },
      { key: "profile", label: "剖面", input: "select", required: true, options: [{ value: "METER", label: "计量剖面" }] },
      { key: "password", label: "密码", input: "password", required: false, secret: true },
      { key: "caCertificate", label: "CA 证书", input: "certificate", required: false },
    ],
  }],
  defaultProtocol: "BUS",
  profiles: [{ key: "METER", label: "计量剖面", protocol: "BUS", applicableTypes: ["PUMP"], meter: null }],
  plcProfiles: [],
  defaults: { port: 1502, unitId: 9, timeoutMs: 4321 },
};

const READINGS = [
  { metric: "soilMoisture", value: 31.2, unit: "%", recordedAt: "2026-11-27T01:00:00.000Z", depthCm: 20 },
  { metric: "customVoltage", value: 12.6, unit: "V", recordedAt: "2026-11-27T01:00:00.000Z" },
];

const COMMAND = {
  id: "cmd-1",
  deviceId: "dev-1",
  type: "IRRIGATION",
  status: "ACKED",
  origin: "MANUAL",
  reason: "人工补水",
  createdAt: "2026-11-27T00:00:00.000Z",
  sentAt: "2026-11-27T00:01:00.000Z",
  ackedAt: "2026-11-27T00:02:00.000Z",
  finishedAt: null,
  receiptMessage: "设备已接收",
  operatorId: "operator-1",
};

function mountDetail(options: {
  deviceImpl?: () => Promise<unknown>;
  catalogueImpl?: () => Promise<unknown>;
  readingsImpl?: () => Promise<unknown>;
  commandsImpl?: () => Promise<unknown>;
} = {}) {
  vi.stubGlobal("HTMLElement", class {});
  const apiUrl = new URL("../src/api/index.ts", import.meta.url);
  const { iotApi, telemetryApi, controlApi } = evaluateTs(readFileSync(apiUrl, "utf8"), apiUrl.pathname, {
    "@/utils/request": { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() },
    "@/types": types,
  });
  const getDevice = vi.spyOn(iotApi, "getDevice").mockImplementation(options.deviceImpl ?? (() => Promise.resolve(DEVICE)));
  const getFieldAccess = vi.spyOn(iotApi, "getFieldAccess").mockImplementation(options.catalogueImpl ?? (() => Promise.resolve(CATALOGUE)));
  const getLatest = vi.spyOn(telemetryApi, "getLatest").mockImplementation(options.readingsImpl ?? (() => Promise.resolve(READINGS)));
  const getCommands = vi.spyOn(controlApi, "getCommands").mockImplementation(options.commandsImpl ?? (() => Promise.resolve({ items: [COMMAND], total: 1, page: 1, size: 10, pages: 1 })));
  const push = vi.fn();
  const back = vi.fn();
  const utilsUrl = new URL("../src/utils/index.ts", import.meta.url);
  const utils = evaluateTs(readFileSync(utilsUrl, "utf8"), utilsUrl.pathname, { dayjs, "@/types": types });
  const view = mountView(new URL("../src/views/device/Detail.vue", import.meta.url), {
    "vue-router": { useRoute: () => ({ params: { id: "dev-1" } }), useRouter: () => ({ push, back }) },
    "@/api": { iotApi, telemetryApi, controlApi },
    "@/utils": utils,
    "@/utils/device": { deviceTypeLabel: (value?: string) => `类型(${value ?? ""})` },
    "@/types": types,
  });
  cleanups.push(view.unmount);
  return { ...view, getDevice, getFieldAccess, getLatest, getCommands, push, back };
}

describe("设备详情聚合页", () => {
  it("一次加载设备、协议目录、全部最新遥测与最近十条指令", async () => {
    const { state, getDevice, getFieldAccess, getLatest, getCommands } = mountDetail();
    await flushView();
    expect(getDevice).toHaveBeenCalledWith("dev-1");
    expect(getFieldAccess).toHaveBeenCalledTimes(1);
    expect(getLatest).toHaveBeenCalledWith("dev-1");
    expect(getCommands).toHaveBeenCalledWith({ deviceId: "dev-1", page: 1, size: 10 });
    expect(state.device).toEqual(DEVICE);
    expect(state.latestReadings).toHaveLength(2);
    expect(state.recentCommands).toHaveLength(1);
    expect(state.metricLabel("customVoltage")).toBe("customVoltage");
  });

  it("连接参数按协议目录渲染并翻译剖面，密钥只显示配置状态", async () => {
    const { state } = mountDetail();
    await flushView();
    expect(state.parameterRows.find((row: any) => row.key === "host")).toMatchObject({ label: "地址", value: "10.1.2.3" });
    expect(state.parameterRows.find((row: any) => row.key === "profile")).toMatchObject({ label: "剖面", value: "计量剖面" });
    expect(state.parameterRows.find((row: any) => row.key === "password").value).toBe("已配置（不回显）");
    expect(state.parameterRows.find((row: any) => row.key === "caCertificate").value).toBe("未配置");
    expect(JSON.stringify(state.parameterRows)).not.toContain("must-not-render");
    expect(JSON.stringify(state.parameterRows)).not.toContain("ciphertext-must-not-render");
  });

  it("遥测或指令失败时保留设备档案并显示对应空态", async () => {
    const { state } = mountDetail({
      readingsImpl: () => Promise.reject(new Error("telemetry offline")),
      commandsImpl: () => Promise.reject(new Error("control offline")),
    });
    await flushView();
    expect(state.device).toMatchObject({ id: "dev-1", name: "一号泵站" });
    expect(state.latestReadings).toEqual([]);
    expect(state.recentCommands).toEqual([]);
    expect(state.telemetryError).toBe("telemetry offline");
    expect(state.commandsError).toBe("control offline");
  });

  it("协议目录失败时仍展示设备，并按脱敏台账字段兜底", async () => {
    const { state } = mountDetail({ catalogueImpl: () => Promise.reject(new Error("catalogue offline")) });
    await flushView();
    expect(state.device).toMatchObject({ id: "dev-1" });
    expect(state.catalogueError).toBe("catalogue offline");
    expect(state.parameterRows.find((row: any) => row.key === "host").value).toBe("10.1.2.3");
    expect(state.parameterRows.find((row: any) => row.key === "password").value).toBe("已配置（不回显）");
    expect(JSON.stringify(state.parameterRows)).not.toContain("hasPassword");
    expect(JSON.stringify(state.parameterRows)).not.toContain("ciphertext-must-not-render");
  });

  it("设备不存在时显示错误，不伪造主信息", async () => {
    const { state } = mountDetail({ deviceImpl: () => Promise.reject(new Error("设备不存在")) });
    await flushView();
    expect(state.device).toBeNull();
    expect(state.loadError).toBe("设备不存在");
  });

  it("查看全部指令携带设备筛选，返回沿用浏览器历史", async () => {
    vi.stubGlobal("window", { history: { length: 2 } });
    const { state, push, back } = mountDetail();
    await flushView();
    state.goCommands();
    expect(push).toHaveBeenCalledWith({ name: "DeviceCommands", query: { deviceId: "dev-1" } });
    state.goBack();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("空遥测和空指令保持空数组", async () => {
    const { state } = mountDetail({
      readingsImpl: () => Promise.resolve([]),
      commandsImpl: () => Promise.resolve({ items: [], total: 0, page: 1, size: 10, pages: 0 }),
    });
    await flushView();
    expect(state.latestReadings).toEqual([]);
    expect(state.recentCommands).toEqual([]);
  });
});
