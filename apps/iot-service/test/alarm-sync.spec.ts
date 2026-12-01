import { describe, expect, it } from "vitest";

import { diffAlarmWord } from "../src/alarm-word.js";
import { FieldGateway } from "../src/field-gateway.js";
import type { FieldCommand, ModbusClientLike } from "../src/field-gateway.js";
import { DEFAULT_TENANT, InMemoryDeviceRepository } from "../src/device.repository.js";
import type { Device } from "../src/device.repository.js";

const CLOCK_START = Date.parse("2026-12-01T08:00:00.000Z");

describe("报警字按位异或 diffAlarmWord", () => {
  it("首帧（上次为空）把当前有效位全部视为开启", () => {
    expect(diffAlarmWord(undefined, 0b1010)).toEqual([
      { bit: 1, active: true },
      { bit: 3, active: true },
    ]);
  });

  it("只返回变化位：0→1 开启、1→0 解除，未变位不出现", () => {
    // 上次 0b0110，本次 0b1100：bit1 1→0 解除、bit3 0→1 开启，bit2 未变
    expect(diffAlarmWord(0b0110, 0b1100)).toEqual([
      { bit: 1, active: false },
      { bit: 3, active: true },
    ]);
  });

  it("无变化时返回空数组", () => {
    expect(diffAlarmWord(0b1111, 0b1111)).toEqual([]);
  });

  it("只在指定位数范围内报告变化位", () => {
    // 变化位在 bit4，但只关注 4 位（0~3），不应上报
    expect(diffAlarmWord(0, 1 << 4, 4)).toEqual([]);
    expect(diffAlarmWord(0, 1 << 4, 8)).toEqual([{ bit: 4, active: true }]);
  });
});

/** 假主站：可写多寄存器（校时）、可配离散输入（报警字） */
class AlarmModbus implements ModbusClientLike {
  readonly writes: Array<{ address: number; on: boolean }> = [];
  readonly registerWrites: Array<{ address: number; values: number[] }> = [];
  inputs = new Map<number, boolean>();

  async readDiscreteInputs(address: number, quantity: number): Promise<boolean[]> {
    return Array.from({ length: quantity }, (_, index) => this.inputs.get(address + index) ?? false);
  }
  async readHoldingRegisters(): Promise<number[]> {
    return [0, 0];
  }
  async writeCoil(address: number, on: boolean): Promise<void> {
    this.writes.push({ address, on });
  }
  async writeRegisters(address: number, values: number[]): Promise<void> {
    this.registerWrites.push({ address, values });
  }
  async close(): Promise<void> {}
}

function command(overrides: Partial<FieldCommand> = {}): FieldCommand {
  return {
    id: "cmd-sync-1",
    deviceId: "device-sync-pump",
    type: "SYNC_TIME",
    status: "QUEUED",
    parameters: {},
    createdAt: new Date(CLOCK_START).toISOString(),
    ...overrides,
  };
}

interface ChannelCall {
  method: string;
  path: string;
  deviceId: string | null;
  body?: Record<string, unknown>;
}

function makeChannel(commands: FieldCommand[]) {
  const calls: ChannelCall[] = [];
  const rows = new Map(commands.map((item) => [item.id, { ...item }]));
  const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = ((init?.method ?? "GET") as string).toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method, path: url.pathname, deviceId: url.searchParams.get("deviceId"), ...(body ? { body } : {}) });
    if (method === "GET" && url.pathname === "/api/v1/control/device/pending") {
      const items = [...rows.values()].filter((row) => row.deviceId === url.searchParams.get("deviceId") && !["DONE", "FAILED", "CANCELLED"].includes(row.status));
      return reply(200, { code: "OK", message: "", data: { items, total: items.length, page: 1, size: 50, pages: 1 } });
    }
    if (method === "POST" && url.pathname === "/api/v1/control/device/dispatch") {
      const row = rows.get(body?.commandId as string);
      if (!row) return reply(404, { code: "CONTROL-404", message: "指令不存在", data: null });
      row.status = "SENT";
      return reply(200, { code: "OK", message: "", data: row });
    }
    if (method === "POST" && url.pathname === "/api/v1/control/device/receipt") {
      const row = rows.get(body?.commandId as string);
      if (!row) return reply(404, { code: "CONTROL-404", message: "指令不存在", data: null });
      row.status = body?.status as FieldCommand["status"];
      if (body?.result) row.result = body.result as Record<string, unknown>;
      return reply(200, { code: "OK", message: "", data: row });
    }
    return reply(404, { code: "CONTROL-404", message: "接口不存在", data: null });
  }) as unknown as typeof fetch;
  return { fetchImpl, calls, rows };
}

