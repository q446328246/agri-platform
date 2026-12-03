#!/usr/bin/env node

/**
 * LoRa 墒情传感器仿真器（模拟 ThingSend XZ-DSF3 等 LoRa+HTTP 上行传感器）。
 *
 * 向平台 LoRa NS 集成端点 POST Cayenne LPP 上行帧：
 *   信道 1 功能码 0x67（温度，0.1℃ 定点）      → 映射 soilTemperature
 *   信道 3 功能码 0x01（模拟输入，0.1% 粒度）   → 映射 soilMoisture
 * （信道→指标映射由设备绑定的 channelMap 决定，脚本自建台账时写入绑定。）
 *
 * 数据按真实农艺曲线模拟：白天蒸腾使墒情缓慢下降、夜间回稳；
 * 墒情低于阈值时可 --drought 注入干旱场景，触发越限→自动补灌链路。
 * 设备台账由脚本按 devEui 自动建档（协议 LORAWAN），无台账时给出指引。
 *
 * 用法: node scripts/simulate-lora-device.mjs [选项]
 *   --device-eui=<eui>     设备 EUI（8/16 位十六进制），缺省随机生成
 *   --interval=<毫秒>      上报间隔，默认 30000（对齐厂商 30 分钟档可放大 60 倍演示）
 *   --drought              墒情主动压到阈值以下，触发越限自动补灌
 *   --history-hours=<小时> 启动补发最近小时数历史（默认 24，0 不补发）
 *   --history-interval=<分钟> 历史采样间隔，默认 15
 *   --tenant=<租户>        租户，缺省 TENANT_ID 或 tenant-demo
 *   --help                 显示帮助
 *
 * 服务地址与凭据只从环境变量读取:
 *   IOT_SERVICE_URL（缺省 http://127.0.0.1:3003）
 *   DEVICE_CALLBACK_TOKEN（设备回调凭证；未配则按本地直连兼容模式上报）
 */

const usage = `LoRa 墒情传感器仿真器\n\n用法: node scripts/simulate-lora-device.mjs [选项]\n\n选项:\n  --device-eui=<eui>     设备 EUI（8/16 位十六进制），缺省随机生成\n  --interval=<毫秒>      上报间隔，默认 30000\n  --drought              墒情压到阈值以下，触发越限自动补灌\n  --history-hours=<小时> 启动补发历史，默认 24；0 表示不补发\n  --history-interval=<分钟> 历史采样间隔，默认 15\n  --tenant=<租户>        缺省 TENANT_ID 或 tenant-demo\n  --help                 显示帮助\n\n环境变量: IOT_SERVICE_URL、DEVICE_CALLBACK_TOKEN`;

function parseArgs(argv) {
  const options = {
    deviceEui: randomEui(),
    intervalMs: 30_000,
    drought: false,
    historyHours: 24,
    historyIntervalMinutes: 15,
    tenant: process.env.TENANT_ID?.trim() || "tenant-demo",
  };
  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") return { help: true };
    if (!arg.startsWith("--")) throw new Error(`无法识别参数 ${arg}`);
    const separator = arg.indexOf("=");
    const key = separator < 0 ? arg.slice(2) : arg.slice(2, separator);
    const value = separator < 0 ? "" : arg.slice(separator + 1);
    if (key === "device-eui") options.deviceEui = value.trim().toLowerCase();
    else if (key === "interval") options.intervalMs = positiveNumber(key, value);
    else if (key === "drought") options.drought = true;
    else if (key === "history-hours") options.historyHours = nonNegativeNumber(key, value);
    else if (key === "history-interval") options.historyIntervalMinutes = positiveNumber(key, value);
    else if (key === "tenant") options.tenant = value.trim();
    else throw new Error(`未知参数 --${key}`);
  }
  if (!/^[0-9a-f]{8}$|^[0-9a-f]{16}$/.test(options.deviceEui)) throw new Error("--device-eui 需为 8 或 16 位十六进制");
  return options;
}

