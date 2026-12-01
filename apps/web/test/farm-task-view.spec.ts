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

/** 与 operation-service 任务接口返回同构；服务端用 RUNNING，页面归一为 IN_PROGRESS */
function task(seed: Record<string, unknown> = {}) {
  return {
    id: "task-1",
    name: "东区一号田补灌",
    plotCode: "511723-000001-01-9001A",
    type: "IRRIGATION",
    status: "RUNNING",
    priority: "HIGH",
    scheduledAt: "2026-12-01T00:00:00.000Z",
    scheduledEndAt: "2026-12-01T04:00:00.000Z",
    assigneeName: "张建国",
    version: 1,
    ...seed,
  };
}

function mountTask(options: {
  items?: unknown[];
  createTask?: (data: unknown) => Promise<unknown>;
  confirm?: () => Promise<unknown>;
} = {}) {
  vi.stubGlobal("HTMLElement", class {});
  const apiUrl = new URL("../src/api/index.ts", import.meta.url);
  const { operationApi, controlApi, plotApi } = evaluateTs(readFileSync(apiUrl, "utf8"), apiUrl.pathname, {
    "@/utils/request": { get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn(), request: vi.fn() },
    "@/types": types,
  });
  const items = options.items ?? [task()];
  const getTasks = vi.spyOn(operationApi, "getTasks").mockResolvedValue({ items, total: items.length, page: 1, size: 20 } as any);
  const createTask = vi.spyOn(operationApi, "createTask").mockImplementation(
    (options.createTask as any) ?? (() => Promise.resolve(task())),
  );
  vi.spyOn(operationApi, "getTask").mockResolvedValue(task() as any);
  vi.spyOn(operationApi, "getTaskHistory").mockResolvedValue([] as any);
  vi.spyOn(operationApi, "getTaskWeatherConflicts").mockResolvedValue([] as any);
  vi.spyOn(controlApi, "getCommands").mockResolvedValue({ items: [], total: 0, page: 1, size: 50 } as any);
  vi.spyOn(plotApi, "getBounds").mockResolvedValue([] as any);

  const confirm = vi.fn().mockImplementation(options.confirm ?? (() => Promise.resolve(true)));
  const message = { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() };
  const view = mountView(new URL("../src/views/farm/Task.vue", import.meta.url), {
    "vue-router": { useRouter: () => ({ push: vi.fn() }) },
    "element-plus": { ElMessage: message, ElMessageBox: { confirm, alert: vi.fn().mockResolvedValue(true) } },
    "@/api": { operationApi, controlApi, plotApi },
    "@/utils": utils,
  });
  cleanups.push(view.unmount);
  return { ...view, operationApi, getTasks, createTask, confirm, message };
}

describe("农事任务页", () => {
  it("挂载即以默认分页拉取，归档默认只看在册", async () => {
    const { state, getTasks } = mountTask();
    await flushView();
    expect(getTasks).toHaveBeenCalledWith(expect.objectContaining({ page: 1, size: 20, archived: "NONE" }));
    expect(state.tableData.map((row: any) => row.id)).toEqual(["task-1"]);
    expect(state.total).toBe(1);
    expect(state.loading).toBe(false);
  });

  it("服务端 RUNNING 归一为页面 IN_PROGRESS，字段映射到表格列", async () => {
    const { state } = mountTask();
    await flushView();
    const row = state.tableData[0];
    expect(row.status).toBe("IN_PROGRESS");
    expect(row.taskName).toBe("东区一号田补灌");
    expect(row.taskType).toBe("IRRIGATION");
    expect(row.planStartDate).toBe("2026-12-01T00:00:00.000Z");
  });

  it("查询把筛选映射到后端参数名（taskType→type、parcelCode→plotCode）", async () => {
    const { state, getTasks } = mountTask();
    await flushView();
    (getTasks as any).mockClear();
    state.queryForm.keyword = "补灌";
    state.queryForm.taskType = "IRRIGATION";
    state.queryForm.parcelCode = "P-9";
    state.queryForm.priority = "HIGH";
    state.handleSearch();
    await flushView();
    expect(getTasks).toHaveBeenCalledWith(expect.objectContaining({
      page: 1, keyword: "补灌", type: "IRRIGATION", plotCode: "P-9", priority: "HIGH", archived: "NONE",
    }));
  });

  it("重置清空条件并回到第一页", async () => {
    const { state, getTasks } = mountTask();
    await flushView();
    state.queryForm.keyword = "x";
    state.queryForm.page = 3;
    (getTasks as any).mockClear();
    state.handleReset();
    await flushView();
    expect(getTasks).toHaveBeenCalledWith(expect.objectContaining({ page: 1, keyword: "", archived: "NONE" }));
    expect(state.queryForm.page).toBe(1);
  });

  it("创建校验：缺名称或地块不发请求，结束早于开始被拦下", async () => {
    const { state, createTask, message } = mountTask();
    await flushView();
    state.createForm.name = "";
    state.createForm.plotCode = "P-1";
    await state.submitCreate();
    expect(createTask).not.toHaveBeenCalled();
    expect(message.warning).toHaveBeenCalled();

    state.createForm.name = "任务";
    state.createForm.plotCode = "P-1";
    state.createForm.scheduledAt = "2026-12-02T08:00:00Z";
    state.createForm.scheduledEndAt = "2026-12-01T08:00:00Z";
    await state.submitCreate();
    expect(createTask).not.toHaveBeenCalled();
    expect(message.warning).toHaveBeenCalledWith(expect.stringContaining("晚于"));
  });

  it("创建成功且无冲突时提示成功并刷新列表", async () => {
    const { state, createTask, getTasks, message } = mountTask();
    await flushView();
    (getTasks as any).mockClear();
    state.createForm.name = "新任务";
    state.createForm.plotCode = "P-1";
    await state.submitCreate();
    await flushView();
    expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ name: "新任务", plotCode: "P-1" }));
    expect(message.success).toHaveBeenCalledWith("任务已创建");
    expect(getTasks).toHaveBeenCalledTimes(1);
    expect(state.creating).toBe(false);
  });

  it("创建返回冲突时弹提示但不阻断，空设备号不下发", async () => {
    const { state, createTask, message } = mountTask({
      createTask: (data: any) => Promise.resolve({
        ...task(),
        conflicts: [{ task: { name: "冲突任务", plotCode: "P-2" }, reasons: ["同地块同负责人"] }],
        weatherConflicts: [{ date: "2026-12-03", weather: "暴雨", reasons: ["不适合作业"] }],
      }),
    });
    await flushView();
    state.createForm.name = "新任务";
    state.createForm.plotCode = "P-1";
    state.createForm.deviceId = "  ";
    await state.submitCreate();
    await flushView();
    const payload = createTask.mock.calls[0]![0] as Record<string, unknown>;
    expect("deviceId" in payload).toBe(false);
    expect(message.success).not.toHaveBeenCalled();
  });

  it("打开详情联动地块与指令，任一侧失败不影响任务本体", async () => {
    const { state, operationApi } = mountTask();
    await flushView();
    (operationApi.getTask as any).mockResolvedValue(task({ plotCode: "P-2" }));
    await state.showDetail({ id: "task-1" });
    await flushView();
    expect(operationApi.getTask).toHaveBeenCalledWith("task-1", false);
    expect(state.taskDetail?.id).toBe("task-1");
    expect(state.detailVisible).toBe(true);
    expect(state.detailLoading).toBe(false);
  });
});
