# 消息队列包 (@agri/mq)

<cite>
**本文引用的文件**   
- [packages/mq/src/index.ts](file://packages/mq/src/index.ts)
- [packages/mq/src/dead-letter.ts](file://packages/mq/src/dead-letter.ts)
- [packages/shared/src/errors.ts](file://packages/shared/src/errors.ts)
- [infra/postgres/migrations/003_event_bus_messages.sql](file://infra/postgres/migrations/003_event_bus_messages.sql)
</cite>

## 更新摘要
**变更内容**
- 新增“异常分类与 HTTP 状态码映射”说明，统一记录平台对业务异常、参数校验异常与非业务内部异常的定级规则。
- 明确 `BizError` 及其子类通过 `httpStatus` 字段决定 HTTP 响应状态；非 `BizError` 内部异常默认返回 500，防止连接池耗尽等底层故障被误标为用户输入错误。
- 各服务校验类异常继承 `ValidationError`，保持 400 语义；NotFoundError 对应 404，ConflictError 对应 409。
- 修正并收敛现有页面中关于“失败即用户问题”的隐含说法，区分消费链路中的业务异常与基础设施异常。

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能与可靠性](#性能与可靠性)
8. [异常分类与 HTTP 状态码映射](#异常分类与-http-状态码映射)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)
11. [附录：使用示例与最佳实践](#附录使用示例与最佳实践)

## 简介
@agri/mq 是平台级的消息与事件总线封装，提供以下能力：
- **事件发布订阅模式**，统一主题、载荷与信封字段。
- **本地消息表 Outbox 最终一致性方案**，保证业务数据与事件同时成功。
- **幂等去重、指数退避重试与死信处理**，确保“至少一次”投递下的正确性。
- **NestJS 模块装配与装饰器式消费者注册**，降低接入成本。
- **可插拔的消息中间件适配层**，便于对接 Kafka、RabbitMQ 等实现。
- **事件日志传输层**，提供跨进程可靠消息传递，支持多消费者组协调和人工重放。
- **持久化死信与人工重放工作流**，支撑运维干预与事故恢复。
- **统一的业务异常与 HTTP 状态码映射机制**，避免将内部故障错标为请求参数错误。

该包不直接绑定具体消息中间件，而是通过 EventPublisher/EventSubscriber 契约抽象，由上层服务注入具体实现。**当前对外导出的事件总线实现基于共享数据库事件日志表；死信由独立的 DeadLetterStore 统一管理；统一异常类型与状态码映射定义在 @agri/shared 中，供全局异常过滤器使用**。

## 项目结构
本包采用按职责分层的组织方式：
- 对外导出：index.ts
- 配置与类型：config.ts、types.ts
- 发布侧：publisher.ts、module.ts
- 消费侧：subscriber.ts、decorators.ts
- 可靠性：idempotency.ts、outbox.ts
- **事件总线与存储抽象**：event-bus.ts
- **死信公共接口与实现**：dead-letter.ts
- **统一异常定义**（@agri/shared）：errors.ts

```mermaid
graph TB
A["对外导出 index.ts"] --> B["配置 config.ts"]
A --> C["类型 types.ts"]
A --> D["发布 publisher.ts"]
A --> E["消费 subscriber.ts"]
A --> F["幂等 idempotency.ts"]
A --> G["Outbox outbox.ts"]
A --> H["装饰器 decorators.ts"]
A --> I["Nest 模块 module.ts"]
A --> J["事件总线 event-bus.ts"]
A --> K["死信 dead-letter.ts"]
L["@agri/shared 异常"] --> M["API 网关 / 控制器"]
M --> N["消费者处理器"]
J --> O["事件日志存储 EventLogStore"]
K --> P["DeadLetterStore 抽象"]
```

**图表来源**
- [packages/mq/src/index.ts:1-69](file://packages/mq/src/index.ts#L1-L69)
- [packages/shared/src/errors.ts:1-67](file://packages/shared/src/errors.ts#L1-L67)

## 核心组件
- **MqModule/MqService**：NestJS 模块装配与对外统一入口，暴露 publish/publishBatch/publishWithEnvelope。
- **EventPublisher/EventSubscriber**：消息中间件适配契约，屏蔽底层差异。
- **Publisher 便捷函数**：自动补齐 eventId/version/occurredAt/producer/tenantId/traceId 等信封字段。
- **EventDispatcher**：消费编排，负责反序列化、幂等、重试、死信，以及人工重放行标。
- **IdempotencyGuard**：基于键的幂等去重守卫，默认保留期七天。
- **OutboxService/OutboxStore**：本地消息表与中继分发，保障最终一致。
- **Decorators**：registerHandler/buildHandlers 支持装饰器式消费者注册。
- **EventLogStore**：事件日志存储接口，支持内存和 PostgreSQL 实现。
- **EventLogConsumer**：按位点轮询主题并交给分发器处理，同时支持死信领取与人工重放。
- **EventLogPublisher**：将事件写入共享日志表。
- **DeadLetterStore**：死信持久化与工作流抽象，包含状态机、查询、分页与租约机制。
- **createDeadLetterHandler**：将失败事件转换为 DeadLetterStore 保存记录的通用处理器。
- **BizError/ValidationError/NotFoundError/ConflictError/toHttpError**：平台异常基类与 HTTP 状态码收敛逻辑。

**章节来源**
- [packages/mq/src/module.ts:1-114](file://packages/mq/src/module.ts#L1-L114)
- [packages/mq/src/types.ts:1-74](file://packages/mq/src/types.ts#L1-L74)
- [packages/mq/src/publisher.ts:1-74](file://packages/mq/src/publisher.ts#L1-L74)
- [packages/mq/src/subscriber.ts:1-114](file://packages/mq/src/subscriber.ts#L1-L114)
- [packages/mq/src/idempotency.ts:1-84](file://packages/mq/src/idempotency.ts#L1-L84)
- [packages/mq/src/outbox.ts:1-171](file://packages/mq/src/outbox.ts#L1-L171)
- [packages/mq/src/decorators.ts:1-60](file://packages/mq/src/decorators.ts#L1-L60)
- [packages/mq/src/event-bus.ts:1-329](file://packages/mq/src/event-bus.ts#L1-L329)
- [packages/mq/src/dead-letter.ts:1-200](file://packages/mq/src/dead-letter.ts#L1-L200)
- [packages/shared/src/errors.ts:1-67](file://packages/shared/src/errors.ts#L1-L67)

## 架构总览
整体采用“生产者写本地消息表 + 定时中继投递”的最终一致性模型；消费者侧通过 EventDispatcher 统一编排幂等、重试与死信。**事件总线作为 Outbox 与实际中间件（或共享日志）之间的桥接层**，而 **DeadLetterStore 作为独立于事件总线的持久化失败补偿通道**。**平台级异常则通过 BizError 子类与 toHttpError 收敛到 HTTP 状态码**，使网络边界与消息消费边界的错误语义保持一致。

```mermaid
sequenceDiagram
participant App as "业务应用"
participant Outbox as "OutboxService"
 participant Pub as "EventPublisher(可能为 EventLogPublisher)"
 participant LogStore as "EventLogStore"
 participant Consumer as "EventLogConsumer"
 participant Dispatcher as "EventDispatcher"
 participant DLStore as "DeadLetterStore"
 participant Handler as "业务处理器"
 participant Api as "HTTP 异常过滤器"

 App->>Outbox : enqueue(tx, topic, payload)
 Outbox->>Pub : publish(topic,payload,key)
 Pub->>LogStore : append(event)

 loop 周期性消费
   Consumer->>LogStore : readAfter(group, topic, afterSeq)
   Consumer->>Dispatcher : dispatch(event)
   Dispatcher->>Dispatcher : 幂等判断 isDuplicate(eventId)
   alt 正常处理
     Dispatcher->>Handler : 调用处理器
     Handler-->>Dispatcher : 成功
   else 处理器抛异常
     Dispatcher->>Dispatcher : 指数退避重试
     alt 超过最大尝试次数且允许转死信
       Dispatcher->>DLStore : save(consumerGroup,event,error,attempts)
       Dispatcher->>Dispatcher : 记录幂等标记并返回 dead-lettered
     end
   end
   Consumer->>LogStore : writeOffset(group,topic,seq)
 end
```

**图表来源**
- [packages/mq/src/outbox.ts:51-137](file://packages/mq/src/outbox.ts#L51-L137)
- [packages/mq/src/event-bus.ts:169-205](file://packages/mq/src/event-bus.ts#L169-L205)
- [packages/mq/src/event-bus.ts:230-329](file://packages/mq/src/event-bus.ts#L230-L329)
- [packages/mq/src/subscriber.ts:26-113](file://packages/mq/src/subscriber.ts#L26-L113)
- [packages/mq/src/dead-letter.ts:61-69](file://packages/mq/src/dead-letter.ts#L61-L69)

## 详细组件分析

### 对外导出边界
index.ts 是当前包的公开契约入口：它不再直接实现事件总线细节，而是把配置、发布、消费、幂等、Outbox、装饰器、Nest 模块、事件总线相关类型与死信公共 API 统一集中导出。其中关键新增包括：
- 死信处理器与存储：`createDeadLetterHandler`、`InMemoryDeadLetterStore`、`PgDeadLetterStore`。
- 死信类型：`DeadLetterRecord`、`DeadLetterQuery`、`DeadLetterStore`、`DeadLetterStatus`、`DeadLetterSqlClient`、`SaveDeadLetterInput`、`DeadLetterPage`。
- 事件总线消费者与发布器：`EventLogConsumer`、`EventLogPublisher`、`InMemoryEventLogStore`、`PgEventLogStore` 及对应选项与 SQL 客户端类型。

这意味着上层只需依赖 index.ts 即可访问所有可靠性与跨进程投递能力，无需感知内部源文件名变化。

**章节来源**
- [packages/mq/src/index.ts:1-69](file://packages/mq/src/index.ts#L1-L69)

### 事件总线架构
事件总线由 EventLogPublisher、EventLogStore 和 EventLogConsumer 组成：
1. EventLogPublisher.publishEnvelope/PublishResult 把领域事件写入共享日志表。
2. EventLogStore 定义 append/readAfter/readOffset/writeOffset 四类原子操作。
3. EventLogConsumer 通过 group/topic/offset 定位未提交事件，交给 EventDispatcher.dispatch 处理。
4. Consumer 可选地持有 DeadLetterStore，用于拉取被标记为 REPLAY_REQUESTED 的死信并进行人工重放。

```mermaid
classDiagram
class EventLogStore {
<<interface>>
+append(event) Promise~number~
+readAfter(topic, afterSeq, limit) Promise~EventLogEntry[]~
+readOffset(group, topic) Promise~number~
+writeOffset(group, topic, seq) Promise~void~
}
class InMemoryEventLogStore {
-seq : number
-entries : EventLogEntry[]
-positions : Map
-offsets : Map
+append(event) Promise~number~
+readAfter(topic, afterSeq, limit) Promise~EventLogEntry[]~
+readOffset(group, topic) Promise~number~
+writeOffset(group, topic, seq) Promise~void~
+all() EventLogEntry[]
}
class PgEventLogStore {
-client : EventLogSqlClient
+append(event) Promise~number~
+readAfter(topic, afterSeq, limit) Promise~EventLogEntry[]~
+readOffset(group, topic) Promise~number~
+writeOffset(group, topic, seq) Promise~void~
}
class EventLogPublisher {
-store : EventLogStore
-defaults : EventLogPublisherDefaults
+publish(topic, payload, key) Promise~PublishResult~
+publishEnvelope(event) Promise~PublishResult~
+publishBatch(events) Promise~void~
+close() Promise~void~
}
class EventLogConsumer {
-group : string
-store : EventLogStore
-dispatcher : EventDispatcher
-deadLetters? : DeadLetterStore
-topics : EventTopicValue[]
-pollIntervalMs : number
-batchSize : number
-onError : Function
-replayOwner? : string
-replayLeaseMs : number
-offsets : Map
-timer : Timeout
-running : boolean
-polling : boolean
+subscribe(topic, handler) void
+start() Promise~void~
+stop() Promise~void~
+pollOnce() Promise~number~
+isRunning : boolean
}
EventLogStore <|.. InMemoryEventLogStore
EventLogStore <|.. PgEventLogStore
EventLogPublisher --> EventLogStore
EventLogConsumer --> EventLogStore
EventLogConsumer --> EventDispatcher
EventLogConsumer --> DeadLetterStore
```

**图表来源**
- [packages/mq/src/event-bus.ts:24-205](file://packages/mq/src/event-bus.ts#L24-L205)
- [packages/mq/src/event-bus.ts:220-329](file://packages/mq/src/event-bus.ts#L220-L329)

**章节来源**
- [packages/mq/src/event-bus.ts:1-329](file://packages/mq/src/event-bus.ts#L1-L329)

### OutboxService 工作流程与生命周期
OutboxService 负责在事务中写入本地消息表，并通过定时器轮询将待投递事件交给 EventPublisher 发送。现在 EventPublisher 可以是 EventLogPublisher，从而先把事件落入共享日志表，再由 EventLogConsumer 消费。

- 入队 enqueue：生成唯一 id、填充租户/追踪/生产者信息，持久化到 OutboxStore。
- 中继 relayOnce：拉取待投递记录，逐条调用 publish，成功则标记 publishedAt，失败累计 retryCount 并记录 lastError。
- 调度 start/stop：启动/停止 setInterval 周期执行 relayOnce。
- 直通 publisher：在未启用 Outbox 时可直接使用底层 EventPublisher。

```mermaid
flowchart TD
Start(["开始"]) --> Enqueue["enqueue<br/>写入本地消息表"]
Enqueue --> RelayLoop{"是否启动中继?"}
RelayLoop --> |否| Idle["等待"]
RelayLoop --> |是| Fetch["listPending(limit)"]
Fetch --> ForEach{"还有待投递记录?"}
ForEach --> |否| End(["结束本轮"])
ForEach --> |是| Publish["publish(topic,payload,key)"]
Publish --> Ok{"是否成功?"}
Ok --> |是| MarkPublished["markPublished(id)"]
Ok --> |否| MarkFailed["markFailed(id,error)"]
MarkPublished --> ForEach
MarkFailed --> ForEach
```

**图表来源**
- [packages/mq/src/outbox.ts:51-137](file://packages/mq/src/outbox.ts#L51-L137)

**章节来源**
- [packages/mq/src/outbox.ts:14-48](file://packages/mq/src/outbox.ts#L14-L48)
- [packages/mq/src/outbox.ts:51-137](file://packages/mq/src/outbox.ts#L51-L137)

### 事件发布与信封构造
publishEvent 自动补齐信封字段（eventId、topic、version、occurredAt、producer、tenantId、traceId），并委托 EventPublisher.publish 进行实际投递。publishEvents 支持批量发布，内部交由 EventPublisher.publishBatch 提升吞吐。

- 分区键 key：建议以地块或设备标识作为分区键，保证同一对象的事件顺序。
- 默认发布器：可通过 setDefaultPublisher 设置全局默认发布器。

```mermaid
sequenceDiagram
participant Caller as "调用方"
participant PubFn as "publishEvent"
participant Default as "默认发布器"
participant Impl as "EventPublisher 实现"
Caller->>PubFn : publishEvent({topic,payload,tenantId,traceId,...})
PubFn->>PubFn : 构造信封字段
PubFn->>Impl : publish(topic,event,key)
Impl-->>PubFn : PublishResult
PubFn-->>Caller : {result,eventId}
```

**图表来源**
- [packages/mq/src/publisher.ts:27-57](file://packages/mq/src/publisher.ts#L27-L57)
- [packages/mq/src/types.ts:14-19](file://packages/mq/src/types.ts#L14-L19)

**章节来源**
- [packages/mq/src/publisher.ts:1-74](file://packages/mq/src/publisher.ts#L1-L74)
- [packages/mq/src/types.ts:1-19](file://packages/mq/src/types.ts#L1-L19)

### 事件订阅与消费编排
EventDispatcher 统一管理处理器注册、启动/停止、以及单事件 dispatch 流程：
- subscribe：按主题注册多个处理器，串行执行。
- dispatch：先幂等判断，再依次调用处理器；失败按 RetryPolicy 指数退避重试；超过最大尝试次数后根据配置决定是否转死信，并在处理后写入幂等标记。
- onError：可选回调，用于日志上报。
- skipIdempotency：人工重放场景下，允许跳过原有的幂等去重判断。

```mermaid
flowchart TD
DStart(["dispatch(event)"]) --> CheckDup{"是否重复?"}
CheckDup --> |是| ReturnOK["直接返回 duplicate"]
CheckDup --> |否| GetHandlers["获取主题处理器列表"]
GetHandlers --> LoopAttempts{"attempt < maxAttempts?"}
LoopAttempts --> |否| CheckDL{"允许转入死信且有 deadLetter?"}
CheckDL --> |是| DeadLetter["deadLetter(event,error,attempt)"]
DeadLetter --> Idempotent["写入事件幂等标记"]
Idempotent --> ReturnDL["返回 dead-lettered"]
CheckDL --> |否| ThrowErr["抛出异常，不提交位点"]
LoopAttempts --> |是| RunHandlers["依次执行处理器"]
RunHandlers --> Success{"全部成功?"}
Success --> |是| Idempotent2["写入事件幂等标记"]
Idempotent2 --> ReturnHandled["返回 handled"]
Success --> |否| Backoff["计算 backoffDelay(attempt)"]
Backoff --> Sleep["sleep(退避时长)"]
Sleep --> LoopAttempts
```

**图表来源**
- [packages/mq/src/subscriber.ts:26-113](file://packages/mq/src/subscriber.ts#L26-L113)
- [packages/mq/src/config.ts:11-52](file://packages/mq/src/config.ts#L11-L52)

**章节来源**
- [packages/mq/src/subscriber.ts:1-114](file://packages/mq/src/subscriber.ts#L1-L114)
- [packages/mq/src/config.ts:1-52](file://packages/mq/src/config.ts#L1-L52)

### 幂等性保证机制
IdempotencyGuard 基于 eventId 做去重：
- isDuplicate：若键已存在则判定为重复；否则原子写入键并设置 TTL，避免并发重复处理。
- DEFAULT_IDEMPOTENCY_TTL_MS：默认保留 7 天，覆盖绝大多数重试与人工补发场景。
- InMemoryIdempotencyStore：内存实现，适合测试与本地开发。

生产环境应替换为 Redis 等具备原子性与过期能力的存储。

```mermaid
classDiagram
class IdempotencyGuard {
-store : IdempotencyStore
-ttlMs : number
-prefix : string
+isDuplicate(eventId) Promise~boolean~
+mark(eventId) Promise~void~
}
class IdempotencyStore {
<<interface>>
+has(key) Promise~boolean~
+set(key, ttlMs) Promise~void~
}
class InMemoryIdempotencyStore {
-keys : Map
+has(key) Promise~boolean~
+set(key, ttlMs) Promise~void~
+clear() void
}
IdempotencyGuard --> IdempotencyStore : "依赖"
InMemoryIdempotencyStore ..|> IdempotencyStore
```

**图表来源**
- [packages/mq/src/idempotency.ts:1-84](file://packages/mq/src/idempotency.ts#L1-L84)

**章节来源**
- [packages/mq/src/idempotency.ts:1-84](file://packages/mq/src/idempotency.ts#L1-L84)

### 重试与死信策略
RetryPolicy 定义最大尝试次数、基础退避时长、退避上限以及达到最大尝试次数后是否转入死信。backoffDelay 按指数增长计算下一次等待时间。EventDispatcher.dispatch 在每次失败后调用 backoffDelay 进行退避；超过最大尝试次数后：
- 若 `retry.deadLetterAfterMaxAttempts` 为真且注入 `deadLetter`，则调用死信处理器并把事件写入幂等标记，返回 “dead-lettered”。
- 否则抛出异常，消费循环不会提交该事件位点，等待下次轮询重试。

```mermaid
flowchart TD
R0["发生异常"] --> Calc["计算 backoffDelay(attempt)"]
Calc --> Sleep["sleep(退避时长)"]
Sleep --> NextAttempt{"attempt < maxAttempts?"}
NextAttempt --> |是| Retry["再次执行处理器"]
NextAttempt --> |否| DLPath{"deadLetterAfterMaxAttempts 且 deadLetter 已注入?"}
DLPath --> |是| DL["调用死信处理器"]
DL --> Complete["标记幂等并返回 dead-lettered"]
DLPath --> |否| Rethrow["抛出异常"]
```

**图表来源**
- [packages/mq/src/config.ts:11-52](file://packages/mq/src/config.ts#L11-L52)
- [packages/mq/src/subscriber.ts:77-113](file://packages/mq/src/subscriber.ts#L77-L113)

**章节来源**
- [packages/mq/src/config.ts:1-52](file://packages/mq/src/config.ts#L1-L52)
- [packages/mq/src/subscriber.ts:1-114](file://packages/mq/src/subscriber.ts#L1-L114)

### 持久化死信与工作流
DeadLetterStore 不仅负责保存失败的死信记录，还定义了完整的“待处理 → 申请重放 → 被领取 → 重放成功 → 重放再次失败”的状态流转：
- DeadLetterRecord：承载 consumerGroup、完整 DomainEvent、错误信息、尝试次数、状态和重放元数据。
- DeadLetterStatus：PENDING、REPLAY_REQUESTED、REPLAYED 三个状态。
- DeadLetterQuery / DeadLetterPage：支持按 consumerGroup、topic、status、tenantId 分页查询。
- SaveDeadLetterInput：save 的输入契约，避免外部直接篡改记录字段。
- DeadLetterSqlClient：PgDeadLetterStore 使用的 SQL 客户端签名。
- InMemoryDeadLetterStore：内存实现，测试和轻量场景可直接使用。
- createDeadLetterHandler(store, consumerGroup)：返回标准 DeadLetterHandler，供 EventDispatcher 在重试耗尽后持久接管事件。
- requestReplay/markReplayed/claimReplay：人工重放与分布式锁语义，防止多个重放工作者抢占同一条记录。

```mermaid
stateDiagram-v2
[PENDING] --> [REPLAY_REQUESTED] : requestReplay(actor)
[REPLAY_REQUESTED] --> [REPLAYED] : claimReplay(owner,lease) + 处理器成功
[REPLAY_REQUESTED] --> [PENDING] : claimReplay(owner,lease) + 处理器失败
[REPLAYED] --> [PENDING] : save 重建 PENDING(仅非已完成记录)
```

**图表来源**
- [packages/mq/src/dead-letter.ts:7-44](file://packages/mq/src/dead-letter.ts#L7-L44)
- [packages/mq/src/dead-letter.ts:71-84](file://packages/mq/src/dead-letter.ts#L71-L84)
- [packages/mq/src/dead-letter.ts:95-200](file://packages/mq/src/dead-letter.ts#L95-L200)

EventLogConsumer 持有可选的 DeadLetterStore，并在 poll 过程中尝试 claimReplay：对符合条件的死信记录调用 dispatcher.dispatch(..., {skipIdempotency:true})，成功后 markReplayed，失败则回到 PENDING 并释放租约。事件在 EventDispatcher 中的幂等标记仍然生效，因此同一 eventId 不会无限次执行。

**章节来源**
- [packages/mq/src/dead-letter.ts:1-200](file://packages/mq/src/dead-letter.ts#L1-L200)
- [packages/mq/src/event-bus.ts:220-329](file://packages/mq/src/event-bus.ts#L220-L329)

### 装饰器式消费者注册
registerHandler 将方法声明为某主题的处理器；buildHandlers 将类上所有登记项组装为 EventHandler 映射，供 EventDispatcher 使用。

```mermaid
flowchart TD
Reg["registerHandler(topic)"] --> Meta["写入反射元数据"]
Build["buildHandlers(instance)"] --> ReadMeta["读取元数据"]
ReadMeta --> Wrap["包装为异步处理器"]
Wrap --> Dispatch["EventDispatcher.subscribe(topic, handler)"]
```

**图表来源**
- [packages/mq/src/decorators.ts:13-59](file://packages/mq/src/decorators.ts#L13-L59)
- [packages/mq/src/subscriber.ts:51-55](file://packages/mq/src/subscriber.ts#L51-L55)

**章节来源**
- [packages/mq/src/decorators.ts:1-60](file://packages/mq/src/decorators.ts#L1-L60)
- [packages/mq/src/subscriber.ts:1-114](file://packages/mq/src/subscriber.ts#L1-L114)

### NestJS 模块装配
MqModule.forRoot 提供 MQ_CONFIG、MQ_PUBLISHER、MqService；forConsumer 用于声明消费主题集合。MqService 对 EventPublisher 进行轻量封装，并提供 publishWithEnvelope 便捷方法。

```mermaid
classDiagram
class MqModule {
+forRoot(options) DynamicModule
+forConsumer(topics) DynamicModule
}
class MqService {
-publisher : EventPublisher
-subscriber : EventSubscriber?
-config : MqConfig
+publish(topic,payload,key)
+publishBatch(events)
+close()
+publishWithEnvelope(input)
}
MqModule --> MqService : "创建并导出"
MqService --> EventPublisher : "委托"
```

**图表来源**
- [packages/mq/src/module.ts:17-63](file://packages/mq/src/module.ts#L17-L63)
- [packages/mq/src/module.ts:81-113](file://packages/mq/src/module.ts#L81-L113)

**章节来源**
- [packages/mq/src/module.ts:1-114](file://packages/mq/src/module.ts#L1-L114)

## 依赖关系分析
- @agri/contracts：定义 DomainEvent、EventTopicValue 等类型，约束主题与载荷。
- @agri/shared：提供 ulid、toIsoTimestamp、sleep、BizError 及其子类、toHttpError 等通用工具。
- @nestjs/common：提供 Injectable、Module 等 DI 能力。

```mermaid
graph LR
Contracts["@agri/contracts"] --> MQ["@agri/mq"]
Shared["@agri/shared"] --> MQ
Nest["@nestjs/common"] --> MQ
```

**图表来源**
- [packages/mq/src/dead-letter.ts:1-3](file://packages/mq/src/dead-letter.ts#L1-L3)
- [packages/shared/src/errors.ts:1-67](file://packages/shared/src/errors.ts#L1-L67)

**章节来源**
- [packages/mq/package.json:1-28](file://packages/mq/package.json#L1-L28)

## 性能与可靠性
- **分区键选择**：对同一业务对象（如地块、设备）使用相同 key，保证顺序；不同对象尽量散列，避免热点分区。
- **批量发布**：优先使用 publishEvents/publishBatch 减少网络往返。
- **Outbox 批处理**：relayOnce 支持 limit 控制单轮处理量，避免一次性拉取过多导致延迟。
- **事件日志批处理**：EventLogConsumer 支持 batchSize 配置，控制单次拉取数量。
- **位点管理**：EventLogConsumer 按事件提交位点，崩溃时只重复最后一条，由幂等机制兜底。
- **幂等窗口**：默认 7 天 TTL，兼顾重试与人工补发；可根据业务调整。
- **重试退避**：指数退避降低瞬时压力，配合死信兜底。
- **死信容量与回压**：死信记录按 tenantId、topic、consumerGroup 筛选，注意控制 limit/offset；避免长期堆积。
- **重放并发保护**：claimReplay 使用 owner+leaseUntil 语义模拟分布式锁，防止多个重放实例抢占同一记录。
- **消费者并行**：同一主题可注册多个处理器，但同主题处理器串行执行，避免乱序；跨主题可水平扩展消费者实例。
- **多消费者组**：通过 group 参数实现消费者组隔离，同组内负载均衡，不同组独立消费。

## 异常分类与 HTTP 状态码映射
消息消费链路与 HTTP 接口层都应当遵循一致的异常分类原则：**能归因给请求参数的异常属于 4xx，基础设施或未知错误属于 5xx**，这样运维人员在观测平台时才能正确区分“用户输入错误”和“系统故障”。

### 异常层次
平台通过 `BizError` 提供统一的业务异常基类，并在此基础上定义更具体的子类：

| 异常类型 | 含义 | 默认 httpStatus | 典型来源 |
|---|---|---:|---|
| `BizError` | 业务异常基类 | 400 | 业务规则违反、不可用状态等 |
| `ValidationError` | 字段级参数校验异常 | 400 | 表单、DTO、入参格式校验失败 |
| `NotFoundError` | 资源不存在 | 404 | 查不到地块、设备、订单等实体 |
| `ConflictError` | 业务状态冲突 | 409 | 乐观锁冲突、重复提交、状态机不允许转移 |
| `UnauthorizedError` | 鉴权失败（常见业务约定） | 通常为 401 | 未登录、权限不足，由网关或服务拦截器抛出 |
| 其他 Error | 未预期运行时异常 | 500 | 空指针、SQL 异常、外部依赖异常、连接池耗尽 |

上述类型的构造函数签名和默认 httpStatus 定义来自 @agri/shared，并由全局异常过滤器使用 `toHttpError` 转为 HTTP 响应。

```mermaid
classDiagram
class BizError {
<<base>>
+code : string
+httpStatus : number
+message : string
}
class ValidationError {
+details : ErrorDetail[]
}
class NotFoundError {}
class ConflictError {}
BizError <|-- ValidationError
BizError <|-- NotFoundError
BizError <|-- ConflictError
```

**图表来源**
- [packages/shared/src/errors.ts:9-33](file://packages/shared/src/errors.ts#L9-L33)

### 状态码收敛规则
`toHttpError(error, fallback)` 的职责是把捕获到的异常收敛为 `{status, message}`，以便上层 API 统一写出 HTTP 响应：

- 若是 `BizError` 实例：直接使用其 `httpStatus` 与 `message`。
- 若是语法或 URI 解析类异常：视为请求体解析失败，返回 400，不泄露敏感堆栈。
- 其他情况：返回 500，并使用异常原 message 或 fallback 文案。

这一设计的关键意义在于：**消息处理器中的内部异常不应默认被当作用户输入错误**。例如连接池耗尽、下游超时、未预期的空指针等，都属于系统侧故障，必须优先使用 500，从而让监控告警与仪表盘能够正确识别平台健康度，而不是误判成用户频繁传错参数。

| 输入 | 输出状态码 | 行为要点 |
|---|---:|---|
| `ValidationError` | 400 | 携带 field/reason 的校验明细通常留在结构化日志，HTTP body 中仅暴露必要 message |
| `NotFoundError` | 404 | 表示资源缺失，不等同于服务端宕机 |
| `ConflictError` | 409 | 表示资源处于不允许的状态，需要业务提示或去重提示 |
| `SyntaxError` / `URIError` | 400 | 请求体解析阶段失败，应保留原始错误 message |
| 其他内部异常 | 500 | 外层只落日志，API 层使用固定或降级文案反馈用户 |

```mermaid
flowchart TD
I["捕获 error"] --> B{"是否为 BizError?"}
B --> |是| UseHttpStatus["使用 httpStatus 与 message"]
B --> |否| S{"是否为 SyntaxError 或 URIError?"}
S --> |是| ParseError["返回 400 与错误 message"]
S --> |否| Internal["返回 500，fallback 或 message 作为外部文案"]
```

**图表来源**
- [packages/shared/src/errors.ts:46-65](file://packages/shared/src/errors.ts#L46-L65)

### 在消息消费与 HTTP 层的使用建议
- **业务校验异常**：应在控制器、DTO 校验或领域服务中抛出 `ValidationError`/`NotFoundError`/`ConflictError`，避免随意返回数字状态码。
- **鉴权异常**：建议使用专门的 `UnauthorizedError`，由网关或服务拦截器映射为 401，不要混入普通业务 4xx。
- **不可预期异常**：不在业务代码中捕获并重包装为 `BizError`；应由全局异常过滤器捕获并按 500 处理。
- **消费链路中的异常**：EventDispatcher 的重试和死信是针对事件投递语义的；HTTP 异常映射则由 API 层处理。两者都应避免把连接池耗尽、数据库断连等基础设施问题伪装成 400。
- **日志与外曝文案分离**：调试日志应保留完整错误堆栈，HTTP 对外文案应避免泄露内部技术细节。

**章节来源**
- [packages/shared/src/errors.ts:1-45](file://packages/shared/src/errors.ts#L1-L45)
- [packages/shared/src/errors.ts:46-65](file://packages/shared/src/errors.ts#L46-L65)

## 故障排查指南
- 未注册发布器：调用 publishEvent 抛出“未提供发布器，且未注册默认发布器”。检查 setDefaultPublisher 或传入 publisher 参数。
- 订阅方法不存在：装饰器构建处理器时校验方法名，缺失会抛错。检查 registerHandler 与方法签名。
- 幂等键冲突：确认 eventId 唯一性；若使用自定义 IdempotencyStore，检查 has/set 原子性与 TTL 设置。
- 重试风暴：检查 RetryPolicy 的 baseDelayMs/maxDelayMs/maxAttempts 是否合理；必要时调大退避或降低并发。
- 死信未被持久化：
  - EventDispatcher 的 retry 中没有 deadLetter 处理器。
  - retry.deadLetterAfterMaxAttempts 为 false。
  - deadLetter 实现未调用 DeadLetterStore.save。
- 死信无法重放：
  - DeadLetterStore.requestReplay 未被调用，或记录状态不是 PENDING。
  - claimReplay 的 leaseUntil 尚未过期。
  - 不同服务使用了不同的 consumerGroup，导致 claim 条件不匹配。
- 死信重放后仍失败：检查 InMemoryDeadLetterStore/PgDeadLetterStore.claimReplay 后是否回到 PENDING 并清理 replayOwner/replayUntil。
- Outbox 积压：检查 relayOnce 的 limit 与间隔；确认 OutboxStore.listPending/markPublished/markFailed 实现无阻塞。
- 事件日志积压：检查 EventLogConsumer 的 pollIntervalMs 和 batchSize 配置；确认 EventLogStore 实现无阻塞。
- 位点提交失败：检查 EventLogStore.writeOffset 实现是否正确；确认数据库连接正常。
- 消费者组冲突：确认不同服务的 consumer_group 不冲突；同组内消费者负载均衡。
- HTTP 状态码误标为 400：检查是否把连接池耗尽、外部 RPC 失败等内部异常包装成了 `BizError`/`ValidationError`；应保留为 500，由监控系统触发可用性告警。

## 结论
@agri/mq 通过 Outbox 最终一致性、统一幂等与重试、装饰器式消费者注册与 NestJS 模块装配，为平台提供了稳定、可扩展、可观测的事件驱动基础设施。新增的 **事件总线与死信公共 API** 进一步强化了跨进程可靠投递和运营干预能力；新增的 **BizError 异常体系与 toHttpError 收敛逻辑** 则将“用户输入错误”和“系统内部故障”清晰分离，避免监控误报。

关键优势在于：
- 将可靠性关注点集中在包内，业务代码保持简洁。
- 通过契约抽象解耦具体消息中间件，便于多后端切换。
- 提供内存实现与默认策略，快速验证与上线。
- 提供独立死信工作流，支持运维审计、人工重放与重试控制。
- 通过 `ValidationError`/`NotFoundError`/`ConflictError`/`toHttpError` 建立统一的异常分类与状态码映射，使 HTTP 边界与消息消费边界的错误语义一致。

## 附录：使用示例与最佳实践

### 定义事件与主题
- 主题与载荷类型由 @agri/contracts 维护，确保编译期类型安全。
- 建议在业务域内集中定义事件主题常量，避免拼写错误。

**章节来源**
- [packages/mq/src/index.ts:1-69](file://packages/mq/src/index.ts#L1-L69)

### 发布消息
- 使用 publishEvent 自动补齐信封字段，或通过 MqService.publishWithEnvelope 在 Nest 环境中便捷发布。
- 对于高吞吐场景，使用 publishEvents/publishBatch 批量发布。
- 为同一业务对象设置一致的 key，保证顺序。
- 使用 EventLogPublisher 可将事件写入共享日志表，配合 EventLogConsumer 消费。

**章节来源**
- [packages/mq/src/publisher.ts:1-74](file://packages/mq/src/publisher.ts#L1-L74)
- [packages/mq/src/module.ts:53-62](file://packages/mq/src/module.ts#L53-L62)
- [packages/mq/src/event-bus.ts:169-205](file://packages/mq/src/event-bus.ts#L169-L205)

### 消费事件
- 使用 registerHandler 声明处理器，再由 EventDispatcher 统一编排。
- 在 forConsumer 中声明消费的主题集合，便于健康检查与自检。
- 处理器内无需再做幂等判断，由 EventDispatcher 与 IdempotencyGuard 统一处理。
- 使用 EventLogConsumer 启动事件日志消费；如需死信能力，将 InMemoryDeadLetterStore 或 PgDeadLetterStore 注入 options.deadLetters。

**章节来源**
- [packages/mq/src/decorators.ts:1-60](file://packages/mq/src/decorators.ts#L1-L60)
- [packages/mq/src/subscriber.ts:1-114](file://packages/mq/src/subscriber.ts#L1-L114)
- [packages/mq/src/module.ts:102-113](file://packages/mq/src/module.ts#L102-L113)
- [packages/mq/src/event-bus.ts:230-329](file://packages/mq/src/event-bus.ts#L230-L329)

### 异常处理、重试与死信
- 通过 EventDispatcherOptions.onError 输出日志。
- 使用 RetryPolicy.maxAttempts/baseDelayMs/maxDelayMs 控制重试行为。
- 通过 RetryPolicy.deadLetterAfterMaxAttempts 指定是否在达到最大尝试次数后触发死信。
- 通过 EventDispatcherOptions.deadLetter 注入 createDeadLetterHandler(store, consumerGroup)，使失败事件持久化为 DeadLetterRecord。

```typescript
// 典型配置思路
const dispatcher = new EventDispatcher({
  idempotency: new IdempotencyGuard(new InMemoryIdempotencyStore()),
  retry: {
    maxAttempts: 3,
    baseDelayMs: 500,
    maxDelayMs: 30_000,
    deadLetterAfterMaxAttempts: true,
  },
  deadLetter: createDeadLetterHandler(deadLetterStore, "plot-service"),
});
```

**章节来源**
- [packages/mq/src/config.ts:1-52](file://packages/mq/src/config.ts#L1-L52)
- [packages/mq/src/subscriber.ts:21-28](file://packages/mq/src/subscriber.ts#L21-L28)
- [packages/mq/src/dead-letter.ts:61-69](file://packages/mq/src/dead-letter.ts#L61-L69)

### 持久化死信与人工重放
- 保存失败事件：当 EventDispatcher.dispatch 超过最大重试次数且 `deadLetterAfterMaxAttempts` 为真时，会自动调用 deadLetter 处理器，将事件写入 DeadLetterStore。
- 查询死信：使用 DeadLetterStore.list(query) 按 consumerGroup、topic、status、tenantId 分页检索。
- 申请重放：调用 DeadLetterStore.requestReplay(id, actor)，将状态从 PENDING 改为 REPLAY_REQUESTED。
- 领取并重放：EventLogConsumer.poll 会尝试 claimReplay(group, owner, limit, leaseMs)；每个符合条件的事件会交给 dispatcher.dispatch({skipIdempotency:true}) 执行。
- 完成或回滚：重放成功则 markReplayed；重放失败则回到 PENDING 并释放租约。

**章节来源**
- [packages/mq/src/dead-letter.ts:17-69](file://packages/mq/src/dead-letter.ts#L17-L69)
- [packages/mq/src/dead-letter.ts:95-200](file://packages/mq/src/dead-letter.ts#L95-L200)
- [packages/mq/src/event-bus.ts:318-329](file://packages/mq/src/event-bus.ts#L318-L329)

### Outbox 使用要点
- 在业务事务中调用 OutboxService.enqueue 写入本地消息表。
- 启动 OutboxService.start 定期中继投递。
- 生产环境需实现 OutboxStore，使用数据库表承载 OutboxRecord。

**章节来源**
- [packages/mq/src/outbox.ts:14-48](file://packages/mq/src/outbox.ts#L14-L48)
- [packages/mq/src/outbox.ts:51-137](file://packages/mq/src/outbox.ts#L51-L137)

### 中间件适配方案（Kafka/RabbitMQ）
- 实现 EventPublisher 接口：
  - publish：投递单条事件，返回分区号与位点。
  - publishBatch：批量投递以提升吞吐。
  - close：优雅关闭连接。
- 结合 MqModule.forRoot 注入具体实现，并在服务启动时建立连接。
- 消费者侧可使用 EventDispatcher 管理处理器，或使用第三方消费者客户端拉取消息后交由 EventDispatcher.dispatch 处理。
- 如果不希望依赖 Kafka/RabbitMQ，也可使用 EventLogPublisher 与 EventLogConsumer，通过共享数据库表实现跨进程消息传递。

### 统一异常分类与 HTTP 映射的最佳实践
- 所有可归因给请求输入的异常应继承 `ValidationError`，保持 400 语义。
- 资源缺失应使用 `NotFoundError`，状态冲突应使用 `ConflictError`。
- 不要把数据库连接、连接池、远程调用、空指针等内部异常包装成 `BizError`，以免被错误归类为 4xx。
- 在全局异常过滤器中使用 `toHttpError` 收敛异常，把内部技术细节落到日志，对外仅提供可读文案。
- 监控告警应依据 500 比例检测系统健康，依据 4xx 比例检测客户端用法与参数质量，二者不可混淆。

**章节来源**
- [packages/shared/src/errors.ts:1-65](file://packages/shared/src/errors.ts#L1-L65)

### 数据库迁移
现有迁移主要定义事件日志相关表结构，包括事件主表和消费者位点表。引入死信功能后，生产环境通常还需要增加死信记录表；死信 SQL 建表语句不在本次迁移范围，但 DeadLetterStore/PgDeadLetterStore 的 SQL 客户端契约已公开，可由服务按需实现。

**章节来源**
- [infra/postgres/migrations/003_event_bus_messages.sql:1-62](file://infra/postgres/migrations/003_event_bus_messages.sql#L1-L62)