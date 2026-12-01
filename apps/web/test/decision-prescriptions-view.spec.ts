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

/** 与 /decision/prescriptions 返回的 PrescriptionRecord 同构 */
function prescription(seed: Partial<types.PrescriptionRecord> = {}): types.PrescriptionRecord {
  return {
    id: "rx-1",
    plotCode: "511723-000001-01-9001A",
    plotName: "一号试验田",
    status: "RECOMMENDED",
    soilMoisture: 22.5,
    rainProbability: 0.3,
    growthStage: "分蘖期",
    inputs: { plotCode: "511723-000001-01-9001A", areaMu: 2.1 },
    matchedRules: [{ id: "rule-1", name: "墒情下限灌溉", expression: "soilMoisture < 25", action: {} }],
    actions: [
      {
        gridCode: "511723-000001-01-9001A",
        materialCode: "MAT-WATER-IRRIGATION",
        dosage: 18,
        windowStart: "2026-12-01T00:00:00.000Z",
        windowEnd: "2026-12-02T00:00:00.000Z",
      },
    ],
    generatedAt: "2026-12-01T00:00:00.000Z",
    ...seed,
  };
}

function mountPrescriptions(options: {
  items?: types.PrescriptionRecord[];
  executions?: types.PrescriptionExecution[];
  outcome?: types.PrescriptionOutcome | null;
  outcomeReject?: boolean;
  canWrite?: boolean;
  evaluate?: (id: string, data: unknown) => Promise<{ outcome: types.PrescriptionOutcome; rule: unknown }>;
} = {}) {
  vi.stubGlobal("HTMLElement", class {});
  const apiUrl = new URL("../src/api/index.ts", import.meta.url);
  const { decisionApi, plotApi } = evaluateTs(readFileSync(apiUrl, "utf8"), apiUrl.pathname, {
    "@/utils/request": { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), request: vi.fn() },
    "@/types": types,
  });
  const items = options.items ?? [prescription()];
  vi.spyOn(decisionApi, "getPrescriptions").mockResolvedValue({ items, total: items.length, page: 1, size: 20 } as any);
  vi.spyOn(decisionApi, "getPrescriptionExecutions").mockResolvedValue({
    items: options.executions ?? [],
    total: (options.executions ?? []).length,
    page: 1,
    size: 50,
  } as any);
  const getOutcome = options.outcomeReject
    ? vi.spyOn(decisionApi, "getPrescriptionOutcome").mockRejectedValue(new Error("404"))
    : vi.spyOn(decisionApi, "getPrescriptionOutcome").mockResolvedValue(options.outcome ?? (undefined as any));
  if (options.outcome === null || options.outcomeReject) {
    getOutcome.mockRejectedValue(new Error("404"));
  }
  const evaluate = vi.spyOn(decisionApi, "evaluatePrescriptionOutcome").mockImplementation(
    options.evaluate ?? ((_id: string, data: any) => Promise.resolve({
      outcome: {
        id: "out-1",
        prescriptionId: "rx-1",
        plotCode: "511723-000001-01-9001A",
        soilMoistureBefore: 22.5,
        soilMoistureAfter: data.soilMoistureAfter,
        target: 30,
        delta: data.soilMoistureAfter - 22.5,
        effective: data.soilMoistureAfter >= 30,
        applied: false,
        note: "",
        evaluatedAt: "2026-12-01T03:00:00.000Z",
      },
      rule: null,
    })),
  );
  vi.spyOn(plotApi, "getList").mockResolvedValue({ items: [{ parcelCode: "511723-000001-01-9001A", name: "一号试验田" }], total: 1, page: 1, size: 200 } as any);

  const message = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() };
  const view = mountView(new URL("../src/views/decision/Prescriptions.vue", import.meta.url), {
    "element-plus": { ElMessage: message },
    "@/api": { decisionApi, plotApi },
    "@/stores": { useUserStore: () => ({ permissions: options.canWrite === false ? [] : ["decision:read", "decision:write"] }) },
    "@/utils": utils,
    "@/utils/permission": { checkPermission: (granted: string[], code: string) => granted.includes(code) },
  });
  cleanups.push(view.unmount);
  return { ...view, decisionApi, plotApi, getOutcome, evaluate, message };
}

