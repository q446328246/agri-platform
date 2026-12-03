#!/usr/bin/env node

/**
 * 农场全设备仿真器（单进程，替代七协议模拟器的设备角色）。
 *
 * 按现场最现实口径为每种设备类型起一个仿真器：
 * - HTTP 4G 直传（气象站/虫情灯/综合站/遥感/无人机）：POST /api/v1/telemetry/report，
 *   telemetry 侧收到即点亮在线（内部端点回调 iot-service）；
 * - LoRa 墒情站：Cayenne LPP 帧 POST /api/v1/telemetry/lora-uplink；
 * - Modbus TCP 设备（灌溉泵/灌溉阀/水肥阀/PLC 柜）：进程内开 TCP 从站（15020~15023），
 *   现场网关按台账地址轮询下发——与真机一致的「平台主动问、设备应答」形态。
 *
 * 数据均为确定性农艺曲线（昼夜波叠加），不依赖真机、无随机漂移。
 * 摄像机不进本仿真器：流地址已用公开测试源，无需进程模拟。
 */

import { createServer } from "node:net";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";

const TELEMETRY_URL = (process.env.TELEMETRY_SERVICE_URL ?? "http://127.0.0.1:3004").replace(/\/+$/, "");
const IOT_URL = (process.env.IOT_SERVICE_URL ?? "http://127.0.0.1:3003").replace(/\/+$/, "");
const DEVICE_TOKEN = process.env.DEVICE_CALLBACK_TOKEN ?? "";
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN ?? "agri-internal";
const TENANT = process.env.TENANT_ID ?? "tenant-demo";

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

function headers() {
  return {
    "content-type": "application/json",
    "x-tenant-id": TENANT,
    ...(DEVICE_TOKEN ? { "x-device-token": DEVICE_TOKEN } : {}),
  };
}

