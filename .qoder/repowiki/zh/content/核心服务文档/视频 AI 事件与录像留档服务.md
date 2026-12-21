# 视频 AI 事件与录像留档服务

<cite>
**本文档引用文件**
- [ai-event.ts](file://apps/video-service/src/ai-event.ts)
- [ai-event.repository.ts](file://apps/video-service/src/ai-event.repository.ts)
- [ai-relay.ts](file://apps/video-service/src/ai-relay.ts)
- [ptz-channel.ts](file://apps/video-service/src/ptz-channel.ts)
- [ptz.repository.ts](file://apps/video-service/src/ptz.repository.ts)
- [recording-archive.repository.ts](file://apps/video-service/src/recording-archive.repository.ts)
- [http.ts](file://apps/video-service/src/http.ts)
- [main.ts](file://apps/video-service/src/main.ts)
- [index.ts](file://apps/video-service/src/index.ts)
- [package.json](file://apps/video-service/package.json)
- [callback-authz.spec.ts](file://apps/video-service/test/callback-authz.spec.ts)
- [recording-archive.spec.ts](file://apps/video-service/test/recording-archive.spec.ts)
- [video-http.spec.ts](file://apps/video-service/test/video-http.spec.ts)
- [video-repositories.spec.ts](file://apps/video-service/test/video-repositories.spec.ts)
- [sql-video-repositories.spec.ts](file://apps/video-service/test/sql-video-repositories.spec.ts)
- [domain.enum.ts](file://packages/contracts/src/enums/domain.enum.ts)
- [topic.ts](file://packages/contracts/src/events/topic.ts)
- [payload.ts](file://packages/contracts/src/events/payload.ts)
- [message-template.ts](file://packages/contracts/src/messages/message-template.ts)
- [authz.ts](file://packages/shared/src/authz.ts)
- [consumer.ts](file://apps/message-service/src/consumer.ts)
- [http.ts](file://apps/telemetry-service/src/http.ts)
- [authz.ts](file://apps/gateway-service/src/authz.ts)
- [http.ts](file://apps/gateway-service/src/http.ts)
- [018_video_events.sql](file://infra/postgres/migrations/018_video_events.sql)
- [048_ai_event_types_message_dispatch.sql](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql)
- [057_video_recording_archives.sql](file://infra/postgres/migrations/057_video_recording_archives.sql)
- [index.ts](file://apps/web/src/api/index.ts)
- [Index.vue](file://apps/web/src/views/video/Index.vue)
- [video-regressions.spec.ts](file://apps/web/test/video-regressions.spec.ts)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
   - [AI 识别事件接入与七类白名单](#ai-识别事件接入与七类白名单)
   - [识别事件落库：SQL 与内存双实现](#识别事件落库sql-与内存双实现)
   - [转发与补投中继](#转发与补投中继)
   - [遥测收口与消息中心模板](#遥测收口与消息中心模板)
   - [云台通道与操作留痕](#云台通道与操作留痕)
   - [录像留档档案](#录像留档档案)
   - [回调端点鉴权](#回调端点鉴权)
   - [接口清单与配置项](#接口清单与配置项)
6. [数据模型](#数据模型)
7. [依赖分析](#依赖分析)
8. [性能考量](#性能考量)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)

## 引言

`video-service`（进程端口默认 3009）在原有「摄像机监看 + 录像列表」能力之上，新增了三条互相衔接的能力线，本页逐一说明其在代码中的真实落点：

1. **视频 AI 识别事件接入**：算法侧上报识别结果 → 视频服务解析校验 → 落库建档 → 按类型转发遥测服务收口 → 遥测发布领域事件 → 消息中心按模板生成通知。类型白名单从单一「虫情」扩展为七类，并与数据库约束保持同步。
2. **云台（PTZ）控制通道与操作留痕**：每一次云台动作先写台账再投递，投递结果按通道真实回执落状态；现场硬件网关未接入时如实保留「已排队」，不假装下发成功。
3. **录像留档档案**：AI 事件落库后自动登记「事件时刻 ± 前后窗口」的片段档案，同时提供人工补登与流媒体侧内部回填两条入口；流媒体切片服务未接入时档案停在 `PENDING`，不伪造回放地址。

三条能力线共同遵循一个设计原则：**视频服务只负责校验、留存与转发，不负责生成告警和消息**，从而避免同一份识别结果出现第二条告警路径。

## 项目结构

`apps/video-service/src` 采用「一个能力一对文件」的组织方式：每种数据各有一个「领域纯函数 + 仓储接口/双实现」的组合，HTTP 层作为唯一装配点把可注入依赖拼装成服务器。

```mermaid
graph TB
subgraph "apps/video-service/src"
MAIN["main.ts<br/>进程装配与优雅停机"]
HTTP["http.ts<br/>唯一 HTTP 入口/参数校验/状态码"]
AIEV["ai-event.ts<br/>识别结果解析 + 转发纯函数"]
AIREPO["ai-event.repository.ts<br/>识别事件仓储(内存/SQL)"]
AIRelay["ai-relay.ts<br/>失败补投中继"]
PTZCH["ptz-channel.ts<br/>云台投递通道(未配置/Webhook)"]
PTZREPO["ptz.repository.ts<br/>云台台账仓储"]
ARC["recording-archive.repository.ts<br/>录像留档仓储 + 窗口计算"]
MOD["app.module.ts / index.ts<br/>模块导出薄壳"]
end
MAIN --> HTTP
MAIN --> AIRelay
MAIN --> PTZCH
HTTP --> AIEV
HTTP --> AIREPO
HTTP --> PTZREPO
HTTP --> ARC
HTTP --> PTZCH
AIRelay --> AIEV
AIRelay --> AIREPO
AIEV --> MOD
```

**图表来源**
- [main.ts:18-45](file://apps/video-service/src/main.ts#L18-L45)
- [http.ts:114-134](file://apps/video-service/src/http.ts#L114-L134)
- [ai-relay.ts:1-22](file://apps/video-service/src/ai-relay.ts#L1-L22)

要点说明：

- `app.module.ts` 只导出一个空的 `AppModule` 类，`index.ts` 仅再导出 `createVideoHttpServer`；服务实际运行形态是 `main.ts` 里的原生 Node HTTP 服务器，Nest 依赖只是工作区统一脚手架（见 [package.json:6-29](file://apps/video-service/package.json#L6-L29)）。
- 三类数据（识别事件、云台指令、留档档案）都提供**内存实现 + SQL 实现**两个同名前缀的类，接口签名完全一致，因此业务代码不感知存储介质。
- 摄像机台账与演示录像索引仍是 `http.ts` 顶部的进程内常量数组，没有落库；迁移脚本中也明确「片源属 B 类，本表不重复建 cameras」（见 [057_video_recording_archives.sql:1-9](file://infra/postgres/migrations/057_video_recording_archives.sql#L1-L9)）。

**章节来源**
- [main.ts:18-45](file://apps/video-service/src/main.ts#L18-L45)
- [http.ts:16-29](file://apps/video-service/src/http.ts#L16-L29)
- [index.ts:1-2](file://apps/video-service/src/index.ts#L1-L2)
- [057_video_recording_archives.sql:1-9](file://infra/postgres/migrations/057_video_recording_archives.sql#L1-L9)

## 核心组件

| 组件 | 角色 | 关键导出 | 说明 |
|---|---|---|---|
| AI 事件解析器 | 校验 + 转发 | `AI_EVENT_TYPES`、`parseAiDetection`、`forwardAiDetection`、`ForwardResult` | 纯函数，无 I/O 依赖，失败以异常表达、由 HTTP 层统一转 400 |
| 识别事件仓储 | 建档 + 投递状态 | `AiEventRepository`、`InMemoryAiEventRepository`、`SqlAiEventRepository`、`toDetection` | 表 `video_ai_events`；记录 `forwarded/retryCount/lastError/forwardedAt` |
| 补投中继 | 后台重试 | `AiForwardRelay` | 默认 30 秒一轮、单轮 20 条、自动重试上限 5 次 |
| 云台通道 | 硬件投递 | `PtzChannel`、`UnconfiguredPtzChannel`、`WebhookPtzChannel` | 由 `PTZ_WEBHOOK_URL` 决定是否「已配置」 |
| 云台台账 | 操作留痕 | `PtzRepository`、`PTZ_ACTIONS`、`InMemoryPtzRepository`、`SqlPtzRepository` | 表 `video_ptz_commands`，状态 `QUEUED/SENT/FAILED` |
| 留档档案仓储 | 片段登记 | `RecordingArchiveRepository`、`archiveWindow`、`ARCHIVE_SOURCES`、`ARCHIVE_STATUSES` | 表 `video_recording_archives`（迁移 057） |
| HTTP 装配器 | 路由/鉴权/状态码 | `createVideoHttpServer`、`VideoHttpOptions` | 五个仓储/通道全部可注入，测试用桩替换 |

**章节来源**
- [ai-event.ts:13-105](file://apps/video-service/src/ai-event.ts#L13-L105)
- [ai-event.repository.ts:35-58](file://apps/video-service/src/ai-event.repository.ts#L35-L58)
- [ai-relay.ts:6-56](file://apps/video-service/src/ai-relay.ts#L6-L56)
- [ptz-channel.ts:10-41](file://apps/video-service/src/ptz-channel.ts#L10-L41)
- [ptz.repository.ts:5-33](file://apps/video-service/src/ptz.repository.ts#L5-L33)
- [recording-archive.repository.ts:5-60](file://apps/video-service/src/recording-archive.repository.ts#L5-L60)
- [http.ts:114-134](file://apps/video-service/src/http.ts#L114-L134)

## 架构总览

识别结果从摄像机到用户通知的完整链路，只有一条告警生成路径：

```mermaid
graph LR
CAM["算法侧/摄像头"]
subgraph "video-service:3009"
PARSE["解析校验 parseAiDetection"]
REPO["video_ai_events 落库"]
ARCW["录像留档自动登记<br/>video_recording_archives"]
RELAY["AiForwardRelay 补投"]
end
subgraph "telemetry-service:3004"
PEST["POST /telemetry/pest-events"]
AIEP["POST /telemetry/ai-events"]
ALERT["告警台账"]
end
BUS["事件存储<br/>telemetry.pest.detected / telemetry.ai.detected"]
MSG["message-service<br/>模板渲染 → 偏好过滤 → 落库"]
USER["Web / 移动端用户"]
CAM -->|x-device-token| PARSE
PARSE --> REPO
REPO --> ARCW
REPO -->|forwardAiDetection| PEST
REPO -->|非虫情类型| AIEP
RELAY -->|未转发记录| PEST
RELAY -->|未转发记录| AIEP
PEST --> ALERT
AIEP --> ALERT
ALERT --> BUS
BUS --> MSG
MSG --> USER
```

**图表来源**
- [ai-event.ts:66-105](file://apps/video-service/src/ai-event.ts#L66-L105)
- [http.ts:199-214](file://apps/video-service/src/http.ts#L199-L214)
- [ai-relay.ts:36-56](file://apps/video-service/src/ai-relay.ts#L36-L56)
- [http.ts:620-641](file://apps/telemetry-service/src/http.ts#L620-L641)
- [consumer.ts:46-57](file://apps/message-service/src/consumer.ts#L46-L57)

链路的三个关键取舍（均由源码注释与实现共同确认）：

1. **单一收口**：视频服务不生成告警、不发消息，识别记录本体留在视频侧；遥测侧「这里不重复建档」（见 [http.ts:620-621](file://apps/telemetry-service/src/http.ts#L620-L621)）。虫情与其余类型分走两个入口，但都由遥测落告警并发布事件。
2. **先落库再转发**：转发失败不丢识别结果，仅把响应状态降级为 202，并交由中继或人工重试。
3. **诚实状态优先**：云台通道未配置保留 `QUEUED`，流媒体未接入保留 `PENDING`，回填 `ARCHIVED` 时强制要求存储键或回放地址至少有一项。

**章节来源**
- [ai-event.ts:1-8](file://apps/video-service/src/ai-event.ts#L1-L8)
- [http.ts:199-214](file://apps/video-service/src/http.ts#L199-L214)
- [http.ts:620-641](file://apps/telemetry-service/src/http.ts#L620-L641)

## 详细组件分析

### AI 识别事件接入与七类白名单

白名单来自契约包枚举 `AiEventType`，`AI_EVENT_TYPES` 直接取其值集合，因此「代码校验」与「迁移 048 的 `CHECK` 约束」共享同一份事实来源：

| 事件类型编码 | 中文标签 | `pestType` 要求 | 转发目标入口 | 收口事件主题 |
|---|---|---|---|---|
| `PEST` | 虫情 | **必填**（空串拒绝） | `POST /api/v1/telemetry/pest-events` | `telemetry.pest.detected` |
| `PERSON_INTRUSION` | 人员闯入 | 可缺省 | `POST /api/v1/telemetry/ai-events` | `telemetry.ai.detected` |
| `MACHINE_STATUS` | 农机状态 | 可缺省 | 同上（运行提醒，消息降为通知） | 同上 |
| `FLOOD` | 涝情 | 可缺省 | 同上 | 同上 |
| `LODGING` | 倒伏 | 可缺省 | 同上 | 同上 |
| `FIRE` | 火情 | 可缺省 | 同上（三级 → `CRITICAL`） | 同上 |
| `SMOKE` | 烟雾 | 可缺省 | 同上（三级 → `CRITICAL`） | 同上 |

七类编码与数据库约束逐项对齐：迁移 048 为 `video_ai_events.event_type` 建立了同一集合的 `CHECK`，并把 `pest_type` 从「非空」放宽为**条件非空** `CHECK (event_type <> 'PEST' OR length(trim(pest_type)) > 0)`——这正是代码里「只有虫情链路依赖虫害字典」这一注释在 SQL 侧的镜像（见 [048_ai_event_types_message_dispatch.sql:15-24](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql#L15-L24)）。

字段口径与缺省值：

| 字段 | 类型 | 必填性 | 缺省/规则 |
|---|---|---|---|
| `cameraId` | string | 必填 | 去空格后为空即拒绝 |
| `plotCode` | string | 可空串 | 透传，用于筛选与留档归属 |
| `eventType` | 枚举 | 可选 | **缺省按 `PEST`**，兼容存量算法上报 |
| `pestType` | string | 条件必填 | 仅 `eventType = PEST` 时必填，其余类型允许不报 |
| `level` | 1/2/3 | 必填 | 其他取值拒绝 |
| `confidence` | number | 可选 | 缺省 `0.9`，必须落在 0–1 |
| `imageFileId` | string | 可选 | 空串按「未提供」处理，条件赋值保持响应同形 |
| `detectedAt` | ISO 串 | 可选 | 缺省取当前 UTC 时刻 |

解析流程（异常一律向上抛，由 HTTP 层转 400）：

```mermaid
flowchart TD
Start(["收到上报请求体"]) --> Trim["读取 cameraId / plotCode 并去空格"]
Trim --> DefType["eventType 缺省填 PEST"]
DefType --> CheckType{"在白名单七类内?"}
CheckType -->|否| ErrType["抛错: eventType 需为七类之一"]
CheckType -->|是| CheckCam{"cameraId 非空?"}
CheckCam -->|否| ErrCam["抛错: 缺少摄像头标识"]
CheckCam -->|是| CondPest{"类型是 PEST 且 pestType 为空?"}
CondPest -->|是| ErrPest["抛错: 缺少虫害类型"]
CondPest -->|否| CheckLevel{"level 属于 1/2/3?"}
CheckLevel -->|否| ErrLevel["抛错: 发生等级非法"]
CheckLevel -->|是| CheckConf{"confidence 在 0 到 1?"}
CheckConf -->|否| ErrConf["抛错: 置信度越界"]
CheckConf -->|是| Build["组装 AiDetection<br/>detectedAt 缺省取当前时刻<br/>imageFileId 条件赋值"]
Build --> End(["返回解析结果"])
ErrType --> Fail(["HTTP 层捕获 → 400 VIDEO-400"])
ErrCam --> Fail
ErrPest --> Fail
ErrLevel --> Fail
ErrConf --> Fail
```

**图表来源**
- [ai-event.ts:32-57](file://apps/video-service/src/ai-event.ts#L32-L57)
- [http.ts:235-235](file://apps/video-service/src/http.ts#L235-L235)

**章节来源**
- [ai-event.ts:13-64](file://apps/video-service/src/ai-event.ts#L13-L64)
- [domain.enum.ts:55-70](file://packages/contracts/src/enums/domain.enum.ts#L55-L70)
- [048_ai_event_types_message_dispatch.sql:11-24](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql#L11-L24)
- [http.ts:200-201](file://apps/video-service/src/http.ts#L200-L201)
- [video-repositories.spec.ts:9-L16](file://apps/video-service/test/video-repositories.spec.ts#L9-L16)

### 识别事件落库：SQL 与内存双实现

仓储接口 `AiEventRepository` 定义六个动作：`create`、`page`、`find`、`markForwarded`、`markFailed`、`listRetryable`。两套实现在排序与过滤口径上严格对齐：

- 分页列表按 `received_at DESC, id DESC`（内存实现用同一比较器）；
- 补投清单按 `received_at ASC, id ASC`，条件为「未转发且 `retryCount < maxRetries`」；
- `markForwarded` 写入成功时间并**清除** `lastError`；`markFailed` 递增重试计数、写入 `lastError` 并清除 `forwardedAt`；
- 所有读写都以 `tenantId` 为边界，跨租户访问返回 `null`；
- 返回值一律经 `structuredClone`（内存实现）或行映射（SQL 实现）复制，避免外部修改污染内部状态。

`eventType` 的「缺省即虫情」在三处分别兜住：解析层、`toDetection` 还原层、SQL `INSERT` 的 `$17` 落库值，因此存量记录与旧上报都不会因为漏字段而丢失语义；SQL 侧的 `event_type` 列由迁移 048 追加，`DEFAULT 'PEST'` 与代码缺省一致。

`timestamptz` 读回经 `toIsoTimestamp` 统一为 ISO 字符串，保证内存实现与 SQL 实现的响应形状完全同构。

```mermaid
classDiagram
class AiEventRepository {
<<interface>>
+create(event) AiEventRecord
+page(tenantId, query) PageResult
+find(tenantId, id) AiEventRecord
+markForwarded(tenantId, id, at, status, message) AiEventRecord
+markFailed(tenantId, id, status, message) AiEventRecord
+listRetryable(limit, maxRetries) AiEventRecord[]
}
class InMemoryAiEventRepository {
-Map events
+create()
+page()
+listRetryable()
}
class SqlAiEventRepository {
-PrismaClientLike client
+create()
+page()
+listRetryable()
}
class AiEventRecord {
+string id
+string tenantId
+string cameraId
+string plotCode
+AiEventTypeValue eventType
+string pestType
+number level
+number confidence
+string imageFileId
+string detectedAt
+string receivedAt
+boolean forwarded
+number forwardStatus
+string forwardMessage
+number retryCount
+string lastError
+string forwardedAt
}
AiEventRepository <|.. InMemoryAiEventRepository
AiEventRepository <|.. SqlAiEventRepository
AiEventRepository --> AiEventRecord : "读写"
```

**图表来源**
- [ai-event.repository.ts:35-58](file://apps/video-service/src/ai-event.repository.ts#L35-L58)
- [ai-event.repository.ts:62-119](file://apps/video-service/src/ai-event.repository.ts#L62-L119)
- [ai-event.repository.ts:138-189](file://apps/video-service/src/ai-event.repository.ts#L138-L189)

**章节来源**
- [ai-event.repository.ts:6-189](file://apps/video-service/src/ai-event.repository.ts#L6-L189)
- [018_video_events.sql:5-24](file://infra/postgres/migrations/018_video_events.sql#L5-L24)
- [048_ai_event_types_message_dispatch.sql:11-24](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql#L11-L24)
- [video-repositories.spec.ts:18-70](file://apps/video-service/test/video-repositories.spec.ts#L18-L70)
- [sql-video-repositories.spec.ts:11-47](file://apps/video-service/test/sql-video-repositories.spec.ts#L11-L47)

### 转发与补投中继

`forwardAiDetection` 是纯 I/O 函数：按 `eventType` 二选一确定路径，URL 尾部斜杠归一化，`AbortController` + 定时器实现 3 秒默认超时；有 `DEVICE_CALLBACK_TOKEN` 才附带 `x-device-token` 头。请求体做了字段映射——`cameraId` 改名 `deviceId`，且**按类型只带一个语义字段**：虫情带 `pestType`、其余带 `eventType`。任何失败（非 2xx、网络异常、超时）都不抛出，而是返回 `forwarded=false` 及真实 `status/message`，让调用方保留记录而不是丢掉识别结果。

`AiForwardRelay` 负责「事后补账」：

```mermaid
sequenceDiagram
participant T as "定时器(默认 30 秒)"
participant R as "AiForwardRelay"
participant E as "AiEventRepository"
participant F as "forwardAiDetection"
T->>R: tick()
R->>R: running 互斥检查
R->>E: listRetryable(batch=20, maxRetries=5)
E-->>R: 未转发且未超限的记录(接收时间升序)
loop 逐条补投
R->>E: toDetection(event) 还原上报体
R->>F: 转发(baseUrl + deviceToken)
alt 成功
F-->>R: forwarded=true / status / message
R->>E: markForwarded(id, now, status, message)
else 失败
F-->>R: forwarded=false
R->>E: markFailed(id, status, message) : retryCount+1
end
end
R-->>T: 本轮成功条数
```

**图表来源**
- [ai-relay.ts:17-56](file://apps/video-service/src/ai-relay.ts#L17-L56)
- [ai-event.ts:66-105](file://apps/video-service/src/ai-event.ts#L66-L105)
- [ai-event.repository.ts:46-58](file://apps/video-service/src/ai-event.repository.ts#L46-L58)

行为边界（测试逐条覆盖）：

- `tick` 有 `running` 互斥，重入时直接返回 0；定时器 `unref()`，不阻塞进程退出。
- 超过自动重试上限（默认 5 次）的记录**不再进入补投清单**，但人工重试接口不受该上限约束。
- 补投按接收时间升序，先到的事件先补，避免积压倒挂。

**章节来源**
- [ai-event.ts:59-105](file://apps/video-service/src/ai-event.ts#L59-L105)
- [ai-relay.ts:1-56](file://apps/video-service/src/ai-relay.ts#L1-L56)
- [main.ts:29-L35](file://apps/video-service/src/main.ts#L29-L35)
- [video-repositories.spec.ts:102-139](file://apps/video-service/test/video-repositories.spec.ts#L102-L139)
- [video-http.spec.ts:37-77](file://apps/video-service/test/video-http.spec.ts#L37-L77)

### 遥测收口与消息中心模板

遥测侧对非虫情类型做了**显式拒收虫情**的保护（`eventType=PEST` 直接返回「虫情事件请走 /api/v1/telemetry/pest-events」），从对侧再锁一次「不会出现第二条告警路径」。收口动作是：落告警台账（`metric` 记事件类型、等级映射 `CRITICAL/WARNING/INFO`）→ 发布 `telemetry.ai.detected`（载荷 `AiDetectedPayload`）→ 返回 201。

消息中心 `MessageEventConsumer.onAiDetected` 与虫情处理器共用同一套「模板渲染 → 偏好过滤 → 落库」投递管线。`aiDetectedTemplate` 的定级规则：

| 事件类型与等级 | 消息类型 | 消息级别 |
|---|---|---|
| `MACHINE_STATUS`（任意等级） | `NOTICE` | `INFO` |
| 其余类型且 `level >= 2` | `ALERT` | `WARNING` |
| `FIRE` / `SMOKE` 且 `level = 3` | `ALERT` | `CRITICAL` |
| 其余类型且 `level = 1` | `NOTICE` | `INFO` |

去重键为「主题 : 地块 : 摄像头 : 类型 : 小时」，抑制同一现场一小时内刷屏；订阅偏好可通过「开关 + 最低级别门槛」二次过滤。

**章节来源**
- [http.ts:168-195](file://apps/telemetry-service/src/http.ts#L168-L195)
- [http.ts:620-641](file://apps/telemetry-service/src/http.ts#L620-L641)
- [consumer.ts:46-57](file://apps/message-service/src/consumer.ts#L46-L57)
- [consumer.ts:102-110](file://apps/message-service/src/consumer.ts#L102-L110)
- [message-template.ts:203-246](file://packages/contracts/src/messages/message-template.ts#L203-L246)
- [payload.ts:72-86](file://packages/contracts/src/events/payload.ts#L72-L86)
- [topic.ts:8-16](file://packages/contracts/src/events/topic.ts#L8-L16)

### 云台通道与操作留痕

云台能力由「通道」和「台账」两块组成，HTTP 层用 `deliverPtz` 把两者黏合：先 `ptz.create(... status=QUEUED)` 落意图，再 `channel.deliver()`，最后按**通道是否已配置**决定终态——已配置时按真实回执落 `SENT/FAILED`，未配置时保持 `QUEUED`。

```mermaid
classDiagram
class PtzChannel {
<<interface>>
+boolean configured
+deliver(command) DeliverResult
}
class UnconfiguredPtzChannel {
+configured = false
+deliver() ok=false, 提示接入网关
}
class WebhookPtzChannel {
-string url
-number timeoutMs
+deliver() POST 网关 JSON
}
class PtzRepository {
<<interface>>
+create(command) PtzCommand
+page(tenantId, query) PageResult
+find(tenantId, id) PtzCommand
+settle(tenantId, id, status, message, at) PtzCommand
}
class InMemoryPtzRepository
class SqlPtzRepository
class PtzCommand {
+string id
+string tenantId
+string cameraId
+PtzAction action
+number speed
+PtzStatus status
+string message
+string createdAt
+string deliveredAt
}
PtzChannel <|.. UnconfiguredPtzChannel
PtzChannel <|.. WebhookPtzChannel
PtzRepository <|.. InMemoryPtzRepository
PtzRepository <|.. SqlPtzRepository
PtzRepository --> PtzCommand : "读写"
```

**图表来源**
- [ptz-channel.ts:10-41](file://apps/video-service/src/ptz-channel.ts#L10-L41)
- [ptz.repository.ts:28-33](file://apps/video-service/src/ptz.repository.ts#L28-L33)
- [ptz.repository.ts:35-120](file://apps/video-service/src/ptz.repository.ts#L35-L120)

状态机与留痕口径：

```mermaid
stateDiagram-v2
[*] --> QUEUED : "POST /cameras/{id}/ptz 先写台账"
QUEUED --> QUEUED : "通道未配置(PtzWebhook 缺失)"
QUEUED --> SENT : "网关响应 2xx"
QUEUED --> FAILED : "网关非 2xx 或不可达"
FAILED --> QUEUED : "人工重试且通道未配置"
FAILED --> SENT : "人工重试成功"
SENT --> [*] : "重试入口拒绝(400)"
```

- `settle` 在两种实现中都遵守同一条规则：状态回到 `QUEUED` 时清除 `deliveredAt`（SQL 用 `CASE WHEN $3 = 'QUEUED' THEN NULL`），`SENT/FAILED` 都记投递时间，因此「已尝试投递」这件事本身也留痕。
- 动作白名单为 `LEFT/RIGHT/UP/DOWN/ZOOM_IN/ZOOM_OUT/STOP`（大小写归一后校验），速度可选且必须是 1–10 的整数；不存在的摄像头返回 404。
- 人工重试接口对「已成功的指令」直接拒绝（`SENT` → 400），避免重复转动云台。

**章节来源**
- [ptz-channel.ts:3-41](file://apps/video-service/src/ptz-channel.ts#L3-L41)
- [ptz.repository.ts:5-120](file://apps/video-service/src/ptz.repository.ts#L5-L120)
- [http.ts:127-L157](file://apps/video-service/src/http.ts#L127-L157)
- [http.ts:225-L233](file://apps/video-service/src/http.ts#L225-L233)
- [video-http.spec.ts:79-130](file://apps/video-service/test/video-http.spec.ts#L79-L130)
- [video-repositories.spec.ts:72-100](file://apps/video-service/test/video-repositories.spec.ts#L72-L100)
- [sql-video-repositories.spec.ts:66-84](file://apps/video-service/test/sql-video-repositories.spec.ts#L66-L84)

### 录像留档档案

留档档案回答的是「告警那一刻前后的画面在不在、在哪」，而不是「画面本身」。因此设计上把**档案**与**片源**切开：平台只维护登记与窗口，片段本体依赖 B 类流媒体服务切片上传后回填。

三类留档来源与三种状态：

| 维度 | 取值 | 触发方 | 当前实现说明 |
|---|---|---|---|
| 来源 `source` | `AI_EVENT` | AI 事件落库后自动登记 | 携带 `eventId`（识别事件主键）与 `eventType` |
| 来源 | `MANUAL` | `POST /video/recording-archives` | 人工补登，`eventId/eventType` 为空串 |
| 来源 | `ALERT` | — | 白名单与数据库约束预留值，**当前代码无写入方** |
| 状态 `status` | `PENDING` | 建档即为此值 | 诚实状态：`storageKey`/`playbackUrl` 留空并附提示语 |
| 状态 | `ARCHIVED` | 内部回填 | 必须至少提供存储键或回放地址之一 |
| 状态 | `FAILED` | 内部回填 | 记录流媒体侧失败原因 |

三个端点构成完整闭环：

```mermaid
flowchart TD
A["AI 事件落库成功"] -->|best-effort, 异常仅记日志| B["自动登记 source=AI_EVENT<br/>窗口 = detectedAt ± 前后秒数"]
C["人工补登 POST /video/recording-archives"] -->|摄像头必须存在否则 404| D["登记 source=MANUAL"]
B --> E["video_recording_archives: status=PENDING"]
D --> E
E --> F{"流媒体服务是否接入?"}
F -->|未接入| G["保持 PENDING<br/>不伪造回放地址"]
F -->|已接入并切片完成| H["POST /api/v1/internal/video/recording-archives/{id}/settle<br/>校验 x-internal-token"]
H --> I{"status"}
I -->|ARCHIVED| J["COALESCE 回填 storageKey/playbackUrl<br/>settledAt 落时间"]
I -->|FAILED| K["仅落失败原因, 地址保持原值"]
E --> L["GET /video/recording-archives<br/>按摄像头/地块/来源/状态/事件日期筛选"]
```

**图表来源**
- [http.ts:203-209](file://apps/video-service/src/http.ts#L203-L209)
- [http.ts:162-181](file://apps/video-service/src/http.ts#L162-L181)
- [http.ts:184-197](file://apps/video-service/src/http.ts#L184-L197)
- [recording-archive.repository.ts:57-60](file://apps/video-service/src/recording-archive.repository.ts#L57-L60)

实现细节与两处口径差异（已按源码核实）：

1. **窗口计算**：`archiveWindow(eventAt, preSeconds, postSeconds)` 是纯函数，以事件时刻为原点前后展开；前后秒数必须为 0–600 的整数，与迁移 057 的 `CHECK` 同界。列表查询中 `to` 参数若为纯日期会被扩展为当日 `23:59:59.999`，使「截止日」含当天全部片段。
2. **自动登记是 best-effort**：包在 `try/catch` 内，登记失败只 `console.warn`，**不影响识别事件主链路的 201/202 响应**；自动登记直接使用上报的 `cameraId`/`plotCode`，不做摄像头存在性校验（与人工补登不同）。
3. **回填语义一致**：SQL 侧用 `COALESCE` 保持未提供字段原值，内存侧用 `undefined` 判断跳过赋值，两侧都验证过「只回填存储键时回放地址保持空串」。
4. **实现完整性提示**：`SqlRecordingArchiveRepository` 与内存实现同口径提供，但真实库冒烟用例目前只覆盖 `video_ai_events` 与 `video_ptz_commands` 两张表，留档表尚无对应的真实库用例。
5. **前端呈现**：视频页「录像留档」标签页提供摄像机/来源/状态/事件日期筛选，状态用「待切片 / 已留档 / 切片失败」中文标签并把 `message` 挂在悬浮提示上；页面顶部有明确的说明文案，强调未接入时保持待切片、不伪造回放地址。

**章节来源**
- [recording-archive.repository.ts:1-164](file://apps/video-service/src/recording-archive.repository.ts#L1-L164)
- [057_video_recording_archives.sql:1-36](file://infra/postgres/migrations/057_video_recording_archives.sql#L1-L36)
- [http.ts:89-L113](file://apps/video-service/src/http.ts#L89-L113)
- [http.ts:160-214](file://apps/video-service/src/http.ts#L160-L214)
- [recording-archive.spec.ts:44-L134](file://apps/video-service/test/recording-archive.spec.ts#L44-L134)
- [sql-video-repositories.spec.ts:11-90](file://apps/video-service/test/sql-video-repositories.spec.ts#L11-L90)
- [Index.vue:115-166](file://apps/web/src/views/video/Index.vue#L115-L166)
- [Index.vue:690-692](file://apps/web/src/views/video/Index.vue#L690-L692)

### 回调端点鉴权

`POST /api/v1/video/ai-events` 是机器上报入口，因此走「设备回调凭证优先、用户身份兜底」的双通道策略。HTTP 层只在 `POST` 时声明 `callbackPaths`，并把内部回填路径列入 `publicPaths`：

```mermaid
sequenceDiagram
participant Caller as "算法侧 或 用户"
participant GW as "gateway-service"
participant VS as "video-service authorizeRequest"
participant TEL as "telemetry-service"
Caller->>GW: POST /api/v1/video/ai-events
GW->>GW: 路由规则判定 kind=callback
alt 带 x-device-token
GW->>GW: 定长时间比较 DEVICE_CALLBACK_TOKEN
Note over GW: 凭证无效直接 401, 不回退用户身份
else 无设备凭证
GW->>GW: 解析会话并校验 device:control
end
GW->>VS: 透传身份头转发
VS->>VS: callbackPaths 命中且凭证有效 → 放行
VS->>VS: 否则按 x-user-id + device:control 判定
VS->>TEL: 转发时携带同一 DEVICE_CALLBACK_TOKEN
TEL->>TEL: callbackPaths 校验后落告警
```

**图表来源**
- [authz.ts:86-92](file://apps/gateway-service/src/authz.ts#L86-L92)
- [authz.ts:227-242](file://apps/gateway-service/src/authz.ts#L227-L242)
- [authz.ts:87-102](file://packages/shared/src/authz.ts#L87-L102)
- [http.ts:136-137](file://apps/video-service/src/http.ts#L136-L137)
- [http.ts:140-140](file://apps/video-service/src/http.ts#L140-L140)

鉴权矩阵（服务侧守卫，`AUTH_GUARD_MODE=enforce` 时生效）：

| 请求 | 设备凭证 `x-device-token` | 用户身份要求 | 结果 |
|---|---|---|---|
| `POST /video/ai-events` | 有效 | 不需要 | 放行（算法上报） |
| `POST /video/ai-events` | 无效/缺失 | 需 `device:control` | 有权限放行，否则 403；无身份头 401 |
| `POST /video/ai-events` | 无效/缺失 | 仅 `device:read` | 403（只读不能上报） |
| `GET /video/ai-events` | 不参与 | 需 `device:read` | 查询不因回调放开而匿名可访问 |
| `POST /video/recording-archives` | 不参与 | 需 `device:control` | 人工补登 |
| `POST /internal/video/recording-archives/{id}/settle` | 不参与 | **公开路径（免用户守卫）** | 仅由 `x-internal-token` 定长时间比较决定 |

需要如实说明的两点：

- 守卫的路径匹配按「精确或子路径」实现，因此 `callbackPaths` 声明 `/api/v1/video/ai-events` 会连带覆盖 `POST /api/v1/video/ai-events/{id}/retry`——持有效设备凭证也能调用人工重试；无凭证时该路径仍按 `POST` 回落到 `device:control` 判定。
- 内部回填路径虽在服务守卫里免用户鉴权，但其前缀 `/api/v1/internal/...` 不在网关路由表内，公网不可达，实际由 `INTERNAL_TOKEN` 兜底（缺省值 `agri-internal`，生产必须覆盖）。

**章节来源**
- [authz.ts:16-30](file://packages/shared/src/authz.ts#L16-L30)
- [authz.ts:43-59](file://packages/shared/src/authz.ts#L43-L59)
- [authz.ts:78-102](file://packages/shared/src/authz.ts#L78-L102)
- [http.ts:112-113](file://apps/video-service/src/http.ts#L112-L113)
- [http.ts:135-138](file://apps/video-service/src/http.ts#L135-L138)
- [http.ts:184-187](file://apps/video-service/src/http.ts#L184-L187)
- [authz.ts:45-62](file://apps/gateway-service/src/authz.ts#L45-L62)
- [authz.ts:86-92](file://apps/gateway-service/src/authz.ts#L86-L92)
- [http.ts:32-51](file://apps/gateway-service/src/http.ts#L32-L51)
- [callback-authz.spec.ts:29-75](file://apps/video-service/test/callback-authz.spec.ts#L29-L75)

### 接口清单与配置项

| 方法与路径 | 鉴权 | 成功状态 | 主要校验 | 失败状态 |
|---|---|---|---|---|
| `GET /health` | 公开 | 200 | — | — |
| `GET /api/v1/video/cameras` | `device:read` | 200 | 关键词/地块/状态筛选 | — |
| `GET /api/v1/video/cameras/{id}` | `device:read` | 200 | — | 未命中返回 `data=null` |
| `POST /api/v1/video/cameras/{id}/ptz` | `device:control` | 202 | 动作白名单、速度 1–10 整数 | 400 / 摄像头 404 |
| `GET /api/v1/video/ptz-commands` | `device:read` | 200 | 分页、`cameraId` | 400 |
| `POST /api/v1/video/ptz-commands/{id}/retry` | `device:control` | 200 | 已 `SENT` 拒绝 | 400 / 404 |
| `GET /api/v1/video/recordings` | `device:read` | 200 | 摄像机/地块/时间区间 | — |
| `GET /api/v1/video/recording-archives` | `device:read` | 200 | `source`/`status` 白名单、分页 | 400 |
| `POST /api/v1/video/recording-archives` | `device:control` | 201 | 摄像头存在、`eventAt` 可解析、窗口 0–600、备注 ≤500 | 400 / 404 |
| `POST /api/v1/internal/video/recording-archives/{id}/settle` | `x-internal-token` | 200 | `status∈ARCHIVED/FAILED`；`ARCHIVED` 需带存储键或地址 | 400 / 401 / 404 |
| `POST /api/v1/video/ai-events` | 设备回调凭证 或 `device:control` | 201 转发成功 / 202 转发失败 | 七类白名单、条件必填、等级与置信度 | 400 |
| `GET /api/v1/video/ai-events` | `device:read` | 200 | `forwarded` 仅 true/false、`eventType` 白名单 | 400 |
| `POST /api/v1/video/ai-events/{id}/retry` | 设备回调凭证 或 `device:control` | 200 成功 / 202 仍失败 | 已转发拒绝 | 400 / 404 |
| 其余路径 | — | — | — | 404「接口不存在」 |

统一响应封装为 `{ code, message, data, traceId, timestamp }`，错误码格式 `VIDEO-<httpStatus>`，成功为 `OK`；`x-request-id` 透传为 `traceId`。请求体上限 1 MiB 且必须是 JSON 对象。

环境变量：

| 变量 | 用途 | 缺省值 | 约束 |
|---|---|---|---|
| `SERVICE_MODE` | 是否为 HTTP 模式 | 未设即 demo 模式直接返回 | 必须为 `http` |
| `PORT` | 监听端口（回环地址） | 3009 | — |
| `DB_URL` | 是否启用 SQL 仓储 | 无则内存实现 | 与 `VIDEO_REPOSITORY_MODE` 共同决定 |
| `VIDEO_REPOSITORY_MODE` | 强制内存模式开关 | 非 `memory` 即用 SQL | — |
| `TELEMETRY_BASE_URL` | 遥测收口地址 | `http://127.0.0.1:3004` | 转发与中继共用 |
| `DEVICE_CALLBACK_TOKEN` | 回调共享凭证 | 空（则回调只认用户身份） | 与遥测/网关一致 |
| `PTZ_WEBHOOK_URL` | 摄像机网关地址 | 空 → 未配置通道 | 决定是否 `SENT/FAILED` |
| `VIDEO_AI_RETRY_INTERVAL_MS` | 补投间隔 | 30000 | 正整数 |
| `VIDEO_AI_MAX_RETRIES` | 自动重试上限 | 5 | 正整数；人工重试不受限 |
| `VIDEO_ARCHIVE_PRE_SECONDS` | 留档前置窗口 | 30 | 0–600 整数 |
| `VIDEO_ARCHIVE_POST_SECONDS` | 留档后置窗口 | 60 | 0–600 整数 |
| `INTERNAL_TOKEN` | 内部回填凭证 | `agri-internal` | 生产必须覆盖 |
| `AUTH_GUARD_MODE` | 服务侧守卫开关 | 关闭 | 部署/冒烟置 `enforce` |

**章节来源**
- [http.ts:30-49](file://apps/video-service/src/http.ts#L30-L49)
- [http.ts:107-113](file://apps/video-service/src/http.ts#L107-L113)
- [http.ts:135-235](file://apps/video-service/src/http.ts#L135-L235)
- [main.ts:18-45](file://apps/video-service/src/main.ts#L18-L45)
- [ai-event.ts:71-73](file://apps/video-service/src/ai-event.ts#L71-L73)

## 数据模型

```mermaid
erDiagram
video_ai_events {
TEXT id PK
TEXT tenant_id
TEXT camera_id "非空"
TEXT plot_code
TEXT event_type "七类CHECK, 缺省PEST"
TEXT pest_type "条件非空: 仅PEST必填"
INTEGER level "1/2/3"
DOUBLE confidence "0..1"
TEXT image_file_id "可空"
TIMESTAMPTZ detected_at
TIMESTAMPTZ received_at
BOOLEAN forwarded "缺省false"
INTEGER forward_status
TEXT forward_message
INTEGER retry_count ">=0"
TEXT last_error "可空"
TIMESTAMPTZ forwarded_at
}
video_ptz_commands {
TEXT id PK
TEXT tenant_id
TEXT camera_id
TEXT action "七种动作CHECK"
INTEGER speed "1..10 或空"
TEXT status "QUEUED/SENT/FAILED"
TEXT message
TIMESTAMPTZ created_at
TIMESTAMPTZ delivered_at "QUEUED时清空"
}
video_recording_archives {
TEXT id PK
TEXT tenant_id
TEXT camera_id
TEXT plot_code
TEXT source "AI_EVENT/ALERT/MANUAL"
TEXT event_id "人工补登为空串"
TEXT event_type
TIMESTAMPTZ event_at
INTEGER pre_seconds "0..600 缺省30"
INTEGER post_seconds "0..600 缺省60"
TIMESTAMPTZ started_at
TIMESTAMPTZ ended_at
TEXT storage_key "未回填为空"
TEXT playback_url "未回填为空"
TEXT status "PENDING/ARCHIVED/FAILED"
TEXT message
TEXT note
TIMESTAMPTZ created_at
TIMESTAMPTZ settled_at
}
video_ai_events ||--o| video_recording_archives : "eventId 自动登记"
```

**图表来源**
- [018_video_events.sql:5-36](file://infra/postgres/migrations/018_video_events.sql#L5-L36)
- [048_ai_event_types_message_dispatch.sql:11-24](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql#L11-L24)
- [057_video_recording_archives.sql:11-36](file://infra/postgres/migrations/057_video_recording_archives.sql#L11-L36)

索引设计服务于两条读路径：识别事件列表走 `(tenant_id, received_at DESC, id DESC)`，补投扫描走部分索引 `WHERE forwarded = FALSE`，类型筛选走 `(tenant_id, event_type, received_at DESC)`；云台历史走 `(tenant_id, created_at DESC, id DESC)` 与 `(tenant_id, camera_id)`；留档列表走 `(tenant_id, created_at DESC)` 与 `(camera_id, started_at DESC)`。`video_ai_events.id` 与留档 `event_id` 之间是逻辑关联，未建外键，因此人工补登与历史清理不会被引用约束卡住。

**章节来源**
- [018_video_events.sql:23-24](file://infra/postgres/migrations/018_video_events.sql#L23-L24)
- [048_ai_event_types_message_dispatch.sql:24](file://infra/postgres/migrations/048_ai_event_types_message_dispatch.sql#L24)
- [057_video_recording_archives.sql:32-35](file://infra/postgres/migrations/057_video_recording_archives.sql#L32-L35)

## 依赖分析

```mermaid
graph TD
subgraph "video-service"
H["http.ts"]
AE["ai-event.ts"]
AR["ai-relay.ts"]
AER["ai-event.repository.ts"]
PC["ptz-channel.ts"]
PR["ptz.repository.ts"]
RA["recording-archive.repository.ts"]
end
C["@agri/contracts<br/>AiEventType / ApiResponse / PageResult / EventTopic"]
S["@agri/shared<br/>authorizeRequest / constantTimeEquals / toIsoTimestamp"]
D["@agri/db<br/>PrismaClientLike / PgClientAdapter"]
TEL["telemetry-service HTTP"]
NET["摄像机网关(PTZ_WEBHOOK_URL)"]
PG[("PostgreSQL<br/>video_* 三表")]
H --> AE
H --> AER
H --> AR
H --> PC
H --> PR
H --> RA
AE --> C
AER --> C
AER --> S
AER --> D
AR --> AE
AR --> AER
PC --> PR
RA --> C
RA --> S
RA --> D
H --> C
H --> S
AR -.->|HTTP 转发| TEL
PC -.->|HTTP 投递| NET
AER --> PG
PR --> PG
RA --> PG
```

**图表来源**
- [http.ts:1-15](file://apps/video-service/src/http.ts#L1-L15)
- [ai-event.repository.ts:1-6](file://apps/video-service/src/ai-event.repository.ts#L1-L6)
- [recording-archive.repository.ts:1-3](file://apps/video-service/src/recording-archive.repository.ts#L1-L3)
- [main.ts:1-11](file://apps/video-service/src/main.ts#L1-L11)
- [package.json:12-20](file://apps/video-service/package.json#L12-L20)

耦合与边界：

- 内部依赖是**单向**的：`ai-event.ts` 不反向依赖仓储，`ai-relay.ts` 只依赖事件模块与仓储接口，`http.ts` 是唯一装配点。`VideoHttpOptions` 把仓储、通道、转发函数全部做成可注入参数，测试用桩替换即可覆盖真实投递分支。
- 跨服务耦合仅通过 HTTP 与事件主题间接表达：视频侧不引用遥测/消息代码，消息模板与事件主题统一定义在 `@agri/contracts`，因此「加一类识别事件」只需同步契约枚举 + 迁移 `CHECK` + 模板三处。
- 数据库访问通过 `PrismaClientLike` 的 `$queryRawUnsafe` 抽象（工作区约定的原生查询方式），使内存与 SQL 两套实现共用同一接口签名。

**章节来源**
- [http.ts:114-133](file://apps/video-service/src/http.ts#L114-L133)
- [ai-relay.ts:1-22](file://apps/video-service/src/ai-relay.ts#L1-L22)
- [package.json:12-29](file://apps/video-service/package.json#L12-L29)
- [message-template.ts:427-445](file://packages/contracts/src/messages/message-template.ts#L427-L445)

## 性能考量

- **补投批量与间隔可调**：单轮默认 20 条、间隔 30 秒，配合 `forwarded = FALSE` 的部分索引，扫描成本与积压量相关而非与总量相关；`running` 互斥防止慢转发拖垮定时器造成并发风暴。
- **转发超时是硬约束**：默认 3 秒（`AbortController`），确保算法上报请求不会因为遥测抖动而长时间挂起；遥测不可达时链路立即降级为 202，把耗时让给后台补投。
- **分页上限保护**：列表 `size` 上限 200、`page` 上限 100 万，非法分页参数直接 400，避免深分页被误用为全表扫描；请求体上限 1 MiB 防止大附件直传（影像应走文件服务取 `imageFileId`）。
- **响应复制成本**：内存实现对每条记录 `structuredClone`，保证隔离但增加拷贝开销；生产建议启用 SQL 仓储，`main.ts` 的缺省行为即是「有 `DB_URL` 即用 SQL」。
- **留档自动登记的旁路化**：档案写入包在 `try/catch` 中且不参与响应码，识别主链路时延不被档案表写入放大。
- **索引匹配查询形态**：列表默认按接收/创建时间倒序，与主索引列顺序一致；类型筛选命中迁移 048 新增的 `(tenant_id, event_type, received_at DESC)`。

## 故障排查指南

| 现象 | 可能原因 | 定位线索 |
|---|---|---|
| 上报返回 400「eventType需为 …」 | 类型不在七类白名单，或拼写大小写不符 | 与契约枚举、迁移 048 `CHECK` 对齐 |
| 上报返回 400「缺少虫害类型」 | `eventType=PEST` 且 `pestType` 为空 | 非虫情类型可不报，虫情必填 |
| 上报返回 400「发生等级需为 1、2 或 3」 | `level` 传了 `0/4` 或字符串数字外格式 | 与 SQL `CHECK (level IN (1,2,3))` 同界 |
| 上报返回 202 且 `forwarded=false` | 遥测服务不可达/返回非 2xx | `lastError` 与 `forwardStatus` 记录真实原因，等待补投或人工重试 |
| 记录长期不补投 | `retryCount` 已达自动重试上限 | 用 `GET /video/ai-events?forwarded=false` 查积压，人工重试不受上限限制 |
| 云台指令一直是 `QUEUED` | 未配置 `PTZ_WEBHOOK_URL` | `message` 明确提示通道未配置；接入后重试 |
| 云台指令 `FAILED` | 网关非 2xx 或不可达 | `deliveredAt` 说明「已尝试投递」，按网关日志排查 |
| 留档 `status` 一直 `PENDING`、地址为空 | 流媒体切片服务未接入或未回填 | 属预期状态；切片完成后调用内部 `settle` 接口 |
| 内部回填返回 401 | `x-internal-token` 与 `INTERNAL_TOKEN` 不一致 | 比较为定长时间，任一为空即不等 |
| 内部回填返回 400 | `status` 不是 `ARCHIVED/FAILED`，或 `ARCHIVED` 未带存储键/地址 | 回填只允许终态收敛 |
| 留档列表 400 | `source`/`status`/`page`/`size` 非法 | 白名单与分页校验在查询解析阶段 |
| 人工补登 404 | `cameraId` 不在进程内摄像机台账 | 与自动登记不同，人工入口要求摄像头存在 |
| 上报 401/403 | `AUTH_GUARD_MODE=enforce` 下凭证与权限不匹配 | 设备凭证需 `DEVICE_CALLBACK_TOKEN`；用户身份需 `device:control`；查询需 `device:read` |
| 部署后未落库、重启数据丢失 | 未设 `DB_URL` 或显式 `VIDEO_REPOSITORY_MODE=memory` | 启动日志会打印 `memory demo, not persistent` |

**章节来源**
- [ai-event.ts:32-105](file://apps/video-service/src/ai-event.ts#L32-L105)
- [http.ts:70-113](file://apps/video-service/src/http.ts#L70-L113)
- [http.ts:184-197](file://apps/video-service/src/http.ts#L184-L197)
- [http.ts:200-235](file://apps/video-service/src/http.ts#L200-L235)
- [ptz-channel.ts:15-41](file://apps/video-service/src/ptz-channel.ts#L15-L41)
- [main.ts:18-45](file://apps/video-service/src/main.ts#L18-L45)
- [video-http.spec.ts:37-130](file://apps/video-service/test/video-http.spec.ts#L37-L130)
- [recording-archive.spec.ts:95-134](file://apps/video-service/test/recording-archive.spec.ts#L95-L134)
- [callback-authz.spec.ts:29-75](file://apps/video-service/test/callback-authz.spec.ts#L29-L75)

## 结论

视频服务的新增能力在实现上呈现出高度一致的三条准则，且都能在源码中找到落点：

1. **一条链路、一处收口**。识别结果的告警与消息生成统一归属遥测与消息中心，视频侧通过「按类型分流 + 遥测显式拒收 PEST」双重保证不产生第二条告警路径；契约枚举、迁移 048 的 `CHECK`、消息模板三处共享同一份类型事实，扩展新类型时不会漂移。
2. **先留存、后投递**。识别事件、云台指令、留档档案都是「先落库/建档，再对接外部系统」，并用 `forwarded/retryCount/lastError`、`QUEUED/SENT/FAILED`、`PENDING/ARCHIVED/FAILED` 三组状态如实表达投递真相；网络抖动靠后台补投与人工重试兜底，而不是丢弃数据。
3. **未接入即诚实降级**。云台网关与流媒体切片都是外部依赖，未接入时分别保留 `QUEUED` 与 `PENDING`，响应体明确说明原因且不伪造回放地址/不假装下发成功，前端也以同样的中文语义呈现给用户。

后续可增强的方向（基于当前实现缺口，非既有行为）：摄像机与录像索引仍为进程内常量，留档表暂无真实库冒烟用例，`ALERT` 来源尚为预留枚举值；这三点在依赖真实硬件与 B 类流媒体接入后可一并补齐。

<docs>