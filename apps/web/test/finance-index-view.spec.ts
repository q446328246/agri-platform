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

function entry(seed: Record<string, unknown> = {}) {
  return {
    id: "fin-1",
    plotCode: "P-1",
    kind: "INPUT",
    category: "农资",
    amount: 1200,
    unit: "元",
    season: "2026",
    note: "复合肥",
    createdAt: "2026-12-01T00:00:00.000Z",
    ...seed,
  };
}

function mountFinance(options: {
  entries?: unknown[];
  report?: any;
  supervision?: { plots?: Promise<any>; tasks?: Promise<any>; pests?: Promise<any>; disasters?: Promise<any>; finance?: Promise<any> };
  createEntry?: (data: unknown) => Promise<unknown>;
  hasWrite?: boolean;
} = {}) {
  vi.stubGlobal("HTMLElement", class {});
  const apiUrl = new URL("../src/api/index.ts", import.meta.url);
  const { financeApi, operationApi, plotApi, telemetryApi } = evaluateTs(readFileSync(apiUrl, "utf8"), apiUrl.pathname, {
    "@/utils/request": { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), request: vi.fn() },
    "@/types": types,
  });
  const entries = options.entries ?? [entry(), entry({ id: "fin-2", kind: "OUTPUT", amount: 3000 })];
  const getEntries = vi.spyOn(financeApi, "getEntries").mockResolvedValue(entries as any);
  const getSummary = vi.spyOn(financeApi, "getSummary").mockResolvedValue({ input: 1200, output: 3000, profit: 1800, currency: "CNY" } as any);
  vi.spyOn(financeApi, "getReport").mockResolvedValue(options.report ?? { months: [], categories: [], plots: [] });
  const createEntry = vi.spyOn(financeApi, "createEntry").mockImplementation((options.createEntry as any) ?? (() => Promise.resolve(entry())));
  const sv = options.supervision ?? {};
  vi.spyOn(plotApi, "getStats").mockReturnValue((sv.plots ?? Promise.resolve({ totalPlots: 12, totalAreaMu: 88.5, soilTypes: ["壤土", "黏土"] })) as any);
  vi.spyOn(operationApi, "getTasks").mockReturnValue((sv.tasks ?? Promise.resolve({ items: [{ status: "RUNNING" }, { status: "COMPLETED" }], total: 2 })) as any);
  vi.spyOn(telemetryApi, "getPestStats").mockReturnValue((sv.pests ?? Promise.resolve({ total: 5, pending: 2, byLevel: [{ level: 3, count: 1 }], byType: [{ pestType: "稻飞虱", count: 3 }], byPlot: [] })) as any);
  vi.spyOn(telemetryApi, "getDisasterStats").mockReturnValue((sv.disasters ?? Promise.resolve({ total: 3, open: 1, affectedAreaMu: 12.5 })) as any);

  const message = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() };
  const exportCsv = vi.fn();
  const view = mountView(new URL("../src/views/finance/Index.vue", import.meta.url), {
    "element-plus": { ElMessage: message },
    "@/api": { financeApi, operationApi, plotApi, telemetryApi },
    "@/stores": { useUserStore: () => ({ hasPermission: () => options.hasWrite ?? true }) },
    "@/utils": utils,
    "@/utils/export": { exportCsv },
    "@/types": types,
    "vue-echarts": { name: "VChart", render: () => null },
    "echarts/core": { use: () => {} },
    "echarts/renderers": { CanvasRenderer: {} },
    "echarts/charts": { BarChart: {}, LineChart: {}, PieChart: {} },
    "echarts/components": { TooltipComponent: {}, LegendComponent: {}, GridComponent: {} },
  });
  cleanups.push(view.unmount);
  return { ...view, financeApi, getEntries, getSummary, createEntry, exportCsv, message };
}

