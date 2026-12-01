import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { EventTopic } from "@agri/contracts";
import type { DomainEvent } from "@agri/contracts";
import { InMemoryDeadLetterStore } from "@agri/mq";

import { createPlatformHttpServer } from "../src/http.js";
import { InMemoryAuditRepository } from "../src/role.repository.js";

const servers: Server[] = [];

async function start(server: Server): Promise<string> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未分配端口");
  return `http://127.0.0.1:${address.port}`;
}

function makeEvent(eventId: string, tenantId = "tenant-demo"): DomainEvent {
  return {
    eventId,
    topic: EventTopic.PlotCreated,
    version: 1,
    occurredAt: "2026-11-30T00:00:00.000Z",
    producer: "plot",
    tenantId,
    traceId: "trace-dead-letter",
    payload: { parcelCode: "P-1" },
  };
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))));
});

describe("事件死信管理 API", () => {
  it("按租户、状态与主题筛选并分页", async () => {
    const deadLetters = new InMemoryDeadLetterStore();
    await deadLetters.save({ consumerGroup: "control-service", event: makeEvent("event-a"), errorMessage: "失败 A", attempts: 3 });
    await deadLetters.save({ consumerGroup: "decision-service", event: makeEvent("event-b"), errorMessage: "失败 B", attempts: 2 });
    await deadLetters.save({ consumerGroup: "control-service", event: makeEvent("event-other", "tenant-other"), errorMessage: "其他租户", attempts: 1 });
    const base = await start(createPlatformHttpServer({ deadLetters }));

    const response = await fetch(`${base}/api/v1/platform/event-dead-letters?status=PENDING&topic=${EventTopic.PlotCreated}&page=1&size=1`, {
      headers: { "x-tenant-id": "tenant-demo" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { total: 2, page: 1, size: 1, items: [expect.objectContaining({ consumerGroup: expect.any(String), status: "PENDING" })] },
    });
  });

  it("校验筛选参数并拒绝非法状态与主题", async () => {
    const base = await start(createPlatformHttpServer({ deadLetters: new InMemoryDeadLetterStore() }));
    for (const query of ["status=UNKNOWN", "topic=unknown", "page=0", "size=201", "page=abc"]) {
      const response = await fetch(`${base}/api/v1/platform/event-dead-letters?${query}`);
      expect(response.status).toBe(400);
    }
  });

  it("申请重放记录操作者与审计，重复申请返回冲突", async () => {
    const deadLetters = new InMemoryDeadLetterStore();
    const audits = new InMemoryAuditRepository();
    const saved = await deadLetters.save({ consumerGroup: "message-service", event: makeEvent("event-replay"), errorMessage: "失败", attempts: 3 });
    const base = await start(createPlatformHttpServer({ deadLetters, audits }));
    const headers = { "x-user-id": "user-admin", "x-tenant-id": "tenant-demo" };

    const requested = await fetch(`${base}/api/v1/platform/event-dead-letters/${saved.id}/replay`, { method: "POST", headers });
    expect(requested.status).toBe(200);
    expect(await requested.json()).toMatchObject({ data: { status: "REPLAY_REQUESTED", replayRequestedBy: "user-admin", replayCount: 1 } });
    expect(audits.all()).toEqual([expect.objectContaining({ action: "eventDeadLetter.replay", operator: "user-admin", tenantId: "tenant-demo" })]);

    const repeated = await fetch(`${base}/api/v1/platform/event-dead-letters/${saved.id}/replay`, { method: "POST", headers });
    expect(repeated.status).toBe(409);
  });

  it("跨租户重放返回 404 且不改变死信状态", async () => {
    const deadLetters = new InMemoryDeadLetterStore();
    const saved = await deadLetters.save({ consumerGroup: "control-service", event: makeEvent("event-private", "tenant-other"), errorMessage: "失败", attempts: 3 });
    const base = await start(createPlatformHttpServer({ deadLetters }));

    const response = await fetch(`${base}/api/v1/platform/event-dead-letters/${saved.id}/replay`, {
      method: "POST",
      headers: { "x-tenant-id": "tenant-demo", "x-user-id": "user-admin" },
    });
    expect(response.status).toBe(404);
    expect(await deadLetters.find(saved.id)).toMatchObject({ status: "PENDING", replayCount: 0 });
  });

  it("服务侧强制鉴权时查询与重放均要求 system:monitor", async () => {
    vi.stubEnv("AUTH_GUARD_MODE", "enforce");
    const deadLetters = new InMemoryDeadLetterStore();
    const saved = await deadLetters.save({ consumerGroup: "control-service", event: makeEvent("event-authz"), errorMessage: "失败", attempts: 3 });
    const base = await start(createPlatformHttpServer({ deadLetters }));

    expect((await fetch(`${base}/api/v1/platform/event-dead-letters`, { headers: { "x-user-id": "user-reader", "x-permissions": "plot:read" } })).status).toBe(403);
    expect((await fetch(`${base}/api/v1/platform/event-dead-letters/${saved.id}/replay`, {
      method: "POST", headers: { "x-user-id": "user-reader", "x-permissions": "plot:read" },
    })).status).toBe(403);
    expect((await fetch(`${base}/api/v1/platform/event-dead-letters`, {
      headers: { "x-user-id": "user-admin", "x-permissions": "system:monitor" },
    })).status).toBe(200);
  });
});