function positiveNumber(key, value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`--${key} 必须为正数`);
  return number;
}

function nonNegativeNumber(key, value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`--${key} 必须为非负数`);
  return number;
}

function randomEui() {
  return Array.from({ length: 8 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0")).join("");
}

const BASE_URL = (process.env.IOT_SERVICE_URL ?? "http://127.0.0.1:3003").replace(/\/+$/, "");
const DEVICE_TOKEN = process.env.DEVICE_CALLBACK_TOKEN ?? "";

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

function headers() {
  return {
    "content-type": "application/json",
    "x-tenant-id": process.env.TENANT_ID?.trim() || "tenant-demo",
    ...(DEVICE_TOKEN ? { "x-device-token": DEVICE_TOKEN } : {}),
    // 台账建档/查询需用户身份；未配 IOT_ADMIN_TOKEN 时跳过自动建档
    ...(process.env.IOT_ADMIN_TOKEN ? { authorization: `Bearer ${process.env.IOT_ADMIN_TOKEN}` } : {}),
  };
}

/** 组 Cayenne LPP 帧：信道1 温度（0x67，0.1℃ 定点有符号）+ 信道3 模拟（0x01，0.1% 粒度） */
function cayenneLppFrame(temperatureC, moisturePercent) {
  const temp = Math.max(-400, Math.min(850, Math.round(temperatureC * 10)));
  const moister = Math.max(0, Math.min(1000, Math.round(moisePercent * 10)));
  const temperaturePdu = Buffer.from([0x01, 0x67, temp >> 8, temp & 0xff]);
  const moisturePdu = Buffer.from([0x03, 0x01, moister >> 8, moister & 0xff]);
  return Buffer.concat([temperaturePdu, moisturePdu]).toString("hex");
}

/** 农艺曲线：白天（6-18 时）蒸腾下降，夜间回稳；基线随干旱注入下移 */
function moistureAt(nowMs, base, drought) {
  const hour = new Date(nowMs).getUTCHours() + new Date(nowMs).getTimezoneOffset() / -60;
  const dayFactor = hour >= 6 && hour < 18 ? (hour - 6) / 12 : 0;
  const droughtOffset = drought ? -18 : 0;
  const diurnal = -6 * dayFactor + 2 * (1 - dayFactor);
  return Math.max(2, Math.min(60, +(base + droughtOffset + diurnal + Math.sin(nowMs / 3_600_000) * 1.5).toFixed(1)));
}

function temperatureAt(nowMs, base) {
  const hour = new Date(nowMs).getUTCHours();
  const diurnal = Math.sin(((hour - 9) / 24) * Math.PI * 2) * 6;
  return +(base + diurnal).toFixed(1);
}

async function ensureDevice(tenant, devEui) {
  const list = await fetch(`${BASE_URL}/api/v1/devices?size=200`, { headers: headers() });
  if (!list.ok) {
    // 鉴权开启且未配 IOT_ADMIN_TOKEN：台账不可查，跳过自动建档直接探测上行
    if ((list.status === 401 || list.status === 403) && !process.env.IOT_ADMIN_TOKEN) {
      log(`设备台账查询被拒（${list.status}）：未配置 IOT_ADMIN_TOKEN，跳过自动建档，直接探测上行通道`);
      return { id: undefined, created: false, plotCode: "" };
    }
    throw new Error(`设备台账查询失败 ${list.status}`);
  }
  const body = await list.json();
  const devices = body.data?.items ?? [];
  const existing = devices.find((item) => textOf(item.binding?.devEui) === devEui);
  if (existing) return { id: existing.id, created: false, plotCode: existing.plotCode };

  // 无台账设备：先取第一个在册地块作演示挂点
  const plotsUrl = (process.env.PLOT_SERVICE_URL ?? `${BASE_URL.replace(":3003", ":3002")}`).replace(/\/+$/, "");
  let plotCode = "";
  try {
    const plots = await fetch(`${plotsUrl}/api/v1/plots?page=1&size=5`, { headers: headers() });
    if (plots.ok) plotCode = (await plots.json()).data?.items?.[0]?.parcelCode ?? "";
  } catch { /* 无 plot 服务时留空，不阻断上报 */ }

  const created = await fetch(`${BASE_URL}/api/v1/devices`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      deviceNo: `SIM-LORA-${devEui.slice(0, 8).toUpperCase()}`,
      name: `LoRa 墒情仿真器（${devEui.slice(0, 8).toUpperCase()}）`,
      type: "SOIL_SENSOR",
      status: "OFFLINE",
      ...(plotCode ? { plotCode } : {}),
      protocol: "LORAWAN",
      binding: {
        devEui,
        profile: "CAYENNE_LPP",
        channelMap: {
          "1": { metric: "soilTemperature", scale: 0.1, unit: "°C" },
          "3": { metric: "soilMoisture", scale: 0.1, unit: "%" },
        },
      },
    }),
  });
  if (!created.ok) throw new Error(`设备建档失败 ${created.status}: ${JSON.stringify(await created.json())}`);
  const createdDevice = await created.json();
  return { id: createdDevice.data.id, created: true, plotCode };
}

