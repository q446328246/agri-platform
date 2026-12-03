import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";

import { createIotHttpServer } from "../src/http.js";
import { DEFAULT_TENANT, DEVICE_TYPES, InMemoryDeviceRepository, demoDevices } from "../src/device.repository.js";
import { DEFAULT_DEVICE_PROTOCOL, MODBUS_DEFAULT_UNIT_ID, DEVICE_PROTOCOLS, getDeviceProtocolDriver } from "../src/device-binding.js";
import { MODBUS_TCP_DEFAULT_PORT, MODBUS_TCP_DEFAULT_TIMEOUT_MS } from "../src/modbus-tcp.js";
import { createMqttConfigCipher } from "../src/mqtt-config.js";
import { mqttProvisionerFromEnv } from "../src/emqx-device-provisioner.js";

/**
 * 设备台账接口验证：列表筛选与分页、新增设备的校验与编号在租户内唯一、
 * 租户之间互不可见、控制指令只接受本租户在册设备。
 * 默认用内存仓储，落库口径见 sql-device-repository.spec.ts。
 */

const servers: Server[] = [];

async function start(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未分配端口");
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))));
});

async function jsonOf(response: Response): Promise<any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return response.json();
}

describe("iot HTTP API", () => {
  it("健康检查与台账列表返回统一响应，演示设备在册", async () => {
    const base = await start(createIotHttpServer());
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
    expect(await jsonOf(health)).toMatchObject({ code: "OK", data: { service: "iot" } });

    const list = await fetch(`${base}/api/v1/devices`);
    const page = await jsonOf(list);
    expect(list.status).toBe(200);
    expect(page.data.total).toBe(demoDevices().length);
    expect(page.data.items.map((item: { deviceNo: string }) => item.deviceNo)).toContain("DZ-W-001");
  });

  it("关键词、类型、状态与地块筛选真实生效", async () => {
    const base = await start(createIotHttpServer());

    const keyword = await jsonOf(await fetch(`${base}/api/v1/devices?keyword=墒情`));
    expect(keyword.data.items.map((item: { deviceNo: string }) => item.deviceNo).sort()).toEqual(["DZ-S-003", "DZ-S-004"]);

    const byNo = await jsonOf(await fetch(`${base}/api/v1/devices?keyword=dz-v-00`));
    expect(byNo.data.total).toBe(2);

    const typed = await jsonOf(await fetch(`${base}/api/v1/devices?type=INSECT_LAMP`));
    expect(typed.data.total).toBe(2);

    const offline = await jsonOf(await fetch(`${base}/api/v1/devices?status=OFFLINE`));
    expect(offline.data.items.every((item: { status: string }) => item.status === "OFFLINE")).toBe(true);

    const onPlot = await jsonOf(await fetch(`${base}/api/v1/devices?plotCode=511723-000001-01-00001-0000-5`));
    expect(onPlot.data.total).toBe(2);

    const nothing = await jsonOf(await fetch(`${base}/api/v1/devices?keyword=不存在的设备`));
    expect(nothing.data).toMatchObject({ items: [], total: 0, pages: 0 });
  });

  it("分页字段真实生效，越界页返回空列表但不算错", async () => {
    const base = await start(createIotHttpServer());
    const total = demoDevices().length;
    const pages = Math.ceil(total / 5);
    const first = await jsonOf(await fetch(`${base}/api/v1/devices?page=1&size=5`));
    expect(first.data).toMatchObject({ page: 1, size: 5, total, pages });
    expect(first.data.items).toHaveLength(5);

    const last = await jsonOf(await fetch(`${base}/api/v1/devices?page=${pages}&size=5`));
    expect(last.data.items).toHaveLength(total - (pages - 1) * 5);

    const beyond = await jsonOf(await fetch(`${base}/api/v1/devices?page=9&size=5`));
    expect(beyond.data.items).toHaveLength(0);
    expect(beyond.data.total).toBe(total);
  });

  it("新增设备后列表与详情都能查到，且未上报时不伪造最后上报时间", async () => {
    const base = await start(createIotHttpServer());
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-X-100", name: "新区墒情站 X100", type: "SOIL_SENSOR", plotCode: "511723-000001-01-00001-0000-5" }),
    });
    expect(created.status).toBe(201);
    const device = await jsonOf(created);
    expect(device.code).toBe("OK");
    expect(device.data).toMatchObject({ deviceNo: "DZ-X-100", name: "新区墒情站 X100", type: "SOIL_SENSOR", status: "OFFLINE", plotCode: "511723-000001-01-00001-0000-5" });
    expect(device.data.lastSeenAt).toBeNull();

    const list = await jsonOf(await fetch(`${base}/api/v1/devices?keyword=X100`));
    expect(list.data.total).toBe(1);

    const detail = await jsonOf(await fetch(`${base}/api/v1/devices/${device.data.id}`));
    expect(detail.data.deviceNo).toBe("DZ-X-100");
  });

  it("必填缺失、类型非法与编号重复都会被拒绝", async () => {
    const base = await start(createIotHttpServer());
    const post = (body: unknown) => fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const noName = await post({ deviceNo: "DZ-X-101", type: "SOIL_SENSOR" });
    expect(noName.status).toBe(400);
    expect((await jsonOf(noName)).message).toContain("名称");

    const noNumber = await post({ name: "缺编号", type: "SOIL_SENSOR" });
    expect(noNumber.status).toBe(400);

    const badType = await post({ deviceNo: "DZ-X-102", name: "非法类型", type: "TIME_MACHINE" });
    expect(badType.status).toBe(400);
    expect((await jsonOf(badType)).message).toContain("SOIL_SENSOR");

    const badStatus = await post({ deviceNo: "DZ-X-103", name: "非法状态", type: "SOIL_SENSOR", status: "SLEEPING" });
    expect(badStatus.status).toBe(400);

    const duplicated = await post({ deviceNo: "DZ-W-001", name: "撞号设备", type: "WEATHER_STATION" });
    expect(duplicated.status).toBe(409);
    expect((await jsonOf(duplicated)).message).toContain("DZ-W-001");

    const total = await jsonOf(await fetch(`${base}/api/v1/devices?size=200`));
    expect(total.data.total).toBe(demoDevices().length);
  });

  it("编辑台账只改传入字段，编号与最后上报时间保持不变", async () => {
    const base = await start(createIotHttpServer());
    const before = await jsonOf(await fetch(`${base}/api/v1/devices/device-soil-003`));
    await new Promise((resolve) => setTimeout(resolve, 5));

    const put = (body: unknown) => fetch(`${base}/api/v1/devices/device-soil-003`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const renamed = await put({ name: "东区一号田墒情站（改造）", plotCode: "511723-000001-01-00002-0000-Z" });
    expect(renamed.status).toBe(200);
    const device = await jsonOf(renamed);
    expect(device.data).toMatchObject({
      deviceNo: "DZ-S-003",
      name: "东区一号田墒情站（改造）",
      type: "SOIL_SENSOR",
      status: "ONLINE",
      plotCode: "511723-000001-01-00002-0000-Z",
    });
    // 配置编辑不碰上报侧写入的字段，避免手工把没上报过的设备说成在线过
    expect(device.data.lastSeenAt).toBe(before.data.lastSeenAt);
    expect(device.data.createdAt).toBe(before.data.createdAt);
    expect(device.data.updatedAt).not.toBe(before.data.updatedAt);

    const onlyStatus = await jsonOf(await put({ status: "OFFLINE" }));
    expect(onlyStatus.data).toMatchObject({ name: "东区一号田墒情站（改造）", status: "OFFLINE", plotCode: "511723-000001-01-00002-0000-Z" });

    const unbound = await jsonOf(await put({ plotCode: "" }));
    expect(unbound.data.plotCode).toBeUndefined();

    const listed = await jsonOf(await fetch(`${base}/api/v1/devices?plotCode=511723-000001-01-00001-0000-5`));
    expect(listed.data.items.map((item: { deviceNo: string }) => item.deviceNo)).toEqual(["DZ-V-001"]);
    expect(listed.data.total).toBe(1);
  });

  it("非法类型、空名称、空请求体与不存在的设备都不会改动台账", async () => {
    const base = await start(createIotHttpServer());
    const put = (id: string, body: unknown) => fetch(`${base}/api/v1/devices/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const missing = await put("device-not-exist", { name: "改名" });
    expect(missing.status).toBe(404);

    const badType = await put("device-soil-003", { type: "TIME_MACHINE" });
    expect(badType.status).toBe(400);
    expect((await jsonOf(badType)).message).toContain("SOIL_SENSOR");

    const badStatus = await put("device-soil-003", { status: "SLEEPING" });
    expect(badStatus.status).toBe(400);

    const blankName = await put("device-soil-003", { name: "   " });
    expect(blankName.status).toBe(400);
    expect((await jsonOf(blankName)).message).toContain("名称");

    const empty = await put("device-soil-003", {});
    expect(empty.status).toBe(400);

    const untouched = await jsonOf(await fetch(`${base}/api/v1/devices/device-soil-003`));
    expect(untouched.data.name).toBe("东区一号田墒情站 S03");
  });

  it("控制指令只接受在册设备", async () => {
    const base = await start(createIotHttpServer());
    const command = JSON.stringify({ type: "CONFIGURE", parameters: {} });

    const missing = await fetch(`${base}/api/v1/devices/device-not-exist/commands`, { method: "POST", headers: { "content-type": "application/json" }, body: command });
    expect(missing.status).toBe(404);

    const queued = await fetch(`${base}/api/v1/devices/device-soil-003/commands`, { method: "POST", headers: { "content-type": "application/json" }, body: command });
    expect(queued.status).toBe(202);
    expect(await jsonOf(queued)).toMatchObject({ data: { deviceId: "device-soil-003", status: "QUEUED" } });
  });

  it("注入仓储时新增设备对同一仓储可见", async () => {
    const repository = new InMemoryDeviceRepository();
    const base = await start(createIotHttpServer({ devices: repository }));
    await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-X-200", name: "仓储可见性校验", type: "IRRIGATION_PUMP" }),
    });
    expect(await repository.findByDeviceNo(DEFAULT_TENANT, "DZ-X-200")).toMatchObject({ name: "仓储可见性校验" });
  });

  it("台账按租户隔离：别家看不到设备，同型号编号也不撞", async () => {
    const base = await start(createIotHttpServer());
    const beta = { "x-tenant-id": "tenant-beta" };
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

    // 演示租户设备对 tenant-beta 不可见
    expect((await jsonOf(await fetch(`${base}/api/v1/devices`, { headers: beta }))).data).toMatchObject({ items: [], total: 0, pages: 0 });
    expect((await fetch(`${base}/api/v1/devices/device-soil-003`, { headers: beta })).status).toBe(404);
    expect((await fetch(`${base}/api/v1/devices/device-soil-003/commands`, { method: "POST", headers: { "content-type": "application/json", ...beta }, body: JSON.stringify({ type: "CONFIGURE", parameters: {} }) })).status).toBe(404);
    expect((await fetch(`${base}/api/v1/devices/device-soil-003`, { method: "PUT", headers: { "content-type": "application/json", ...beta }, body: JSON.stringify({ name: "越租户改名" }) })).status).toBe(404);

    // 出厂编号只在租户内唯一：beta 登记同型号设备不该撞演示租户的 DZ-W-001
    const sameNo = await post({ deviceNo: "DZ-W-001", name: "beta 气象站", type: "WEATHER_STATION" }, beta);
    expect(sameNo.status).toBe(201);
    const created = await jsonOf(sameNo);
    expect(created.data).toMatchObject({ deviceNo: "DZ-W-001", name: "beta 气象站" });
    expect((await post({ deviceNo: "DZ-W-001", name: "beta 撞号", type: "WEATHER_STATION" }, beta)).status).toBe(409);

    // 各看各的：演示租户仍是完整种子台账，beta 只有刚登记的一台
    expect((await jsonOf(await fetch(`${base}/api/v1/devices?size=200`))).data.total).toBe(demoDevices().length);
    const betaList = await jsonOf(await fetch(`${base}/api/v1/devices?size=200`, { headers: beta }));
    expect(betaList.data.items.map((item: { id: string }) => item.id)).toEqual([created.data.id]);

    const renamed = await fetch(`${base}/api/v1/devices/${created.data.id}`, { method: "PUT", headers: { "content-type": "application/json", ...beta }, body: JSON.stringify({ status: "ONLINE" }) });
    expect((await jsonOf(renamed)).data).toMatchObject({ id: created.data.id, status: "ONLINE" });
    expect((await fetch(`${base}/api/v1/devices/${created.data.id}`)).status).toBe(404);
  });

  it("七种协议各有一台可调试的模拟泵，心跳只允许模拟设备且按租户隔离", async () => {
    const base = await start(createIotHttpServer());
    const list = await jsonOf(await fetch(`${base}/api/v1/devices?size=200`));
    const simulators = list.data.items.filter((item: { id: string }) => item.id.startsWith("device-demo-sim-"));
    // MODBUS_RTU 走真实串口、MODBUS_LORAWAN 走 NS 上行推送，都无法进程内模拟，传输层由各自单测覆盖；模拟泵覆盖其余协议
    expect(simulators.map((item: { protocol: string }) => item.protocol).sort()).toEqual(DEVICE_PROTOCOLS.filter((protocol) => protocol !== "MODBUS_RTU" && protocol !== "LORAWAN").sort());
    expect(simulators.every((item: { type: string; status: string }) => item.type === "IRRIGATION_PUMP" && item.status === "OFFLINE")).toBe(true);

    const heartbeat = (body: unknown, headers: Record<string, string> = {}) => fetch(`${base}/api/v1/device/heartbeat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    expect((await heartbeat({ deviceId: "device-soil-003", status: "ONLINE" })).status).toBe(403);
    expect((await heartbeat({ deviceId: "device-demo-sim-http", status: "INVALID" })).status).toBe(400);
    expect((await heartbeat({ deviceId: "device-demo-sim-http", status: "ONLINE" }, { "x-tenant-id": "tenant-beta" })).status).toBe(404);

    const online = await jsonOf(await heartbeat({ deviceId: "device-demo-sim-http", status: "ONLINE" }));
    expect(online.data.status).toBe("ONLINE");
    const detail = await jsonOf(await fetch(`${base}/api/v1/devices/device-demo-sim-http`));
    expect(detail.data.status).toBe("ONLINE");
    expect(Number.isFinite(Date.parse(detail.data.lastSeenAt))).toBe(true);
    const offline = await jsonOf(await heartbeat({ deviceId: "device-demo-sim-http", status: "OFFLINE" }));
    expect(offline.data.status).toBe("OFFLINE");
    const stopped = await jsonOf(await fetch(`${base}/api/v1/devices/device-demo-sim-http`));
    expect(stopped.data).toMatchObject({ status: "OFFLINE", lastSeenAt: detail.data.lastSeenAt });
  });
});

