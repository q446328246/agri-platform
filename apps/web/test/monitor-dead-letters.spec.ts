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

const utilsUrl = new URL("../src/utils/index.ts", import.meta.url);
const utils = evaluateTs(readFileSync(utilsUrl, "utf8"), utilsUrl.pathname, { dayjs, "@/types": types });

/** 与 /platform/event-dead-letters 返回的 DeadLetterRecord 同构 */
function deadLetter(seed: Partial<types.DeadLetterRecord> = {}): types.DeadLetterRecord {
  return {
    id: "dl-1",
    consumerGroup: "control-service",
    event: {
      eventId: "EVT-1",
      topic: "telemetry.threshold.breached",
      version: 1,
      occurredAt: "2026-11-30T00:00:00.000Z",
      producer: "telemetry",
      tenantId: "tenant-demo",
      traceId: "trace-1",
      payload: { plotCode: "P-1" },
    },
    errorMessage: "下游超时",
    attempts: 3,
    status: "PENDING",
    replayCount: 0,
    createdAt: "2026-11-30T00:01:00.000Z",
    updatedAt: "2026-11-30T00:01:00.000Z",
    ...seed,
  };
}

function mountMonitor(options: { items?: types.DeadLetterRecord[]; confirm?: () => Promise<unknown>; replay?: (id: string) => Promise<types.DeadLetterRecord> } = {}) {
  vi.stubGlobal("HTMLElement", class {});
  const apiUrl = new URL("../src/api/index.ts", import.meta.url);
  const { platformApi } = evaluateTs(readFileSync(apiUrl, "utf8"), apiUrl.pathname, {
    "@/utils/request": { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), request: vi.fn() },
    "@/types": types,
  });
  const items = options.items ?? [deadLetter()];
  const getDeadLetters = vi.spyOn(platformApi, "getDeadLetters").mockResolvedValue({ items, total: items.length, page: 1, size: 20 } as any);
  const replayDeadLetter = vi.spyOn(platformApi, "replayDeadLetter").mockImplementation(
    options.replay ?? ((id: string) => Promise.resolve(deadLetter({ id, status: "REPLAY_REQUESTED", replayCount: 1 }))),
  );
  vi.spyOn(platformApi, "getMonitorStatus").mockResolvedValue([] as any);
  vi.spyOn(platformApi, "getMonitorAlerts").mockResolvedValue({ items: [], total: 0, page: 1, size: 20 } as any);
  vi.spyOn(platformApi, "getMonitorRules").mockResolvedValue([] as any);
  const confirm = vi.fn().mockImplementation(options.confirm ?? (() => Promise.resolve(true)));
  const message = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() };
  const view = mountView(new URL("../src/views/system/Monitor.vue", import.meta.url), {
    "element-plus": { ElMessage: message, ElMessageBox: { confirm } },
    "@/api": { platformApi },
    "@/utils": utils,
  });
  cleanups.push(view.unmount);
  return { ...view, getDeadLetters, replayDeadLetter, confirm, message };
}

describe("运维监控 · 事件死信页签", () => {
  it("挂载即以默认分页拉取死信，未填的条件不上送", async () => {
    const { state, getDeadLetters } = mountMonitor();
    await flushView();
    expect(getDeadLetters).toHaveBeenCalledWith({ page: 1, size: 20 });
    expect(state.dlItems.map((row: types.DeadLetterRecord) => row.id)).toEqual(["dl-1"]);
    expect(state.dlTotal).toBe(1);
  });

  it("只把填过的筛选条件下发，非法组合不拼空串", async () => {
    const { state, getDeadLetters } = mountMonitor();
    await flushView();
    getDeadLetters.mockClear();
    state.dlQuery.consumerGroup = "control-service";
    state.dlQuery.topic = "telemetry.threshold.breached";
    state.dlQuery.status = "PENDING";
    state.reloadDeadLetters();
    await flushView();
    expect(getDeadLetters).toHaveBeenCalledWith({
      page: 1,
      size: 20,
      consumerGroup: "control-service",
      topic: "telemetry.threshold.breached",
      status: "PENDING",
    });
  });

  it("重置清空筛选并回到第一页", async () => {
    const { state, getDeadLetters } = mountMonitor();
    await flushView();
    state.dlQuery.consumerGroup = "control-service";
    state.dlQuery.status = "REPLAYED";
    state.dlQuery.page = 3;
    getDeadLetters.mockClear();
    state.resetDeadLetters();
    await flushView();
    expect(getDeadLetters).toHaveBeenCalledWith({ page: 1, size: 20 });
    expect(state.dlQuery).toMatchObject({ consumerGroup: "", topic: "", status: "", page: 1 });
  });

  it("申请重放走二次确认，成功后刷新状态并重查列表", async () => {
    const { state, confirm, replayDeadLetter, getDeadLetters, message } = mountMonitor();
    await flushView();
    getDeadLetters.mockClear();
    await state.requestReplay(state.dlItems[0]);
    await flushView();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("control-service"), "申请重放", expect.anything());
    expect(replayDeadLetter).toHaveBeenCalledWith("dl-1");
    expect(message.success).toHaveBeenCalledWith(expect.stringContaining("重放"));
    expect(getDeadLetters).toHaveBeenCalledTimes(1);
    expect(state.dlReplayingId).toBe("");
  });

  it("取消二次确认不发请求；接口失败也不会卡在忙态", async () => {
    const canceled = mountMonitor({ confirm: () => Promise.reject("cancel") });
    await flushView();
    await canceled.state.requestReplay(canceled.state.dlItems[0]);
    expect(canceled.replayDeadLetter).not.toHaveBeenCalled();

    const failing = mountMonitor({ replay: () => Promise.reject(new Error("仅待处理死信可以申请重放")) });
    await flushView();
    await failing.state.requestReplay(failing.state.dlItems[0]);
    await flushView();
    expect(failing.state.dlReplayingId).toBe("");
  });

  it("状态/主题文案与载荷渲染使用统一映射", async () => {
    const { state } = mountMonitor();
    expect(state.dlStatusText("PENDING")).toBe("待处理");
    expect(state.dlStatusText("REPLAY_REQUESTED")).toBe("已申请重放");
    expect(state.dlStatusText("REPLAYED")).toBe("已重放");
    expect(state.topicText("telemetry.threshold.breached")).toContain("遥测越限");
    expect(state.topicText("custom.topic")).toBe("custom.topic");
    expect(state.topicText(undefined)).toBe("—");
    expect(state.payloadText({ plotCode: "P-1" })).toContain('"plotCode"');
    expect(state.payloadText(undefined)).toBe("—");
  });
});
