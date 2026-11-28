import { EventTopic } from "@agri/contracts";
import type { DomainEvent, PrescriptionIssuedPayload, ThresholdBreachedPayload } from "@agri/contracts";
import { EventLogPublisher, InMemoryEventLogStore } from "@agri/mq";
import { describe, expect, it, vi } from "vitest";

import { createControlEventConsumer } from "../src/consumer.js";
import { InMemoryControlCommandRepository } from "../src/control.repository.js";

/**
 * 控制指令消费的契约测试。
 * 事件日志与分发器均使用内存实现，覆盖「事件能否转成可执行水肥指令」
 * 以及「不该自动下发的场景不生成指令」两处关键判断。
 */

const TENANT = "tenant-demo";

function setup(resolveDevices?: (plotCode: string, commandType: string, tenantId: string) => Promise<Array<{ id: string }>>) {
  const store = new InMemoryEventLogStore();
  const commands = new InMemoryControlCommandRepository();
  const publisher = new EventLogPublisher(store, { tenantId: TENANT, traceId: "telemetry", producer: "telemetry" });
  const skipped: string[] = [];
  const errors: string[] = [];
  const { dispatcher, consumer } = createControlEventConsumer(commands, store, {
    pollIntervalMs: 20,
    ...(resolveDevices ? { resolveDevices } : {}),
    onSkip: (reason) => skipped.push(reason),
    onError: (_topic, _eventId, error) => errors.push(error.message),
  });
  return { store, commands, publisher, dispatcher, consumer, skipped, errors };
}

const threshold: ThresholdBreachedPayload = {
  parcelId: "P-1",
  metric: "soilMoisture",
  value: 18,
  threshold: 30,
  direction: "below",
  occurredAt: "2026-11-05T01:00:00.000Z",
};

const prescriptionWindowStart = new Date(Date.now() + 60 * 60_000).toISOString();
const prescriptionWindowEnd = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
const prescription: PrescriptionIssuedPayload = {
  parcelId: "P-1",
  seasonId: "S-1",
  planType: "irrigation",
  items: [{ materialCode: "water-01", dosage: 18, windowStart: prescriptionWindowStart, windowEnd: prescriptionWindowEnd }],
};