describe("处方台账页", () => {
  it("挂载即以默认分页拉取，未填筛选条件不上送", async () => {
    const { state, decisionApi } = mountPrescriptions();
    await flushView();
    expect(decisionApi.getPrescriptions).toHaveBeenCalledWith({ page: 1, size: 20 });
    expect(state.rows.map((row: types.PrescriptionRecord) => row.id)).toEqual(["rx-1"]);
    expect(state.total).toBe(1);
    expect(state.loading).toBe(false);
  });

  it("只把填过的条件下发", async () => {
    const { state, decisionApi } = mountPrescriptions();
    await flushView();
    (decisionApi.getPrescriptions as any).mockClear();
    state.query.plotCode = "511723-000001-01-9001A";
    state.query.status = "RECOMMENDED";
    state.reload();
    await flushView();
    expect(decisionApi.getPrescriptions).toHaveBeenCalledWith({
      plotCode: "511723-000001-01-9001A",
      status: "RECOMMENDED",
      page: 1,
      size: 20,
    });
  });

  it("重置清空条件并回到第一页", async () => {
    const { state, decisionApi } = mountPrescriptions();
    await flushView();
    state.query.plotCode = "x";
    state.query.status = "NO_ACTION";
    state.query.page = 3;
    (decisionApi.getPrescriptions as any).mockClear();
    state.resetQuery();
    await flushView();
    expect(decisionApi.getPrescriptions).toHaveBeenCalledWith({ page: 1, size: 20 });
    expect(state.query).toMatchObject({ plotCode: "", status: "", page: 1 });
  });

  it("打开详情时按处方拉取执行回流并读取效果评估", async () => {
    const executions: types.PrescriptionExecution[] = [{
      id: "ex-1",
      prescriptionId: "rx-1",
      commandId: "cmd-1",
      plotCode: "511723-000001-01-9001A",
      planType: "irrigation",
      deviceId: "DZ-P-001",
      waterVolume: 12.5,
      waterVolumeSource: "DEVICE",
      durationMin: 30,
      durationSource: "RUNTIME",
      finishedAt: "2026-12-01T02:00:00.000Z",
      eventId: "evt-1",
      recordedAt: "2026-12-01T02:00:01.000Z",
    }];
    const { state, decisionApi, getOutcome } = mountPrescriptions({ executions, outcomeReject: true });
    await flushView();
    await state.openDetail(state.rows[0]);
    await flushView();
    expect(decisionApi.getPrescriptionExecutions).toHaveBeenCalledWith({ prescriptionId: "rx-1", page: 1, size: 50 });
    expect(state.executions.map((row: types.PrescriptionExecution) => row.id)).toEqual(["ex-1"]);
    expect(getOutcome).toHaveBeenCalledWith("rx-1");
    expect(state.outcome).toBeNull();
    expect(state.drawerVisible).toBe(true);
  });

  it("记录效果评估：未填墒情不发请求，填写后提交并在建议写回时提示", async () => {
    const { state, evaluate, message } = mountPrescriptions();
    await flushView();
    await state.openDetail(state.rows[0]);
    await flushView();
    state.outcomeForm.soilMoistureAfter = 0;
    await state.submitOutcome();
    expect(evaluate).not.toHaveBeenCalled();
    expect(message.warning).toHaveBeenCalled();

    const applied = mountPrescriptions({
      evaluate: () => Promise.resolve({
        outcome: {
          id: "out-2", prescriptionId: "rx-1", plotCode: "p", soilMoistureBefore: 22, soilMoistureAfter: 31,
          target: 30, delta: 9, effective: true, applied: true, note: "", evaluatedAt: "2026-12-01T03:00:00.000Z",
          suggestion: { ruleId: "rule-1", ruleName: "墒情下限", currentThreshold: 25, suggestedThreshold: 24, reason: "完成后仍富裕" },
        },
        rule: { id: "rule-1" },
      }),
    });
    await flushView();
    await applied.state.openDetail(applied.state.rows[0]);
    await flushView();
    applied.state.outcomeForm.soilMoistureAfter = 31;
    applied.state.outcomeForm.applySuggestion = true;
    await applied.state.submitOutcome();
    await flushView();
    expect(applied.evaluate).toHaveBeenCalledWith("rx-1", {
      soilMoistureAfter: 31,
      applySuggestion: true,
    });
    expect(applied.state.outcome?.applied).toBe(true);
    expect(applied.message.success).toHaveBeenCalledWith(expect.stringContaining("写回"));
  });

  it("无写权限时不展示评估表单，但可查看已有评估", async () => {
    const existing: types.PrescriptionOutcome = {
      id: "out-3", prescriptionId: "rx-1", plotCode: "p", soilMoistureBefore: 22, soilMoistureAfter: 31,
      target: 30, delta: 9, effective: true, applied: false, note: "复测达标", evaluatedAt: "2026-12-01T03:00:00.000Z",
    };
    const { state } = mountPrescriptions({ outcome: existing, canWrite: false });
    await flushView();
    expect(state.canWrite).toBe(false);
    await state.openDetail(state.rows[0]);
    await flushView();
    expect(state.outcome?.id).toBe("out-3");
  });
});