/**
 * 现场接入协议（迁移 038）：台账要能记住「网关怎么连这台设备」。
 * 校验口径全在 device-binding.ts，这里验的是接口把这些规则真实落住，且拒掉的请求不留半行台账。
 */
describe("设备现场接入绑定", () => {
  it("Modbus 建档缺省项按规范补齐，协议筛选只取现场设备", async () => {
    const base = await start(createIotHttpServer());
    const post = (body: unknown) => fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const created = await jsonOf(await post({
      deviceNo: "DZ-P-100",
      name: "联片灌溉泵站 P100",
      type: "IRRIGATION_PUMP",
      protocol: "MODBUS_TCP",
      binding: { host: "10.20.30.41", profile: "WATER_M3" },
    }));
    expect(created.data.protocol).toBe("MODBUS_TCP");
    expect(created.data.driverId).toBe("MODBUS_TCP_GATEWAY");
    expect(created.data.connection).toEqual({ host: "10.20.30.41", port: 502, unitId: 1, profile: "WATER_M3", timeoutMs: 2000 });
    // 端口/单元标识/超时都是可以从规范与剖面缺省推出的值，不该让人反复抄
    expect(created.data.binding).toEqual({ host: "10.20.30.41", port: 502, unitId: 1, profile: "WATER_M3", timeoutMs: 2000 });

    const field = await jsonOf(await fetch(`${base}/api/v1/devices?protocol=MODBUS_TCP&size=200`));
    expect(field.data.items.map((item: { deviceNo: string }) => item.deviceNo)).toEqual(["DZ-P-100", "DZ-SIM-MODBUS"]);
    const callback = await jsonOf(await fetch(`${base}/api/v1/devices?protocol=HTTP&size=200`));
    expect(callback.data.total).toBe(demoDevices().filter((item) => item.protocol === "HTTP").length);
    const mqtt = await jsonOf(await fetch(`${base}/api/v1/devices?protocol=MQTT&size=200`));
    expect(mqtt.data.items.map((item: { deviceNo: string }) => item.deviceNo).sort()).toEqual(["DZ-SIM-MQTT", "DZ-T-001"]);
  });

  it("协议与绑定不配套、剖面未知或与类型不符都会被拒，台账不留半行", async () => {
    const base = await start(createIotHttpServer());
    const post = (body: unknown) => fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const unknownProtocol = await post({ deviceNo: "DZ-X-110", name: "非法协议", type: "SOIL_SENSOR", protocol: "MODBUS_RS485" });
    expect(unknownProtocol.status).toBe(400);
    expect((await jsonOf(unknownProtocol)).message).toContain("MODBUS_RTU");

    const noBinding = await post({ deviceNo: "DZ-X-111", name: "缺绑定", type: "IRRIGATION_PUMP", protocol: "MODBUS_TCP" });
    expect(noBinding.status).toBe(400);
    expect((await jsonOf(noBinding)).message).toContain("绑定");

    const httpWithBinding = await post({ deviceNo: "DZ-X-112", name: "回调式带绑定", type: "SOIL_SENSOR", binding: { host: "10.0.0.1", profile: "SWITCH_ONLY" } });
    expect(httpWithBinding.status).toBe(400);
    expect((await jsonOf(httpWithBinding)).message).toContain("HTTP");

    const unknownProfile = await post({ deviceNo: "DZ-X-113", name: "未知剖面", type: "IRRIGATION_PUMP", protocol: "MODBUS_TCP", binding: { host: "10.0.0.1", profile: "TURBO_9000" } });
    expect(unknownProfile.status).toBe(400);
    expect((await jsonOf(unknownProfile)).message).toContain("WATER_M3");

    // 给墒情站配启停剖面等于对着表计下令，类型与剖面必须对得上
    const mismatched = await post({ deviceNo: "DZ-X-114", name: "类型不符", type: "SOIL_SENSOR", protocol: "MODBUS_TCP", binding: { host: "10.0.0.1", profile: "WATER_M3" } });
    expect(mismatched.status).toBe(400);
    expect((await jsonOf(mismatched)).message).toContain("SOIL_SENSOR");

    const badUnit = await post({ deviceNo: "DZ-X-115", name: "单元标识越界", type: "IRRIGATION_VALVE", protocol: "MODBUS_TCP", binding: { host: "10.0.0.1", unitId: 300, profile: "WATER_M3" } });
    expect(badUnit.status).toBe(400);

    const blankHost = await post({ deviceNo: "DZ-X-116", name: "空地址", type: "IRRIGATION_VALVE", protocol: "MODBUS_TCP", binding: { host: "  ", profile: "WATER_M3" } });
    expect(blankHost.status).toBe(400);

    // RTU 建档：串口参数齐、剖面对类型，driver_id 落 MODBUS_RTU_GATEWAY
    const rtuCreated = await post({ deviceNo: "DZ-X-117", name: "RTU 闸门", type: "IRRIGATION_VALVE", protocol: "MODBUS_RTU", binding: { serialPort: "/dev/ttyUSB0", baudRate: 9600, unitId: 2, profile: "WATER_M3" } });
    expect(rtuCreated.status).toBe(201);
    const rtuBody = await jsonOf(rtuCreated);
    expect(rtuBody.data).toMatchObject({ protocol: "MODBUS_RTU", driverId: "MODBUS_RTU_GATEWAY" });
    expect(rtuBody.data.binding).toMatchObject({ serialPort: "/dev/ttyUSB0", baudRate: 9600, unitId: 2, profile: "WATER_M3", timeoutMs: 2000 });

    // RTU 绑定里再塞 host/port 是配置错误，两套地址参数互斥
    const rtuMixed = await post({ deviceNo: "DZ-X-118", name: "RTU 混配", type: "IRRIGATION_VALVE", protocol: "MODBUS_RTU", binding: { serialPort: "/dev/ttyUSB0", host: "10.0.0.1", profile: "WATER_M3" } });
    expect(rtuMixed.status).toBe(400);
    expect((await jsonOf(rtuMixed)).message).toContain("RTU");

    // RTU 缺串口路径同样拒
    const rtuNoPort = await post({ deviceNo: "DZ-X-119", name: "RTU 缺串口", type: "IRRIGATION_VALVE", protocol: "MODBUS_RTU", binding: { unitId: 2, profile: "WATER_M3" } });
    expect(rtuNoPort.status).toBe(400);
    expect((await jsonOf(rtuNoPort)).message).toContain("serialPort");

    const listed = await jsonOf(await fetch(`${base}/api/v1/devices?size=200`));
    expect(listed.data.total).toBe(demoDevices().length + 1);
  });

  it("改协议必须同时给出配套绑定，改回回调式时绑定清空", async () => {
    const base = await start(createIotHttpServer());
    const put = (id: string, body: unknown) => fetch(`${base}/api/v1/devices/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

    const switched = await jsonOf(await put("device-pump-001", { protocol: "MODBUS_TCP", binding: { host: "10.20.30.42", port: 1502, unitId: 4, profile: "WATER_M3", timeoutMs: 5000 } }));
    expect(switched.data).toMatchObject({ deviceNo: "DZ-P-001", protocol: "MODBUS_TCP", driverId: "MODBUS_TCP_GATEWAY" });
    expect(switched.data.binding).toEqual({ host: "10.20.30.42", port: 1502, unitId: 4, profile: "WATER_M3", timeoutMs: 5000 });

    // 只改名称不动协议：绑定原样留着，不会因为编辑把现场接入抹掉
    const renamed = await jsonOf(await put("device-pump-001", { name: "联片灌溉泵站（已接总线）" }));
    expect(renamed.data.binding).toEqual(switched.data.binding);
    expect(renamed.data.protocol).toBe("MODBUS_TCP");

    // 在册绑定不改协议时也不必填一遍
    const bindingOnly = await jsonOf(await put("device-pump-001", { binding: { host: "10.20.30.99", profile: "WATER_M3" } }));
    expect(bindingOnly.data.binding.host).toBe("10.20.30.99");

    const bareSwitch = await put("device-pump-001", { protocol: "HTTP" });
    expect(bareSwitch.status).toBe(200);
    const backToCallback = await jsonOf(bareSwitch);
    expect(backToCallback.data.protocol).toBe("HTTP");
    expect(backToCallback.data.driverId).toBe("HTTP_CALLBACK");
    expect(backToCallback.data.binding).toBeUndefined();

    const stillModbus = await jsonOf(await put("device-station-002", { protocol: "MODBUS_TCP" }));
    expect(stillModbus.message).toContain("绑定");
    // 被拒的这次不改协议
    expect((await jsonOf(await fetch(`${base}/api/v1/devices/device-station-002`))).data.protocol).toBe("HTTP");
  });

  it("现场接入目录给出协议、剖面与缺省值，照它填的表单必然建得了档", async () => {
    const base = await start(createIotHttpServer());
    const catalogue = (await jsonOf(await fetch(`${base}/api/v1/devices/field-access`))).data;

    expect(catalogue.protocols.map((item: { value: string }) => item.value)).toEqual([...DEVICE_PROTOCOLS]);
    expect(catalogue.protocols.every((item: { label: string }) => item.label.length > 0)).toBe(true);
    expect(catalogue.protocols.map((item: { driverId: string }) => item.driverId)).toEqual(DEVICE_PROTOCOLS.map((protocol) => getDeviceProtocolDriver(protocol).id));
    const mqttDriver = catalogue.protocols.find((item: { value: string }) => item.value === "MQTT");
    expect(mqttDriver.parameters.map((parameter: { key: string }) => parameter.key)).toEqual(["username", "password", "brokerUrl", "caCertificate"]);
    expect(mqttDriver.parameters.find((parameter: { key: string }) => parameter.key === "password")).toMatchObject({ requiredOnCreate: true, secret: true });
    expect(mqttDriver.parameters.find((parameter: { key: string }) => parameter.key === "caCertificate").requiredWhen).toEqual({ key: "brokerUrl", startsWith: "mqtts://" });
    expect(catalogue.defaultProtocol).toBe(DEFAULT_DEVICE_PROTOCOL);
    // 端口、单元标识、超时由协议侧常量给出：前端写死就等于允许界面和网关按两套口径连设备
    expect(catalogue.defaults).toEqual({ port: MODBUS_TCP_DEFAULT_PORT, unitId: MODBUS_DEFAULT_UNIT_ID, timeoutMs: MODBUS_TCP_DEFAULT_TIMEOUT_MS });

    for (const profile of catalogue.profiles) {
      // 目录里每个剖面都要能按它的适用类型建成功：选项与校验同源，否则前端能选出一个后端拒绝的组合
      const created = await fetch(`${base}/api/v1/devices`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          deviceNo: `DZ-CAT-${profile.key}`,
          name: `目录校验用 ${profile.label}`,
          type: profile.applicableTypes[0],
          protocol: "MODBUS_TCP",
          binding: { host: "10.9.9.9", profile: profile.key },
        }),
      });
      expect(created.status).toBe(201);
      // 表单只填地址与剖面时，缺省项按目录给的值补齐
      expect((await jsonOf(created)).data.binding).toMatchObject({
        port: catalogue.defaults.port,
        unitId: catalogue.defaults.unitId,
        timeoutMs: catalogue.defaults.timeoutMs,
      });
      // 计量剖面要把倍率、单位与字序展示出来：字序选错读回来的量完全不相干
      if (profile.meter) {
        expect(profile.meter).toMatchObject({ wordOrderLabel: expect.any(String), unit: expect.any(String) });
        expect(profile.meter.scale).toBeGreaterThan(0);
      }
    }

    // 目录只收执行类设备：表计没有可写线圈，配剖面等于对着墒情站下令
    const profiledTypes: string[] = [...catalogue.profiles, ...catalogue.plcProfiles].flatMap((profile: { applicableTypes: string[] }) => profile.applicableTypes);
    expect(profiledTypes.some((type) => ["WEATHER_STATION", "SOIL_SENSOR", "INTEGRATED_STATION", "REMOTE_SENSE"].includes(type))).toBe(false);
    expect(DEVICE_TYPES.some((type) => !profiledTypes.includes(type))).toBe(true);
  });
});

describe("PLC 设备连接配置", () => {
  it("按协议保存 PLC 点位，计量剖面缺点位时拒绝建档", async () => {
    const base = await start(createIotHttpServer());
    const connection = { host: "s7.test", profile: "SIEMENS_S7_WATER_M3", switchPoint: "DB1,X0.0", runFeedbackPoint: "DB1,X0.1", faultPoint: "DB1,X0.2", meterPoint: "DB1,INT0" };
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-PLC-100", name: "S7 灌溉泵", type: "PLC", status: "ONLINE", protocol: "SIEMENS_S7", connection }),
    });
    expect(created.status).toBe(201);
    expect((await jsonOf(created)).data).toMatchObject({ protocol: "SIEMENS_S7", driverId: "SIEMENS_S7_DRIVER", type: "PLC", connection: { ...connection, port: 102, rack: 0, slot: 1 } });

    const { meterPoint, ...missingMeter } = connection;
    const rejected = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-PLC-101", name: "缺计量点位", type: "PLC", status: "ONLINE", protocol: "SIEMENS_S7", connection: missingMeter }),
    });
    expect(rejected.status).toBe(400);
    expect((await jsonOf(rejected)).message).toContain("meterPoint");
    expect(meterPoint).toBeTruthy();
  });

  it("OPC UA 密码加密且不回显，切回 HTTP 时清空 PLC 配置", async () => {
    const cipher = createMqttConfigCipher(Buffer.alloc(32, 9).toString("base64"));
    const base = await start(createIotHttpServer({ mqttConfigCipher: cipher }));
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceNo: "DZ-PLC-102",
        name: "OPC UA 控制器",
        type: "PLC",
        status: "ONLINE",
        protocol: "OPC_UA",
        connection: {
          endpointUrl: "opc.tcp://opc.test:4840",
          authMode: "USERNAME",
          username: "operator",
          password: "fixture-only-password",
          profile: "OPC_UA_SWITCH_ONLY",
          switchPoint: "ns=2;i=1001",
          runFeedbackPoint: "ns=2;i=1002",
          faultPoint: "ns=2;i=1003",
        },
      }),
    });
    expect(created.status).toBe(201);
    const device = (await jsonOf(created)).data;
    expect(device.connection).toMatchObject({ authMode: "USERNAME", hasPassword: true });
    expect(device.connection).not.toHaveProperty("password");
    expect(device.connection).not.toHaveProperty("passwordCiphertext");

    const switched = await jsonOf(await fetch(`${base}/api/v1/devices/${device.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ protocol: "HTTP", connection: null }),
    }));
    expect(switched.data).toMatchObject({ protocol: "HTTP", driverId: "HTTP_CALLBACK", connection: {} });
    expect(switched.data.plc).toBeUndefined();
  });
});