async function postJson(url, body) {
  const response = await fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${url} -> ${response.status}: ${JSON.stringify(await response.json()).slice(0, 120)}`);
  return response.json();
}

// ---------- 农艺曲线 ----------
const HOUR = 3600_000;
function dayCurve(nowMs, phaseHours = 9) {
  const hour = nowMs / HOUR;
  return Math.sin(((hour - phaseHours) / 24) * Math.PI * 2);
}

/** 通用指标生成：基线 + 昼夜波 + 轻微噪声（确定性） */
function value(base, amplitude, nowMs, phase = 9, offset = 0) {
  return +(base + amplitude * dayCurve(nowMs, phase) + offset).toFixed(2);
}

function weatherReadings(nowMs) {
  return [
    { deviceId: "sim-weather-001", metric: "airTemperature", value: value(22, 6, nowMs), unit: "°C", plotCode: "511723-000001-04-00011-0000-Y", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-weather-001", metric: "airHumidity", value: Math.max(20, 68 - 14 * dayCurve(nowMs, 15, 0) * -1 || 68 + 14 * dayCurve(nowMs, 15)), unit: "%", plotCode: "511723-000001-04-00011-0000-Y", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-weather-001", metric: "windSpeed", value: Math.max(0, 2.4 + 1.6 * (dayCurve(nowMs, 13) + 1) / 2), unit: "m/s", plotCode: "511723-000001-04-00011-0000-Y", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-weather-001", metric: "rainfall", value: Math.max(0, 0.02 * (1 + dayCurve(nowMs, 4))), unit: "mm", plotCode: "511723-000001-04-00011-0000-Y", recordedAt: new Date(nowMs).toISOString() },
  ];
}

function insectReadings(nowMs) {
  // 虫情灯：夜间诱捕计数上升（20-28 时活跃）
  const hour = new Date(nowMs).getHours();
  const night = hour >= 19 || hour <= 5 ? 1 : 0.2;
  return [
    { deviceId: "sim-insect-001", metric: "pestCount", value: Math.round(20 + 30 * night * (0.5 + 0.5 * Math.abs(dayCurve(nowMs, 23)))), unit: "只", plotCode: "511723-000001-03-00008-0000-P", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-insect-001", metric: "insectLampStatus", value: 1, unit: "", plotCode: "511723-000001-03-00008-0000-P", recordedAt: new Date(nowMs).toISOString() },
  ];
}

function integratedReadings(nowMs) {
  return [
    { deviceId: "sim-integrated-001", metric: "soilMoisture", value: value(32, 3, nowMs, 12, 2), unit: "%", plotCode: "511723-000001-02-00005-0000-C", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-integrated-001", metric: "airTemperature", value: value(23, 6, nowMs, 9), unit: "°C", plotCode: "511723-000001-02-00005-0000-C", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-integrated-001", metric: "lightIntensity", value: Math.max(0, Math.round(40000 * Math.max(0, dayCurve(nowMs, 12))) + 500), unit: "lux", plotCode: "511723-000001-02-00005-0000-C", recordedAt: new Date(nowMs).toISOString() },
  ];
}

function remoteReadings(nowMs) {
  // 遥感节点：NDVI 类指标随生育期缓变 + 昼夜反射率
  return [
    { deviceId: "sim-remote-001", metric: "ndvi", value: value(0.72, 0.04, nowMs, 12, 0), unit: "", plotCode: "511723-000001-05-00015-0000-Q", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-remote-001", metric: "canopyCoverage", value: value(68, 6, nowMs, 13), unit: "%", plotCode: "511723-000001-05-00015-0000-Q", recordedAt: new Date(nowMs).toISOString() },
  ];
}

function droneReadings(nowMs) {
  return [
    { deviceId: "sim-drone-001", metric: "batteryPercent", value: Math.max(20, 92 - 2 * Math.abs(dayCurve(nowMs, 12))), unit: "%", recordedAt: new Date(nowMs).toISOString() },
    { deviceId: "sim-drone-001", metric: "flightStatus", value: 0, unit: "", recordedAt: new Date(nowMs).toISOString() },
  ];
}

// ---------- LoRa Cayenne LPP ----------
function crc16Modbus(buffer) {
  let crc = 0xffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc & 0xffff;
}

function cayenneFrame(temperatureC, moisturePercent) {
  const temp = Math.max(-400, Math.min(850, Math.round(temperatureC * 10)));
  const moistureRaw = Math.max(0, Math.min(1000, Math.round(moisturePercent * 10)));
  const pdu = Buffer.concat([
    Buffer.from([0x01, 0x67, temp >> 8, temp & 0xff]), // 信道1 温度
    Buffer.from([0x03, 0x01, moistureRaw >> 8, moistureRaw & 0xff]), // 信道3 墒情
  ]);
  const frame = Buffer.concat([Buffer.from([0x01]), pdu]);
  const crc = crc16Modbus(frame);
  return Buffer.concat([frame, Buffer.from([crc & 0xff, (crc >> 8) & 0xff])]).toString("hex");
}

// ---------- Modbus TCP 从站 ----------
function startModbusSlave(port, unitIds, profile) {
  const coils = new Map(); // address -> bool
  const registers = new Map(); // address -> number
  const server = createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 8) return;
        const length = buffer.readUInt16BE(4);
        const total = 6 + length;
        if (buffer.length < total) return;
        const frame = buffer.subarray(0, total);
        buffer = buffer.subarray(total);
        const pdu = frame.subarray(7);
        const functionCode = pdu[0];
        try {
          let response;
          if (functionCode === 0x01 || functionCode === 0x02) {
            const address = pdu.readUInt16BE(1);
            const quantity = pdu.readUInt16BE(3);
            const bits = [];
            for (let i = 0; i < quantity; i += 1) bits.push(coils.get(address + i) ?? false);
            const byteCount = Math.ceil(quantity / 8);
            const data = Buffer.alloc(byteCount);
            bits.forEach((bit, index) => { if (bit) data[index >> 3] |= 1 << (index % 8); });
            response = Buffer.concat([Buffer.from([functionCode, byteCount]), data]);
          } else if (functionCode === 0x03 || functionCode === 0x04) {
            const address = pdu.readUInt16BE(1);
            const quantity = pdu.readUInt16BE(3);
            const data = Buffer.alloc(quantity * 2);
            for (let i = 0; i < quantity; i += 1) data.writeUInt16BE(registers.get(address + i) ?? 0, i * 2);
            response = Buffer.concat([Buffer.from([functionCode, quantity * 2]), data]);
          } else if (functionCode === 0x05) {
            const address = pdu.readUInt16BE(1);
            const value = pdu.readUInt16BE(3) === 0xff00;
            coils.set(address, value);
            response = pdu.subarray(0, 5);
          } else if (functionCode === 0x06) {
            const address = pdu.readUInt16BE(1);
            const value = pdu.readUInt16BE(3);
            registers.set(address, value);
            response = pdu.subarray(0, 5);
          } else if (functionCode === 0x10) {
            const address = pdu.readUInt16BE(1);
            const quantity = pdu.readUInt16BE(3);
            const byteCount = pdu[5];
            for (let i = 0; i < quantity; i += 1) registers.set(address + i, pdu.readUInt16BE(6 + i * 2));
            response = Buffer.concat([Buffer.from([0x10]), pdu.subarray(1, 5)]);
          } else {
            response = Buffer.from([functionCode | 0x80, 0x01]);
          }
          const transactionId = frame.readUInt16BE(0);
          const header = Buffer.alloc(7);
          header.writeUInt16BE(transactionId, 0);
          header.writeUInt16BE(0, 2);
          header.writeUInt16BE(response.length + 1, 4);
          header.writeUInt8(frame[6], 6);
          socket.write(Buffer.concat([header, response]));
        } catch {
          socket.destroy();
        }
      }
    });
    socket.on("error", () => undefined);
  });
  return new Promise((resolve) => server.listen(port, "0.0.0.0", () => resolve(server)));
}

// ---------- 现场网关探活 ----------
const FIELD_DEVICES = ["sim-pump-001", "sim-valve-001", "sim-fert-001", "sim-plc-001"];
async function sweepFieldDevices() {
  for (const deviceId of FIELD_DEVICES) {
    await fetch(`${IOT_URL}/api/v1/internal/devices/activity`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-token": INTERNAL_TOKEN, "x-tenant-id": TENANT },
      body: JSON.stringify({ deviceId }),
    }).catch(() => undefined);
  }
}

// ---------- 拖拉机 MQTT 发布（真实农机链路：RTK 遥测 → 拖拉机服务采样 + 点亮在线） ----------
const TRACTOR_DEVICE_NO = "DZ-T-001";
const TRACTOR_DEVICE_ID = "device-tractor-001";
const TRACTOR_PLOT = "511723-000001-02-00005-0000-C";
const TRACTOR_LNG = 107.421325; // 演示坐标（智耘蜀芯农情中心一带的 RTK 位置）
const TRACTOR_LAT = 30.982425;

function tractorTelemetry(nowMs) {
  const jitter = Math.sin(nowMs / 600_000) * 0.00002;
  return [
    { deviceId: TRACTOR_DEVICE_ID, metric: "rtkLongitude", value: +(TRACTOR_LNG + jitter).toFixed(7), unit: "°", plotCode: TRACTOR_PLOT, recordedAt: new Date(nowMs).toISOString() },
    { deviceId: TRACTOR_DEVICE_ID, metric: "rtkLatitude", value: +(TRACTOR_LAT + Math.cos(nowMs / 600_000) * 0.00002).toFixed(7), unit: "°", plotCode: TRACTOR_PLOT, recordedAt: new Date(nowMs).toISOString() },
    { deviceId: TRACTOR_DEVICE_ID, metric: "rtkHdop", value: +(1.2 + Math.abs(Math.sin(nowMs / 900_000)) * 0.6).toFixed(2), unit: "", plotCode: TRACTOR_PLOT, recordedAt: new Date(nowMs).toISOString() },
    { deviceId: TRACTOR_DEVICE_ID, metric: "rtkFix", value: 1, unit: "", plotCode: TRACTOR_PLOT, recordedAt: new Date(nowMs).toISOString() },
  ];
}

async function startTractorMqtt() {
  const require = createRequire(new URL("../apps/iot-service/package.json", import.meta.url));
  const mqtt = require("mqtt");
  const username = process.env.TRACTOR_MQTT_USERNAME?.trim() || process.env.MQTT_DEVICE_USERNAME?.trim();
  const password = process.env.TRACTOR_MQTT_PASSWORD ?? process.env.MQTT_DEVICE_PASSWORD;
  if (!username || !password) {
    log("DZ-T-001 MQTT 凭据未配置（TRACTOR_MQTT_USERNAME/PASSWORD），跳过拖拉机发布");
    return null;
  }
  const prefix = process.env.MQTT_TOPIC_PREFIX?.trim() || "agri";
  const tenantId = process.env.TENANT_ID?.trim() || "tenant-demo";
  const telemetryTopic = `${prefix}/${tenantId}/${TRACTOR_DEVICE_NO}/telemetry`;
  const presenceTopic = `${prefix}/${tenantId}/${TRACTOR_DEVICE_NO}/presence`;
  const caPath = process.env.MQTT_CA_PATH?.trim();
  const client = mqtt.connect(process.env.MQTT_URL?.trim() || "mqtts://127.0.0.1:8883", {
    clientId: `agri-tractor-sim-${process.pid}`,
    clean: true,
    reconnectPeriod: 3000,
    connectTimeout: 5000,
    username,
    password,
    ...(caPath ? { ca: [await readFile(caPath)], rejectUnauthorized: true } : {}),
  });
  client.on("error", (error) => log(`DZ-T-001 MQTT 异常: ${error.message}`));
  client.on("connect", () => {
    client.publish(presenceTopic, JSON.stringify({ status: "ONLINE" }), { qos: 1 });
    log("DZ-T-001 MQTT 已连接，presence=ONLINE");
  });
  const timer = setInterval(() => {
    for (const reading of tractorTelemetry(Date.now())) {
      client.publish(telemetryTopic, JSON.stringify(reading), { qos: 1 });
    }
  }, Number(process.env.SIM_TRACTOR_INTERVAL_MS ?? 10_000));
  client.on("close", () => log("DZ-T-001 MQTT 连接断开，等待重连"));
  return async () => { clearInterval(timer); client.end(); };
}

// ---------- 主流程 ----------
const HTTP_REPORT_INTERVAL_MS = Number(process.env.SIM_HTTP_INTERVAL_MS ?? 30_000);
const LORA_INTERVAL_MS = Number(process.env.SIM_LORA_INTERVAL_MS ?? 30_000);

async function backfillHistory(reportFn, hours, intervalMinutes) {
  const nowMs = Date.now();
  const timestamps = [];
  for (let t = nowMs - hours * HOUR; t <= nowMs - HOUR; t += intervalMinutes * 60_000) timestamps.push(t);
  for (const at of timestamps) {
    for (const reading of reportFn(at)) {
      await postJson(`${TELEMETRY_URL}/api/v1/telemetry/report`, reading).catch((error) => log(`历史补发失败: ${error.message}`));
    }
  }
  return timestamps.length;
}

async function main() {
  log("农场全设备仿真器启动（HTTP 4G 直传 + LoRa 墒情 + Modbus TCP 从站）");

  // Modbus 从站：泵 15020 / 灌溉阀 15021 / 水肥阀 15022 / PLC 15023
  const slaves = [
    await startModbusSlave(15020, [1], "WATER_M3"),
    await startModbusSlave(15021, [2], "SWITCH_ONLY"),
    await startModbusSlave(15022, [3], "FERTILIZER_L"),
    await startModbusSlave(15023, [4], "WATER_M3"),
  ];
  log(`Modbus 从站就绪: 15020 泵 / 15021 灌溉阀 / 15022 水肥阀 / 15023 PLC`);

  // HTTP 传感器：启动补发 24 小时历史（10 分钟间隔）
  for (const [name, reportFn] of [
    ["气象站", weatherReadings],
    ["虫情灯", insectReadings],
    ["综合站", integratedReadings],
    ["遥感节点", remoteReadings],
    ["无人机", droneReadings],
  ]) {
    const count = await backfillHistory(reportFn, 24, 10);
    log(`${name} 历史补发完成：${count} 个采样点`);
  }

  // LoRa join 点亮
  await postJson(`${IOT_URL}/api/v1/telemetry/lora-uplink`, {
    devEui: "00112233",
    event: "join",
    rxTime: new Date().toISOString(),
  }).catch((error) => log(`LoRa join 失败: ${error.message}`));
  log("LoRa 墒情站 join 事件已发送");

  // 周期上报：HTTP 传感器
  const httpTimer = setInterval(() => {
    const nowMs = Date.now();
    for (const [name, reportFn] of [
      ["气象站", weatherReadings],
      ["虫情灯", insectReadings],
      ["综合站", integratedReadings],
      ["遥感节点", remoteReadings],
      ["无人机", droneReadings],
    ]) {
      Promise.all(reportFn(nowMs).map((reading) => postJson(`${TELEMETRY_URL}/api/v1/telemetry/report`, reading)))
        .then(() => log(`${name} 实时上报完成`))
        .catch((error) => log(`${name} 上报失败: ${error.message}`));
    }
  }, HTTP_REPORT_INTERVAL_MS);
  httpTimer.unref();

  // 周期上报：LoRa 墒情帧
  const loraTimer = setInterval(() => {
    const nowMs = Date.now();
    const moisture = Math.max(5, 32 + 3 * dayCurve(nowMs, 12) + 1.5);
    const temperature = value(20, 5, nowMs, 9);
    postJson(`${IOT_URL}/api/v1/telemetry/lora-uplink`, {
      devEui: "00112233",
      payloadHex: cayenneFrame(temperature, moisture),
      rxTime: new Date(nowMs).toISOString(),
    })
      .then(() => log(`LoRa 墒情帧上报: soilMoisture=${moisture.toFixed(1)}% temp=${temperature}°C`))
      .catch((error) => log(`LoRa 上报失败: ${error.message}`));
  }, LORA_INTERVAL_MS);
  loraTimer.unref();

  log(`HTTP 传感器间隔 ${HTTP_REPORT_INTERVAL_MS}ms，LoRa 间隔 ${LORA_INTERVAL_MS}ms`);

  // 拖拉机 MQTT 发布（真实农机链路）
  const stopTractor = await startTractorMqtt();

  // 现场网关探活：Modbus 被动设备靠网关周期性确认可达来维持在线（不靠执行指令才点亮）
  const sweepTimer = setInterval(() => void sweepFieldDevices(), Number(process.env.SIM_SWEEP_INTERVAL_MS ?? 15_000));
  sweepTimer.unref();
  await sweepFieldDevices();
  log("现场网关探活已启动（Modbus 设备 15s 一次）");

  process.once("SIGINT", () => { log("仿真器退出"); process.exit(0); });
  process.once("SIGTERM", () => { log("仿真器退出"); process.exit(0); });
}

main().catch((error) => {
  console.error(`[simulate-farm] 启动失败：${error.message}`);
  process.exit(1);
});