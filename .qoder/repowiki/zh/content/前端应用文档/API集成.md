# API集成

<cite>
**本文引用的文件**
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [apps/web/src/utils/request.ts](file://apps/web/src/utils/request.ts)
- [apps/web/src/types/index.ts](file://apps/web/src/types/index.ts)
- [apps/web/src/stores/index.ts](file://apps/web/src/stores/index.ts)
- [apps/web/src/utils/permission.ts](file://apps/web/src/utils/permission.ts)
- [apps/web/src/router/index.ts](file://apps/web/src/router/index.ts)
- [apps/web/src/views/system/Login.vue](file://apps/web/src/views/system/Login.vue)
- [apps/web/src/views/system/Backup.vue](file://apps/web/src/views/system/Backup.vue)
- [apps/web/vite.config.ts](file://apps/web/vite.config.ts)
- [apps/web/test/view-harness.ts](file://apps/web/test/view-harness.ts)
- [apps/gateway-service/src/http.ts](file://apps/gateway-service/src/http.ts)
- [apps/gateway-service/src/authz.ts](file://apps/gateway-service/src/authz.ts)
- [apps/auth-service/src/http.ts](file://apps/auth-service/src/http.ts)
- [packages/contracts/src/index.ts](file://packages/contracts/src/index.ts)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
   - [前端请求封装与拦截器](#前端请求封装与拦截器)
   - [API 层分组与字段映射](#api-层分组与字段映射)
   - [地块写操作的调用口径](#地块写操作的调用口径)
   - [片区与空间台账接口](#片区与空间台账接口)
   - [新增端点的分组封装](#新增端点的分组封装)
   - [长耗时调用与文件下载](#长耗时调用与文件下载)
   - [网关路由、鉴权与转发](#网关路由鉴权与转发)
   - [认证授权流程、Token 管理与会话维护](#认证授权流程token-管理与会话维护)
   - [响应信封、参数校验与数据格式化](#响应信封参数校验与数据格式化)
   - [类型安全与测试替身](#类型安全与测试替身)
6. [依赖关系分析](#依赖关系分析)
7. [性能与优化](#性能与优化)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录：API 接口定义与类型契约](#附录api-接口定义与类型契约)

## 简介
本文件面向智慧农业平台的前后端 API 集成，覆盖以下内容：
- HTTP 请求封装、请求/响应拦截器与错误处理机制
- RESTful 调用规范、参数清洗与响应数据格式化
- 认证授权流程、Token 管理与会话维护（含滑动续期与会话回收）
- 超时处理、长耗时调用放宽、网络异常恢复
- API 接口定义、类型安全与测试替身（Mock）
- 性能优化：批量端点、并行调用、网关缓存与流式转发、路由懒加载

集成链路分三层：前端页面只调用 `apps/web/src/api/index.ts` 中按服务分组的 API 模块；该层完成一次"服务端字段 → 页面字段"的映射与清洗；`apps/web/src/utils/request.ts` 负责 Axios 实例、拦截器与统一信封解析；请求经 `apps/gateway-service` 按最长前缀路由到各业务服务，身份与权限由网关解析后注入下游。前端类型定义集中在 `apps/web/src/types/index.ts`，与后端返回字段对齐。

## 项目结构
从 API 集成视角，关键目录与职责如下：
- `apps/web/src/api/index.ts`：按服务分组的接口封装层（authApi/plotApi/zoneApi/deviceApi/farmTaskApi/dashboardApi/iotApi/platformApi/telemetryApi/weatherApi/operationApi/controlApi/decisionApi/financeApi/traceApi/videoApi/messageApi），并集中定义接口级返回结构（如 `InfraLine`、`PlotZone`、`ZoneSummary`、`GrowthGrid`、`CoveragePlan`、`VariableRatePlan`、`IrrigationPlan`、`ControlAuthorization`、`AskResult`、`KnowledgeEntry`、`TraceRecord`、`MessageQuery`）
- `apps/web/src/utils/request.ts`：Axios 实例、请求/响应拦截器、`request/get/post/put/del` 泛型方法
- `apps/web/src/types/index.ts`：前端与后端 DTO 对齐的共享类型（响应信封、分页、地块/片区/种植季/设备接入/视频/AI 事件/数据资产/备份/监控/预测等）
- `apps/gateway-service`：唯一公网入口，路由转发 + 鉴权 + 可信身份头注入
- `apps/auth-service`：登录、会话解析与续期、账号管理
- `apps/web/vite.config.ts`：开发期把 `/api/v1` 代理到网关 `http://localhost:8080`

```mermaid
graph TB
subgraph FE["前端 apps/web"]
  VIEW["页面 views/*.vue"] --> API["API 分组层<br/>src/api/index.ts"]
  API --> REQ["请求层<br/>src/utils/request.ts"]
  TYPES["类型定义<br/>src/types/index.ts"] --> API
  TYPES --> REQ
  STORE["用户态 stores<br/>token / permissions"] --> REQ
end
REQ -->|"VITE_API_BASE_URL 或 /api/v1"| GW["网关<br/>gateway-service"]
GW --> AUTHZ["网关鉴权<br/>authz.ts"]
GW --> S1["auth-service :3001"]
GW --> S2["plot-service :3002<br/>/plots 与 /zones"]
GW --> S3["iot :3003 / telemetry :3004<br/>weather :3005 / decision :3006"]
GW --> S4["operation :3007 / control :3008<br/>video :3009 / finance :3010"]
GW --> S5["trace :3011 / message :3012<br/>file :3013 / platform :3014"]
AUTHZ --> S1
AUTHZ --> S5
```

**图示来源**
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [apps/web/src/utils/request.ts:5-11](file://apps/web/src/utils/request.ts#L5-L11)
- [apps/web/vite.config.ts:16-29](file://apps/web/vite.config.ts#L16-L29)
- [apps/gateway-service/src/http.ts:24-44](file://apps/gateway-service/src/http.ts#L24-L44)
- [apps/gateway-service/src/authz.ts:170-177](file://apps/gateway-service/src/authz.ts#L170-L177)

**章节来源**
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [apps/web/vite.config.ts:16-29](file://apps/web/vite.config.ts#L16-L29)

## 核心组件
- **API 分组层**：以业务服务为单位导出对象，方法名对应页面动作；在这一层完成参数清洗、字段改名与响应归一化，页面不再触碰后端列名
- **请求层**：单例 Axios 实例（`baseURL`、全局 `timeout: 15000`、JSON 头），请求拦截器注入 `Authorization` 与 `X-Request-Id`，响应拦截器解析信封、放行 Blob、按状态码归类提示
- **类型层**：`ApiResponse`/`PageResult` 通用信封，领域模型与枚举（含 `PlotChangeAction`、`AiEventType`、`DataAssetCategory`、`MonitorAlertKind`、`PredictionLevel` 等）
- **网关**：默认路由表 + 最长前缀匹配 + 权限判定 + 可信身份头 + 流式透传响应
- **认证服务**：会话发放/校验/续期/回收，角色权限与账号直授权限合并
- **契约包**：`@agri/contracts` 提供 `ApiResponse`、`PageResult`、权限合并与序列化等跨端共享能力（网关与认证服务均直接引用）

**章节来源**
- [apps/web/src/utils/request.ts:1-116](file://apps/web/src/utils/request.ts#L1-L116)
- [apps/web/src/types/index.ts:1-20](file://apps/web/src/types/index.ts#L1-L20)
- [apps/gateway-service/src/http.ts:24-44](file://apps/gateway-service/src/http.ts#L24-L44)
- [apps/auth-service/src/http.ts:166-199](file://apps/auth-service/src/http.ts#L166-L199)
- [packages/contracts/src/index.ts](file://packages/contracts/src/index.ts)

## 架构总览
一次典型调用的端到端流程：页面调用 API 分组方法 → API 层清洗参数并改名 → 请求层注入身份头与追踪号 → 网关鉴权并注入可信上下文 → 服务返回统一信封 → 响应拦截器拆出 `data` → API 层做响应侧映射。

```mermaid
sequenceDiagram
participant P as "页面"
participant A as "API 分组层"
participant R as "请求层(Axios)"
participant G as "网关"
participant U as "auth-service"
participant B as "业务服务"
P->>A : "plotApi.getList({page,keyword,type})"
A->>A : "cleanParams + type→plotType / pageSize→size"
A->>R : "get('/plots', params)"
R->>R : "注入 Authorization / X-Request-Id"
R->>G : "GET /api/v1/plots?..."
G->>U : "内部接口解析 token 会话"
G->>G : "按前缀+方法取权限码判定"
G->>B : "转发并注入 x-user-id / x-tenant-id / x-permissions"
B-->>G : "ApiResponse{code,data,traceId}"
G-->>R : "透传状态码与响应体"
R->>R : "校验 code/success，取 res.data"
R-->>A : "PageResult 原始记录"
A-->>P : "normalizePlot 后的 Plot"
```

**图示来源**
- [apps/web/src/api/index.ts:66-79](file://apps/web/src/api/index.ts#L66-L79)
- [apps/web/src/utils/request.ts:13-56](file://apps/web/src/utils/request.ts#L13-L56)
- [apps/gateway-service/src/http.ts:68-96](file://apps/gateway-service/src/http.ts#L68-L96)
- [apps/gateway-service/src/authz.ts:81-108](file://apps/gateway-service/src/authz.ts#L81-L108)
- [apps/auth-service/src/http.ts:154-165](file://apps/auth-service/src/http.ts#L154-L165)

## 详细组件分析

### 前端请求封装与拦截器

**实例配置**：`baseURL` 取 `import.meta.env.VITE_API_BASE_URL`，缺省 `/api/v1`；全局 `timeout: 15000`；默认 `Content-Type: application/json`。开发期由 Vite 代理把 `/api/v1` 转发到网关 `http://localhost:8080`。

**请求拦截器**：从 `localStorage` 读取 `token` 并注入 `Authorization: Bearer <token>`；生成 `X-Request-Id`（`Date.now()` + 随机串）用于链路追踪。前端**不注入** `x-user-id`/`x-tenant-id`/`x-permissions`——这些身份头由网关按会话解析结果覆盖，客户端自带值一律丢弃。

**响应拦截器（成功分支）**：
1. `response.config.responseType === 'blob'` 时直接返回原始数据，跳过 JSON 信封解析（文件下载）
2. 否则读取 `response.data`，兼容多种成功写法：`code` 为 `0`、`'0'`、`'OK'` 或 `success === true`
3. 信封失败时 `ElMessage.error(res.message || '请求失败')`；若 `code` 为 `401/'401'/'UNAUTHORIZED'`，弹出确认框引导重新登录，清除 `token` 后跳转 `/login`
4. 成功时返回 `res.data !== undefined ? res.data : res`，即页面拿到的是业务数据而非整个信封
5. 该分支以 `new Error(message)` 拒绝，页面 `catch` 得到的是包装后的错误

**响应拦截器（错误分支）**：按 HTTP 状态码归类提示，并对特定状态原样回显服务端 `message`：

| 状态码 | 提示来源 | 附加动作 |
| --- | --- | --- |
| 400 | 固定文案"请求参数错误" | — |
| 401 | `error.response.data?.message`，缺省"未授权，请登录" | 清除 `token` 与 `userInfo`；仅在本地原本有 token 且当前不在 `/login` 时跳转登录页（登录接口自身失败不跳转，保留服务端提示） |
| 403 | `data?.message`，缺省"无权限执行该操作" | — |
| 404 | 固定文案"请求资源不存在" | — |
| 409 | `data?.message`，缺省"操作冲突，请检查后重试" | 编码重复、片区下仍有地块、作业联锁等原因直接展示 |
| 500 | 固定文案"服务器内部错误" | — |
| 其他 | `请求错误: <status>` | — |
| 有请求无响应 | "服务器无响应" | — |
| 其余 | "网络错误" | — |

错误分支统一 `ElMessage.error(message)` 后 `Promise.reject(error)`，把原始 Axios 错误继续抛给调用方。

**通用方法**：`request/get/post/put/del` 均为泛型 `<T>`，并且最后一个参数接受可选 `AxiosRequestConfig`，因此调用方可按单次请求覆盖 `timeout`、`responseType`、`headers`（API 分组层已在使用该能力）。

```mermaid
flowchart TD
Start(["调用 API 分组方法"]) --> Clean["API 层：cleanParams + 字段改名"]
Clean --> Req["请求拦截器<br/>Authorization / X-Request-Id"]
Req --> Send["发送 HTTP 请求"]
Send --> Blob{"responseType === 'blob' ?"}
Blob --> |是| Raw["返回原始 Blob 数据"]
Blob --> |否| Env{"code 为 0/'0'/'OK'<br/>或 success === true ?"}
Env --> |是| Data["返回 res.data（无 data 则返回 res）"]
Env --> |否| EnvelopeErr["提示 res.message<br/>401 引导重新登录"]
Send --> HttpErr{"HTTP 层异常?"}
HttpErr --> |是| Switch["按状态码取提示<br/>401/403/409 回显服务端 message"]
Switch --> Reject["ElMessage.error + reject(error)"]
Raw --> End(["交给页面"])
Data --> End
EnvelopeErr --> End
Reject --> End
```

**图示来源**
- [apps/web/src/utils/request.ts:5-11](file://apps/web/src/utils/request.ts#L5-L11)
- [apps/web/src/utils/request.ts:13-28](file://apps/web/src/utils/request.ts#L13-L28)
- [apps/web/src/utils/request.ts:30-56](file://apps/web/src/utils/request.ts#L30-L56)
- [apps/web/src/utils/request.ts:57-92](file://apps/web/src/utils/request.ts#L57-L92)
- [apps/web/src/utils/request.ts:96-116](file://apps/web/src/utils/request.ts#L96-L116)

**章节来源**
- [apps/web/src/utils/request.ts:1-116](file://apps/web/src/utils/request.ts#L1-L116)
- [apps/gateway-service/src/http.ts:83-94](file://apps/gateway-service/src/http.ts#L83-L94)
- [apps/web/vite.config.ts:16-29](file://apps/web/vite.config.ts#L16-L29)

### API 层分组与字段映射
API 层的核心约定是"字段口径只改一次"：页面用熟悉的字段名，后端列名与默认值在 `apps/web/src/api/index.ts` 内完成转换。

**参数清洗**：`cleanParams` 遍历入参，剥掉 `undefined`、`null` 与空串后返回新对象（入参为空时返回 `undefined`）。这避免了发出 `?keyword=&type=` 这类空条件——它们在服务端会被当作有效过滤值参与匹配。绝大多数列表方法（`plotApi.getList`、`iotApi.getDevices`、`platformApi.getDataAssets`、`telemetryApi.getAlerts`、`operationApi.getTasks`、`controlApi.getCommands`、`videoApi.getRecordings`、`messageApi.getList`、`financeApi.getEntries` 等）都先过 `cleanParams`。

**地块列表映射**：`plotApi.getList` 解构出 `pageSize/type/status`，改写为 `size/plotType/plotStatus` 后再清洗发送；返回后对 `items` 逐条 `normalizePlot`。

**响应归一化 `normalizePlot`**：兼容后端两种写法并给出缺省值——`id` 回退 `parcelId` 再回退 `parcelCode`；`name` 回退 `parcelName` 再回退编码；`areaMu` 强制转数字缺省 0；`type` 取 `plotType ?? type ?? 'FIELD'`；`status` 取 `plotStatus ?? status ?? 'DRAFT'`；`updatedAt` 回退 `createdAt`。`getById/create/update/patch/transfer/merge/split` 以及 `zoneApi.getDetail/assignPlot/removePlot` 复用同一函数，页面看到的字段名恒定。

```mermaid
graph LR
P["页面字段<br/>pageSize / type / status<br/>parcelName / plotType"] --> L["API 层<br/>cleanParams + 改名"]
L --> Q["查询串<br/>size / plotType / plotStatus"]
Q --> SVC["服务返回原始记录"]
SVC --> N["normalizePlot<br/>name / type / status / areaMu"]
N --> P
```

**图示来源**
- [apps/web/src/api/index.ts:22-31](file://apps/web/src/api/index.ts#L22-L31)
- [apps/web/src/api/index.ts:66-79](file://apps/web/src/api/index.ts#L66-L79)
- [apps/web/src/api/index.ts:283-297](file://apps/web/src/api/index.ts#L283-L297)

**章节来源**
- [apps/web/src/api/index.ts:22-31](file://apps/web/src/api/index.ts#L22-L31)
- [apps/web/src/api/index.ts:66-79](file://apps/web/src/api/index.ts#L66-L79)
- [apps/web/src/api/index.ts:283-316](file://apps/web/src/api/index.ts#L283-L316)

### 地块写操作的调用口径
地块写操作被拆成多个入口，每个入口对应一套明确的字段发送规则，选错会直接造成数据丢失：

- **`create`（表单建档）**：经 `toPlotServiceInput` 组装。`regionCode` 非 6 位数字时回落 `511723`；`farm` 取 `villageCode` 末尾 6 位或 `000001`；`area` 固定 `01`，`parcel` 由时间戳派生；档案字段按后端列名发送（`parcelName`、`plotType`、可选 `plotStatus`、`farmId`）；边界由 `coordinatesToGeom` 生成
- **`createFromMap`（地图建档）**：只提交名称/类型/面积/边界（可选 `zoneCode`），区划与编码分段走默认值，状态由服务端置为种植中——避免地图入口被迫编造行政区划与编码
- **`update`（表单编辑）**：经 `toPlotServicePatch` 组装，**空串也要发送**：后端把空串解释为"清空该字段"，若剥掉这些键就退化成"不改动"。因此未填写的 `soilType/currentCrop/ownerName/ownerPhone/remark` 会被清空；仅当 `coordinates` 至少 3 点时才带 `geom`，防止老地块被默认矩形覆盖
- **`patch`（局部更新）**：只发送传入字段（`parcelName/areaMu/plotType/zoneCode/geom`），地图改边界必须用它，不能用 `update`
- **`transfer`（权属流转）**：`POST /plots/{code}/transfer`，仅提交 `ownerName/ownerPhone/reason`，服务端写 `TRANSFER` 变更留痕，档案其余字段不动
- **`batchDelete`（批量删除）**：用 `Promise.allSettled` 等待全部 `DELETE` 结束，再汇总为 `{ succeededCodes, failedCodes }`——单个失败既不掩盖已删除的地块，也不提前中断整批
- **`mergePreview` / `merge` / `split`**：预演与真实合并使用同一套相邻判定与凸包面积，只算不写；预演结果回显 `sourceAreaMu`、`hullAreaMu`、`deltaMu`（凸包比源地块台账面积多出的中间空地）、`adjacent`、`groups`、`toleranceM`、`geom`。真实合并要求边界相邻，不相邻时服务端返回 409 并列出分成几组；拆分提交页面绘制的子块边界，默认归档原地块
- **`getBounds` / `getStats`**：一张图全量边界（不分页）与看板汇总

**几何转换**：`toPolygonGeom` 把 `[经度, 纬度]` 顶点闭合成 `Polygon`，坐标顺序为 `[lng, lat]`，`srid` 统一为 CGCS2000 的 `4490`。

```mermaid
flowchart TD
S["选择写入口"] --> C{"操作类型?"}
C --> |表单新增| IN["toPlotServiceInput<br/>补默认区划/编码 + 空串不发"]
C --> |地图新增| MAP["createFromMap<br/>只给名称/类型/面积/边界"]
C --> |表单编辑| PT["toPlotServicePatch<br/>空串照发=清空字段"]
C --> |改边界/属性| P2["patch<br/>只发传入字段"]
C --> |改负责人| TR["transfer<br/>服务端写 TRANSFER 留痕"]
C --> |批量删除| BD["Promise.allSettled<br/>succeededCodes / failedCodes"]
```

**图示来源**
- [apps/web/src/api/index.ts:66-107](file://apps/web/src/api/index.ts#L66-L107)
- [apps/web/src/api/index.ts:108-149](file://apps/web/src/api/index.ts#L108-L149)
- [apps/web/src/api/index.ts:299-342](file://apps/web/src/api/index.ts#L299-L342)

**章节来源**
- [apps/web/src/api/index.ts:66-149](file://apps/web/src/api/index.ts#L66-L149)
- [apps/web/src/api/index.ts:299-342](file://apps/web/src/api/index.ts#L299-L342)

### 片区与空间台账接口
- **`zoneApi.getList`**：片区台账列表，返回 `ZoneSummary`（地块数 `plotCount`、面积 `areaMu` 汇总，不含几何）
- **`zoneApi.getMap`**：一张图专用，额外返回成员地块外轮廓的**凸包 `hull`** 与**中心点 `centroid`**
- **`zoneApi.getDetail`**：详情返回的成员地块是服务端原始记录（字段为 `parcelName`），在此处 `normalizePlot` 后再给页面，保证与列表口径一致
- **`zoneApi.assignPlot` / `removePlot`**：地块划入/移出片区，直接改地块归属（不建关联表），返回归一化后的 `Plot`
- **`infra-lines`**：`getInfraLines` 支持按 `lineType/plotCode/enabled/machine/template` 过滤（同样过 `cleanParams`）；`createInfraLine` 提交 `LineString` 几何与台账属性；`updateInfraLine` 为局部更新，只发传入字段，改 `geom` 时服务端按新折点重算 `lengthM`，`widthM/speedLimitKmh` 传 `null` 表示清除登记；`createInfraLineFromTemplate` 从模板复制几何与属性建档（副本自身不再是模板）；`deleteInfraLine` 删除
- **`seasons`**：`getSeasons` 按地块返回轮作正序（不传 `plotCode` 则跨地块列最近茬口），可过滤 `crop/seasonYear/status`；`createSeason`、`updateSeason`（局部更新）、`deleteSeason`
- **`getHistory`**：地块变更历史，追加式留痕、倒序返回（最近在前），元素为 `PlotChangeLog`

`InfraLine`、`PlotZone`、`ZoneSummary` 与 `GeoPolygon/GeoLineString` 定义在 API 层文件内（`InfraLineType`、`MachineType` 从 `@/types` 转出以保持既有引用路径）。

**图示来源**
- [apps/web/src/api/index.ts:158-193](file://apps/web/src/api/index.ts#L158-L193)
- [apps/web/src/api/index.ts:198-281](file://apps/web/src/api/index.ts#L198-L281)

**章节来源**
- [apps/web/src/api/index.ts:158-193](file://apps/web/src/api/index.ts#L158-L193)
- [apps/web/src/api/index.ts:198-281](file://apps/web/src/api/index.ts#L198-L281)

### 新增端点的分组封装
以下端点封装按服务归属分组，路径均取自 API 层实现：

| 分组 | 端点（相对 `/api/v1`） | 说明 |
| --- | --- | --- |
| `authApi` | `/auth/login`、`/auth/refresh`、`/auth/userinfo`、`/auth/logout`、`/auth/users` 分页与增改删、`/auth/users/{id}/password` | 账号管理与登录账号同一份数据 |
| `iotApi` | `/devices`、`/devices/{id}`、`/devices/field-access` | 现场接入目录由服务端给出协议、寄存器剖面与端口/单元标识/超时缺省值，前端不复制这些常量；`binding` 缺省项由服务端按 `defaults` 补齐 |
| `controlApi` | `/control/commands`、`/control/commands/{id}/cancel`、`/control/device/dispatch`、`/control/device/receipt`、`/control/irrigation-plans`、`/control/authorizations` | 人工下发与方案预演带 `X-Confirm-Action: CONFIRM` 二次确认头；取消仅对未领取（QUEUED）指令有效，已下发指令服务端回 409；回执状态 `ACKED/PAUSED/DONE/FAILED`；暂停恢复通过 `sendCommand` 的 `PAUSE/RESUME` + `parameters.targetCommandId` 表达；授权列表为空表示未启用范围管控 |
| `operationApi` | `/farm-tasks`（含 `/queue`、`/{id}/conflicts`、`/{id}/weather-conflicts`、`/{id}/status`、`/{id}/history`）、`/operations/path-plan`、`/operations/path-plans`、`/operations/coverage-plan`、`/operations/coverage-plans`、`/operations/variable-rate-plan`、`/operations/variable-rate-plans` | 状态流转必须带当前 `version` 防并发覆盖；导航最近邻排站 + 2-opt，覆盖式按幅宽铺作业带，变量方案按长势网格逐带定速率 |
| `telemetryApi` | `/telemetry/growth-grid`、`/telemetry/growth-stages`、`/telemetry/quality-logs`、`/telemetry/overview`、`/telemetry/pests/*`、`/telemetry/disasters/*`、`/telemetry/rules` | 长势网格由设备最新读数 + 安装坐标 IDW 插值，`cells` 为空即无数据降级；`boundary/samples` 以 `JSON.stringify` 后作为查询参数发送；质量日志标记 `OUT_OF_RANGE/STUCK_VALUE/TIMESTAMP_ANOMALY` |
| `decisionApi` | `/decision/ask`、`/decision/knowledge`（增改删）、`/decision/predictions`、`/decision/predictions/run` | 问答返回 `answer/sources/confidence/mode`（`ai` 或 `rule`）；知识条目更新为整行覆盖 |
| `weatherApi` | `/weather/sync-status`、`/weather/sync-now`、`/weather/forecast`、`/weather/forecast/hourly`、`/weather/realtime`、`/weather/alerts`、`/weather/history`、`/weather/advice`、`/weather/metrics` | 强制同步绕过日调用上限，需 `weather:sync` 权限 |
| `videoApi` | `/video/cameras`、`/video/cameras/{id}/ptz`、`/video/ptz-commands`、`/video/ptz-commands/{id}/retry`、`/video/recordings`、`/video/recording-archives`、`/video/ai-events`、`/video/ai-events/{id}/retry` | 录像留档登记事件前后窗口切片；云台与 AI 事件转发失败保留记录并可人工重试 |
| `messageApi` | `/messages`、`/messages/unread-count`、`/messages/{id}/read`、`/messages/{id}/ignore`、`/messages/{id}/dispatch`、`/messages/preferences`、`/messages/preferences/{topic}` | 忽略与派单都顺带标已读且互斥，仅 `ALERT` 可派单；`MessageQuery.ignored` 控制只回查已忽略或排除已忽略 |
| `platformApi` | `/platform/roles`、`/platform/permissions`、`/platform/data-assets`、`/platform/data-dictionary`、`/platform/backups`（含 `/run`、`/{id}/restore`、`/{id}/download`、`/{id}/download/{part}`）、`/platform/monitor/status|alerts|rules|check` | 资产编码与字典条目的所属资产/指标标识不可改；字典条目不可改所属资产 |

> 说明：`deviceApi`、`farmTaskApi`、`dashboardApi` 是保留的旧口径封装。`deviceApi.getList` 与 `deviceApi.getById` 直接透传参数、不做清洗与编码；`dashboardApi` 指向 `/dashboard/*`，而网关默认路由表未登记 `/api/v1/dashboard` 前缀，因此这些调用会命中 `GATEWAY-404`，新页面应改用 `iotApi`、`operationApi` 与 `telemetryApi`。

**章节来源**
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [apps/gateway-service/src/http.ts:24-44](file://apps/gateway-service/src/http.ts#L24-L44)

### 长耗时调用与文件下载
备份与恢复由服务端执行代码打包与 `pg_dump`/`pg_restore`，耗时远超全局 15 秒超时，因此超时放宽做成**按调用点**生效而非抬高全局值：

- API 层 `platformApi.runBackup(data?, config?)` 与 `restoreBackup(id, data?, config?)` 的第二个参数就是 `AxiosRequestConfig`，原样透传给 `post`
- 页面在调用时传 `{ timeout: 300000 }`（5 分钟），使长任务不被全局 15s 提前中断
- 结果结构为 `BackupRunResult{exitCode,stdout,stderr,command}`，页面按 `exitCode === 0` 判定成功，`stderr` 非空时降级为警告提示
- `downloadBackup` / `downloadBackupPart` 通过 `request` 直接指定 `responseType: 'blob'` 并同样接受可选 `config`；响应拦截器对 blob **提前返回原始数据**，不再尝试按信封解析（否则二进制内容会被当成 `code` 缺失而报错）
- 网关侧不缓冲整包：读取上游 `content-type` 与 `content-disposition/content-length/cache-control/x-content-type-options` 后原样回写，并用 `Readable.fromWeb(...).pipe(response)` 流式转发，页面再用本地 `saveBlob` 触发浏览器下载

```mermaid
sequenceDiagram
participant V as "备份页面 Backup.vue"
participant P as "platformApi"
participant R as "请求层"
participant G as "网关"
participant S as "platform-service"
V->>P : "runBackup(payload, {timeout : 300000})"
P->>R : "post('/platform/backups/run', payload, config)"
R->>G : "HTTP 请求(单次超时 300s)"
G->>S : "转发"
S-->>V : "BackupRunResult{exitCode,...}"
V->>P : "downloadBackup(id)"
P->>R : "request({responseType : 'blob'})"
G->>G : "透传下载响应头 + 流式转发"
R->>R : "拦截器识别 blob，返回原始数据"
R-->>V : "Blob → saveBlob 触发下载"
```

**图示来源**
- [apps/web/src/api/index.ts:480-497](file://apps/web/src/api/index.ts#L480-L497)
- [apps/web/src/utils/request.ts:30-35](file://apps/web/src/utils/request.ts#L30-L35)
- [apps/web/src/utils/request.ts:96-116](file://apps/web/src/utils/request.ts#L96-L116)
- [apps/web/src/views/system/Backup.vue:149-240](file://apps/web/src/views/system/Backup.vue#L149-L240)
- [apps/gateway-service/src/http.ts:97-109](file://apps/gateway-service/src/http.ts#L97-L109)

**章节来源**
- [apps/web/src/api/index.ts:480-497](file://apps/web/src/api/index.ts#L480-L497)
- [apps/web/src/views/system/Backup.vue:149-240](file://apps/web/src/views/system/Backup.vue#L149-L240)
- [apps/web/src/utils/request.ts:30-35](file://apps/web/src/utils/request.ts#L30-L35)
- [apps/gateway-service/src/http.ts:97-109](file://apps/gateway-service/src/http.ts#L97-L109)

### 网关路由、鉴权与转发
- **路由表**：`defaultRoutes()` 按前缀映射到服务地址，地址来自环境变量（`AUTH_SERVICE_URL`、`PLOT_SERVICE_URL` 等）。`/api/v1/zones` 与 `/api/v1/plots` 同指 plot-service（片区是地块主数据的一部分）；`/api/v1/farm-tasks` 与 `/api/v1/operations` 同指 operation-service
- **最长前缀匹配**：路由按前缀长度降序排序后取首个匹配，避免 `/plots` 抢先匹配 `/plots/bounds`；路径末尾斜杠会被规范化，未命中返回 `GATEWAY-404`
- **健康检查**：`GET /health` 直接返回 `{ code: "OK", data: { status: "ok", service: "gateway" }, timestamp }`，属公开路径
- **鉴权判定**：`resolveRouteRule(method, pathname)` 决定该请求属于公开、仅需登录、需权限码还是回调凭证
  - 公开：`/health`、`POST /api/v1/auth/login`
  - 回调路径（设备/算法直连，允许有写权限的用户人工上报）：`telemetry/report`、`telemetry/pest-events`、`telemetry/ai-events`、`video/ai-events`、`control/device/dispatch`、`control/device/receipt`
  - 仅需登录：`auth/userinfo`、`auth/logout`、`platform/tenant`、`platform/permissions`
  - 专项权限码：`auth/users*`→`system:user`、`platform/roles*`→`system:role`、`platform/audit-logs*`→`system:audit`、`platform/backups*`→`system:backup`、`platform/data-assets*` 与 `platform/data-dictionary*`→`system:data`、`weather/sync-now`→`weather:sync`
  - 其余按前缀读写映射：GET/HEAD 取 `read` 码，写方法取 `write` 码（如 `/plots`→`plot:read`/`plot:write`，`/control`、`/video`→`device:read`/`device:control`）
- **会话与角色解析**：会话来自 auth-service 内部接口，角色权限来自 platform-service 内部接口，两者分别有默认 5 秒与 10 秒的内存缓存，避免每请求回查；权限不足统一返回 `无权限执行该操作（需要 <code>）`
- **可信身份头**：下游收到 `content-type`、`authorization`、`x-request-id`、`x-confirm-action`、`x-device-token` 以及由网关解析结果生成的 `x-tenant-id`、`x-user-id`、`x-permissions`（权限列表经 `serializePermissions` 序列化）。客户端自带的 `x-user-id`/`x-tenant-id`/`x-permissions` 一律丢弃，仅在未启用鉴权（测试模式）时才透传客户端租户
- **响应与异常**：非 GET/HEAD 才读取并转发请求体；上游状态码与响应体透传，下载相关头保留；下游不可达时包装为 `GATEWAY-502`

```mermaid
flowchart TD
In(["收到请求"]) --> Health{"GET /health ?"}
Health --> |是| HE["返回 code OK"]
Health --> |否| Rule["resolveRouteRule<br/>公开 / 登录 / 权限码 / 回调"]
Rule --> Authz{"启用 authorizer ?"}
Authz --> |否| Match
Authz --> |是| Resolve["解析会话 + 角色权限<br/>（5s / 10s 缓存）"]
Resolve --> Allow{"allowed ?"}
Allow --> |否| Deny["GATEWAY-401 / 403 / 502"]
Allow --> |是| Match["最长前缀匹配路由"]
Match --> Found{"命中前缀 ?"}
Found --> |否| NF["GATEWAY-404 接口不存在"]
Found --> |是| Fwd["转发 + 注入可信身份头"]
Fwd --> Up{"上游可达 ?"}
Up --> |否| GW502["GATEWAY-502 下游服务不可用"]
Up --> |是| Stream["回写状态码 + 下载响应头<br/>流式 pipe 转发"]
```

**图示来源**
- [apps/gateway-service/src/http.ts:24-44](file://apps/gateway-service/src/http.ts#L24-L44)
- [apps/gateway-service/src/http.ts:57-81](file://apps/gateway-service/src/http.ts#L57-L81)
- [apps/gateway-service/src/http.ts:83-112](file://apps/gateway-service/src/http.ts#L83-L112)
- [apps/gateway-service/src/authz.ts:44-62](file://apps/gateway-service/src/authz.ts#L44-L62)
- [apps/gateway-service/src/authz.ts:81-108](file://apps/gateway-service/src/authz.ts#L81-L108)

**章节来源**
- [apps/gateway-service/src/http.ts:15-114](file://apps/gateway-service/src/http.ts#L15-L114)
- [apps/gateway-service/src/authz.ts:4-177](file://apps/gateway-service/src/authz.ts#L4-L177)

### 认证授权流程、Token 管理与会话维护
**Token 发放**：`POST /api/v1/auth/login` 校验用户名密码（失败 401"用户名或密码错误"），账号被停用返回 403"账号已停用，请联系管理员"；登录时顺带把旧散列就地升级。校验通过后生成会话 token 并写入 `SessionRepository`，返回 `{ token, expiresIn, user }`，其中 `user` 为不含口令散列且带有效权限的账号视图。有效期取 `AUTH_SESSION_TTL_SECONDS`（最小 60 秒），缺省 7200 秒。会话存储以 `SessionRepository` 抽象：注入 SQL 实现时重启后 token 仍有效，缺省内存实现行为一致。

**Token 使用与续期**：`GET /api/v1/auth/userinfo` 经 `authorized()` 校验 Bearer token、会话存在性与账号状态（禁用即失效）；`POST /api/v1/auth/logout` 删除会话。`POST /api/v1/auth/refresh` 为**滑动续期**：沿用同一 token 只延长到期时间，因此前端并发请求不会互相踢下线；若账号已不可用则顺手回收该会话。前端对应封装为 `authApi.refreshToken()`。

**网关侧解析**：网关不自行维护会话表，而是携带 `x-internal-token` 调用 `POST /api/v1/internal/auth/session` 用 token 换取 `userId/tenantId/roles/permissions/expiresAt`。

**有效权限**：`effectivePermissions` 先取账号直授权限，再向 platform-service 内部接口按角色码回查并合并；管理员持有 `*` 时不回查；平台不可用或回查超时（1.5 秒）时退回直授权限，避免登录被下游拖垮。

**会话回收**：删除账号与重置口令都会 `removeByUser`，使已发放 token 立即失效；内置管理员与被删账号为当前登录用户时返回 409。

**前端会话维护**：登录成功后 `userStore.setToken` 写入 `localStorage.token`、`setUserInfo` 写入 `userInfo`；请求拦截器据此注入 `Authorization`。路由守卫先检查 token（`requiresAuth !== false` 时缺 token 直接进 `/login`），再按 `to.meta.permission` 与本地缓存权限判定，未授权直接进 `/403`（避免页面渲染后被接口拒绝）。权限匹配规则与契约层一致：`*` 表示全部，`领域:*` 表示该领域全部，其余精确匹配。

```mermaid
sequenceDiagram
participant FE as "前端"
participant GW as "网关"
participant AUTH as "auth-service"
participant PLAT as "platform-service"
FE->>AUTH : "POST /auth/login {username,password}"
AUTH->>PLAT : "内部接口按角色码取权限(1.5s 超时)"
AUTH-->>FE : "{token, expiresIn, user(含 permissions)}"
FE->>FE : "setToken/setUserInfo 写 localStorage"
FE->>GW : "GET /api/v1/plots (Bearer token)"
GW->>AUTH : "POST /internal/auth/session {token}"
AUTH-->>GW : "userId / tenantId / roles / permissions"
GW->>GW : "按前缀+方法判定权限码"
GW-->>FE : "403 无权限执行该操作（需要 plot:read）"
FE->>AUTH : "POST /auth/refresh（滑动续期，沿用同一 token）"
AUTH-->>FE : "{token, expiresIn, user}"
AUTH->>AUTH : "删号 / 改密 → removeByUser 回收全部会话"
```

**图示来源**
- [apps/auth-service/src/http.ts:31-43](file://apps/auth-service/src/http.ts#L31-L43)
- [apps/auth-service/src/http.ts:60-79](file://apps/auth-service/src/http.ts#L60-L79)
- [apps/auth-service/src/http.ts:154-199](file://apps/auth-service/src/http.ts#L154-L199)
- [apps/auth-service/src/http.ts:232-254](file://apps/auth-service/src/http.ts#L232-L254)
- [apps/gateway-service/src/authz.ts:81-108](file://apps/gateway-service/src/authz.ts#L81-L108)
- [apps/web/src/stores/index.ts:15-37](file://apps/web/src/stores/index.ts#L15-L37)
- [apps/web/src/router/index.ts:255-269](file://apps/web/src/router/index.ts#L255-L269)
- [apps/web/src/api/index.ts:34-46](file://apps/web/src/api/index.ts#L34-L46)

**章节来源**
- [apps/auth-service/src/http.ts:13-254](file://apps/auth-service/src/http.ts#L13-L254)
- [apps/gateway-service/src/authz.ts:4-177](file://apps/gateway-service/src/authz.ts#L4-L177)
- [apps/web/src/stores/index.ts:1-74](file://apps/web/src/stores/index.ts#L1-L74)
- [apps/web/src/utils/permission.ts:1-29](file://apps/web/src/utils/permission.ts#L1-L29)
- [apps/web/src/router/index.ts:255-269](file://apps/web/src/router/index.ts#L255-L269)

### 响应信封、参数校验与数据格式化
**统一信封**：前端 `ApiResponse<T>` 定义为 `code`（`number | string`）、`message`、`data`、可选 `success`、可选 `requestId`、`timestamp`；`PageResult<T>` 为 `items/total/page/size`，并保留 `list?`、`pageSize?` 兼容旧服务。服务端侧，网关的错误响应为 `{ code, message, data: null, timestamp }`，认证服务额外用 `traceId` 透传 `X-Request-Id`（缺省自建 UUID）并在错误时把 `code` 写成 `AUTH-<status>`，成功写 `OK`——响应拦截器的 `'OK'` 兼容分支正是为此保留。

**参数校验三处收口**：
1. 页面表单规则（如登录页用户名/密码必填）先做本地校验
2. API 层 `cleanParams` 去掉空条件，写操作入口决定"省略 = 不改"还是"空串 = 清空"
3. 服务端做权威校验，400 携带可直接展示的中文原因（用户名格式、密码长度、状态取值非法、请求体必须是 JSON 对象等），401/403/409 的 `message` 由拦截器原样回显

**数据格式化**：列表项在 API 层统一 `normalizePlot`；`split/merge` 返回的 `plots/plot` 同样归一化；`zoneApi.getDetail` 只在其 `plots` 存在时替换；财务、遥测、监控等只读接口直接把服务端字段交给页面绑定（如 `FinanceReport.months/categories/plots`、`PestStats.byLevel/byType/byPlot`、`CoveragePlan.coverageRatio`）。

**章节来源**
- [apps/web/src/types/index.ts:1-20](file://apps/web/src/types/index.ts#L1-L20)
- [apps/web/src/utils/request.ts:30-56](file://apps/web/src/utils/request.ts#L30-L56)
- [apps/gateway-service/src/http.ts:52-55](file://apps/gateway-service/src/http.ts#L52-L55)
- [apps/auth-service/src/http.ts:44-45](file://apps/auth-service/src/http.ts#L44-L45)
- [apps/auth-service/src/http.ts:104-145](file://apps/auth-service/src/http.ts#L104-L145)
- [apps/web/src/api/index.ts:283-334](file://apps/web/src/api/index.ts#L283-L334)

### 类型安全与测试替身
`apps/web/src/types/index.ts` 与后端 DTO 对齐，本轮补齐的分组如下：

- **片区与几何**：`MapShapeKind/MapShapeMode/MapShapeActive/MapShapeTarget/MapShapeSaved` 描述一张图编辑态；片区实体 `PlotZone` 与汇总 `ZoneSummary`（含 `hull/centroid`）在 API 层定义
- **管线属性与机型**：`InfraLineType`（含 `TELECOM`）、`MachineType`、`MapShapeTarget` 中的 `plotCode/widthM/speedLimitKmh/applicableMachines/enabled/isTemplate`，与 `InfraLine` 接口字段一一对应
- **种植季与变更留痕**：`CropSeasonStatus`、`CropSeason`；`PlotChangeAction` 扩展 `TRANSFER`，配合 `PlotChangeLog`
- **设备现场接入与 Modbus 绑定**：`DeviceQuery.protocol`、`DeviceModbusBinding`（`port/unitId/timeoutMs` 可省略，由服务端 `defaults` 补齐，避免前端与网关各按一份口径）、`DeviceFieldAccess`（`protocols.requiresBinding` 由服务端判定，前端不再认协议名；`profiles.applicableTypes` 限定可写线圈的执行类设备）
- **录像留档与云台**：`ArchiveSource`、`ArchiveStatus`（`PENDING` 表示流媒体未接入的诚实状态）、`RecordingArchive`、`PtzAction`、`PtzStatus`、`PtzCommand`
- **AI 事件七类**：`AiEventType = PEST | PERSON_INTRUSION | MACHINE_STATUS | FLOOD | LODGING | FIRE | SMOKE`，存量记录缺省视为 `PEST`；`VideoAiEvent` 带 `forwarded/forwardStatus/forwardMessage/retryCount` 支撑人工重试
- **数据资产与字典**：`DataAssetCategory`（五类，与后端白名单同源）、`DataAsset`、`DataDictionaryEntry`
- **备份记录**：`BackupPart`（含 `sha256/secrets`）、`BackupRecord`、`BackupRunResult`
- **监控状态与规则**：`MonitorAlertKind`、`MonitorServiceStatus`、`MonitorRule`、`MonitorAlert`
- **任务天气冲突与问答**：`TaskWeatherConflict`；`FarmTask.priority` 与 `FarmTaskQuery.archived`、`FarmTaskChangeLog`；`AskResult.mode`；`PredictionMetric/PredictionLevel/PredictionRecord`（`INSUFFICIENT_DATA` 表示无依据时不编预测值）
- **遥测质量与长势**：`TelemetryHistoryPoint`、`TelemetryAlert`，API 层的 `TelemetryQualityFlag`、`TelemetryQualityLog`、`GrowthGrid/GrowthGridCell`、`CoveragePlan/CoverageLane`、`VariableRatePlan/VariableRateLane`

**测试替身（Mock）**：视图测试通过 `view-harness.ts` 编译真实 SFC 并注入依赖桩，把 `@/utils/request` 的 `get/post/put/del` 替换为 `vi.fn()`，由测试决定每个端点的返回值，从而在不依赖后端的情况下断言参数映射与错误分支（例如批量删除的部分失败、409 提示回显）。`deferred()` 与 `flushView()` 用于控制异步时序。

```mermaid
erDiagram
API_RESPONSE {
number_or_string code
string message
any data
boolean success
string requestId
number timestamp
}
PAGE_RESULT {
array items
number total
number page
number size
}
PLOT {
string id
string parcelCode
string name
PlotType type
PlotStatus status
number areaMu
string zoneCode
unknown geom
}
CROP_SEASON {
string seasonCode
string plotCode
string crop
number seasonYear
CropSeasonStatus status
}
PLOT_CHANGE_LOG {
string parcelCode
PlotChangeAction action
string summary
string actor
}
DEVICE_MODBUS_BINDING {
string host
number port
number unitId
string profile
}
RECORDING_ARCHIVE {
string cameraId
ArchiveSource source
string eventAt
ArchiveStatus status
}
PTZ_COMMAND {
PtzAction action
PtzStatus status
}
DATA_ASSET {
string code
DataAssetCategory category
string sourceService
}
BACKUP_RECORD {
string id
string root
BackupPart parts
}
MONITOR_SERVICE_STATUS {
string target
string status
number consecutiveFailures
}
TELEMETRY_QUALITY_LOG {
string metric
number value
flags TelemetryQualityFlag
}
PLOT ||--o{ CROP_SEASON : "按 plotCode 关联"
PLOT ||--o{ PLOT_CHANGE_LOG : "按 parcelCode 留痕"
```

**图示来源**
- [apps/web/src/types/index.ts:1-20](file://apps/web/src/types/index.ts#L1-L20)
- [apps/web/src/types/index.ts:133-181](file://apps/web/src/types/index.ts#L133-L181)
- [apps/web/src/types/index.ts:240-268](file://apps/web/src/types/index.ts#L240-L268)
- [apps/web/src/types/index.ts:441-479](file://apps/web/src/types/index.ts#L441-L479)
- [apps/web/src/types/index.ts:543-651](file://apps/web/src/types/index.ts#L543-L651)
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)

**章节来源**
- [apps/web/src/types/index.ts:1-699](file://apps/web/src/types/index.ts#L1-L699)
- [apps/web/test/view-harness.ts:8-98](file://apps/web/test/view-harness.ts#L8-L98)
- [apps/web/test/plot-season.spec.ts:22](file://apps/web/test/plot-season.spec.ts#L22)

## 依赖关系分析
- 前端：页面依赖 API 分组模块与 `@/types`；API 层依赖请求层；请求层依赖 Axios 与 Element Plus（提示/确认框），并读取 `@/types` 的 `ApiResponse`
- 用户态：`stores/index.ts` 依赖 `utils/permission.ts` 的 `cachedUserInfo/checkPermission`，路由守卫依赖同一模块，请求层直接读写 `localStorage`
- 网关：`http.ts` 依赖 `node:http`/`node:stream` 与 `@agri/contracts` 的 `serializePermissions`，并把鉴权委托给 `authz.ts`；`authz.ts` 依赖 `@agri/contracts`（权限合并/判定）与 `@agri/shared`（常量时间比较），并通过内部接口回查 auth-service 与 platform-service
- 认证服务：依赖 `@agri/contracts` 的 `ApiResponse/PageResult/mergePermissions` 与 `@agri/shared` 的 `authorizeRequest`，账号与会话分别经 `UserRepository`、`SessionRepository` 注入
- 契约包：仅导出类型与权限工具，供前后端与服务间共享

```mermaid
graph LR
WEB["views 页面"] --> APIL["api/index.ts"]
APIL --> REQ["utils/request.ts"]
REQ --> TYPES["types/index.ts"]
APIL --> TYPES
REQ --> AXIOS["axios"]
REQ --> EP["element-plus"]
ROUTER["router/index.ts"] --> PERM["utils/permission.ts"]
STORE["stores/index.ts"] --> PERM
ROUTER --> STORE
GW["gateway http.ts"] --> AUTHZ["gateway authz.ts"]
AUTHZ --> CONTRACTS["@agri/contracts"]
AUTHZ --> SHARED["@agri/shared"]
AUTHZ --> AUTHS["auth-service 内部接口"]
AUTHZ --> PLATS["platform-service 内部接口"]
AUTHS --> CONTRACTS
AUTHS --> REPO["UserRepository / SessionRepository"]
```

**图示来源**
- [apps/web/src/api/index.ts:1-2](file://apps/web/src/api/index.ts#L1-L2)
- [apps/web/src/utils/request.ts:1-3](file://apps/web/src/utils/request.ts#L1-L3)
- [apps/web/src/router/index.ts:1-2](file://apps/web/src/router/index.ts#L1-L2)
- [apps/gateway-service/src/http.ts:1-14](file://apps/gateway-service/src/http.ts#L1-L14)
- [apps/gateway-service/src/authz.ts:1-13](file://apps/gateway-service/src/authz.ts#L1-L13)
- [apps/auth-service/src/http.ts:1-11](file://apps/auth-service/src/http.ts#L1-L11)

**章节来源**
- [apps/web/src/api/index.ts:1-2](file://apps/web/src/api/index.ts#L1-L2)
- [apps/gateway-service/src/authz.ts:1-13](file://apps/gateway-service/src/authz.ts#L1-L13)
- [apps/auth-service/src/http.ts:1-26](file://apps/auth-service/src/http.ts#L1-L26)

## 性能与优化
以下为代码中已实现的手段：

- **条件裁剪**：`cleanParams` 去掉空值参数，减少无效过滤条件与缓存穿透，也避免服务端把空串当有效值参与匹配
- **批量端点代替多次请求**：`telemetryApi.getOverview` 一次拉齐最新读数、待处置告警、虫情记录与阈值规则，四情页面不再串行发四个请求；`zoneApi.getMap` 一次带回凸包与中心点
- **并行与失败隔离**：`plotApi.batchDelete` 用 `Promise.allSettled` 并发删除并汇总 `succeededCodes/failedCodes`，避免逐个 await 拉长总耗时，也避免单点失败中断整批
- **超时按调用点放宽**：备份/恢复传 `timeout: 300000`，普通请求仍受全局 15 秒保护，慢任务不会掩盖成"服务器无响应"
- **二进制直返与流式转发**：拦截器对 `responseType: 'blob'` 提前返回；网关用 `Readable.fromWeb(...).pipe(response)` 流式透传并回写 `content-disposition` 等头，大备份包不在网关内存整包缓冲
- **网关侧短时缓存**：会话缓存默认 5 秒、角色权限缓存默认 10 秒，同一用户在窗口期内的重复请求不再回查内部接口
- **权限判定前移**：路由守卫按 `meta.permission` 直接进 `/403`，避免无权限页面先渲染再被接口拒绝，省掉一轮请求
- **分页与上限**：列表统一 `page/size`（地块列表由 `pageSize` 映射为 `size`），账号分页把 `size` 上限钳制在 200
- **懒加载**：路由组件全部使用 `() => import('...')` 动态导入，首屏只加载入口与登录/看板所需分片
- **降级优于编造**：长势网格 `cells` 为空、录像留档 `PENDING`、预测 `INSUFFICIENT_DATA` 等状态由服务端给出，前端按状态显示等待而不是渲染假数据

**章节来源**
- [apps/web/src/api/index.ts:22-31](file://apps/web/src/api/index.ts#L22-L31)
- [apps/web/src/api/index.ts:108-119](file://apps/web/src/api/index.ts#L108-L119)
- [apps/web/src/api/index.ts:480-497](file://apps/web/src/api/index.ts#L480-L497)
- [apps/web/src/utils/request.ts:30-35](file://apps/web/src/utils/request.ts#L30-L35)
- [apps/web/src/router/index.ts:7-40](file://apps/web/src/router/index.ts#L7-L40)
- [apps/web/src/router/index.ts:255-269](file://apps/web/src/router/index.ts#L255-L269)
- [apps/gateway-service/src/http.ts:97-109](file://apps/gateway-service/src/http.ts#L97-L109)
- [apps/gateway-service/src/authz.ts:142-177](file://apps/gateway-service/src/authz.ts#L142-L177)
- [apps/auth-service/src/http.ts:204](file://apps/auth-service/src/http.ts#L204)

## 故障排查指南
| 现象 | 定位要点 |
| --- | --- |
| 401 未授权 | 请求层已清除 `token`/`userInfo`；只有本地原本存有 token 且不在 `/login` 时才跳登录页，因此登录失败只会显示服务端原因。检查 `Authorization` 是否注入、会话是否被 `removeByUser`（删号或改密后立即失效） |
| 401 但接口看起来正常 | 网关按 `resolveRouteRule` 判定，`/api/v1/auth/refresh` 属会话路径；token 过期时刷新同样被拒，需要重新登录 |
| 403 无权限执行该操作（需要 xxx） | 提示来自网关权限码判定或 `platform/backups`、`weather/sync-now` 等专项权限；在角色管理中补授权限（字典与资产为 `system:data`） |
| 409 冲突 | 拦截器原样回显服务端 `message`：地块编码重复、片区下仍有地块、合并所选地块不相邻（按分组提示）、资产下仍挂字典条目、控制指令已下发无法远程取消、用户名已存在、内置管理员/当前登录用户不可删 |
| 任务未执行或被联锁 | 作业联锁与排程冲突走 409；状态流转要求带当前 `version`，缺版本或版本过期会被拒绝 |
| `GATEWAY-404 接口不存在` | 路径未命中任何前缀；注意 `dashboardApi` 的 `/dashboard/*` 不在默认路由表中，片区需走 `/api/v1/zones` |
| `GATEWAY-502 下游服务不可用` | 目标服务未启动或环境变量地址错误；检查 `*_SERVICE_URL` |
| "服务器无响应" | 有请求无响应，多为网关不可达、端口未映射或 DNS 解析失败；开发期确认 Vite 代理目标 8080 |
| 备份/恢复被 15 秒中断 | 调用未传 `{ timeout: 300000 }`；确认走的是 `platformApi.runBackup/restoreBackup` 的第二个参数 |
| 下载得到的不是文件 | 必须经 `request({ responseType: 'blob' })`；若走普通 `get` 会被当成信封解析而失败。响应头由网关透传，检查 `content-disposition` |
| 地块列表筛选不生效 | 检查是否绕过 `plotApi.getList` 直接发请求：页面字段需映射为 `plotType/plotStatus/size` |
| 编辑后档案字段被清空 | 误用 `update`（空串按"清空"发送）；局部改动请用 `plotApi.patch` 且只传需要变更的键 |
| 批量删除部分成功 | 读取 `batchDelete` 返回的 `failedCodes` 单独提示，已成功的 `succeededCodes` 不应被掩盖 |
| 设备连不上 | `protocol/binding` 取值应来自 `/devices/field-access`，不要在前端硬编码端口、单元标识与剖面 |

**章节来源**
- [apps/web/src/utils/request.ts:30-92](file://apps/web/src/utils/request.ts#L30-L92)
- [apps/web/src/api/index.ts:66-119](file://apps/web/src/api/index.ts#L66-L119)
- [apps/web/src/api/index.ts:299-334](file://apps/web/src/api/index.ts#L299-L334)
- [apps/web/src/api/index.ts:480-497](file://apps/web/src/api/index.ts#L480-L497)
- [apps/gateway-service/src/http.ts:52-112](file://apps/gateway-service/src/http.ts#L52-L112)
- [apps/gateway-service/src/authz.ts:81-108](file://apps/gateway-service/src/authz.ts#L81-L108)
- [apps/auth-service/src/http.ts:232-254](file://apps/auth-service/src/http.ts#L232-L254)

## 结论
API 集成当前形态是"页面 → 分组 API 层 → 请求层 → 网关 → 服务"的四段式：字段口径与响应归一化集中在 `apps/web/src/api/index.ts` 一次完成，信封解析、身份注入、Blob 放行与状态码提示集中在 `apps/web/src/utils/request.ts`，跨端类型集中在 `apps/web/src/types/index.ts`；网关承担鉴权、最长前缀路由、可信身份头注入与大文件流式转发，认证服务承担会话发放、滑动续期与权限合并。错误处理已把 409 的业务冲突原样呈现给操作者，长耗时调用通过单次配置放宽超时而不影响全局。请求层未提供通用自动重试（重试通过业务端点显式完成，如云台与 AI 事件的人工重试），性能优化以批量端点、参数清洗、并行调用、网关缓存与路由懒加载为主。

**章节来源**
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [apps/web/src/utils/request.ts:1-116](file://apps/web/src/utils/request.ts#L1-L116)
- [apps/gateway-service/src/http.ts:15-114](file://apps/gateway-service/src/http.ts#L15-L114)
- [apps/auth-service/src/http.ts:13-254](file://apps/auth-service/src/http.ts#L13-L254)

## 附录：API 接口定义与类型契约

### 认证接口
- `POST /api/v1/auth/login` — 公开；请求体 `{ username, password, tenantId? }`；响应 `{ token, expiresIn, user }`；密码错误 401，账号停用 403
- `POST /api/v1/auth/refresh` — 仅需登录；沿用同一 token 延长有效期；会话或账号失效返回 401
- `GET /api/v1/auth/userinfo` — 仅需登录；响应含有效权限的脱敏账号
- `POST /api/v1/auth/logout` — 仅需登录；删除当前会话，响应 `data` 为空
- `GET /api/v1/auth/users` — 需 `system:user`；查询 `page/size/keyword/status`，`size` 上限 200
- `POST /api/v1/auth/users` — 需 `system:user`；用户名与密码规则校验（400），重名 409，跨租户 403
- `PUT /api/v1/auth/users/{id}` — 只覆盖传入字段；用户名不可改
- `DELETE /api/v1/auth/users/{id}` — 内置管理员与当前登录用户返回 409；成功后回收其全部会话
- `POST /api/v1/auth/users/{id}/password` — 新密码至少 6 位；成功后回收该账号全部会话
- `POST /api/v1/internal/auth/session` — 内部接口，凭 `x-internal-token` 用 token 换取身份与角色（前端不直接调用）

**章节来源**
- [apps/auth-service/src/http.ts:154-254](file://apps/auth-service/src/http.ts#L154-L254)
- [apps/web/src/api/index.ts:34-63](file://apps/web/src/api/index.ts#L34-L63)

### 网关入口
- `GET /health` — `{ code: "OK", data: { status: "ok", service: "gateway" }, timestamp }`
- 路由前缀 → 服务：`/auth`→3001、`/plots` 与 `/zones`→3002、`/devices`→3003、`/telemetry`→3004、`/weather`→3005、`/decision`→3006、`/farm-tasks` 与 `/operations`→3007、`/control`→3008、`/video`→3009、`/finance`→3010、`/trace`→3011、`/messages`→3012、`/files`→3013、`/platform`→3014

**章节来源**
- [apps/gateway-service/src/http.ts:24-65](file://apps/gateway-service/src/http.ts#L24-L65)

### 地块与片区接口（前端封装视角）
- `GET /plots` — `page/size/keyword/plotType/plotStatus/currentCrop/zoneCode/...`（空值被清洗）
- `GET /plots/{code}`、`POST /plots`、`PUT /plots/{code}`（整体表单 / 局部 patch 两种口径）、`DELETE /plots/{code}`
- `POST /plots/{code}/transfer`、`POST /plots/merge-preview`、`POST /plots/merge`、`POST /plots/split`
- `GET /plots/bounds`、`GET /plots/stats`
- `GET|POST /plots/infra-lines`、`PUT|DELETE /plots/infra-lines/{lineCode}`、`POST /plots/infra-lines/from-template`
- `GET|POST /plots/seasons`、`PUT|DELETE /plots/seasons/{seasonCode}`、`GET /plots/{code}/history`
- `GET /zones`、`GET /zones/map`、`GET /zones/{zoneCode}`、`POST|PUT|DELETE /zones[/{zoneCode}]`、`POST /zones/{zoneCode}/plots`、`DELETE /zones/{zoneCode}/plots/{parcelCode}`

**章节来源**
- [apps/web/src/api/index.ts:66-281](file://apps/web/src/api/index.ts#L66-L281)

### 通用类型
- `ApiResponse<T>`：`code`、`message`、`data`、`success?`、`requestId?`、`timestamp`
- `PageResult<T>`：`items`、`total`、`page`、`size`，兼容 `list?`、`pageSize?`
- 领域模型：`Plot`、`PlotQuery`、`PlotForm`、`CropSeason`、`PlotChangeLog`、`Device`、`DeviceFieldAccess`、`DeviceModbusBinding`、`FarmTask`、`FarmTaskQuery`、`FarmTaskChangeLog`、`RecordingArchive`、`PtzCommand`、`VideoAiEvent`、`MessagePreference`、`SystemUser`、`PlatformRole`、`DataAsset`、`DataDictionaryEntry`、`BackupRecord`、`MonitorServiceStatus`、`MonitorRule`、`MonitorAlert`、`TaskWeatherConflict`、`PredictionRecord`、`PermissionGroup`、`DashboardStats`
- API 层派生类型：`InfraLine`、`GeoPolygon`、`GeoLineString`、`PlotZone`、`ZoneSummary`、`GrowthGrid`、`TelemetryQualityLog`、`TelemetryRule`、`PestEvent`、`DisasterRecord`、`NavPlan`、`CoveragePlan`、`VariableRatePlan`、`ControlAuthorization`、`IrrigationPlan`、`AskResult`、`KnowledgeEntry`、`FinanceQuery`、`FinanceReport`、`TraceRecord`、`MessageQuery`

**章节来源**
- [apps/web/src/types/index.ts:1-699](file://apps/web/src/types/index.ts#L1-L699)
- [apps/web/src/api/index.ts](file://apps/web/src/api/index.ts)
- [packages/contracts/src/index.ts](file://packages/contracts/src/index.ts)