describe("MQTT 设备连接配置", () => {
  const cipher = createMqttConfigCipher(Buffer.alloc(32, 7).toString("base64"));
  const certificate = "-----BEGIN CERTIFICATE-----\nfixture-certificate\n-----END CERTIFICATE-----";

  it("默认建档只加密保存设备自有配置，不调用 EMQX", async () => {
    const base = await start(createIotHttpServer({ mqttConfigCipher: cipher }));
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceNo: "DZ-MQTT-001",
        name: "自有 Broker 设备",
        type: "AUTO_TRACTOR",
        protocol: "MQTT",
        driverId: "MQTT_DIRECT",
        connection: {
          username: "device-account",
          password: "device-password",
          brokerUrl: "mqtts://broker.example.test:8883",
          caCertificate: certificate,
        },
      }),
    });
    expect(created.status).toBe(201);
    const payload = await jsonOf(created);
    expect(payload.data).toMatchObject({
      protocol: "MQTT",
      driverId: "MQTT_DIRECT",
      connection: { username: "device-account", brokerUrl: "mqtts://broker.example.test:8883", hasPassword: true, hasCaCertificate: true },
    });
    expect(JSON.stringify(payload.data)).not.toContain("device-password");
    expect(JSON.stringify(payload.data)).not.toContain("passwordCiphertext");
    expect(JSON.stringify(payload.data)).not.toContain(certificate);

    const downloaded = await fetch(`${base}/api/v1/devices/${payload.data.id}/mqtt-ca`);
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get("content-disposition")).toContain("attachment");
    expect(await downloaded.text()).toBe(certificate);
  });

  it("密码修改重新加密，留空保持原密文，CA 可替换", async () => {
    const base = await start(createIotHttpServer({ mqttConfigCipher: cipher }));
    const post = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceNo: "DZ-MQTT-002",
        name: "配置维护设备",
        type: "AUTO_TRACTOR",
        protocol: "MQTT",
        connection: { username: "device-account", password: "device-password", brokerUrl: "mqtt://broker.example.test:1883" },
      }),
    });
    const device = (await jsonOf(post)).data;
    const put = (connection: Record<string, unknown>) => fetch(`${base}/api/v1/devices/${device.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ connection }),
    });

    const unchanged = await jsonOf(await put({ username: "device-account", brokerUrl: "mqtt://broker.example.test:1883" }));
    expect(unchanged.data.connection).toMatchObject({ hasPassword: true, hasCaCertificate: false });
    const changed = await jsonOf(await put({
      username: "device-account",
      password: "replacement-password",
      brokerUrl: "mqtts://broker.example.test:8883",
      caCertificate: certificate,
    }));
    expect(changed.data.connection).toMatchObject({ hasPassword: true, hasCaCertificate: true });
    expect(JSON.stringify(changed.data)).not.toContain("replacement-password");

    const switched = await jsonOf(await fetch(`${base}/api/v1/devices/${device.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ protocol: "HTTP", connection: null }),
    }));
    expect(switched.data).toMatchObject({ protocol: "HTTP", driverId: "HTTP_CALLBACK", connection: {} });
    expect(switched.data.mqtt).toBeUndefined();
    expect((await fetch(`${base}/api/v1/devices/${device.id}/mqtt-ca`)).status).toBe(400);
  });

  it("拒绝协议与驱动错配及混用新旧连接字段", async () => {
    const base = await start(createIotHttpServer({ mqttConfigCipher: cipher }));
    const post = (body: unknown) => fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-MQTT-003", name: "错配设备", type: "AUTO_TRACTOR", ...body }),
    });
    const mqttConnection = { username: "device-account", password: "device-password", brokerUrl: "mqtt://broker.example.test:1883" };

    expect((await post({ protocol: "MQTT", driverId: "MODBUS_TCP_GATEWAY", connection: mqttConnection })).status).toBe(400);
    expect((await post({
      protocol: "MQTT",
      connection: mqttConnection,
      mqtt: mqttConnection,
    })).status).toBe(400);
    expect((await post({ protocol: "HTTP", connection: {} })).status).toBe(400);
    expect((await post({ protocol: "MQTT", connection: { ...mqttConnection, password: "" } })).status).toBe(400);
  });

  it("只有显式测试开关才装配 EMQX 开户器", async () => {
    expect(mqttProvisionerFromEnv({ IOT_MQTT_ENABLED: "true" })).toBeUndefined();
    expect(mqttProvisionerFromEnv({ IOT_MQTT_AUTO_PROVISION_TEST_ONLY: "false" })).toBeUndefined();
    expect(mqttProvisionerFromEnv({
      IOT_MQTT_AUTO_PROVISION_TEST_ONLY: "true",
      EMQX_API_URL: "http://127.0.0.1:18083",
      EMQX_DASHBOARD_USERNAME: "admin",
      EMQX_DASHBOARD_PASSWORD: "fixture-dashboard-password",
      MQTT_USERNAME: "service-account",
      MQTT_PASSWORD: "fixture-service-password",
    })).toBeDefined();
  });

  it("测试开户器在建档时接收明文密码，台账仍只保存密文", async () => {
    const provision = vi.fn(async () => undefined);
    const base = await start(createIotHttpServer({ mqttConfigCipher: cipher, mqttProvisioner: { provision } }));
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        deviceNo: "DZ-MQTT-004",
        name: "测试开户设备",
        type: "AUTO_TRACTOR",
        protocol: "MQTT",
        connection: { username: "device-account", password: "device-password", brokerUrl: "mqtt://broker.example.test:1883" },
      }),
    });
    expect(created.status).toBe(201);
    const createdDevice = (await jsonOf(created)).data;
    expect(provision).toHaveBeenCalledWith({ tenantId: DEFAULT_TENANT, deviceNo: "DZ-MQTT-004", username: "device-account", password: "device-password" });
    expect(JSON.stringify(createdDevice)).not.toContain("device-password");

    const renamedAccount = await fetch(`${base}/api/v1/devices/${createdDevice.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ connection: { username: "new-account", brokerUrl: "mqtt://broker.example.test:1883" } }),
    });
    expect(renamedAccount.status).toBe(400);
    expect(provision).toHaveBeenCalledTimes(1);
  });

  it("OTA 升级登记：记录目标版本并回写当前版本，未知设备 404、缺版本 400", async () => {
    const base = await start(createIotHttpServer());
    const created = await fetch(`${base}/api/v1/devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceNo: "DZ-OTA-001", name: "OTA 水泵", type: "IRRIGATION_PUMP", status: "ONLINE" }),
    });
    const id = (await jsonOf(created)).data.id as string;

    const missingVersion = await fetch(`${base}/api/v1/devices/${id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) });
    expect(missingVersion.status).toBe(400);

    const ok = await fetch(`${base}/api/v1/devices/${id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetVersion: "v2.3.1" }) });
    expect(ok.status).toBe(202);
    expect((await jsonOf(ok)).data).toMatchObject({ deviceId: id, targetVersion: "v2.3.1", previousVersion: null });

    const detail = await fetch(`${base}/api/v1/devices/${id}`);
    expect((await jsonOf(detail)).data.firmwareVersion).toBe("v2.3.1");

    const missingDevice = await fetch(`${base}/api/v1/devices/no-such/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ targetVersion: "v9" }) });
    expect(missingDevice.status).toBe(404);
  });
});

describe("设备在线状态点亮", () => {
  it("LoRa 数据帧转发成功即点亮在线，不只是 join 事件", async () => {
    const devices = new InMemoryDeviceRepository(demoDevices(DEFAULT_TENANT));
    const base = await start(createIotHttpServer({ devices, forwardLoraUplink: async () => 1 }));
    const created = await fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      deviceNo: "DZ-LORA-001", name: "LoRa 墒情站", type: "SOIL_SENSOR", protocol: "LORAWAN",
      binding: { devEui: "AABBCCDD", profile: "CAYENNE_LPP" },
    }) });
    expect(created.status).toBe(201);
    const uplink = await fetch(`${base}/api/v1/telemetry/lora-uplink`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ devEui: "AABBCCDD", payloadHex: "0167ffc9" }), // 信道1温度 -5.5°C
    });
    expect(uplink.status).toBe(200);
    // 数据帧（非 join）也应点亮设备在线
    const loraDevice = await fetch(`${base}/api/v1/devices?keyword=DZ-LORA-001`);
    const body = await jsonOf(loraDevice);
    expect(body.data.items[0]?.status).toBe("ONLINE");
  });

  it("内部活动端点凭 x-internal-token 点亮设备，错误令牌拒绝", async () => {
    const devices = new InMemoryDeviceRepository(demoDevices(DEFAULT_TENANT));
    const base = await start(createIotHttpServer({ devices }));
    // 建档一台默认 OFFLINE 的回调设备 fresh-offline-1，端点点亮前后状态翻转
    const created = await fetch(`${base}/api/v1/devices`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      deviceNo: "DZ-ACT-001", name: "活动通知设备", type: "IRRIGATION_VALVE", status: "OFFLINE",
    }) });
    expect(created.status).toBe(201);
    const deviceId = (await jsonOf(created)).data.id as string;

    const noToken = await fetch(`${base}/api/v1/internal/devices/activity`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId }),
    });
    expect(noToken.status).toBe(401);

    const ok = await fetch(`${base}/api/v1/internal/devices/activity`, {
      method: "POST", headers: { "content-type": "application/json", "x-internal-token": "agri-internal" },
      body: JSON.stringify({ deviceId }),
    });
    expect(ok.status).toBe(200);
    const after = (await devices.list(DEFAULT_TENANT)).find((item) => item.id === deviceId)!;
    expect(after.status).toBe("ONLINE");
    expect(after.lastSeenAt).not.toBeNull();

    const unknown = await fetch(`${base}/api/v1/internal/devices/activity`, {
      method: "POST", headers: { "content-type": "application/json", "x-internal-token": "agri-internal" },
      body: JSON.stringify({ deviceId: "device-no-such" }),
    });
    expect(unknown.status).toBe(404);
  });
});