describe("投入产出页", () => {
  it("挂载即拉取列表、汇总与报表，默认分页", async () => {
    const { state, getEntries } = mountFinance();
    await flushView();
    expect(getEntries).toHaveBeenCalledTimes(1);
    expect(state.entries).toHaveLength(2);
    expect(state.summary).toMatchObject({ input: 1200, output: 3000, profit: 1800 });
    expect(state.loading).toBe(false);
  });

  it("查询把条件映射为后端参数，空串键不出现", async () => {
    const { state, getEntries } = mountFinance();
    await flushView();
    (getEntries as any).mockClear();
    state.query.plotCode = "P-1";
    state.query.kind = "INPUT";
    state.query.keyword = "复合肥";
    state.query.season = "2026";
    state.search();
    await flushView();
    expect(getEntries).toHaveBeenCalledWith({
      plotCode: "P-1",
      kind: "INPUT",
      season: "2026",
      keyword: "复合肥",
    });
  });

  it("前端切片分页只返回当前窗口", async () => {
    const many = Array.from({ length: 45 }, (_, i) => entry({ id: `fin-${i}` }));
    const { state } = mountFinance({ entries: many });
    await flushView();
    expect(state.pagedEntries).toHaveLength(20);
    state.page.page = 3;
    await flushView();
    expect(state.pagedEntries).toHaveLength(5);
  });

  it("监管报表五源聚合，单源失败降级为「接口暂不可用」", async () => {
    const { state } = mountFinance({ supervision: { pests: Promise.reject(new Error("虫情服务挂了")) } });
    await flushView();
    await state.loadSupervision();
    await flushView();
    const groups = state.supervisionRows.map((row: any) => row.group);
    expect(groups).toContain("地块资源");
    expect(groups).toContain("农事任务");
    expect(groups).toContain("灾情管理");
    expect(groups).toContain("投入产出");
    const pestRow = state.supervisionRows.find((row: any) => row.group === "虫情防控");
    expect(pestRow).toMatchObject({ metric: "数据获取", value: "—" });
    // RUNNING 计入「进行中」
    const runningRow = state.supervisionRows.find((row: any) => row.group === "农事任务" && row.metric === utils.getTaskStatusText("IN_PROGRESS"));
    expect(runningRow?.value).toBe("1 条");
  });

  it("导出监管报表无数据时提示而不触发下载", async () => {
    const { state, exportCsv, message } = mountFinance();
    await flushView();
    state.supervisionRows = [];
    state.exportSupervision();
    expect(exportCsv).not.toHaveBeenCalled();
    expect(message.info).toHaveBeenCalled();
  });

  it("导出当前筛选收支使用全量而非当前页，CSV 含表头与映射后的类型文案", async () => {
    const { state, exportCsv, message } = mountFinance();
    await flushView();
    state.exportEntries();
    expect(exportCsv).toHaveBeenCalledTimes(1);
    const [, headers, rows] = exportCsv.mock.calls[0]!;
    expect(headers).toContain("地块编码");
    expect((rows as any[]).length).toBe(2);
    expect((rows as any[])[0][1]).toBe("投入");
    expect((rows as any[])[1][1]).toBe("产出");
    expect(message.success).toHaveBeenCalled();
  });

  it("无写权限不展示登记入口（canWrite=false）", async () => {
    const { state } = mountFinance({ hasWrite: false });
    await flushView();
    expect(state.canWrite).toBe(false);
  });

  it("登记成功走表单校验后提交并刷新列表", async () => {
    const { state, createEntry, getEntries, message } = mountFinance();
    await flushView();
    // 未挂载真实 el-form，注入一个通过校验的 formRef 桩
    state.formRef = { clearValidate: () => {}, validate: () => Promise.resolve(true) };
    (getEntries as any).mockClear();
    state.form.plotCode = " P-1 ";
    await state.submit();
    await flushView();
    expect(createEntry).toHaveBeenCalledWith(expect.objectContaining({ plotCode: "P-1" }));
    expect(message.success).toHaveBeenCalledWith("登记成功");
    expect(getEntries).toHaveBeenCalledTimes(1);
    expect(state.creating).toBe(false);
  });

  it("表单校验失败不发请求", async () => {
    const { state, createEntry } = mountFinance();
    await flushView();
    state.formRef = { clearValidate: () => {}, validate: () => Promise.reject(new Error("invalid")) };
    await state.submit();
    expect(createEntry).not.toHaveBeenCalled();
  });
});
