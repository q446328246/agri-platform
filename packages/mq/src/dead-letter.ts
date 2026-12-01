import type { DomainEvent, EventTopicValue } from "@agri/contracts";
import { toIsoTimestamp, ulid } from "@agri/shared";

import type { DeadLetterHandler } from "./config.js";

export type DeadLetterStatus = "PENDING" | "REPLAY_REQUESTED" | "REPLAYED";

export interface DeadLetterRecord {
  id: string;
  consumerGroup: string;
  event: DomainEvent;
  errorMessage: string;
  attempts: number;
  status: DeadLetterStatus;
  replayCount: number;
  createdAt: string;
  updatedAt: string;
  replayOwner?: string;
  replayUntil?: string;
  replayRequestedAt?: string;
  replayRequestedBy?: string;
  replayedAt?: string;
}

export interface SaveDeadLetterInput {
  consumerGroup: string;
  event: DomainEvent;
  errorMessage: string;
  attempts: number;
}

export interface DeadLetterQuery {
  consumerGroup?: string;
  topic?: EventTopicValue;
  status?: DeadLetterStatus;
  tenantId?: string;
  limit?: number;
  offset?: number;
}

export interface DeadLetterPage {
  items: DeadLetterRecord[];
  total: number;
}

export interface DeadLetterStore {
  save(input: SaveDeadLetterInput): Promise<DeadLetterRecord>;
  list(query: DeadLetterQuery): Promise<DeadLetterPage>;
  find(id: string): Promise<DeadLetterRecord | null>;
  requestReplay(id: string, actor: string): Promise<DeadLetterRecord | null>;
  claimReplay(group: string, owner: string, limit: number, leaseMs: number): Promise<DeadLetterRecord[]>;
  markReplayed(id: string): Promise<void>;
}

export interface DeadLetterSqlClient {
  $queryRawUnsafe<T = unknown>(query: string, ...values: unknown[]): Promise<T>;
  $executeRawUnsafe(query: string, ...values: unknown[]): Promise<number>;
}

export function createDeadLetterHandler(store: DeadLetterStore, consumerGroup: string): DeadLetterHandler {
  return async (event, error, attempts) => {
    await store.save({ consumerGroup, event, errorMessage: error.message, attempts });
  };
}

function optionalString(value: unknown): string | undefined {
  return value === null || value === undefined ? undefined : String(value);
}

function toRecord(row: Record<string, unknown>): DeadLetterRecord {
  const record: DeadLetterRecord = {
    id: String(row.id),
    consumerGroup: String(row.consumer_group),
    event: {
      eventId: String(row.event_id),
      topic: String(row.topic) as EventTopicValue,
      version: Number(row.event_version),
      occurredAt: toIsoTimestamp(row.occurred_at),
      producer: String(row.producer),
      tenantId: String(row.tenant_id),
      traceId: String(row.trace_id),
      payload: row.payload_json,
    },
    errorMessage: String(row.error_message),
    attempts: Number(row.attempts),
    status: String(row.status) as DeadLetterStatus,
    replayCount: Number(row.replay_count),
    createdAt: toIsoTimestamp(row.created_at),
    updatedAt: toIsoTimestamp(row.updated_at),
  };
  const replayOwner = optionalString(row.replay_owner);
  const replayUntil = optionalString(row.replay_until);
  const replayRequestedAt = optionalString(row.replay_requested_at);
  const replayRequestedBy = optionalString(row.replay_requested_by);
  const replayedAt = optionalString(row.replayed_at);
  if (replayOwner !== undefined) record.replayOwner = replayOwner;
  if (replayUntil !== undefined) record.replayUntil = toIsoTimestamp(row.replay_until);
  if (replayRequestedAt !== undefined) record.replayRequestedAt = toIsoTimestamp(row.replay_requested_at);
  if (replayRequestedBy !== undefined) record.replayRequestedBy = replayRequestedBy;
  if (replayedAt !== undefined) record.replayedAt = toIsoTimestamp(row.replayed_at);
  return record;
}

