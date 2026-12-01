import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { PrismaClientLike, Tx } from "@agri/db";
import type { OutboxRecord, OutboxStore } from "@agri/mq";

import { createTelemetryHttpServer } from "../src/http.js";
import { InMemoryAlertRepository, InMemoryReadingRepository } from "../src/reading.repository.js";
import { InMemoryQualityLogRepository } from "../src/quality-log.repository.js";

function createHarness(failOutbox = false) {
  const writes: Array<{ kind: string; tx: unknown }> = [];
  const records: OutboxRecord[] = [];
  let transactionCalls = 0;
  let committed = false;
  let rolledBack = false;
  const tx: Tx = {
    async $queryRawUnsafe<T>() {
      return [{ area_mu: 12.5 }] as T;
    },
    async $executeRawUnsafe() {
      return 1;
    },
  };
  const db: PrismaClientLike = {
    async $connect() {},
    async $disconnect() {},
    async $transaction<R>(handler: (transaction: Tx) => Promise<R>): Promise<R> {
      transactionCalls += 1;
      try {
        const result = await handler(tx);
        committed = true;
        return result;
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    },
    async $queryRawUnsafe<T>() {
      return [] as T;
    },
    async $executeRawUnsafe() {
      return 1;
    },
  };
  const readings = new InMemoryReadingRepository();
  const createReading = readings.createIdempotent.bind(readings);
  readings.createIdempotent = async (transaction, input) => {
    writes.push({ kind: "reading", tx: transaction });
    return createReading(transaction, input);
  };
  const alerts = new InMemoryAlertRepository();
  const createAlert = alerts.create.bind(alerts);
  alerts.create = async (transaction, alert) => {
    writes.push({ kind: "alert", tx: transaction });
    return createAlert(transaction, alert);
  };
  const qualityLogs = new InMemoryQualityLogRepository();
  const appendQualityLog = qualityLogs.append.bind(qualityLogs);
  qualityLogs.append = async (transaction, log) => {
    writes.push({ kind: "qualityLog", tx: transaction });
    return appendQualityLog(transaction, log);
  };
  const outbox: OutboxStore = {
    async enqueue(transaction, record) {
      writes.push({ kind: "outbox", tx: transaction });
      records.push(record);
      if (failOutbox) throw new Error("outbox unavailable");
    },
    async listPending() {
      return [];
    },
    async markPublished() {},
    async markFailed() {},
  };
  const server = createTelemetryHttpServer({ readings, alerts, qualityLogs, outbox, db, publishEvents: true });
  return {
    server,
    tx,
    writes,
    records,
    state: () => ({ transactionCalls, committed, rolledBack }),
  };
}

async function withServer(run: (base: string, harness: ReturnType<typeof createHarness>) => Promise<void>, failOutbox = false): Promise<void> {
  const harness = createHarness(failOutbox);
  await new Promise<void>((resolve) => harness.server.listen(0, "127.0.0.1", resolve));
  const { port } = harness.server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`, harness);
  } finally {
    await new Promise<void>((resolve) => harness.server.close(() => resolve()));
  }
}

async function report(base: string, value: number): Promise<{ status: number; body: any }> {
  const response = await fetch(`${base}/api/v1/telemetry/report`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      deviceId: "device-transaction",
      plotCode: "P-TRANSACTION",
      metric: "soilMoisture",
      value,
      unit: "%",
      recordedAt: new Date().toISOString(),
    }),
  });
  return { status: response.status, body: await response.json() };
}

describe("遥测上报事务边界", () => {
  it("读数、告警和 outbox 使用同一事务，提交后返回成功", async () => {
    await withServer(async (base, harness) => {
      const result = await report(base, 18);
      expect(result.status).toBe(201);
      expect(result.body.data.alert).not.toBeNull();
      expect(harness.writes.map((write) => write.kind)).toEqual(["reading", "alert", "outbox"]);
      expect(harness.writes.every((write) => write.tx === harness.tx)).toBe(true);
      expect(harness.records[0]?.payload).toMatchObject({ parcelId: "P-TRANSACTION", areaMu: 12.5 });
      expect(harness.state()).toEqual({ transactionCalls: 1, committed: true, rolledBack: false });
    });
  });

  it("outbox 写入失败时整个事务回滚，不返回成功", async () => {
    await withServer(async (base, harness) => {
      const result = await report(base, 18);
      // outbox 写入失败属内部故障，收敛后回 500；回滚与「不返回成功」的断言不变
      expect(result.status).toBe(500);
      expect(result.body.message).toBe("outbox unavailable");
      expect(harness.writes.map((write) => write.kind)).toEqual(["reading", "alert", "outbox"]);
      expect(harness.writes.every((write) => write.tx === harness.tx)).toBe(true);
      expect(harness.state()).toEqual({ transactionCalls: 1, committed: false, rolledBack: true });
    }, true);
  });

  it("可疑读数的质量日志与读数使用同一事务", async () => {
    await withServer(async (base, harness) => {
      const result = await report(base, 101);
      expect(result.status).toBe(201);
      expect(result.body.data.reading.qualityFlags).toContain("OUT_OF_RANGE");
      expect(harness.writes.map((write) => write.kind)).toEqual(["reading", "qualityLog"]);
      expect(harness.writes.every((write) => write.tx === harness.tx)).toBe(true);
      expect(harness.state()).toEqual({ transactionCalls: 1, committed: true, rolledBack: false });
    });
  });
});
