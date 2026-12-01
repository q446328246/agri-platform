import { EventTopic } from "@agri/contracts";
import type { DomainEvent } from "@agri/contracts";
import { describe, expect, it, vi } from "vitest";

import {
  createDeadLetterHandler,
  EventDispatcher,
  EventLogConsumer,
  EventLogPublisher,
  IdempotencyGuard,
  InMemoryDeadLetterStore,
  InMemoryEventLogStore,
  InMemoryIdempotencyStore,
} from "../src/index.js";

function makeEvent(eventId = "01J0DEADLETTER000000000"): DomainEvent {
  return {
    eventId,
    topic: EventTopic.PlotCreated,
    version: 1,
    occurredAt: "2026-11-30T00:00:00.000Z",
    producer: "plot",
    tenantId: "tenant-demo",
    traceId: "trace-dead-letter",
    payload: { parcelCode: "P-1" },
  };
}

describe("持久死信与人工重放", () => {
  it("重试耗尽先持久死信再提交位点，后续事件继续消费", async () => {
    const eventLog = new InMemoryEventLogStore();
    const deadLetters = new InMemoryDeadLetterStore();
    const publisher = new EventLogPublisher(eventLog, { tenantId: "tenant-demo", traceId: "relay", producer: "plot" });
    await publisher.publishEnvelope(makeEvent("event-failed"));
    await publisher.publishEnvelope(makeEvent("event-next"));

    const guard = new IdempotencyGuard(new InMemoryIdempotencyStore());
    const dispatcher = new EventDispatcher({
      idempotency: guard,
      retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 2, deadLetterAfterMaxAttempts: true },
      deadLetter: createDeadLetterHandler(deadLetters, "test-service"),
    });
    const handled: string[] = [];
    dispatcher.subscribe(EventTopic.PlotCreated, async (event) => {
      if (event.eventId === "event-failed") throw new Error("永久失败");
      handled.push(event.eventId);
    });
    const consumer = new EventLogConsumer({
      group: "test-service",
      store: eventLog,
      dispatcher,
      deadLetters,
      topics: [EventTopic.PlotCreated],
    });

    expect(await consumer.pollOnce()).toBe(2);
    expect(handled).toEqual(["event-next"]);
    expect(await eventLog.readOffset("test-service", EventTopic.PlotCreated)).toBe(2);
    expect((await deadLetters.list({})).items).toEqual([
      expect.objectContaining({ consumerGroup: "test-service", event: expect.objectContaining({ eventId: "event-failed" }), attempts: 2, status: "PENDING" }),
    ]);
    expect(await guard.isDuplicate("event-failed")).toBe(true);
  });

  it("租约防止重复领取，重放跳过旧幂等标记并标记完成", async () => {
    const deadLetters = new InMemoryDeadLetterStore();
    const event = makeEvent("event-replay");
    const saved = await deadLetters.save({ consumerGroup: "test-service", event, errorMessage: "失败", attempts: 3 });
    const guard = new IdempotencyGuard(new InMemoryIdempotencyStore());
    await guard.mark(event.eventId);
    const dispatcher = new EventDispatcher({
      idempotency: guard,
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2, deadLetterAfterMaxAttempts: true },
      deadLetter: createDeadLetterHandler(deadLetters, "test-service"),
    });
    let calls = 0;
    dispatcher.subscribe(EventTopic.PlotCreated, async () => { calls += 1; });

    await deadLetters.requestReplay(saved.id, "user-admin");
    expect(await deadLetters.claimReplay("test-service", "owner-a", 10, 60_000)).toHaveLength(1);
    expect(await deadLetters.claimReplay("test-service", "owner-b", 10, 60_000)).toHaveLength(0);

    const consumer = new EventLogConsumer({
      group: "test-service",
      store: new InMemoryEventLogStore(),
      dispatcher,
      deadLetters,
      replayOwner: "owner-a",
      replayLeaseMs: 0,
      topics: [EventTopic.PlotCreated],
    });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 61_000);
      expect(await consumer.pollOnce()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
    expect(calls).toBe(1);
    expect(await deadLetters.find(saved.id)).toMatchObject({ status: "REPLAYED", replayRequestedBy: "user-admin", replayCount: 1 });
    expect(await guard.isDuplicate(event.eventId)).toBe(true);
  });

  it("重放再次失败会回到待处理并释放租约，可再次申请", async () => {
    const deadLetters = new InMemoryDeadLetterStore();
    const event = makeEvent("event-replay-failed");
    const saved = await deadLetters.save({ consumerGroup: "test-service", event, errorMessage: "失败", attempts: 3 });
    const dispatcher = new EventDispatcher({
      idempotency: new IdempotencyGuard(new InMemoryIdempotencyStore()),
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 2, deadLetterAfterMaxAttempts: true },
      deadLetter: createDeadLetterHandler(deadLetters, "test-service"),
    });
    dispatcher.subscribe(EventTopic.PlotCreated, async () => { throw new Error("仍然失败"); });
    await deadLetters.requestReplay(saved.id, "user-admin");
    const consumer = new EventLogConsumer({
      group: "test-service",
      store: new InMemoryEventLogStore(),
      dispatcher,
      deadLetters,
      topics: [EventTopic.PlotCreated],
    });

    expect(await consumer.pollOnce()).toBe(0);
    expect(await deadLetters.find(saved.id)).toMatchObject({ status: "PENDING", errorMessage: "仍然失败", attempts: 1 });
    expect((await deadLetters.find(saved.id))?.replayUntil).toBeUndefined();
    expect(await deadLetters.requestReplay(saved.id, "user-admin")).toMatchObject({ status: "REPLAY_REQUESTED", replayCount: 2 });
  });
});