const DEAD_LETTER_COLUMNS = `id, consumer_group, event_id, topic, event_version, occurred_at, producer, tenant_id,
  trace_id, payload_json, error_message, attempts, status, replay_count, replay_owner, replay_until,
  replay_requested_at, replay_requested_by, replayed_at, created_at, updated_at`;

export class InMemoryDeadLetterStore implements DeadLetterStore {
  private readonly records = new Map<string, DeadLetterRecord>();

  async save(input: SaveDeadLetterInput): Promise<DeadLetterRecord> {
    const existing = [...this.records.values()].find(
      (record) => record.consumerGroup === input.consumerGroup && record.event.eventId === input.event.eventId,
    );
    if (existing?.status === "REPLAYED") return structuredClone(existing);
    const now = new Date().toISOString();
    const record: DeadLetterRecord = existing
      ? {
          ...existing,
          errorMessage: input.errorMessage,
          attempts: input.attempts,
          status: "PENDING",
          updatedAt: now,
        }
      : {
          id: ulid(),
          consumerGroup: input.consumerGroup,
          event: structuredClone(input.event),
          errorMessage: input.errorMessage,
          attempts: input.attempts,
          status: "PENDING",
          replayCount: 0,
          createdAt: now,
          updatedAt: now,
        };
    delete record.replayOwner;
    delete record.replayUntil;
    delete record.replayRequestedAt;
    delete record.replayRequestedBy;
    delete record.replayedAt;
    this.records.set(record.id, structuredClone(record));
    return structuredClone(record);
  }

  async list(query: DeadLetterQuery): Promise<DeadLetterPage> {
    const items = [...this.records.values()]
      .filter((record) => query.consumerGroup === undefined || record.consumerGroup === query.consumerGroup)
      .filter((record) => query.topic === undefined || record.event.topic === query.topic)
      .filter((record) => query.status === undefined || record.status === query.status)
      .filter((record) => query.tenantId === undefined || record.event.tenantId === query.tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const offset = Math.max(0, query.offset ?? 0);
    const limit = Math.max(1, query.limit ?? 50);
    return { items: structuredClone(items.slice(offset, offset + limit)), total: items.length };
  }

  async find(id: string): Promise<DeadLetterRecord | null> {
    const record = this.records.get(id);
    return record ? structuredClone(record) : null;
  }

  async requestReplay(id: string, actor: string): Promise<DeadLetterRecord | null> {
    const record = this.records.get(id);
    if (!record || record.status !== "PENDING") return null;
    record.status = "REPLAY_REQUESTED";
    record.replayCount += 1;
    record.replayRequestedAt = new Date().toISOString();
    record.replayRequestedBy = actor;
    record.updatedAt = record.replayRequestedAt;
    return structuredClone(record);
  }

  async claimReplay(group: string, owner: string, limit: number, leaseMs: number): Promise<DeadLetterRecord[]> {
    const now = Date.now();
    return [...this.records.values()]
      .filter((record) => record.consumerGroup === group && record.status === "REPLAY_REQUESTED")
      .filter((record) => record.replayUntil === undefined || Date.parse(record.replayUntil) <= now)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, Math.max(1, limit))
      .map((record) => {
        record.replayOwner = owner;
        record.replayUntil = new Date(now + leaseMs).toISOString();
        record.updatedAt = new Date().toISOString();
        return structuredClone(record);
      });
  }

  async markReplayed(id: string): Promise<void> {
    const record = this.records.get(id);
    if (!record) return;
    record.status = "REPLAYED";
    record.replayedAt = new Date().toISOString();
    record.updatedAt = record.replayedAt;
    delete record.replayOwner;
    delete record.replayUntil;
  }
}

export class PgDeadLetterStore implements DeadLetterStore {
  constructor(private readonly client: DeadLetterSqlClient) {}