async function bindingDevice(binding: Record<string, unknown>): Promise<Device> {
  const devices = new InMemoryDeviceRepository([]);
  return devices.create(DEFAULT_TENANT, {
    deviceNo: "DZ-P-SYNC",
    name: "联片水泵 SYNC",
    type: "IRRIGATION_PUMP",
    status: "ONLINE",
    protocol: "MODBUS_TCP",
    binding: { host: "10.0.0.9", port: 502, unitId: 3, profile: "WATER_M3", timeoutMs: 2000, ...binding },
  });
}

describe("现场网关 · 校时与报警字", () => {
  it("SYNC_TIME 配置了校时点位时把当前秒级时间写入保持寄存器并报 DONE", async () => {
    const pump = await bindingDevice({ timePoint: 100 });
    const channel = makeChannel([command({ deviceId: pump.id })]);
    const modbus = new AlarmModbus();
    const gateway = new FieldGateway({
      devices: new InMemoryDeviceRepository([pump]),
      fetchImpl: channel.fetchImpl,
      clientFor: () => modbus,
      now: () => CLOCK_START,
    });
    await gateway.tick();
    await gateway.stop();

    const epoch = Math.floor(CLOCK_START / 1000);
    expect(modbus.registerWrites).toEqual([{ address: 100, values: [(epoch >>> 16) & 0xffff, epoch & 0xffff] }]);
    const receipt = channel.calls.find((call) => call.path === "/api/v1/control/device/receipt");
    expect(receipt?.body).toMatchObject({ commandId: "cmd-sync-1", status: "DONE" });
  });

  it("SYNC_TIME 未配置校时点位时直接确认，不写寄存器、不报失败", async () => {
    const pump = await bindingDevice({});
    const channel = makeChannel([command({ deviceId: pump.id })]);
    const modbus = new AlarmModbus();
    const gateway = new FieldGateway({
      devices: new InMemoryDeviceRepository([pump]),
      fetchImpl: channel.fetchImpl,
      clientFor: () => modbus,
      now: () => CLOCK_START,
    });
    await gateway.tick();
    await gateway.stop();

    expect(modbus.registerWrites).toHaveLength(0);
    const receipt = channel.calls.find((call) => call.path === "/api/v1/control/device/receipt");
    expect(receipt?.body).toMatchObject({ status: "DONE" });
    expect((receipt?.body?.result as Record<string, unknown> | undefined)?.written).toBe(false);
  });

  it("配置报警字后，连设备读报警字并按位异或触发 onAlarmChange", async () => {
    const pump = await bindingDevice({ alarmWord: { point: 32, bits: 8 } });
    const changes: Array<{ deviceNo: string; bit: number; active: boolean }> = [];
    // 首轮 bit0、bit2 置位；用一条普通指令触发一次连设备读报警字
    const channel = makeChannel([command({ deviceId: pump.id, type: "SYNC_TIME" })]);
    const modbus = new AlarmModbus();
    modbus.inputs.set(32, true); // bit0
    modbus.inputs.set(34, true); // bit2
    const gateway = new FieldGateway({
      devices: new InMemoryDeviceRepository([pump]),
      fetchImpl: channel.fetchImpl,
      clientFor: () => modbus,
      now: () => CLOCK_START,
      onAlarmChange: (device, change) => changes.push({ deviceNo: device.deviceNo, bit: change.bit, active: change.active }),
    });
    await gateway.tick();
    await gateway.stop();

    expect(changes).toEqual([
      { deviceNo: "DZ-P-SYNC", bit: 0, active: true },
      { deviceNo: "DZ-P-SYNC", bit: 2, active: true },
    ]);
  });
});