function textOf(value) {
  return typeof value === "string" ? value.trim() : "";
}

async function sendUplink(devEui, frame, recordedAt) {
  const response = await fetch(`${BASE_URL}/api/v1/telemetry/lora-uplink`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ devEui, payloadHex: frame, rxTime: recordedAt }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(`上行推送失败 ${response.status}: ${JSON.stringify(body)}`);
  }
  return response.json();
}

function historyTimestamps(nowMs, hours, intervalMinutes) {
  const timestamps = [];
  const stop = nowMs - 60 * 60_000;
  for (let t = nowMs - hours * 60 * 60_000; t <= nowMs; t += intervalMinutes * 60_000) {
    if (t < stop) continue;
    timestamps.push(t);
  }
  return timestamps;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage);
    process.exit(0);
  }
  const { deviceEui } = options;
  log(`LoRa 墒情仿真器启动：devEui=${deviceEui} 间隔=${options.intervalMs}ms${options.drought ? " 干旱注入=开" : ""}`);

  const device = await ensureDevice(options.tenant, deviceEui);
  log(device.created ? `设备已建档：${device.id}${device.plotCode ? ` 挂地块 ${device.plotCode}` : ""}` : `设备已在册：${device.id}`);

  // 启动补发历史（对齐七协议模拟器的历史补发口径）
  if (options.historyHours > 0) {
    let backfilled = 0;
    for (const t of historyTimestamps(Date.now(), options.historyHours, options.historyIntervalMinutes)) {
      const moisture = moistureAt(t, 32, options.drought);
      const temperature = temperatureAt(t, 22);
      await sendUplink(deviceEui, cayenneLppFrame(temperature, moisture), new Date(t).toISOString());
      backfilled += 1;
    }
    log(`历史补发完成：${backfilled} 条`);
  }

  // join 事件点亮在线
  const joined = await fetch(`${BASE_URL}/api/v1/telemetry/lora-uplink`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ devEui: deviceEui, event: "join", rxTime: new Date().toISOString() }),
  });
  if (joined.ok) log("join 事件已发送，设备点亮 ONLINE");

  const timer = setInterval(async () => {
    const now = Date.now();
    const moisture = moistureAt(now, 32, options.drought);
    const temperature = temperatureAt(now, 22);
    try {
      const result = await sendUplink(deviceEui, cayenneLppFrame(temperature, moisture), new Date(now).toISOString());
      log(`soilMoisture=${result.forwarded ?? 0} 转发`);
    } catch (error) {
      log(`上报失败：${error.message}`);
    }
  }, options.intervalMs);
  timer.unref();

  process.once("SIGINT", () => { log("仿真器退出"); process.exit(0); });
  process.once("SIGTERM", () => { log("仿真器退出"); process.exit(0); });
}

main().catch((error) => {
  console.error(`[simulate-lora] 启动失败：${error.message}`);
  process.exit(1);
});