  async save(input: SaveDeadLetterInput): Promise<DeadLetterRecord> {
    const rows = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `INSERT INTO event_dead_letters
        (id, consumer_group, event_id, topic, event_version, occurred_at, producer, tenant_id, trace_id,
         payload_json, error_message, attempts, status, replay_count, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, 'PENDING', 0, now(), now())
       ON CONFLICT (consumer_group, event_id) DO UPDATE SET
         error_message = EXCLUDED.error_message,
         attempts = EXCLUDED.attempts,
         status = 'PENDING',
         replay_owner = NULL,
         replay_until = NULL,
         replay_requested_at = NULL,
         replay_requested_by = NULL,
         replayed_at = NULL,
         updated_at = now()
       WHERE event_dead_letters.status <> 'REPLAYED'
       RETURNING ${DEAD_LETTER_COLUMNS}`,
      ulid(),
      input.consumerGroup,
      input.event.eventId,
      input.event.topic,
      input.event.version,
      input.event.occurredAt,
      input.event.producer,
      input.event.tenantId,
      input.event.traceId,
      JSON.stringify(input.event.payload),
      input.errorMessage,
      input.attempts,
    );
    if (rows[0]) return toRecord(rows[0]);
    const existing = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${DEAD_LETTER_COLUMNS} FROM event_dead_letters WHERE consumer_group = $1 AND event_id = $2 LIMIT 1`,
      input.consumerGroup,
      input.event.eventId,
    );
    return toRecord(existing[0]!);
  }

  async list(query: DeadLetterQuery): Promise<DeadLetterPage> {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (query.consumerGroup !== undefined) { values.push(query.consumerGroup); conditions.push(`consumer_group = $${values.length}`); }
    if (query.topic !== undefined) { values.push(query.topic); conditions.push(`topic = $${values.length}`); }
    if (query.status !== undefined) { values.push(query.status); conditions.push(`status = $${values.length}`); }
    if (query.tenantId !== undefined) { values.push(query.tenantId); conditions.push(`tenant_id = $${values.length}`); }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const totals = await this.client.$queryRawUnsafe<Array<{ total: string }>>(
      `SELECT COUNT(*)::text AS total FROM event_dead_letters ${where}`,
      ...values,
    );
    const offset = Math.max(0, query.offset ?? 0);
    const limit = Math.max(1, query.limit ?? 50);
    values.push(limit, offset);
    const rows = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${DEAD_LETTER_COLUMNS} FROM event_dead_letters ${where}
       ORDER BY created_at DESC LIMIT $${values.length - 1} OFFSET $${values.length}`,
      ...values,
    );
    return { items: rows.map(toRecord), total: Number(totals[0]?.total ?? 0) };
  }

  async find(id: string): Promise<DeadLetterRecord | null> {
    const rows = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `SELECT ${DEAD_LETTER_COLUMNS} FROM event_dead_letters WHERE id = $1 LIMIT 1`,
      id,
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async requestReplay(id: string, actor: string): Promise<DeadLetterRecord | null> {
    const rows = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `UPDATE event_dead_letters SET status = 'REPLAY_REQUESTED', replay_count = replay_count + 1,
        replay_requested_at = now(), replay_requested_by = $2, replay_owner = NULL, replay_until = NULL,
        updated_at = now()
       WHERE id = $1 AND status = 'PENDING' RETURNING ${DEAD_LETTER_COLUMNS}`,
      id,
      actor,
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async claimReplay(group: string, owner: string, limit: number, leaseMs: number): Promise<DeadLetterRecord[]> {
    const rows = await this.client.$queryRawUnsafe<Array<Record<string, unknown>>>(
      `UPDATE event_dead_letters SET replay_owner = $2, replay_until = now() + make_interval(secs => $3), updated_at = now()
       WHERE id IN (
         SELECT id FROM event_dead_letters
         WHERE consumer_group = $1 AND status = 'REPLAY_REQUESTED' AND (replay_until IS NULL OR replay_until <= now())
         ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT $4
       ) RETURNING ${DEAD_LETTER_COLUMNS}`,
      group,
      owner,
      leaseMs / 1000,
      Math.max(1, limit),
    );
    return rows.map(toRecord);
  }

  async markReplayed(id: string): Promise<void> {
    await this.client.$executeRawUnsafe(
      `UPDATE event_dead_letters SET status = 'REPLAYED', replayed_at = now(), replay_owner = NULL,
        replay_until = NULL, updated_at = now() WHERE id = $1`,
      id,
    );
  }
}
