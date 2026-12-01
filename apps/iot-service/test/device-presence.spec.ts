import { describe, expect, it } from "vitest";

import { InMemoryDeviceRepository, DEFAULT_OFFLINE_THRESHOLDS_MS, BATTERY_POWERED_TYPES } from "../src/device.repository.js";
import type { DeviceType } from "../src/device.repository.js";

const TENANT = "tenant-demo";

/** 构造一台最小设备入台账；status/lastSeenAt 由用例控制。 */
async function seed(
  repo: InMemoryDeviceRepository,
  deviceNo: string,
  type: DeviceType,
  status: "ONLINE" | "OFFLINE",
  lastSeenAt?: string,
) {
  const created = await repo.create(TENANT, { deviceNo, name: deviceNo, type, status, protocol: "HTTP" });
  // create 不直接暴露 lastSeenAt 的写入，用 recordHeartbeat 点亮成目标时刻
  if (lastSeenAt && status === "ONLINE") await repo.recordHeartbeat(TENANT, created.id, "ONLINE", lastSeenAt);
  return created;
}

describe("设备在线状态：上报驱动 + 离线扫描", () => {
  it("markActive 点亮 ONLINE 并刷新 lastSeenAt", async () => {
    const repo = new InMemoryDeviceRepository([]);
    const device = await seed(repo, "DZ-OFF-001", "IRRIGATION_PUMP", "OFFLINE");
    const at = "2026-12-01T10:00:00.000Z";
    expect(await repo.markActive(TENANT, device.id, at)).toBe(true);
    const found = await repo.find(TENANT, device.id);
    expect(found).toMatchObject({ status: "ONLINE", lastSeenAt: at });
  });

  it("markActive 对不存在/跨租户设备返回 false 且不改任何行", async () => {
    const repo = new InMemoryDeviceRepository([]);
    const device = await seed(repo, "DZ-OFF-002", "IRRIGATION_VALVE", "ONLINE");
    expect(await repo.markActive("tenant-other", device.id, "2026-12-01T10:00:00.000Z")).toBe(false);
    expect(await repo.markActive(TENANT, "no-such", "2026-12-01T10:00:00.000Z")).toBe(false);
  });

  it("离线扫描把超过阈值的 ONLINE 设备置 OFFLINE，未超时不误伤", async () => {
    const repo = new InMemoryDeviceRepository([]);
    const now = Date.parse("2026-12-01T12:00:00.000Z");
    const fresh = await seed(repo, "DZ-P-FRESH", "IRRIGATION_PUMP", "ONLINE", "2026-12-01T11:59:30.000Z");
    const stale = await seed(repo, "DZ-P-STALE", "IRRIGATION_PUMP", "ONLINE", "2026-12-01T11:55:00.000Z");

    const changed = await repo.markOfflineStale(TENANT, (type) => DEFAULT_OFFLINE_THRESHOLDS_MS[type], now);
    expect(changed).toBe(1);
    expect((await repo.find(TENANT, fresh.id))?.status).toBe("ONLINE");
    expect((await repo.find(TENANT, stale.id))?.status).toBe("OFFLINE");
  });

  it("电池类设备阈值放宽：同样 30 分钟未上报不判离线，控制类则判离线", async () => {
    const repo = new InMemoryDeviceRepository([]);
    const now = Date.parse("2026-12-01T12:00:00.000Z");
    const lastSeen = "2026-12-01T11:30:00.000Z"; // 30 分钟前
    const lamp = await seed(repo, "DZ-L-001", "INSECT_LAMP", "ONLINE", lastSeen);
    const pump = await seed(repo, "DZ-P-001", "IRRIGATION_PUMP", "ONLINE", lastSeen);
    expect(BATTERY_POWERED_TYPES).toContain("INSECT_LAMP");

    const changed = await repo.markOfflineStale(TENANT, (type) => DEFAULT_OFFLINE_THRESHOLDS_MS[type], now);
    expect(changed).toBe(1);
    expect((await repo.find(TENANT, lamp.id))?.status).toBe("ONLINE");
    expect((await repo.find(TENANT, pump.id))?.status).toBe("OFFLINE");
  });

  it("只扫描本租户且已离线的设备不重复计数", async () => {
    const repo = new InMemoryDeviceRepository([]);
    const now = Date.parse("2026-12-01T12:00:00.000Z");
    const online = await seed(repo, "DZ-P-A", "IRRIGATION_PUMP", "ONLINE", "2026-12-01T11:00:00.000Z");
    await seed(repo, "DZ-P-B", "IRRIGATION_PUMP", "OFFLINE", "2026-12-01T10:00:00.000Z");
    const first = await repo.markOfflineStale(TENANT, (type) => DEFAULT_OFFLINE_THRESHOLDS_MS[type], now);
    expect(first).toBe(1);
    expect((await repo.find(TENANT, online.id))?.status).toBe("OFFLINE");
    const second = await repo.markOfflineStale(TENANT, (type) => DEFAULT_OFFLINE_THRESHOLDS_MS[type], now);
    expect(second).toBe(0);
    expect(await repo.markOfflineStale("tenant-other", () => 0, now)).toBe(0);
  });
});
