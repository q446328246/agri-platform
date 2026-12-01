export {
  DEFAULT_RETRY_POLICY,
  backoffDelay,
} from "./config.js";
export type { DeadLetterHandler, MqConfig, RetryPolicy } from "./config.js";

export {
  InMemoryEventPublisher,
} from "./types.js";
export type {
  EventHandler,
  EventPublisher,
  EventSubscriber,
  PublishResult,
} from "./types.js";

export { publishEvent, publishEvents, setDefaultPublisher } from "./publisher.js";
export type { PublishEventInput } from "./publisher.js";

export {
  DEFAULT_IDEMPOTENCY_TTL_MS,
  IdempotencyGuard,
  InMemoryIdempotencyStore,
} from "./idempotency.js";
export type { IdempotencyStore } from "./idempotency.js";

export { EventDispatcher } from "./subscriber.js";
export type { EventDispatchOptions, EventDispatchResult, EventDispatcherOptions } from "./subscriber.js";

export {
  createDeadLetterHandler,
  InMemoryDeadLetterStore,
  PgDeadLetterStore,
} from "./dead-letter.js";
export type {
  DeadLetterPage,
  DeadLetterQuery,
  DeadLetterRecord,
  DeadLetterSqlClient,
  DeadLetterStatus,
  DeadLetterStore,
  SaveDeadLetterInput,
} from "./dead-letter.js";

export {
  InMemoryOutboxStore,
  OutboxService,
} from "./outbox.js";
export type { OutboxContext, OutboxRecord, OutboxStore } from "./outbox.js";

export {
  EventLogConsumer,
  EventLogPublisher,
  InMemoryEventLogStore,
  PgEventLogStore,
} from "./event-bus.js";
export type {
  EventLogConsumerOptions,
  EventLogEntry,
  EventLogPublisherDefaults,
  EventLogSqlClient,
  EventLogStore,
} from "./event-bus.js";

export { buildHandlers, getHandlerRegistrations, HANDLER_METADATA, registerHandler } from "./decorators.js";
export type { HandlerRegistration } from "./decorators.js";

export { MqModule, MqService, MQ_CONFIG, MQ_PUBLISHER, MQ_SUBSCRIBER } from "./module.js";
export type { MqModuleOptions } from "./module.js";
