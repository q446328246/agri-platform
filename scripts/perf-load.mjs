/**
 * 性能压测（需求 2.4：500 用户 / 5000 设备基线）。
 *
 * 自拉起型脚本：自己 spawn auth/telemetry/iot/gateway 的 dist 产物，
 * 在隔离端口跑出本机基线，不依赖在线部署。改源码后须先 `pnpm run build`。
 *
 * 两个场景：
 * - devices：5000 台虚拟设备经 HTTP 回调通道 `POST /api/v1/telemetry/report`
 *   持续上报（plot_code 统一 P-PERF-% 前缀，结束按前缀清理，不污染演示数据）；
 * - users：500 个压测账号并发登录，再带 token 打网关只读接口，
 *   分别统计登录吞吐与鉴权读吞吐。
 *
 * 收敛一律 deadline + 轮询（waitHealth）；断言失败写 PERF FAIL 并 exitCode=1；
 * 子进程统一 children 追踪、finally 清理；报告可 --out 落盘。
 */

import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { scryptSync, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DB = process.env.DB_URL ?? "postgresql://agri:agri@127.0.0.1:5432/agri";
const PORTS = { telemetry: 3410, auth: 3411, gateway: 3412, iot: 3413, platform: 3414 };

function say(message) { process.stdout.write(`[perf] ${message}\n`); }
function fail(message) { process.stderr.write(`[perf] PERF FAIL: ${message}\n`); process.exitCode = 1; }

function assert(cond, msg) { if (!cond) { fail(msg); throw new Error(msg); } }

const args = {};
for (const raw of process.argv.slice(2)) {
  const [k, v] = raw.replace(/^--/, "").split("=", 2);
  if (k) args[k] = v ?? "true";
}
const scenario = args.scenario ?? "devices";
const concurrency = Number(args.concurrency ?? 100);
const durationSec = Number(args.duration ?? 20);
const deviceCount = Number(args.devices ?? 5000);
const userCount = Number(args.users ?? 500);
const OUT = args.out;

// 与 auth-service password.ts 同参数：格式 scrypt$N$r$p$salt$hash
function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString("hex");
  return `scrypt$16384$8$1$${salt.toString("hex")}$${hash}`;
}

/** 最小 ULID 实现（timestamp ms + 随机），格式与 @agri/shared 的 ulid 一致，用于主键 */
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function ulid() {
  const time = Date.now();
  let value = "";
  for (let shift = 4; shift >= 0; shift -= 1) value += CROCKFORD[(time / 2 ** (shift * 5)) % 32 | 0];
  const entropy = randomBytes(16);
  for (let i = 0; i < 16; i += 1) value += CROCKFORD[(entropy[i] % 32) | 0];
  return value;
}

