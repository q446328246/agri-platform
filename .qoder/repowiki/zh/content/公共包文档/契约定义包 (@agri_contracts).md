# 契约定义包 (@agri/contracts)

<cite>
**本文引用的文件**
- [packages/contracts/package.json](file://packages/contracts/package.json)
- [packages/contracts/src/index.ts](file://packages/contracts/src/index.ts)
- [packages/contracts/src/common/api-constant.ts](file://packages/contracts/src/common/api-constant.ts)
- [packages/contracts/src/common/api-response.ts](file://packages/contracts/src/common/api-response.ts)
- [packages/contracts/src/dto/index.ts](file://packages/contracts/src/dto/index.ts)
- [packages/contracts/src/dto/command.dto.ts](file://packages/contracts/src/dto/command.dto.ts)
- [packages/contracts/src/dto/geo.dto.ts](file://packages/contracts/src/dto/geo.dto.ts)
- [packages/contracts/src/dto/device.dto.ts](file://packages/contracts/src/dto/device.dto.ts)
- [packages/contracts/src/dto/plot.dto.ts](file://packages/contracts/src/dto/plot.dto.ts)
- [packages/contracts/src/dto/season.dto.ts](file://packages/contracts/src/dto/season.dto.ts)
- [packages/contracts/src/enums/domain.enum.ts](file://packages/contracts/src/enums/domain.enum.ts)
- [packages/contracts/src/errors/error-code.ts](file://packages/contracts/src/errors/error-code.ts)
- [packages/contracts/src/errors/error-dto.ts](file://packages/contracts/src/errors/error-dto.ts)
- [packages/contracts/src/events/topic.ts](file://packages/contracts/src/events/topic.ts)
- [packages/contracts/src/events/payload.ts](file://packages/contracts/src/events/payload.ts)
- [packages/contracts/src/events/domain-event.ts](file://packages/contracts/src/events/domain-event.ts)
- [packages/contracts/src/authz/permissions.ts](file://packages/contracts/src/authz/permissions.ts)
- [packages/contracts/src/messages/message-template.ts](file://packages/contracts/src/messages/message-template.ts)
- [packages/contracts/test/message-template.spec.ts](file://packages/contracts/test/message-template.spec.ts)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [消息模板系统](#消息模板系统)
7. [依赖关系分析](#依赖关系分析)
8. [性能与一致性考量](#性能与一致性考量)
9. [故障排查指南](#故障排查指南)
10. [结论](#结论)
11. [附录：使用示例与最佳实践](#附录使用示例与最佳实践)

## 简介
@agri/contracts 是平台微服务间通信的"接口真相来源"，只定义、不实现，也不依赖任何能力包。它以 TypeScript 类型、Zod 校验模式与只读常量对象，统一了 REST 响应信封、分页参数、领域 DTO、领域枚举、分段错误码、权限目录、领域事件主题与载荷，以及**消息模板**这套跨服务契约。

契约包承担三类"口径统一"职责：

- **通信格式一致**：ApiResponse / PageQuery / PageResult / ErrorResponse 与事件信封 DomainEvent，使网关与前端只需实现一次解包逻辑。
- **判定规则一致**：跨端复用同一份真相源，避免各服务自抄清单造成口径分裂。典型如作业指令集合 `JOB_COMMAND_TYPES`（控制侧作业联锁与现场网关电子围栏/离线保护共用）、权限目录 `PERMISSION_CATALOG`（角色页勾选、网关拦截、服务侧守卫、前端路由 meta 共用）、消息模板主题表 `MESSAGE_TEMPLATE_TOPICS`（消息服务偏好目录的唯一来源）。
- **文案与去重一致**：事件转消息的标题、级别与去重键在契约层以纯函数固化，前端展示、运维告警与测试断言依赖同一套结果。

本页只描述契约内容本身；事件的发布、重试与投递行为由事件总线与相关服务文档描述，网关侧的设备凭证鉴权细节归属接入网关文档。

**章节来源**
- [packages/contracts/src/index.ts:1-13](file://packages/contracts/src/index.ts#L1-L13)
- [packages/contracts/src/authz/permissions.ts:1-12](file://packages/contracts/src/authz/permissions.ts#L1-L12)
- [packages/contracts/src/dto/command.dto.ts:1-9](file://packages/contracts/src/dto/command.dto.ts#L1-L9)

## 项目结构
包按职责分层：common（常量与响应信封）、dto（领域数据传输对象，含新增的 command.dto.ts）、enums（共享枚举）、errors（错误码与错误体）、events（主题、事件信封与载荷）、messages（消息模板）、authz（权限目录与判定）。主入口 index.ts 汇总转出这七个分区。

```mermaid
graph TB
A["packages/contracts<br/>主入口 index.ts"] --> B["common<br/>api-constant.ts / api-response.ts"]
A --> C["dto<br/>geo / plot / device / season / command"]
A --> D["enums<br/>domain.enum.ts"]
A --> E["errors<br/>error-code.ts / error-dto.ts"]
A --> F["events<br/>topic.ts / payload.ts / domain-event.ts"]
A --> G["messages<br/>message-template.ts"]
A --> H["authz<br/>permissions.ts"]
P["package.json<br/>exports 与依赖"] --> A
```

**图表来源**
- [packages/contracts/src/index.ts:8-13](file://packages/contracts/src/index.ts#L8-L13)
- [packages/contracts/package.json:9-36](file://packages/contracts/package.json#L9-L36)

**章节来源**
- [packages/contracts/src/index.ts:1-13](file://packages/contracts/src/index.ts#L1-L13)
- [packages/contracts/src/dto/index.ts:1-5](file://packages/contracts/src/dto/index.ts#L1-L5)
- [packages/contracts/package.json:1-49](file://packages/contracts/package.json#L1-L49)

## 核心组件
- **统一响应信封 ApiResponse&lt;T&gt;**：业务状态码、提示语、数据、链路 ID 与服务端毫秒时间戳。
- **分页契约 PageQuery / PageResult&lt;T&gt; / pageQuerySchema**：页码从 1 开始，size 默认 20、上限 200，`pages` 由服务端计算。
- **通用常量**：`API_PREFIX`、`HEADER_REQUEST_ID`、`HEADER_TENANT_ID`。
- **领域 DTO**：`Coordinate`、`GeoPolygon`、`GeoLineString`（管线/电力线/道路线状几何）、`DeviceBrief` 与 `DeviceStatus`、`PlotBrief`、`GridRef`、`CropSeasonBrief`。
- **作业指令契约**：`JOB_COMMAND_TYPES`、`JobCommandType`、`isJobCommandType()`——"哪些指令属于执行类作业"的跨端唯一判定来源。
- **领域枚举**：`PlotStatus`、`DeviceCategory`、`SeasonStatus`、`TelemetryMetric`、`AiEventType`（视频 AI 七类事件）、`MachineType`（线路适用机型白名单六码）。
- **分段错误码**：`ErrorCode`（含地块合并不相邻 `PLOT-409-003`）、`httpStatusFromErrorCode()`、`ErrorResponse`。
- **权限契约**：`PERMISSION_CATALOG` 分组目录、`PermissionCode` 联合类型（新增 `weather:sync`、`decision:knowledge`、`tractor:read`、`tractor:write`、`system:backup`、`system:data`、`system:monitor`）、由目录派生的 `PERMISSION_CODES`、`isPermissionCode()`、`hasPermission()` 与 `x-permissions` 头编解码。
- **领域事件**：`EventTopic`（14 个主题，含 `telemetry.ai.detected`、`control.fertilization.finished`、`control.command.timeout`、`platform.service.down`、`platform.service.recovered`、`decision.prediction.alert`、`tractor.safety.event`）、`EVENT_TOPIC_VALUES`、事件信封 `DomainEvent` 与 `eventEnvelopeSchema`、各主题载荷接口。
- **消息模板系统**：`MessageType`、`MessageLevel`、`MESSAGE_LEVEL_RANK`、`MessageDraft`、`MessageTemplate<T>`、`MESSAGE_TEMPLATES`（11 个主题）、`MESSAGE_TEMPLATE_TOPICS`、`isMessageTemplateTopic()`、`buildMessageDraft()`。

**章节来源**
- [packages/contracts/src/common/api-response.ts:10-56](file://packages/contracts/src/common/api-response.ts#L10-L56)
- [packages/contracts/src/dto/command.dto.ts:10-16](file://packages/contracts/src/dto/command.dto.ts#L10-L16)
- [packages/contracts/src/enums/domain.enum.ts:10-85](file://packages/contracts/src/enums/domain.enum.ts#L10-L85)
- [packages/contracts/src/errors/error-code.ts:9-55](file://packages/contracts/src/errors/error-code.ts#L9-L55)
- [packages/contracts/src/authz/permissions.ts:20-125](file://packages/contracts/src/authz/permissions.ts#L20-L125)
- [packages/contracts/src/events/topic.ts:7-28](file://packages/contracts/src/events/topic.ts#L7-L28)
- [packages/contracts/src/messages/message-template.ts:30-102](file://packages/contracts/src/messages/message-template.ts#L30-L102)

## 架构总览
@agri/contracts 作为契约层被网关、各微服务与两个前端共同消费：网关依据 `API_PREFIX` 路由并透传请求头、用权限码决定放行；服务侧遵循 ApiResponse 与 PageQuery/PageResult，用错误码表达失败语义，用 `EventTopic` 与载荷接口发布/消费领域事件；消息服务用契约模板渲染消息；平台服务与 Web/移动端路由共用同一份权限码。

```mermaid
graph TB
subgraph "调用方"
GW["网关 gateway-service"]
FE["Web / 移动端"]
end
subgraph "契约层 @agri/contracts"
C_API["ApiResponse / PageQuery / PageResult"]
C_CONST["API_PREFIX / 请求头常量"]
C_DTO["DTO：几何 / 设备 / 地块 / 作物季"]
C_JOB["JOB_COMMAND_TYPES / isJobCommandType"]
C_ENUM["枚举：AiEventType / MachineType 等"]
C_ERR["ErrorCode / httpStatusFromErrorCode"]
C_AUTHZ["PERMISSION_CATALOG / hasPermission"]
C_EVT["EventTopic / 事件载荷"]
C_MSG["MESSAGE_TEMPLATES / buildMessageDraft"]
end
subgraph "微服务"
CS["control-service"]
IOT["iot-service"]
MS["message-service"]
PS["platform-service"]
S1["其他业务服务"]
end
FE --> GW
GW --> |REST /api/v1/*| S1
GW --> C_CONST
GW --> C_AUTHZ
FE --> C_AUTHZ
CS --> C_JOB
IOT --> C_JOB
S1 --> C_API
S1 --> C_DTO
S1 --> C_ENUM
S1 --> C_ERR
S1 --> C_EVT
MS --> C_MSG
MS --> C_EVT
PS --> C_AUTHZ
PS --> C_ERR
```

[本图为概念性架构图，未直接映射具体源码文件]

**章节来源**
- [packages/contracts/src/common/api-constant.ts:1-8](file://packages/contracts/src/common/api-constant.ts#L1-L8)
- [packages/contracts/src/authz/permissions.ts:17-125](file://packages/contracts/src/authz/permissions.ts#L17-L125)
- [packages/contracts/src/messages/message-template.ts:446-470](file://packages/contracts/src/messages/message-template.ts#L446-L470)

## 详细组件分析

### 统一响应与分页
- `ApiResponse<T>`：`code` 为业务状态码（`"OK"` 或 ErrorCode 取值），`message` 为用户提示，`data` 为业务数据或 null，`traceId` 与请求头 `x-request-id` 一致，`timestamp` 为服务端毫秒时间戳。
- `PageQuery`：`page` 从 1 开始（越界返回空列表而非报错）、`size` 默认 20 上限 200、`sortBy` 需为接口文档白名单字段、`order` 为 `asc|desc`。
- `PageResult<T>`：`items`、`total`、`page`、`size`、`pages`（服务端计算，避免前端重复推导）。
- `pageQuerySchema`：Zod 校验模式，`page`/`size` 使用 `z.coerce` 兼容字符串入参并给默认值。
- `PAGE_DEFAULT_SIZE=20`、`PAGE_MAX_SIZE=200`。

```mermaid
flowchart TD
Start(["进入接口"]) --> Parse["解析查询参数"]
Parse --> Validate["Zod 校验 pageQuerySchema"]
Validate --> Valid{"校验通过?"}
Valid --> |否| Err["返回 ApiResponse 失败 + 错误码"]
Valid --> |是| Query["执行分页查询"]
Query --> Build["构造 PageResult"]
Build --> Wrap["封装 ApiResponse"]
Wrap --> End(["返回响应"])
```

**图表来源**
- [packages/contracts/src/common/api-response.ts:49-60](file://packages/contracts/src/common/api-response.ts#L49-L60)

**章节来源**
- [packages/contracts/src/common/api-response.ts:10-60](file://packages/contracts/src/common/api-response.ts#L10-L60)

### 通用常量与请求头
- `API_PREFIX = "/api/v1"`：统一 REST 前缀，网关据此路由。
- `HEADER_REQUEST_ID = "x-request-id"`：链路标识，网关生成后透传下游，并回显到 `ApiResponse.traceId`。
- `HEADER_TENANT_ID = "x-tenant-id"`：租户标识，认证服务签发并透传。

**章节来源**
- [packages/contracts/src/common/api-constant.ts:1-8](file://packages/contracts/src/common/api-constant.ts#L1-L8)

### 领域数据传输对象（DTO）
`dto/index.ts` 汇总转出 geo、plot、device、season、command 五个 DTO 文件，主入口按 `./dto` 分区对外暴露。

- `Coordinate`：`lng` 经度、`lat` 纬度，十进制度。
- `GeoPolygon`：`type` 固定 `"Polygon"`，`coordinates` 为坐标环数组（首环外环、其余内环，每环首尾闭合），`srid` 平台统一 4490。
- `GeoLineString`：**线状几何，用于灌水管线、施肥管路、电力线与道路**。`type` 固定 `"LineString"`，`coordinates` 为按走向排列的折点 `[经度, 纬度]`，`srid` 同为 4490。地块服务的设施线台账（几何、长度估算、模板复制）以该接口作为跨端几何类型。
- `DeviceBrief`：`deviceId`、`deviceCode`、`category`（取值来自 `DeviceCategory`）、`online`、`lastSeenAt`；另有 `DeviceStatus = "ONLINE" | "OFFLINE" | "UNKNOWN"` 表达三态在线口径。
- `PlotBrief`：`parcelId`、`parcelCode`、`parcelName`、`areaMu`、`fertilityLevel`（1–5，越大越肥）、`status`（取值来自 `PlotStatus`）。
- `GridRef`：`gridCode`、`parcelId`、`rowNo`、`colNo`。
- `CropSeasonBrief`：`seasonId`、`seasonCode`、`parcelId`、`cropCode`、`sowDate`（YYYY-MM-DD）、`growthStage`、`status`（取值来自 `SeasonStatus`）。

线路台账除几何之外的业务属性（宽度、限速、适用机型白名单、启用停用、模板标记）中，**机型白名单的取值集合由契约枚举 `MachineType` 固化**，几何结构由 `GeoLineString` 固化，两者共同构成管线跨端口径。

```mermaid
classDiagram
class Coordinate {
+number lng
+number lat
}
class GeoPolygon {
+"Polygon" type
+number[][] coordinates
+number srid
}
class GeoLineString {
+"LineString" type
+number[][] coordinates
+number srid
}
class DeviceBrief {
+string deviceId
+string deviceCode
+string category
+boolean online
+string lastSeenAt
}
class PlotBrief {
+string parcelId
+string parcelCode
+string parcelName
+number areaMu
+number fertilityLevel
+number status
}
class CropSeasonBrief {
+string seasonId
+string seasonCode
+string parcelId
+string cropCode
+string sowDate
+string growthStage
+number status
}
GeoPolygon <.. GeoLineString : 同一 srid 4490 口径
```

**图表来源**
- [packages/contracts/src/dto/geo.dto.ts:1-26](file://packages/contracts/src/dto/geo.dto.ts#L1-L26)
- [packages/contracts/src/dto/device.dto.ts:1-13](file://packages/contracts/src/dto/device.dto.ts#L1-L13)
- [packages/contracts/src/dto/plot.dto.ts:1-21](file://packages/contracts/src/dto/plot.dto.ts#L1-L21)
- [packages/contracts/src/dto/season.dto.ts:1-13](file://packages/contracts/src/dto/season.dto.ts#L1-L13)

**章节来源**
- [packages/contracts/src/dto/index.ts:1-5](file://packages/contracts/src/dto/index.ts#L1-L5)
- [packages/contracts/src/dto/geo.dto.ts:1-26](file://packages/contracts/src/dto/geo.dto.ts#L1-L26)

### 作业指令集合：跨端单一真相源
`dto/command.dto.ts` 定义"执行类作业指令"清单：

- `JOB_COMMAND_TYPES = ["IRRIGATION", "FERTILIZATION", "SEEDING", "TILLAGE", "WEEDING"]`（`as const`，同时派生 `JobCommandType` 联合类型）。
- `isJobCommandType(type: string): boolean` 做运行期判定。

该清单同时被控制侧与现场侧引用：control-service 在指令下发入口用它决定是否触发作业联锁（同一设备同时只允许一条在途作业指令），iot-service 现场网关用它判断哪些指令受电子围栏与离线保护约束。契约注释明确指出：两侧各抄一份清单就会出现两套口径，因此清单归入契约层。

需要区分的是：**指令状态机的生命周期码（如已确认、暂停、完成、已取消等）不在契约包内定义**，而由控制服务台账与数据库 CHECK 约束维护；契约层只固化"是不是作业指令"这一跨端判定，以及超时事件载荷中的指令类型取值域。

```mermaid
flowchart TD
Cmd["指令 type 字符串"] --> Call["isJobCommandType(type)"]
Call --> |命中 JOB_COMMAND_TYPES| Job["执行类作业"]
Call --> |未命中| Ctrl["控制/提醒类指令"]
Job --> Interlock["控制侧：作业联锁判定"]
Job --> Guard["现场网关：电子围栏 / 离线保护判定"]
```

**图表来源**
- [packages/contracts/src/dto/command.dto.ts:10-16](file://packages/contracts/src/dto/command.dto.ts#L10-L16)

**章节来源**
- [packages/contracts/src/dto/command.dto.ts:1-17](file://packages/contracts/src/dto/command.dto.ts#L1-L17)
- [packages/contracts/src/dto/index.ts:5](file://packages/contracts/src/dto/index.ts#L5)

### 领域枚举
枚举以 `as const` 只读对象导出，并同步导出 `XxxValue` 值联合类型，便于前端下拉选项与标签映射。规则：已发布数值不得改变语义，新增取值属兼容变更，消费侧须对未知取值容错。

| 枚举 | 取值 | 用途 |
| --- | --- | --- |
| `PlotStatus` | 1 Normal / 2 Idle / 3 Reclaiming / 4 Closed | 地块状态 |
| `DeviceCategory` | SOIL_SENSOR、WEATHER_STATION、CAMERA、IRRIGATION_VALVE、FERTILIZER_MACHINE、DRONE | 设备类别 |
| `SeasonStatus` | 1 Planned … 5 Closed | 作物季状态 |
| `TelemetryMetric` | soil.temperature/moisture/ec/ph、air.temperature/rainfall/wind.direction | 遥测指标编码 |
| `AiEventType` | PEST、PERSON_INTRUSION、MACHINE_STATUS、FLOOD、LODGING、FIRE、SMOKE | 视频 AI 识别事件类型，与数据库事件表 CHECK 白名单同步；PEST 走虫情链路（pestType 必填），其余类型 pestType 可空 |
| `MachineType` | TRACTOR、HARVESTER、DRONE、FERTILIZER_MACHINE、TRANSPORT、OTHER | 设施线路适用机型白名单，台账登记与筛选共用同一套编码 |

**章节来源**
- [packages/contracts/src/enums/domain.enum.ts:1-85](file://packages/contracts/src/enums/domain.enum.ts#L1-L85)

### 分段错误码
格式为 `域缩写 - 分类码 - 序号`（全大写、连字符分隔）：网关只读第二段决定响应状态，运维只读第一段定位责任服务。错误码一经发布不得改含义，废弃项保留定义并标注停用。

主要分段（节选）：

- 系统域：`SYS-400-001`、`SYS-404-001`、`SYS-409-001`、`SYS-500-001`、`SYS-503-001`。
- 认证授权域：`AUTH-401-001`、`AUTH-403-001`。
- 地块域：`PLOT-404-001`、`PLOT-409-001`、**`PLOT-409-003`（`PLOT_MERGE_NOT_ADJACENT`）**、`PLOT-422-001`、`PLOT-422-002`。其中 `PLOT-409-003` 用于"合并所选地块没有连成一片（边界间隙超过合并相邻容差）"，被拒时返回分组信息提示分成几组；地块服务合并入口以该码作为冲突响应。
- 设备接入域：`IOT-404-001`、`IOT-409-001`、`IOT-408-001`；物联感知域：`TELE-422-001`、`TELE-429-001`；决策域：`DEC-422-001`；作业调度域：`OPS-409-001`；控制域：`CTL-408-001`；核算域：`FIN-422-001`；溯源域：`TRC-404-001`。

`httpStatusFromErrorCode(code)` 取第二段整数作为 HTTP 状态（`OK`→200，非法段回落 500）；`ErrorResponse` 在失败响应中承载 `code`、`message`、可选 `details` 字段级校验明细、`traceId` 与 `timestamp`。

**章节来源**
- [packages/contracts/src/errors/error-code.ts:1-67](file://packages/contracts/src/errors/error-code.ts#L1-L67)
- [packages/contracts/src/errors/error-dto.ts:1-11](file://packages/contracts/src/errors/error-dto.ts#L1-L11)

### 权限目录与判定
权限是平台级契约：角色页面勾选、网关拦截、服务侧守卫与前端菜单依赖同一份编码，目录放在契约包并只做纯函数判定。命名规则 `<领域>:<动作>`，`*` 代表全部、`领域:*` 代表该领域全部动作。

`PERMISSION_CATALOG` 共 8 个分组，本轮新增拖拉机作业与系统及治理权限码：

| 分组 | 权限码 |
| --- | --- |
| 一张图 | `dashboard:read` |
| 地块与基础信息 | `plot:read`、`plot:write` |
| 感知与气象 | `telemetry:read`、`telemetry:write`、`weather:read`、**`weather:sync`（管理员强制同步和风天气）** |
| 设备与作业 | `device:read`、`device:control`、`operation:read`、`operation:write`、**`tractor:read`（查询拖拉机作业）**、**`tractor:write`（下发拖拉机作业）** |
| 智能决策 | `decision:read`、`decision:write`、**`decision:knowledge`（维护农艺知识库）** |
| 核算与溯源 | `finance:read`、`finance:write`、`trace:read`、`trace:write` |
| 消息中心 | `message:read`、`message:write` |
| 系统管理 | `system:user`、`system:role`、`system:audit`、**`system:backup`（管理备份与恢复）**、**`system:data`（管理数据字典与资产目录）**、**`system:monitor`（运维监控与告警）** |

派生与判定函数：

- `PermissionCode` 联合类型逐码列举上述编码，为类型层提供白名单。
- `PERMISSION_CODES` **由 `PERMISSION_CATALOG` 做 `flatMap` 派生**，不重复维护列表，新增码只改目录；契约单测断言两者完全一致。
- `isPermissionCode(value)` 判断编码是否登记在目录内（未登记编码会被角色接口拒绝）。
- `hasPermission(granted, required)` 支持 `*` 与 `领域:*` 通配，空必填项直接放行，空授予列表视为无权限；管理员固定持有 `ALL_PERMISSIONS`，因此新码对其自动生效。
- `parsePermissionHeader` / `serializePermissions` 负责 `x-permissions` 头的解析与编码（去重、去空），`mergePermissions` 合并直接授予与角色权限并保留首次出现顺序。

拖拉机作业新增 `tractor:read`、`tractor:write` 两个权限码，与现有 `operation:*` 形成互补：`operation:` 面向农事任务流转，`tractor:` 面向拖拉机专项作业查询与下发，二者语义拆分后权限矩阵更清晰。`system:backup`、`system:data`、`system:monitor` 将原分散在各业务域的后台功能收敛到系统管理分组，供平台管理员与运维人员统一管控。

```mermaid
flowchart TD
Catalog["PERMISSION_CATALOG 分组目录"] -->|flatMap 派生| Codes["PERMISSION_CODES"]
Catalog -->|逐码列举| Union["PermissionCode 联合类型"]
Codes --> Check["isPermissionCode()"]
Granted["授予列表（用户 + 角色）"] --> Merge["mergePermissions()"]
Merge --> Head["serializePermissions() → x-permissions"]
Head --> Parse["parsePermissionHeader()"]
Parse --> Judge["hasPermission(granted, required)"]
Judge --> |通配 *| Allow["放行"]
Judge --> |领域:* 前缀匹配| Allow
Judge --> |未命中| Deny["拒绝：AUTH-403-001"]
```

**图表来源**
- [packages/contracts/src/authz/permissions.ts:20-125](file://packages/contracts/src/authz/permissions.ts#L20-L125)

**章节来源**
- [packages/contracts/src/authz/permissions.ts:1-126](file://packages/contracts/src/authz/permissions.ts#L1-L126)

### 领域事件主题与载荷
主题字符串只在 `events/topic.ts` 定义，服务侧一律引用常量而非字面量；命名格式为"业务对象 + 动作 + 过去式"，前缀为生产者所属服务名。当前 `EventTopic` 共 14 个主题，本轮扩展两个新主题：

| 常量 | 主题串 | 生产者语义 |
| --- | --- | --- |
| `DecisionPredictionAlert` | `decision.prediction.alert` | 预测结果达到预警或严重级别，提示提前处置而非等越限再补 |
| `TractorSafetyEvent` | `tractor.safety.event` | 拖拉机作业安全验证事件，包括围栏越界、RTK 质量劣化、通信失联、急停、轨迹偏离及作业前预检失败 |
| `TelemetryAiDetected` | `telemetry.ai.detected` | 非虫情类视频 AI 识别确认（人员闯入 / 农机状态 / 涝情 / 倒伏 / 火情 / 烟雾） |
| `ControlFertilizationFinished` | `control.fertilization.finished` | 施肥指令 DONE 回执结单 |
| `ControlCommandTimeout` | `control.command.timeout` | 指令超时未回执，系统自动收口为失败 |
| `PlatformServiceDown` | `platform.service.down` | 巡检发现服务或基础设施异常达到告警阈值 |
| `PlatformServiceRecovered` | `platform.service.recovered` | 异常目标恢复，撤销对应告警 |

`EventTopicValue` 为主题联合类型，`EVENT_TOPIC_VALUES` 由 `Object.values(EventTopic)` 派生，供网关与运维侧遍历。

事件信封 `DomainEvent` 与 `eventEnvelopeSchema` 将路由/追踪字段（`eventId`、`topic`、`version`、`occurredAt`、`producer`、`tenantId`、`traceId`）与业务 `payload` 分离，便于统一处理序列化、幂等与重试；载荷结构变更时递增 `version`。

载荷演进规则：载荷以地块标识为关联主键，只做追加式演进——新增字段必须可选，删除字段或改类型属破坏性变更。本轮相关载荷要点：

- `PredictionAlertPayload`（新增）：`parcelId`、`seasonId`、`metric`（`PredictionMetric`：SOIL_MOISTURE 墒情趋势 / PEST_RISK 虫害风险 / YIELD 产量估算）、`level`（仅 WARNING/CRITICAL，正常与 INSUFFICIENT_DATA 不扰人）、`predictedValue`（单位随 metric：百分数/分值/kg·亩⁻¹）、可选 `threshold`、方向 `direction`（below/above，无阈值指标缺省）、`predictedAt` 预测时点、`horizonHours` 距预测起点小时数、`basis` 推算依据说明。
- `TractorSafetyEventPayload`（新增）：`parcelId`、`deviceId`、`kind`（PRECHECK_FAIL 作业前预检失败 / GEOFENCE_BREACH 围栏越界 / RTK_QUALITY RTK 质量劣化 / COMM_LOSS 通信失联 / ESTOP 急停 / TRAJECTORY_DEVIATION 轨迹跟随偏离）、`level`（WARNING/CRITICAL，安全事件一律走 ALERT）、可选 `lng`/`lat` 触发位置、`occurredAt`。
- `AiDetectedPayload`：`parcelId`、`cameraId`（去重与现场定位用）、`eventType`（取值来自 `AiEventType`，`PEST` 不走本载荷而沿用 `PestDetectedPayload`）、`level`（1/2/3）、`confidence`（0–1）、可选 `imageFileId`、`detectedAt`。
- `ThresholdBreachedPayload`：**新增可选 `areaMu`**——发布越限事件时由遥测侧从地块台账带出，控制侧据此现算越限补灌的执行包络；取不到则该字段缺省，补灌仍需人工确认作业量。原有字段为 `metric`（取值来自 `TelemetryMetric`）、`value`、`threshold`、`direction`、可选 `gridCode`、`occurredAt`。
- `FertilizationFinishedPayload`：与灌溉结单同构——`commandId`（重复投递按它去重）、`parcelId`（未绑定地块为空串）、`deviceId`、可选 `fertilizerKg` 与 `fertilizerSource`（`DEVICE` 设备实测 / `PLAN` 按分区面积与配比现算）、必填 `durationMin` 与 `durationSource`（`DEVICE` / `RUNTIME` 按"设备接收或下发 → 结单"现算）、`finishedAt`、可选 `prescriptionId`（人工下发的指令没有处方，缺省即不参与处方效果回流）。用量与时长都区分实测与推算，两样都拿不到就缺省，不编一个数。
- `CommandTimeoutPayload`：`commandId`、`parcelId`、`deviceId`、`commandType`（与下发时同一口径的十一码：SEEDING、IRRIGATION、WEEDING、FERTILIZATION、ESTOP、PAUSE、RESUME、RETURN_HOME、POWER_OFF、TOLL 系工具切换 TOOL_SWITCH、TILLAGE）、`pendingMin`（现算，不写死）、`timeoutMin`、`failedAt`。
- `ServiceDownPayload` / `ServiceRecoveredPayload`：`target`（服务名或 postgres/minio 等基础设施名）、`targetKind`（SERVICE/INFRA）、`label`、`alertKind`（`MonitorAlertKind`：SERVICE_DOWN / SERVICE_SLOW / INFRA_DOWN）、`reason`、可选 `latencyMs`（不可用时缺省）、`consecutiveFailures`、`occurredAt`；恢复事件另带可选 `downtimeMs`（无法推算时缺省），二者成对出现。
- `PrescriptionIssuedPayload` 的 `areaMu` 与明细 `PrescriptionItem.areaMu`/`targetMm`：控制侧把单条明细翻译成执行分区、现算阀门开启时长的面积与定额口径；明细面积缺省时可回落事件带出的地块台账面积，两者都没有就不执行——不猜面积。

```mermaid
classDiagram
class DomainEvent {
+string eventId
+EventTopicValue topic
+number version
+string occurredAt
+string producer
+string tenantId
+string traceId
+unknown payload
}
class PredictionAlertPayload {
+string parcelId
+string seasonId
+string metric
+"WARNING"|"CRITICAL" level
+number predictedValue
+string unit
+number threshold
+string direction
+string predictedAt
+number horizonHours
+string basis
}
class TractorSafetyEventPayload {
+string parcelId
+string deviceId
+"PRECHECK_FAIL"|"GEOFENCE_BREACH"|"RTK_QUALITY"|"COMM_LOSS"|"ESTOP"|"TRAJECTORY_DEVIATION" kind
+"WARNING"|"CRITICAL" level
+string message
+number lng
+number lat
+string occurredAt
}
class AiDetectedPayload {
+string parcelId
+string cameraId
+AiEventTypeValue eventType
+number level
+number confidence
+string imageFileId
+string detectedAt
}
class FertilizationFinishedPayload {
+string commandId
+string parcelId
+string deviceId
+number fertilizerKg
+string fertilizerSource
+number durationMin
+string durationSource
+string finishedAt
+string prescriptionId
}
class CommandTimeoutPayload {
+string commandId
+string parcelId
+string deviceId
+string commandType
+number pendingMin
+number timeoutMin
+string failedAt
}
class ServiceDownPayload {
+string target
+string targetKind
+string label
+MonitorAlertKind alertKind
+string reason
+number latencyMs
+number consecutiveFailures
+string occurredAt
}
class ServiceRecoveredPayload {
+string target
+string targetKind
+string label
+number downtimeMs
+string occurredAt
}
class ThresholdBreachedPayload {
+string parcelId
+string metric
+number value
+number threshold
+string direction
+string gridCode
+number areaMu
+string occurredAt
}
DomainEvent --> PredictionAlertPayload : payload
DomainEvent --> TractorSafetyEventPayload : payload
DomainEvent --> AiDetectedPayload : payload
DomainEvent --> FertilizationFinishedPayload : payload
DomainEvent --> CommandTimeoutPayload : payload
DomainEvent --> ServiceDownPayload : payload
DomainEvent --> ServiceRecoveredPayload : payload
DomainEvent --> ThresholdBreachedPayload : payload
```

**图表来源**
- [packages/contracts/src/events/topic.ts:7-28](file://packages/contracts/src/events/topic.ts#L7-L28)
- [packages/contracts/src/events/domain-event.ts:10-30](file://packages/contracts/src/events/domain-event.ts#L10-L30)
- [packages/contracts/src/events/payload.ts:72-87](file://packages/contracts/src/events/payload.ts#L72-L87)
- [packages/contracts/src/events/payload.ts:145-198](file://packages/contracts/src/events/payload.ts#L145-L198)
- [packages/contracts/src/events/payload.ts:218-234](file://packages/contracts/src/events/payload.ts#L218-L234)
- [packages/contracts/src/events/payload.ts:247-275](file://packages/contracts/src/events/payload.ts#L247-L275)

**章节来源**
- [packages/contracts/src/events/topic.ts:1-29](file://packages/contracts/src/events/topic.ts#L1-L29)
- [packages/contracts/src/events/payload.ts:1-290](file://packages/contracts/src/events/payload.ts#L1-L290)
- [packages/contracts/src/events/domain-event.ts:1-40](file://packages/contracts/src/events/domain-event.ts#L1-L40)

## 消息模板系统
### 设计目标
事件消费生成的消息，其文案与去重规则属于平台级契约而不是某个服务的实现细节：前端展示、运维告警与测试断言依赖同一套标题与级别。因此模板放在契约包里，只做纯函数渲染，不依赖任何能力包，也不负责落库。

### 核心概念
- `MessageType`：`ALERT`（告警待处置）/ `NOTICE`（通知仅提醒）。
- `MessageLevel`：`INFO` / `WARNING` / `CRITICAL`；`MESSAGE_LEVEL_RANK` 为 1/2/3，用于订阅偏好的最低级别过滤。
- `MessageTemplateContext`：`eventId` 与 `occurredAt`，载荷内没有业务时间时作为回落。
- `MessageDraft`：`type`、`level`、`title`、`content`、`plotCode`、`occurredAt`、`dedupeKey`（同租户内唯一），消费侧直接落库。
- `MessageTemplate<T>`：`topic`、`label`（订阅偏好里的展示名）、`type`、`render(payload, context)`。

### 内置模板目录（`MESSAGE_TEMPLATES`，11 个主题）
| 主题 | 标签 | 类型/级别规则 | 去重键口径 |
| --- | --- | --- | --- |
| `telemetry.threshold.breached` | 遥测越限告警 | ALERT；风速异常升 CRITICAL，其余 WARNING | 地块 + 指标 + 方向 + 小时 |
| `telemetry.pest.detected` | 虫情识别告警 | level≥2 为 ALERT（3 级 CRITICAL、2 级 WARNING），1 级 NOTICE/INFO | 地块 + 虫害类型 + 等级 + 小时 |
| `telemetry.ai.detected` | AI 识别告警 | 农机状态为 NOTICE/INFO；其余 level≥2 为 ALERT/WARNING，火情与烟雾的 3 级 CRITICAL | 地块 + 摄像头 + 类型 + 小时 |
| `decision.prescription.issued` | 处方生成通知 | NOTICE/INFO，取首项建议作摘要 | 主题 + 事件 ID |
| `decision.prediction.alert` | 预测预警 | ALERT，级别随预测等级 | 地块 + 指标 + 预测时点小时 |
| `tractor.safety.event` | 拖拉机安全告警 | ALERT，所有安全事件统一按告警，按「地块 + 设备 + 类型 + 小时」聚合 | 地块 + 设备 + 类型 + 小时 |
| `plot.plot.created` | 地块建档通知 | NOTICE/INFO，土壤编码未登记回落「未登记」 | 主题 + 事件 ID |
| `control.command.timeout` | 指令超时未回执 | ALERT；急停/断电为 CRITICAL（意味着没人确认设备停下来），其余 WARNING | 主题 + 指令 ID |
| `control.irrigigation.finished`* | 灌溉执行完成 | NOTICE/INFO | 主题 + 指令 ID |
| `control.fertilization.finished` | 施肥执行完成 | NOTICE/INFO | 主题 + 指令 ID |
| `platform.service.down` | 运维监控告警 | ALERT；响应过慢 WARNING，不可用 CRITICAL；不绑定地块（`plotCode` 为空串） | 目标 + 触发时间 |
| `platform.service.recovered` | 运维恢复通知 | NOTICE/INFO，与告警成对；持续时长按分钟取整且至少 1 | 目标 + 触发时间 |

\* 实际常量为 `control.irrigation.finished`（`EventTopic.ControlIrrigationFinished`）。

本轮新增两个模板：

| 模板 | 来源载荷 | 渲染要点 |
| --- | --- | --- |
| `predictionAlertTemplate` | `DecisionPredictionAlertPayload` | 取 `PREDICTION_METRIC_LABELS`（SOIL_MOISTURE/土壤墒情、PEST_RISK/虫害风险、YIELD/产量）显示中文名；有阈值时附带"判定阈值 X"；`predictedAt` 缺失回落上下文 `occurredAt`；去重键不含事件 ID，同一预测窗口内数值小幅波动只提醒一次。 |
| `tractorSafetyTemplate` | `TractorSafetyEventPayload` | 取 `TRACTOR_SAFETY_LABELS`（预检失败/围栏越界/RTK 质量劣化/通信失联/急停/轨迹偏离）；`level` 始终提升为 CRITICAL 的安全告警；若携带 `lng`/`lat` 则写入"发生位置 (经纬度)"，否则只显示"未定位"；同一小时内同类事件只提醒一次。 |

结单类文案强调来源诚实：用水量/施肥量与时长都标注来源，`DEVICE` 写"设备实测"，`PLAN` 写"按分区方案推算"或"按配方与面积推算"，`RUNTIME` 写"按回执时间推算"，数值完全无从得出时明说"用水量未上报""施肥量未上报"，不拿估算冒充实测。

### 渲染与注册
```mermaid
flowchart TD
Event["领域事件（topic + payload + context）"] --> Guard{"isMessageTemplateTopic(topic)"}
Guard --> |未登记| Null["返回 null，消费侧跳过"]
Guard --> |已登记| Pick["MESSAGE_TEMPLATES[topic].render"]
Pick --> Draft["MessageDraft：标题 / 级别 / 文案 / 去重键"]
Draft --> Store["消息服务落库与偏好过滤"]
Draft --> Pref["订阅偏好目录：MESSAGE_TEMPLATE_TOPICS"]
```

`buildMessageDraft` 直接按主题从模板目录取渲染函数，注册即生效，不会出现"模板已注册、渲染分支漏加主题"导致消息静默丢失的情况。`MESSAGE_TEMPLATE_TOPICS` 与 `MessageTemplateTopic` 由注册表键派生，是消息服务订阅偏好目录的唯一来源——偏好项数量随主题数自适应，新增主题无需再改服务侧写死清单。14 个主题中 `iot.device.offline`、`operation.task.completed`、`finance.cost.accrued` 未登记模板，渲染返回 null。

**图表来源**
- [packages/contracts/src/messages/message-template.ts:446-470](file://packages/contracts/src/messages/message-template.ts#L446-L470)

**章节来源**
- [packages/contracts/src/messages/message-template.ts:1-507](file://packages/contracts/src/messages/message-template.ts#L1-L507)
- [packages/contracts/src/events/topic.ts:7-22](file://packages/contracts/src/events/topic.ts#L7-L22)

### 契约测试钉住的行为
`test/message-template.spec.ts` 把标题、级别与去重窗口钉成契约断言，防止无意的行为漂移：

- 越限告警同一小时聚合、跨小时另开；风速越限按 CRITICAL。
- 处方通知按来源事件唯一，两次事件各通知一次。
- 预测预警同一预测窗口内数值小幅波动只提醒一次，换窗口才另开。
- 虫情识别按等级映射 ALERT/NOTICE 与 CRITICAL/WARNING/INFO，并回显置信度与影像 ID。
- 指令超时按指令唯一收口（换 `eventId` 不改去重键），急停/断电升为 CRITICAL。
- 灌溉/施肥完成都标来源；同一指令号在灌溉与施肥两条主题下各自结一次账（去重键带主题）。
- 拖拉机安全事件无论 PRECHECK_FAIL 还是 ESTOP 都按 CRITICAL 处理，围栏越界包含位置信息；同一地块设备一小时内同类事件去重。
- 运维告警不可用发 CRITICAL、过慢发 WARNING，恢复通知带"异常持续约 N 分钟"且提示告警已自动撤销。
- `MESSAGE_TEMPLATE_TOPICS` 断言为有序主题列表；未登记主题返回 null；`MESSAGE_LEVEL_RANK.CRITICAL > WARNING`。

**章节来源**
- [packages/contracts/test/message-template.spec.ts:1-282](file://packages/contracts/test/message-template.spec.ts#L1-L282)

## 依赖关系分析
- **运行时依赖**：仅 `zod`，用于 `pageQuerySchema` 与 `eventEnvelopeSchema` 的校验结构。
- **开发依赖**：`@agri/tsconfig` 与 `typescript`（`tsc -b` 构建），`private: true`、`type: module`。
- **导出分区**：`.`（全量）、`./events`、`./errors`、`./dto`、`./enums`、`./messages`、`./authz`——注意 `common` 未单独分区，经主入口 `.` 暴露。
- **内部引用方向**：`dto/index.ts` 转出 command.dto；`events/payload.ts` 引用 `GeoPolygon` 与 `AiEventTypeValue`；`messages/message-template.ts` 引用 `EventTopic` 与各事件载荷类型，构成 events → messages 的单向依赖；`authz/permissions.ts` 与 `errors/` 无内部依赖，可被任意消费方独立引用。
- **跨端消费方（示例）**：control-service 与 iot-service 引用 `isJobCommandType`；gateway-service、platform-service、decision-service、weather-service 与 Web 路由引用权限码；message-service 引用 `MESSAGE_TEMPLATES`/`MESSAGE_TEMPLATE_TOPICS`；plot-service 引用 `GeoLineString` 与 `MachineType`。

```mermaid
graph LR
P["package.json"] --> Z["zod"]
P --> TSC["@agri/tsconfig"]
P --> TS["typescript"]
IDX["src/index.ts"] --> COM["common"]
IDX --> DTO["dto"]
IDX --> ENUMS["enums"]
IDX --> ERR["errors"]
IDX --> EVT["events"]
IDX --> MSG["messages"]
IDX --> AUTHZ["authz"]
DTO --> CMD["dto/command.dto.ts"]
EVT --> PAY["events/payload.ts"]
PAY --> GEO["dto/geo.dto.ts"]
PAY --> ENUM2["enums/domain.enum.ts"]
MSG --> TOP["events/topic.ts"]
MSG --> PAY
CS["control-service / iot-service"] --> CMD
MS["message-service"] --> MSG
WEB["web 路由 / 网关 / 平台服务"] --> AUTHZ
```

**图表来源**
- [packages/contracts/package.json:9-44](file://packages/contracts/package.json#L9-L44)
- [packages/contracts/src/index.ts:8-13](file://packages/contracts/src/index.ts#L8-L13)
- [packages/contracts/src/dto/index.ts:1-5](file://packages/contracts/src/dto/index.ts#L1-L5)
- [packages/contracts/src/events/payload.ts:1-2](file://packages/contracts/src/events/payload.ts#L1-L2)

**章节来源**
- [packages/contracts/package.json:1-49](file://packages/contracts/package.json#L1-L49)
- [packages/contracts/src/index.ts:1-13](file://packages/contracts/src/index.ts#L1-L13)

## 性能与一致性考量
- **分页上限控制**：`PAGE_MAX_SIZE=200`，避免大结果集拖垮服务与前端渲染。
- **默认值与校验**：`pageQuerySchema` 提供默认值与范围校验，减少无效请求与边界分支。
- **统一信封**：ApiResponse 的 `traceId`、`timestamp` 提升可观测性，同时省去各服务重复包装逻辑。
- **类型即契约**：TS 类型 + Zod 模式在编译期与运行期双重校验；`as const` 派生联合类型使新增取值天然带类型收窄。
- **派生式单一真相源**：`PERMISSION_CODES` 由目录 `flatMap` 派生、`EVENT_TOPIC_VALUES` 由主题表派生、`MESSAGE_TEMPLATE_TOPICS` 由模板注册表派生、`CommandTimeoutPayload.commandType` 十一码同时驱动消息模板的标签表类型（`Record<CommandTimeoutPayload["commandType"], string>`）——漏登记会在类型或断言层直接暴露。
- **渲染开销**：模板为纯函数，`buildMessageDraft` 以主题作键直接查注册表（对象属性查找），去重键只在必要时拼接，小时前缀用 `slice(0, 13)` 而非日期解析。
- **载荷演进成本控制**：新增字段一律可选 + 缺省语义明确（"取不到就不带这个字段，下游宁可不执行也不猜面积"），使追加式演进不破坏既有消费者。

## 故障排查指南
- **分页异常**：确认接口套用了 `pageQuerySchema`，`sortBy` 在白名单内、`size` 未超 200。
- **响应不一致**：核对所有服务是否返回 ApiResponse 且 `code/message/data/traceId/timestamp` 齐全；失败响应是否使用 `ErrorResponse` 结构。
- **状态码与错误码不符**：`httpStatusFromErrorCode` 只认第二段，检查错误码是否为 `域-分类-序号` 三段格式。
- **链路或租户丢失**：确认网关设置并透传 `x-request-id`、认证服务签发 `x-tenant-id`，响应中回显 `traceId`。
- **作业联锁与围栏口径不一致**：检查两侧是否都改走 `isJobCommandType()`，而不是本地复制的指令清单。
- **权限判定失败**：新接口权限必须先进 `PERMISSION_CATALOG`（未登记编码会被角色接口拒绝）；确认 `x-permissions` 头由 `serializePermissions` 编码、`parsePermissionHeader` 解析，通配仅支持 `*` 与 `领域:*`。
- **消息模板未生效**：`buildMessageDraft` 返回 null 说明主题未登记在 `MESSAGE_TEMPLATES`；`iot.device.offline`、`operation.task.completed`、`finance.cost.accrued` 本就没有模板。
- **消息重复或漏发**：核对去重键口径——越限/AI/预测按小时聚合、处方与建档按事件 ID、指令类按指令 ID、运维类按目标 + 触发时间；注意去重键含主题，同一指令号在灌溉与施肥主题下各结一笔。
- **结单消息把估算写成实测**：检查 `waterVolumeSource`/`fertilizerSource`/`durationSource` 是否如实标注，缺省时应走"未上报"分支。

**章节来源**
- [packages/contracts/src/errors/error-code.ts:57-67](file://packages/contracts/src/errors/error-code.ts#L57-L67)
- [packages/contracts/src/authz/permissions.ts:93-126](file://packages/contracts/src/authz/permissions.ts#L93-L126)
- [packages/contracts/src/messages/message-template.ts:15-28](file://packages/contracts/src/messages/message-template.ts#L15-L28)

## 结论
@agri/contracts 用统一响应信封、分页模型、领域 DTO（含线状几何 `GeoLineString`）、枚举、分段错误码、权限目录、事件主题与载荷，以及集中式消息模板系统，为平台提供了稳定、可演进、可验证的契约基座。本轮把三类跨端判定收进同一真相源：**作业指令集合**让控制侧联锁与现场网关围栏共用一套清单，**权限目录**让角色页、网关、服务守卫与前端路由共用一套编码，**事件与消息契约**让 AI 识别、施肥结单、指令超时与运维告警/恢复在发布方、消费方、偏好目录与测试断言之间保持同一口径。配合"新增字段必须可选 + 缺省即不猜测"的演进规则与派生式常量，兼容变更可被增量吸收，破坏性变更可在类型层暴露。

## 附录：使用示例与最佳实践

### 在微服务中引用契约
```ts
// 全量入口
import { ApiResponse, PageQuery, pageQuerySchema } from "@agri/contracts";
// 按分区引用，降低无关变更的传播面
import { GeoLineString, JOB_COMMAND_TYPES, isJobCommandType } from "@agri/contracts/dto";
import { AiEventType, MachineType } from "@agri/contracts/enums";
import { ErrorCode, httpStatusFromErrorCode } from "@agri/contracts/errors";
import { EventTopic, DomainEvent } from "@agri/contracts/events";
import { buildMessageDraft, MESSAGE_TEMPLATE_TOPICS } from "@agri/contracts/messages";
import { PERMISSION_CATALOG, hasPermission, parsePermissionHeader } from "@agri/contracts/authz";
```

典型用法：
- 控制服务与现场网关统一以 `isJobCommandType(type)` 判断"是否执行类作业"，不再各自维护清单。
- 服务端守卫用 `hasPermission(granted, "weather:sync")` 之类的目录码判定，前端路由 `meta.permission` 用同一个码控制可达性；新增接口权限只改 `PERMISSION_CATALOG`。拖拉机作业新增 `tractor:read`/`tractor:write`，与 `operation:*` 互补：前者管拖拉机专项作业，后者管农事任务流转。
- 消费者用 `buildMessageDraft(topic, payload, { eventId, occurredAt })` 取文案与去重键；偏好目录遍历 `MESSAGE_TEMPLATE_TOPICS`，与服务侧硬编码清单脱钩。
- 发布事件时主题只引用 `EventTopic.XXX` 常量，载荷类型取 `payload.ts` 导出接口；无模板的主题按 null 跳过。预测预警与拖拉机安全事件已具备专属模板，可直接消费。

参考路径：
- [packages/contracts/src/dto/command.dto.ts:10-16](file://packages/contracts/src/dto/command.dto.ts#L10-L16)
- [packages/contracts/src/authz/permissions.ts:20-125](file://packages/contracts/src/authz/permissions.ts#L20-L125)
- [packages/contracts/src/events/topic.ts:7-28](file://packages/contracts/src/events/topic.ts#L7-L28)
- [packages/contracts/src/messages/message-template.ts:443-507](file://packages/contracts/src/messages/message-template.ts#L443-L507)

### 契约驱动开发流程
- **设计阶段**：先在契约包定义 DTO/枚举/错误码/主题与载荷，明确字段含义、单位与取值范围；判定类规则（作业指令、权限码）优先落为派生常量而非散落字面量。
- **实现阶段**：服务严格使用这些类型与 Zod 模式，不随意扩展对外字段；错误响应只取 `ErrorCode` 中的码。
- **测试阶段**：以契约单测钉住跨端依赖的口径——文案关键片段、去重窗口、目录与派生列表一致性、边界（size 超限、非法 sortBy、未知权限码）。
- **发布阶段**：任何对外导出的变更都视为平台级接口变更，判定兼容性后升级版本并通知下游；`private: true` 表明当前由 monorepo 工作区统一分发，变更通过类型检查与测试门在仓内即时暴露。

### 版本管理与向后兼容最佳实践
- **枚举与错误码**：已发布取值不改语义、不改数值；新增取值属兼容变更，消费侧必须对未知值容错（回落原编码，不抛错）。
- **事件载荷**：只做追加式演进，新增字段一律可选，且缺省语义要写清"缺省意味着什么、下游该怎么办"（例如缺面积就不执行、不猜）；删除字段或改类型须递增信封 `version`。
- **派生优先**：新增权限码只改目录、新增模板只登记 `MESSAGE_TEMPLATES`，派生列表与遍历项自动跟随，避免第二份真相。
- **分区导出**：按 `./dto`、`./events`、`./authz` 等分区引用，逐步拆分与重组导出以缩小影响面。
- **下游同步**：对外导出的变更需同步网关、各微服务与前端团队，并给出灰度与回滚预案。

### 术语表
| 术语 | 含义 |
| --- | --- |
| 契约 | 跨服务/跨端共同遵守的定义，只描述"是什么"，不描述"怎么做" |
| 单一真相源 | 同一判定只在一处定义、其余全部引用，如 `JOB_COMMAND_TYPES`、`PERMISSION_CATALOG` |
| 派生常量 | 由主表计算得出的列表，如 `PERMISSION_CODES`、`EVENT_TOPIC_VALUES`、`MESSAGE_TEMPLATE_TOPICS` |
| 去重键 dedupeKey | 同租户内消息唯一性标识，决定重复事件是否再次生成消息 |
| 执行包络 | 控制侧据面积与定额现算出的可执行作业量范围 |
| 预测时距 horizonHours | 预测时点相对预测起点的小时偏移 |