describe("控制指令事件消费", () => {
  it("土壤含水率低于下限时按地块解析真实设备，逐台生成自动补灌指令", async () => {
    const { commands, publisher, consumer } = setup(async () => [{ id: "device-valve-001" }, { id: "device-pump-002" }]);
    await publisher.publish(EventTopic.TelemetryThresholdBreached, threshold);
    await consumer.pollOnce();

    expect(commands.all()).toHaveLength(2);
    // 归属跟着事件信封走，不是进程默认租户写死的
    const valveCommand = commands.all().find((command) => command.deviceId === "device-valve-001");
    expect(valveCommand).toMatchObject({
      tenantId: TENANT,
      type: "IRRIGATION",
      origin: "EVENT",
      status: "QUEUED",
      operatorId: "system:event",
      plotCode: "P-1",
      deviceId: "device-valve-001",
    });
    expect(commands.all().map((command) => command.deviceId).sort()).toEqual(["device-pump-002", "device-valve-001"]);
    expect(valveCommand?.reason).toContain("低于阈值");
    expect(valveCommand?.sourceEventId).toBeTruthy();
  });

  it("地块没有可执行设备时不建单并留跳过原因，不产生无领取方的伪设备指令", async () => {
    const { commands, publisher, consumer, skipped } = setup(async () => []);
    await publisher.publish(EventTopic.TelemetryThresholdBreached, threshold);
    await consumer.pollOnce();
    expect(commands.all()).toHaveLength(0);
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toContain("没有可执行补灌的水肥设备");
  });

  it("非缺水越限不自动下令，避免误动作", async () => {
    const { commands, publisher, consumer } = setup();
    await publisher.publish(EventTopic.TelemetryThresholdBreached, { ...threshold, metric: "airTemperature", direction: "above", value: 41 });
    await consumer.pollOnce();
    expect(commands.all()).toHaveLength(0);
  });

  it("灌溉与施肥处方转成对应水肥指令，植保处方不自动下发", async () => {
    const { commands, publisher, consumer } = setup(async (_plotCode, commandType) => [
      { id: commandType === "FERTILIZATION" ? "device-fert-001" : "device-irri-001" },
    ]);
    await publisher.publish(EventTopic.DecisionPrescriptionIssued, prescription);
    await publisher.publish(EventTopic.DecisionPrescriptionIssued, { ...prescription, planType: "fertilization" });
    await publisher.publish(EventTopic.DecisionPrescriptionIssued, { ...prescription, planType: "pesticide" });
    await consumer.pollOnce();

    const types = commands.all().map((command) => command.type).sort();
    expect(types).toEqual(["FERTILIZATION", "IRRIGATION"]);
    expect(commands.all().every((command) => command.origin === "EVENT" && command.parameters.source === "prescription")).toBe(true);
    // 每条指令落在解析出的真实设备上，不是伪设备
    expect(commands.all().map((command) => command.deviceId).sort()).toEqual(["device-fert-001", "device-irri-001"]);
  });

  it("处方按共同时间窗排程， createdAt 取消费时间并透传事件租户", async () => {
    const resolvedTenants: string[] = [];
    const { commands, publisher, consumer } = setup(async (_plotCode, _commandType, tenantId) => {
      resolvedTenants.push(tenantId);
      return [{ id: "device-window" }];
    });
    const windowStart = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const windowEnd = new Date(Date.now() + 4 * 60 * 60_000).toISOString();
    const occurredAt = new Date(Date.now() - 3 * 60 * 60_000).toISOString();
    const event: DomainEvent<PrescriptionIssuedPayload> = {
      eventId: "prescription-window-1", topic: EventTopic.DecisionPrescriptionIssued, version: 1,
      occurredAt, producer: "decision", tenantId: "tenant-event", traceId: "window-test",
      payload: {
        ...prescription,
        items: [
          { materialCode: "water-01", dosage: 12, windowStart, windowEnd },
          { materialCode: "water-02", dosage: 8, windowStart: prescriptionWindowStart, windowEnd },
        ],
      },
    };
    await publisher.publishEnvelope(event);
    const before = Date.now();
    await consumer.pollOnce();
    const after = Date.now();

    expect(resolvedTenants).toEqual(["tenant-event"]);
    expect(commands.all()).toHaveLength(1);
    const created = commands.all()[0]!;
    expect(created).toMatchObject({ tenantId: "tenant-event", scheduledAt: windowStart, status: "QUEUED" });
    expect(created.createdAt).not.toBe(occurredAt);
    expect(Date.parse(created.createdAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(created.createdAt)).toBeLessThanOrEqual(after);
  });

  it("过期处方直接拒绝，不查询设备也不建单", async () => {
    const resolveDevices = vi.fn(async () => [{ id: "device-expired" }]);
    const { commands, publisher, consumer, errors } = setup(resolveDevices);
    await publisher.publish(EventTopic.DecisionPrescriptionIssued, {
      ...prescription,
      items: [{
        materialCode: "water-01", dosage: 18,
        windowStart: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
        windowEnd: new Date(Date.now() - 60 * 60_000).toISOString(),
      }],
    });
    await consumer.pollOnce();

    expect(commands.all()).toHaveLength(0);
    expect(resolveDevices).not.toHaveBeenCalled();
    expect(errors.some((message) => message.includes("时间窗已过期"))).toBe(true);
  });

  it("同一事件重复分发只生成一条指令", async () => {
    const { store, commands, publisher, consumer, dispatcher } = setup();
    await publisher.publish(EventTopic.DecisionPrescriptionIssued, prescription);
    await consumer.pollOnce();
    const event = store.all()[0]?.event;
    expect(event).toBeDefined();
    await dispatcher.dispatch(event!);
    expect(commands.all()).toHaveLength(1);
  });
});