const children = [];
function start(name, port, entry, extraEnv = {}) {
  const child = spawn(process.execPath, [path.join(root, entry)], {
    cwd: root,
    env: { ...process.env, DB_URL: DB, SERVICE_MODE: "http", PORT: String(port), DB_POOL_SIZE: "20", ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.on("data", () => {});
  child.stderr.on("data", () => {});
  children.push(child);
  return child;
}

async function waitHealth(port, name) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health`);
      if (response.ok) return;
    } catch {}
    await delay(200);
  }
  throw new Error(`${name} 健康检查超时（端口 ${port}）`);
}

async function cleanupDb() {
  const client = new Client({ connectionString: DB });
  await client.connect();
  try {
    await client.query("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM auth_users WHERE username LIKE 'perf-user-%')");
    await client.query("DELETE FROM auth_users WHERE username LIKE 'perf-user-%'");
    await client.query("DELETE FROM telemetry_readings WHERE plot_code LIKE 'P-PERF-%'");
  } finally {
    await client.end();
  }
}

/** 汇总延迟分位与吞吐 */
function summarize(label, samples, elapsedMs) {
  const latencies = samples.map((s) => s.ms).sort((a, b) => a - b);
  const total = latencies.length;
  const pct = (p) => (total === 0 ? 0 : latencies[Math.min(total - 1, Math.floor((total - 1) * p))]);
  const ok = samples.filter((s) => s.ok).length;
  const summary = {
    label,
    requests: total,
    ok,
    errors: total - ok,
    rps: (total / (elapsedMs / 1000)).toFixed(1),
    latencyMs: { p50: pct(0.5).toFixed(1), p95: pct(0.95).toFixed(1), p99: pct(0.99).toFixed(1), max: total === 0 ? 0 : latencies[total - 1].toFixed(1) },
  };
  if (summary.errors > 0) {
    const statusHistogram = {};
    for (const s of samples.filter((sample) => !sample.ok)) {
      const key = s.status === 0 ? "throw" : String(s.status);
      statusHistogram[key] = (statusHistogram[key] ?? 0) + 1;
    }
    summary.errorStatus = statusHistogram;
  }
  say(`${label}: 吞吐 ${summary.rps} rps，ok ${ok}/${total}，p50 ${summary.latencyMs.p50}ms / p95 ${summary.latencyMs.p95}ms / p99 ${summary.latencyMs.p99}ms / max ${summary.latencyMs.max}ms`);
  if (summary.errorStatus) say(`错误状态分布: ${JSON.stringify(summary.errorStatus)}`);
  return summary;
}

async function runWorkers(run, concurrency, durationSec) {
  const samples = [];
  const deadline = Date.now() + durationSec * 1000;
  let next = 0;
  const worker = async () => {
    while (Date.now() < deadline) {
      const index = next++;
      const started = performance.now();
      try {
        const result = await run(index);
        samples.push({ ms: performance.now() - started, ok: result.ok, status: result.status });
      } catch (error) {
        samples.push({ ms: performance.now() - started, ok: false, status: 0, error: String(error) });
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return samples;
}

function telemetryReportBody(index, deviceId, recordedAt) {
  return JSON.stringify({
    deviceId,
    plotCode: `P-PERF-${String(((index % deviceCount) + 1)).padStart(5, "0")}`,
    metric: "soilMoisture",
    value: Number((20 + ((index * 7) % 25)).toFixed(1)),
    unit: "%",
    recordedAt,
  });
}

async function scenarioDevices() {
  const base = `http://127.0.0.1:${PORTS.telemetry}`;
  await waitHealth(PORTS.telemetry, "telemetry-service");
  say(`场景 devices：${deviceCount} 台虚拟设备，${concurrency} 并发，${durationSec}s 经回调通道上报遥测`);
  const samples = await runWorkers(async (index) => {
    const response = await fetch(`${base}/api/v1/telemetry/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: telemetryReportBody(index, `perf-device-${String(((index % deviceCount) + 1)).padStart(5, "0")}`, new Date().toISOString()),
    });
    return { ok: response.ok, status: response.status };
  }, concurrency, durationSec);
  return summarize("devices 上报", samples, durationSec * 1000);
}

async function seedUsers(count) {
  const client = new Client({ connectionString: DB });
  await client.connect();
  try {
    const password = "Performance@123";
    const hash = hashPassword(password);
    const rows = [];
    for (let i = 1; i <= count; i += 1) {
      const username = `perf-user-${String(i).padStart(6, "0")}`;
      rows.push(`('${ulid()}', 'tenant-demo', '${username}', '${hash}', '压测账号', '', '["device:read"]'::jsonb, 'ACTIVE', now(), now())`);
    }
    await client.query(
      `INSERT INTO auth_users (id, tenant_id, username, password_hash, name, phone, direct_permissions, status, created_at, updated_at)
       SELECT id, tenant_id, username, password_hash, name, phone, direct_permissions, status, created_at, updated_at
       FROM (VALUES ${rows.join(",")}) AS t(id, tenant_id, username, password_hash, name, phone, direct_permissions, status, created_at, updated_at)
       ON CONFLICT (tenant_id, username) DO NOTHING`,
    );
  } finally {
    await client.end();
  }
}

async function scenarioUsers() {
  const authBase = `http://127.0.0.1:${PORTS.auth}`;
  const gatewayBase = `http://127.0.0.1:${PORTS.gateway}`;
  await waitHealth(PORTS.auth, "auth-service");
  await waitHealth(PORTS.platform, "platform-service");
  await waitHealth(PORTS.gateway, "gateway");
  await seedUsers(userCount);
  say(`场景 users：${userCount} 个压测账号，并发登录 + 带 token 打网关只读接口，${durationSec}s`);

  // 阶段一：登录吞吐量（并发打满），登录成功的 token 直接收集后用于鉴权读
  const tokens = [];
  const loginSamples = await runWorkers(async (index) => {
    const username = `perf-user-${String(((index % userCount) + 1)).padStart(6, "0")}`;
    const response = await fetch(`${authBase}/api/v1/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "Performance@123", tenantId: "tenant-demo" }),
    });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.data?.token) tokens.push(body.data.token);
    return { ok: response.ok && Boolean(body?.data?.token), status: response.status };
  }, concurrency, Math.min(10, durationSec));
  const loginSummary = summarize("users 登录", loginSamples, Math.min(10, durationSec) * 1000);
  assert(tokens.length > 0, "登录后未取到会话 token，压测账号登录失败");

  // 阶段二：鉴权读吞吐（token 并发内轮换共享，测网关+下游链路）
  const samples = await runWorkers(async (index) => {
    const response = await fetch(`${gatewayBase}/api/v1/devices`, {
      headers: { authorization: `Bearer ${tokens[index % tokens.length]}` },
    });
    return { ok: response.ok, status: response.status };
  }, concurrency, durationSec);
  return { login: loginSummary, authenticatedRead: summarize("users 鉴权读", samples, durationSec * 1000) };
}

try {
  await cleanupDb();
  if (scenario === "users") {
    start("auth", PORTS.auth, "apps/auth-service/dist/main.js");
    start("platform", PORTS.platform, "apps/platform-service/dist/main.js");
    start("gateway", PORTS.gateway, "apps/gateway-service/dist/main.js", {
      AUTH_GUARD_MODE: "enforce",
      AUTH_SERVICE_URL: `http://127.0.0.1:${PORTS.auth}`,
      PLATFORM_SERVICE_URL: `http://127.0.0.1:${PORTS.platform}`,
      IOT_SERVICE_URL: `http://127.0.0.1:${PORTS.iot}`,
    });
    start("iot", PORTS.iot, "apps/iot-service/dist/main.js");
  } else if (scenario === "devices") {
    start("telemetry", PORTS.telemetry, "apps/telemetry-service/dist/main.js");
  } else {
    throw new Error(`未知场景 ${scenario}（支持 devices / users）`);
  }

  const startedAt = Date.now();
  const report = scenario === "users"
    ? await scenarioUsers()
    : { devices: await scenarioDevices() };
  const elapsedSec = (Date.now() - startedAt) / 1000;
  say(`压测结束，总耗时 ${elapsedSec.toFixed(1)}s`);

  const out = { scenario, concurrency, durationSec, deviceCount, userCount, elapsedSec, ...report };
  if (OUT) { writeFileSync(OUT, JSON.stringify(out, null, 2)); say(`报告已写入 ${OUT}`); }
  say("PERF PASS");
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  for (const child of children.reverse()) { if (child.exitCode === null) child.kill("SIGTERM"); }
  await delay(300);
  for (const child of children) { if (child.exitCode === null) child.kill("SIGKILL"); }
  try { await cleanupDb(); say("压测数据已清理"); } catch (error) { fail(`清理压测数据失败：${String(error)}`); }
}