# 共享工具包 (@agri/shared)

<cite>
**本文引用的文件**
- [packages/shared/package.json](file://packages/shared/package.json)
- [packages/shared/src/index.ts](file://packages/shared/src/index.ts)
- [packages/shared/src/errors.ts](file://packages/shared/src/errors.ts)
- [packages/shared/src/datetime.ts](file://packages/shared/src/datetime.ts)
- [packages/shared/src/unit.ts](file://packages/shared/src/unit.ts)
- [packages/shared/src/area.ts](file://packages/shared/src/area.ts)
- [packages/shared/src/paging.ts](file://packages/shared/src/paging.ts)
- [packages/shared/src/id.ts](file://packages/shared/src/id.ts)
- [packages/shared/src/utils.ts](file://packages/shared/src/utils.ts)
- [packages/shared/src/authz.ts](file://packages/shared/src/authz.ts)
- [packages/shared/test/shared.spec.ts](file://packages/shared/test/shared.spec.ts)
- [packages/shared/test/authz.spec.ts](file://packages/shared/test/authz.spec.ts)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能与可靠性](#性能与可靠性)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录：使用示例与测试覆盖](#附录使用示例与测试覆盖)

## 简介
@agri/shared 是农服平台的全局共享工具包，提供跨服务复用的通用能力，包括异常框架、日期时间处理、面积单位换算、地块面积几何口径、分页结果组装、标识生成、常用纯函数工具与服务侧权限守卫。该包遵循纯函数设计与无副作用原则，对外暴露稳定的 API，避免在业务代码中散落重复实现，降低一致性风险。

包的定位不止是「语法糖集合」，而是**口径的唯一实现处**：亩与平方米/公顷的换算系数、地块边界到台账面积的算法、关键词检索在 SQL 与内存两套仓储实现间的匹配语义、设备回调凭证的比较方式，都在本包内定义一次，由后端服务、前端预览与冒烟脚本共同引用。一旦各处自行实现，产出的不是异常而是「静默的错误数值」，这正是契约测试重点覆盖单位换算与时间窗口的原因。

**章节来源**
- [packages/shared/package.json:1-25](file://packages/shared/package.json#L1-L25)
- [packages/shared/src/index.ts:1-12](file://packages/shared/src/index.ts#L1-L12)
- [packages/shared/test/shared.spec.ts:22-25](file://packages/shared/test/shared.spec.ts#L22-L25)

## 项目结构
共享工具包采用按功能域拆分的扁平结构，每个文件聚焦单一职责，便于独立维护与测试。新增的 `area.ts` 与 `authz.ts` 分别承载面积几何口径与服务侧权限守卫，与 `unit.ts`（单位换算）分工明确：前者算「边界围出的面积」，后者只做「已知数值的单位换算」。

```mermaid
graph TB
shared["@agri/shared 包"]
index["index.ts<br/>统一导出入口"]
errors["errors.ts<br/>异常基类与类型"]
datetime["datetime.ts<br/>日期时间工具"]
unit["unit.ts<br/>面积单位换算"]
area["area.ts<br/>地块面积几何口径"]
paging["paging.ts<br/>分页结果组装"]
id["id.ts<br/>ULID 与雪花 ID"]
utils["utils.ts<br/>空值判断/断言/分片/关键词匹配"]
authz["authz.ts<br/>服务侧权限守卫与身份头透传"]
test1["test/shared.spec.ts<br/>工具与口径契约测试"]
test2["test/authz.spec.ts<br/>权限守卫与回调凭证测试"]
shared --> index
index --> errors
index --> datetime
index --> unit
index --> area
index --> paging
index --> id
index --> utils
index --> authz
test1 --> index
test2 --> authz
```

**图表来源**
- [packages/shared/src/index.ts:1-12](file://packages/shared/src/index.ts#L1-L12)
- [packages/shared/test/shared.spec.ts:3-20](file://packages/shared/test/shared.spec.ts#L3-L20)
- [packages/shared/test/authz.spec.ts:1-4](file://packages/shared/test/authz.spec.ts#L1-L4)

**章节来源**
- [packages/shared/src/index.ts:1-12](file://packages/shared/src/index.ts#L1-L12)

## 核心组件
- 异常框架：定义 BizError 基类及 ValidationError、NotFoundError、ConflictError 等具体异常，附带错误码与 HTTP 状态码，便于全局过滤器统一处理。
- 日期时间：以 ISO 8601 UTC 字符串为系统内时间表示，提供 toUtcIso、toIsoTimestamp、parseDate、dayRange 等工具，默认业务日按东八区划分。
- 面积单位换算：集中管理亩、平方米、公顷之间的换算，避免业务侧手写系数导致精度不一致。
- **地块面积口径（area.ts）**：后端服务与冒烟脚本侧按边界现算面积的唯一实现，提供 ringAreaMu、polygonAreaMu、roundAreaMu 三个导出，与前端预览、SQL 迁移逐位一致。
- 分页：定义 PageInput/PageResult 接口并提供 toPageResult 组装器，自动计算 pages 并修正 page/size 边界。
- 标识生成：提供 ULID（事件/请求）与雪花算法主键（业务 ID），保证有序性与唯一性。
- 通用工具：isNil、omitUndefined、assertDefined、chunk、sleep 等纯函数，并新增 likePattern 与 keywordHits 作为关键词检索双模实现的共用口径。
- **服务侧权限守卫（authz.ts）**：AuthzPolicy 声明读写权限、公开路径、仅需登录路径、路径级覆盖与**回调路径 callbackPaths**；配套 constantTimeEquals、configuredDeviceToken、isDeviceCallbackAuthorized 与 identityHeaders。

**章节来源**
- [packages/shared/src/errors.ts:1-52](file://packages/shared/src/errors.ts#L1-L52)
- [packages/shared/src/datetime.ts:1-119](file://packages/shared/src/datetime.ts#L1-L119)
- [packages/shared/src/unit.ts:1-40](file://packages/shared/src/unit.ts#L1-L40)
- [packages/shared/src/area.ts:1-74](file://packages/shared/src/area.ts#L1-L74)
- [packages/shared/src/paging.ts:1-41](file://packages/shared/src/paging.ts#L1-L41)
- [packages/shared/src/id.ts:1-69](file://packages/shared/src/id.ts#L1-L69)
- [packages/shared/src/utils.ts:1-80](file://packages/shared/src/utils.ts#L1-L80)
- [packages/shared/src/authz.ts:1-103](file://packages/shared/src/authz.ts#L1-L103)

## 架构总览
共享工具包作为横切能力层，被各微服务与前端应用通过 @agri/shared 主入口引入。数据结构层（分页、异常）不依赖契约包，仅声明字段一致的接口；而权限守卫需要与网关使用同一套权限判定语义，因此 authz.ts 直接复用 @agri/contracts 的 hasPermission 与 parsePermissionHeader，包也在 package.json 中声明了该依赖。

```mermaid
graph TB
subgraph "微服务与应用"
svcA["业务服务（HTTP 守卫 / 仓储检索）"]
svcB["plot-service（面积现算）"]
web["Web 前端（geo.ts 同源实现）"]
gw["gateway-service"]
end
shared["@agri/shared"]
contracts["@agri/contracts<br/>hasPermission / parsePermissionHeader"]
svcA --> shared
svcB --> shared
web --> shared
gw --> shared
shared --> contracts
```

**图表来源**
- [packages/shared/src/index.ts:1-12](file://packages/shared/src/index.ts#L1-L12)
- [packages/shared/src/authz.ts:1-4](file://packages/shared/src/authz.ts#L1-L4)
- [packages/shared/package.json:19-21](file://packages/shared/package.json#L19-L21)

**章节来源**
- [packages/shared/src/paging.ts:1-8](file://packages/shared/src/paging.ts#L1-L8)
- [packages/shared/src/authz.ts:1-4](file://packages/shared/src/authz.ts#L1-L4)

## 详细组件分析

### 异常处理框架
异常框架围绕 BizError 基类构建，所有业务异常均携带 code 与 httpStatus，便于全局异常过滤器进行统一转换。ValidationError 支持字段级 ErrorDetail，适合表单或入参校验场景。NotFoundError 与 ConflictError 分别对应资源未找到与状态冲突的常见业务语义。

```mermaid
classDiagram
class BizError {
+string code
+number httpStatus
+constructor(code, message, httpStatus)
}
class ValidationError {
+ErrorDetail[] details
+constructor(message, details, code)
}
class NotFoundError {
+constructor(message, code)
}
class ConflictError {
+constructor(message, code)
}
class ErrorDetail {
+string field
+string reason
}
BizError <|-- ValidationError
BizError <|-- NotFoundError
BizError <|-- ConflictError
```

**图表来源**
- [packages/shared/src/errors.ts:1-52](file://packages/shared/src/errors.ts#L1-L52)

设计要点
- 统一基类减少分支判断，提升全局异常处理效率。
- 错误码规范采用「SYS-XXX-YYY」形式（SYS-400-001 / SYS-404-001 / SYS-409-001），与契约包错误码定义保持一致。
- 字段级校验明细利于前端展示与问题回溯。

**章节来源**
- [packages/shared/src/errors.ts:1-52](file://packages/shared/src/errors.ts#L1-L52)

### 日期时间工具
日期时间模块以 ISO 8601 UTC 字符串为系统内标准表示，时区转换下沉到客户端或服务端展示层，避免同一时刻在不同服务中表述不一致。默认业务日按东八区（Asia/Shanghai，常量 DEFAULT_TIME_ZONE）划分。

```mermaid
flowchart TD
Start(["输入日期/时间戳/字符串"]) --> Parse["toUtcIso：解析为 Date"]
Parse --> Valid{"是否有效?"}
Valid --> |否| Throw["抛出 TypeError"]
Valid --> |是| ToIso["输出 ISO 8601 UTC"]
DB(["数据库列值：Date/字符串/时间戳/空值"]) --> Norm["toIsoTimestamp 归一"]
Norm --> NormOut["空值返回空串；无法解析时原样返回"]
Start2(["业务日查询"]) --> DayRange["dayRange(date, timeZone)"]
DayRange --> Zoned["基于 Intl.DateTimeFormat 计算时区偏移"]
Zoned --> Range["返回 start/end 均为 UTC 字符串"]
```

**图表来源**
- [packages/shared/src/datetime.ts:14-22](file://packages/shared/src/datetime.ts#L14-L22)
- [packages/shared/src/datetime.ts:34-47](file://packages/shared/src/datetime.ts#L34-L47)
- [packages/shared/src/datetime.ts:106-118](file://packages/shared/src/datetime.ts#L106-L118)

关键函数
- toUtcIso：将任意可解析输入转为 ISO 8601 UTC 字符串，非法输入抛 TypeError。
- toIsoTimestamp：把数据库驱动返回的时间值统一转为 ISO 字符串。pg 驱动把 TIMESTAMPTZ 解析为 Date，直接 `String()` 会得到带时区名称的本地化文本，写回 SQL 会报类型错误，因此仓储映射层统一经过本函数；空值返回空串，无法解析的字符串原样返回以保留排查线索。
- parseDate：安全解析，失败返回 null。
- dayRange：按指定时区计算某日的起止区间，返回 UTC 字符串对。

注意事项
- 禁止在服务侧做面向用户的时区显示转换，统一由客户端负责。
- 业务日边界必须通过 dayRange 获取，避免手写边界导致数据偏差。

**章节来源**
- [packages/shared/src/datetime.ts:1-119](file://packages/shared/src/datetime.ts#L1-L119)
- [packages/shared/test/shared.spec.ts:33-44](file://packages/shared/test/shared.spec.ts#L33-L44)

### 面积单位换算
单位换算集中在 unit.ts，统一使用「亩」作为对外单位，仅在空间计算与遥感分析环节使用平方米与公顷。换算函数避免业务侧手写系数，防止不同报表出现几十平方米的差异。

```mermaid
flowchart TD
Mu["输入亩数"] --> ToM2["muToSquareMeter()"]
M2["输入平方米"] --> ToMu["squareMeterToMu()"]
Ha["输入公顷"] --> ToMuHa["hectareToMu()"]
ToM2 --> Result["输出平方米"]
ToMu --> Result2["输出亩数，保留四位小数"]
ToMuHa --> Result3["输出亩数"]
```

**图表来源**
- [packages/shared/src/unit.ts:10-40](file://packages/shared/src/unit.ts#L10-L40)

常量与函数
- SQUARE_METER_PER_MU：每亩平方米数，666.6666666667。
- MU_PER_HECTARE：每公顷亩数，15。
- muToSquareMeter、squareMeterToMu、hectareToMu：三种换算路径。

精度策略
- squareMeterToMu 使用 Math.round 保留四位小数，避免浮点误差累积。
- 测试用例验证两条换算路径的一致性（如 15 亩 = 1 公顷）。

**章节来源**
- [packages/shared/src/unit.ts:1-40](file://packages/shared/src/unit.ts#L1-L40)
- [packages/shared/test/shared.spec.ts:46-52](file://packages/shared/test/shared.spec.ts#L46-L52)

### 地块面积口径（area.ts）
area.ts 是**后端服务与冒烟脚本侧按边界现算面积的唯一实现**。它解决的不是「换算对不对」，而是「同一块地的边界，前端预览、落库台账、SQL 现算能不能给出同一个数」。文件头注释写明三份实现必须逐位一致：本包、apps/web/src/utils/geo.ts 的 ringAreaMu，以及按边界现算面积的迁移 015；TS 两份实现的漂移由 apps/web/test/geo.spec.ts 的一致性用例拦住，SQL 侧改算法时三处一起改。

因此**不能改用 PostGIS 的椭球面积**：椭球算法与现口径差 0.1%~0.3%，看起来更精确，但会让落库面积与台账列对不上，前端绘制时的实时预览也会与保存后的结果不一致。

```mermaid
flowchart TD
In["顶点数组"] --> Order{"维度顺序"}
Order --> |"[纬度, 经度]"| CR
Order --> |"GeoJSON [经度, 纬度]"| Swap["polygonAreaMu：交换为 纬,经"] --> CR["cleanRing：过滤非有限值<br/>去连续重复顶点<br/>去掉末尾闭合点"]
CR --> N{"去重后 >= 3 点?"}
N --> |否| Zero["返回 0"]
N --> |是| Centroid["求环重心 lat0 / lng0"]
Centroid --> Proj["等距圆柱投影到平面<br/>kx = 111320 * cos(lat0)，ky = 110540"]
Proj --> Shoelace["鞋带公式累加 x1*y2 - x2*y1"]
Shoelace --> Div["abs(total/2) / 666.6667 → 亩"]
Div --> Round["roundAreaMu：保留两位小数"]
```

**图表来源**
- [packages/shared/src/area.ts:9-73](file://packages/shared/src/area.ts#L9-L73)

导出与内部实现
- ringAreaMu(ring)：入参维度顺序为 **[纬度, 经度]**，返回亩数（不四舍五入）。
- polygonAreaMu(points)：入参为 **GeoJSON 维度顺序 [经度, 纬度]**，可不闭合，内部交换维度后复用 ringAreaMu；去重后顶点不足三个返回 0；多环几何需逐环调用 ringAreaMu 后取最大环。
- roundAreaMu(areaMu)：落库口径，亩保留两位小数，与 plot_records.area_mu 的 NUMERIC(14,2) 一致。
- cleanRing 与 SQUARE_METER_PER_MU 为模块私有，不对外导出。面积口径使用的近似常数 666.6667 与前端预览、迁移 015 保持同一个近似值，**不复用 unit.ts 的无限小数**，否则逐位一致的前提就不成立。

算法选择的原因
- 以环重心为原点平移到局部平面后再做鞋带公式。若逐点乘 cos(lat)，经/纬方向坐标项在 107/30 量级上会互相抵消，纬度稍有跨度就在真实面积上叠出几十个百分点的误差；先把坐标平移到重心附近，再统一用重心纬度的 kx，可消除该抵消。
- 去连续重复顶点与去闭合点并非「美化输入」：重复点会拉偏环重心纬度，而重心纬度直接决定 kx，从而改变面积结果。因此首尾闭合、连续重复的边界与「干净」边界必须给出同一个数。

调用方（口径的落点）
- plot-service 的合并/拆分链路一律按合并后或子地块几何现算面积（polygonAreaMu → roundAreaMu），而不是源面积求和，以保证台账面积与边界逐位一致。
- operation-service 的作业覆盖规划在缺省台账面积时用 polygonAreaMu 按外环几何现算。
- 前端 apps/web 用自身 geo.ts 做绘制时实时预览，两份 TS 实现由一致性用例锁死为同一数值。

**章节来源**
- [packages/shared/src/area.ts:1-74](file://packages/shared/src/area.ts#L1-L74)
- [apps/web/test/geo.spec.ts:57-87](file://apps/web/test/geo.spec.ts#L57-L87)
- [apps/plot-service/src/plot.service.ts:299-412](file://apps/plot-service/src/plot.service.ts#L299-L412)
- [apps/operation-service/src/coverage.ts:1-24](file://apps/operation-service/src/coverage.ts#L1-L24)

### 分页结果组装
分页模块定义 PageInput 与 PageResult 接口，结构与 @agri/contracts 保持一致，但不反向依赖契约包。toPageResult 自动计算 pages，并对 page 与 size 做边界修正。

```mermaid
flowchart TD
Input["PageInput(items,total,page,size)"] --> Normalize["规范化 page/size"]
Normalize --> CalcPages["pages = ceil(total / size)"]
CalcPages --> Output["PageResult(items,total,page,size,pages)"]
```

**图表来源**
- [packages/shared/src/paging.ts:1-41](file://packages/shared/src/paging.ts#L1-L41)

行为约定
- size <= 0 时回退为 1。
- page <= 0 时回退为 1。
- pages 始终为 Math.ceil(total / size)。
- 对外接口的出参类型一律使用契约包的 PageResult，本包接口只为结构一致的本地声明。

**章节来源**
- [packages/shared/src/paging.ts:1-41](file://packages/shared/src/paging.ts#L1-L41)

### 标识生成
id.ts 提供两类标识：
- ULID：按时间有序、固定长度 26 位，适用于事件与请求标识。
- 雪花算法主键：返回十进制字符串，避免前端数值安全范围溢出。

```mermaid
sequenceDiagram
participant Caller as "调用方"
participant ULID as "ulid()"
participant Snow as "snowflakeId()"
Caller->>ULID : 生成事件/请求标识
ULID-->>Caller : 26 位 ULID 字符串
Caller->>Snow : 生成业务主键
Snow-->>Caller : 十进制字符串 ID
```

**图表来源**
- [packages/shared/src/id.ts:24-68](file://packages/shared/src/id.ts#L24-L68)

实现要点
- ULID：时间部分高位优先，80 位随机部分切分为 16 个 5 位组保证分布均匀，字符集为 Crockford Base32 并去除易混淆字符 I、L、O、U。
- 雪花 ID：处理时钟回拨（沿用上一时刻）与同毫秒序列号递增回绕（进位到下一毫秒），返回字符串以避免 BigInt 溢出。

**章节来源**
- [packages/shared/src/id.ts:1-69](file://packages/shared/src/id.ts#L1-L69)

### 通用工具函数
utils.ts 提供一组纯函数，强调无副作用与明确边界：
- isNil：仅 null 与 undefined 视为空，空字符串与 0 不算空。
- omitUndefined：剔除值为 undefined 的字段，避免序列化污染。
- assertDefined：断言非空，失败抛出 ValidationError 并携带字段名与 reason「required」。
- chunk：数组分片，用于批量写入/查询，size <= 0 抛 ValidationError。
- sleep：异步等待，常用于重试或限流模拟。

新增的两个函数是**关键词检索在「SQL 仓储」与「内存仓储」两套实现之间的共用口径**：同一接口的两套实现必须对同一个关键词返回同一批记录，否则切库就会改变分页列表内容。

- likePattern(keyword)：把关键词包成 ILIKE 模式 `%kw%`，并用单个正则一次遍历转义反斜杠、`%` 与 `_`。`%` 与 `_` 是 LIKE 的通配符，不转义时一个「%」就能把整表捞出来；而内存实现按字面量子串匹配，同一个关键词在两套部署里结果不同。
- keywordHits(keyword, fields)：内存实现的命中判定，与 SQL 的 `f1 ILIKE 模式 OR f2 ILIKE 模式 …` 同口径——**每个字段各自做大小写不敏感的字面量子串匹配**，任一字段命中即为真。禁止把字段拼接后再找：拼接会造出跨字段的假命中（前一个字段的尾巴接上后一个字段开头，如关键词「号田」命中「一号」+「田东区」）。值为 undefined 的字段不参与匹配。

调用约定：调用方负责在关键词为空时短路（如 `!query.keyword || keywordHits(...)`），因为空字符串在字面量子串匹配下会命中所有字段。

```mermaid
flowchart TD
K["用户关键词"] --> Mode{"检索实现"}
Mode --> |SQL 仓储| LP["likePattern：转义 反斜杠 / % / _ 后包成 %kw%"]
Mode --> |内存仓储| KH["keywordHits：逐字段 toLowerCase().includes(kw)"]
LP --> Sql["f1 ILIKE $n OR f2 ILIKE $ OR f3 ILIKE $n"]
KH --> Same["同一关键词 → 同一结果集"]
Sql --> Same
```

**图表来源**
- [packages/shared/src/utils.ts:53-70](file://packages/shared/src/utils.ts#L53-L70)

**章节来源**
- [packages/shared/src/utils.ts:1-80](file://packages/shared/src/utils.ts#L1-L80)
- [packages/shared/test/shared.spec.ts:86-99](file://packages/shared/test/shared.spec.ts#L86-L99)
- [apps/auth-service/src/user.repository.ts:69-73](file://apps/auth-service/src/user.repository.ts#L69-L73)
- [apps/auth-service/src/user.repository.ts:203-206](file://apps/auth-service/src/user.repository.ts#L203-L206)

### 服务侧权限守卫（authz.ts）
身份与权限由网关校验后通过 `x-user-id` / `x-permissions` 头下发，服务只做本地判定，不再回查认证服务；服务监听回环地址，只有网关能写入这两个头，因此头可信。守卫默认关闭——`AUTH_GUARD_MODE` 未设或非 `enforce` 时一律放行，以便本地直连脚本与单元测试不带身份头也能跑；部署与冒烟验证时置为 `enforce`。

```mermaid
flowchart TD
Req(["入站请求"]) --> Enabled{"AUTH_GUARD_MODE == enforce?"}
Enabled --> |否| Pass["返回 null，放行"]
Enabled --> |是| Norm["normalize：去掉末尾多余斜杠"]
Norm --> Public{"命中 publicPaths?"}
Public --> |是| Pass
Public --> |否| Cb{"命中 callbackPaths 且<br/>x-device-token 有效?"}
Cb --> |是| Pass
Cb --> |否| Uid{"有 x-user-id?"}
Uid --> |否| D401["401 未登录或登录已失效"]
Uid --> |是| Sess{"命中 sessionPaths?"}
Sess --> |是| Pass
Sess --> |否| Pick["pathPermissions 前缀覆盖优先<br/>否则 GET/HEAD 取 read，其余取 write"]
Pick --> Has{"parsePermissionHeader + hasPermission"}
Has --> |否| D403["403 无权限执行该操作（需要 X）"]
Has --> |是| Pass
```

**图表来源**
- [packages/shared/src/authz.ts:87-102](file://packages/shared/src/authz.ts#L87-L102)
- [packages/shared/src/authz.ts:74-81](file://packages/shared/src/authz.ts#L74-L81)

AuthzPolicy 字段
- read / write：GET、HEAD 与其它方法各自所需权限。
- publicPaths：无需身份即可访问的路径（登录等）。
- **callbackPaths（本轮新增）**：设备/算法回调路径。携带有效 `x-device-token` 直接放行；否则**继续按用户身份与写权限判定**，以便人工田间核查上报仍可提交数据。
- sessionPaths：仅需登录、不校验具体权限的路径。
- pathPermissions：按路径前缀覆盖所需权限，优先于读写默认值。
- 路径匹配规则由内部 matches 实现：等于声明路径，或以「声明路径 + /」为前缀，因此声明 `/api/v1/telemetry/report` 同时覆盖其子路径。

设备回调凭证相关 API
- constantTimeEquals(a, b)：用 node:crypto 的 timingSafeEqual 做定长时间比较，避免凭证被逐字节试探；先要求字节长度相等，**任一入参为空串一律判不等**（因此 `constantTimeEquals("", "")` 为 false，空凭证永不放行）。
- configuredDeviceToken()：读环境变量 `DEVICE_CALLBACK_TOKEN` 并 trim；未配置时返回空串，此时设备通道关闭，回调只能走用户身份。
- isDeviceCallbackAuthorized(headerValue)：把请求头值（缺省按空串）与 configuredDeviceToken() 交给 constantTimeEquals 判定。

身份头透传
- identityHeaders(request)：从入站请求中挑出 `x-user-id`、`x-permissions`、`x-tenant-id` 三项组成新的头对象，值为空的项不写入，`authorization`、`cookie` 等其余请求头不外泄。用于服务间调用（如 decision-service 取遥测墒情、weather-service 读遥测读数、operation-service 取天气预报）时把网关已校验的身份继续带下去。
- **透传不放大权限**：被调方仍用自己的 AuthzPolicy 对透传头做二次判定，调用方权限不足时被调方照样返回 403。

与网关侧的差异
- 服务侧守卫在 callbackPaths 上「凭证不匹配 → 回退按用户身份判定」，以便人工核查上报；网关侧对回调路由相反——设备凭证无效直接 401 拒绝，不回退用户身份，避免拿用户令牌试探设备通道。两处语义不同，接入时需按调用链起点判断。

**章节来源**
- [packages/shared/src/authz.ts:1-103](file://packages/shared/src/authz.ts#L1-L103)
- [apps/gateway-service/src/authz.ts:227-234](file://apps/gateway-service/src/authz.ts#L227-L234)
- [apps/telemetry-service/src/http.ts:345-349](file://apps/telemetry-service/src/http.ts#L345-L349)
- [apps/control-service/src/http.ts:225-230](file://apps/control-service/src/http.ts#L225-L230)
- [apps/video-service/src/http.ts:136-139](file://apps/video-service/src/http.ts#L136-L139)

## 依赖关系分析
- 入口文件 index.ts 聚合导出 errors、datetime、unit、area、paging、id、utils、authz 八个子模块，下游只依赖入口，不感知内部文件。
- utils.ts 依赖 errors.ts 中的 ValidationError，体现「工具函数与异常框架」的单向依赖。
- area.ts 不依赖同包的 unit.ts：面积口径自带 666.6667 近似常数，以保证与前端预览、SQL 迁移逐位一致。
- authz.ts 依赖 node:crypto（timingSafeEqual）、node:http 的类型，并复用 @agri/contracts 的 hasPermission / parsePermissionHeader，使服务侧与网关侧共用同一套权限判定语义；这也是 package.json 声明 @agri/contracts 依赖的原因。
- paging.ts 声明与 @agri/contracts 一致的 PageResult 结构但不引入契约包，保持数据结构层的独立性。
- id.ts 依赖 node:crypto 的 randomBytes 生成随机字节。

```mermaid
graph LR
index["index.ts"] --> errors["errors.ts"]
index --> datetime["datetime.ts"]
index --> unit["unit.ts"]
index --> area["area.ts"]
index --> paging["paging.ts"]
index --> id["id.ts"]
index --> utils["utils.ts"]
index --> authz["authz.ts"]
utils --> errors
area -. "自带 666.6667，不引 unit.ts" .- unit
id --> crypto["node:crypto randomBytes"]
authz --> crypto2["node:crypto timingSafeEqual"]
authz --> contracts["@agri/contracts"]
```

**图表来源**
- [packages/shared/src/index.ts:5-12](file://packages/shared/src/index.ts#L5-L12)
- [packages/shared/src/utils.ts:1](file://packages/shared/src/utils.ts#L1)
- [packages/shared/src/authz.ts:1-4](file://packages/shared/src/authz.ts#L1-L4)
- [packages/shared/src/id.ts:1](file://packages/shared/src/id.ts#L1)
- [packages/shared/src/area.ts:9-10](file://packages/shared/src/area.ts#L9-L10)

**章节来源**
- [packages/shared/src/index.ts:1-12](file://packages/shared/src/index.ts#L1-L12)
- [packages/shared/package.json:19-21](file://packages/shared/package.json#L19-L21)

## 性能与可靠性
- 纯函数设计：所有工具函数不修改外部状态，便于缓存与并行执行。
- 面积计算：cleanRing 与鞋带公式均为 O(n) 单次遍历，无第三方几何库开销；去重后再判定顶点数，退化几何（<3 点、共线、全部重复）诚实返回 0 而不是抛错，由调用方决定是否拒绝。
- 一致性优先于「更精确」：面积口径刻意维持与前端/SQL 逐位相同的等距圆柱近似，牺牲椭球精度换取台账可对账，代价由一致性用例显式拦住。
- 关键词检索：likePattern 为单遍正则替换；keywordHits 为逐字段短路与早停（some），不拼接字符串，避免造出跨字段假命中。
- 凭证比较：constantTimeEquals 走 timingSafeEqual 定长比较，长度不等时短路返回，不做逐字节提前返回，避免时间侧信道。
- 时间处理：UTC 字符串传输减少跨服务歧义；Intl.DateTimeFormat 用于时区计算，避免第三方库开销。
- 分页计算：O(1) 计算 pages，边界修正避免无效页。
- 标识生成：ULID 与雪花 ID 均具备高吞吐与低碰撞概率；雪花 ID 处理时钟回拨与序列号回绕。
- 内存友好：omitUndefined、chunk、identityHeaders 返回新对象/数组，避免原地修改带来的副作用。

[本节为通用指导，不直接分析具体文件]

## 故障排查指南
常见问题与定位方法
- 台账面积与前端预览对不上：确认三处是否都走 area.ts / geo.ts / 迁移 015 的同一算法，**不要**改成 PostGIS 椭球面积（差 0.1%~0.3% 会直接对不上台账）；检查是否漏了 roundAreaMu 的两位小数口径。
- 合并/拆分后面积异常增大或子块超过原块：面积必须按合并后的几何现算，不能用源地块面积求和；拆分侧允许每块两位小数的进位差。
- 关键词检索结果两套部署不一致：SQL 侧必须用 likePattern 生成模式（否则「%」捞全表、「_」当单字符通配），内存侧必须用 keywordHits 逐字段判定（拼接字段会造成跨字段假命中）。
- 回调接口返回 401：先确认 `AUTH_GUARD_MODE=enforce` 且该路径已列入 callbackPaths；再看 `DEVICE_CALLBACK_TOKEN` 是否配置——未配置时设备通道关闭，必须带 `x-user-id` + 对应写权限（或把路径改为 publicPaths）。
- 人工核查上报被 403：说明请求已按用户身份判定，需要携带该服务 write 权限对应的权限项。
- 服务间调用取不到数据或被调方 401：调用方须用 identityHeaders 透传身份三项；被调方仍按自身策略判定，权限不足属预期行为，不是透传失效。
- 时间解析失败：toUtcIso 与 dayRange 对非法输入抛 TypeError；写回 SQL 前用 toIsoTimestamp 归一 pg 返回的 Date。
- 分页异常：确认 page 与 size 是否为正数，toPageResult 会自动修正，但业务逻辑需配合合理默认值。
- 单位换算偏差：区分 unit.ts（已知数值换算）与 area.ts（按边界现算），二者使用的每亩平方米常数不同精度版本，不可混用同一手写字面量。
- 标识冲突：ULID 应保证时间单调；雪花 ID 若出现重复，检查时钟回拨与 sequence 回绕逻辑。
- 校验失败：assertDefined 抛出 ValidationError，查看 field 与 reason 定位字段级问题。

**章节来源**
- [packages/shared/src/area.ts:1-8](file://packages/shared/src/area.ts#L1-L8)
- [packages/shared/src/utils.ts:53-70](file://packages/shared/src/utils.ts#L53-L70)
- [packages/shared/src/authz.ts:38-59](file://packages/shared/src/authz.ts#L38-L59)
- [packages/shared/src/authz.ts:87-102](file://packages/shared/src/authz.ts#L87-L102)
- [packages/shared/src/datetime.ts:14-47](file://packages/shared/src/datetime.ts#L14-L47)
- [packages/shared/src/paging.ts:31-40](file://packages/shared/src/paging.ts#L31-L40)
- [packages/shared/src/id.ts:49-68](file://packages/shared/src/id.ts#L49-L68)
- [packages/shared/src/utils.ts:29-51](file://packages/shared/src/utils.ts#L29-L51)

## 结论
@agri/shared 通过清晰的模块划分与纯函数设计，为平台提供了稳定可靠的通用能力。异常框架统一了错误处理语义，日期时间与单位换算保证了数据一致性，分页与标识生成提升了可扩展性与可观测性。本轮补入的三块能力把「口径」进一步收拢到包内：area.ts 让后端、冒烟脚本与前端预览给出同一个台账面积；likePattern 与 keywordHits 让 SQL 与内存两套仓储在同一关键词下结果一致；authz.ts 的 callbackPaths 与 constantTimeEquals / configuredDeviceToken / isDeviceCallbackAuthorized 让设备回调与人工上报共用一套可验证的放行顺序，identityHeaders 让服务间调用在透传身份的同时不放大权限。双模同口径的工程约束本身属开发规范，本页只记录工具包自身的 API 与语义。

[本节为总结性内容，不直接分析具体文件]

## 附录：使用示例与测试覆盖

### 使用示例（路径指引）
- 异常与校验
  - 抛出字段级校验异常：参考 [packages/shared/src/utils.ts:29-34](file://packages/shared/src/utils.ts#L29-L34)
  - 自定义业务异常：参考 [packages/shared/src/errors.ts:7-19](file://packages/shared/src/errors.ts#L7-L19)
- 日期时间
  - 转换为 UTC ISO 字符串：参考 [packages/shared/src/datetime.ts:14-22](file://packages/shared/src/datetime.ts#L14-L22)
  - 数据库时间值归一：参考 [packages/shared/src/datetime.ts:34-47](file://packages/shared/src/datetime.ts#L34-L47)
  - 按东八区计算自然日区间：参考 [packages/shared/src/datetime.ts:106-118](file://packages/shared/src/datetime.ts#L106-L118)
- 单位换算
  - 亩转平方米：参考 [packages/shared/src/unit.ts:20-22](file://packages/shared/src/unit.ts#L20-L22)
  - 平方米转亩：参考 [packages/shared/src/unit.ts:29-31](file://packages/shared/src/unit.ts#L29-L31)
  - 公顷转亩：参考 [packages/shared/src/unit.ts:38-40](file://packages/shared/src/unit.ts#L38-L40)
- 地块面积口径
  - GeoJSON 外环算亩数并落库：`roundAreaMu(polygonAreaMu(ring))`，参考 [packages/shared/src/area.ts:62-73](file://packages/shared/src/area.ts#L62-L73)，调用见 [apps/plot-service/src/plot.service.ts:434-446](file://apps/plot-service/src/plot.service.ts#L434-L446)
  - 已知 [纬,经] 顺序的环：参考 [packages/shared/src/area.ts:36-60](file://packages/shared/src/area.ts#L36-L60)
  - 多环几何取最大环：先逐环调用 ringAreaMu，参考 [packages/shared/src/area.ts:62-68](file://packages/shared/src/area.ts#L62-L68)
- 关键词检索（双模同口径）
  - SQL 侧构造 ILIKE 条件：参考 [apps/auth-service/src/user.repository.ts:203-206](file://apps/auth-service/src/user.repository.ts#L203-L206)
  - 内存侧判定：参考 [apps/auth-service/src/user.repository.ts:69-73](file://apps/auth-service/src/user.repository.ts#L69-L73)
- 权限守卫
  - 声明回调路径的设备/身份双通道：参考 [packages/shared/src/authz.ts:24-25](file://packages/shared/src/authz.ts#L24-L25)、[apps/telemetry-service/src/http.ts:347-349](file://apps/telemetry-service/src/http.ts#L347-L349)
  - 服务间调用透传身份头：参考 [packages/shared/src/authz.ts:65-72](file://packages/shared/src/authz.ts#L65-L72)、[apps/weather-service/src/http.ts:192-196](file://apps/weather-service/src/http.ts#L192-L196)
- 分页
  - 组装分页结果：参考 [packages/shared/src/paging.ts:31-40](file://packages/shared/src/paging.ts#L31-L40)
- 标识生成
  - 生成 ULID：参考 [packages/shared/src/id.ts:24-45](file://packages/shared/src/id.ts#L24-L45)
  - 生成雪花 ID：参考 [packages/shared/src/id.ts:51-68](file://packages/shared/src/id.ts#L51-L68)
- 通用工具
  - 空值判定与断言：参考 [packages/shared/src/utils.ts:3-6](file://packages/shared/src/utils.ts#L3-L6)、[packages/shared/src/utils.ts:29-34](file://packages/shared/src/utils.ts#L29-L34)
  - 剔除 undefined 字段：参考 [packages/shared/src/utils.ts:13-21](file://packages/shared/src/utils.ts#L13-L21)
  - 数组分片：参考 [packages/shared/src/utils.ts:42-51](file://packages/shared/src/utils.ts#L42-L51)
  - 异步等待：参考 [packages/shared/src/utils.ts:76-80](file://packages/shared/src/utils.ts#L76-L80)

### 单元测试覆盖情况
shared.spec.ts 从主入口导入被测符号，覆盖以下关键场景：
- 分页结果自动计算总页数与边界修正
- 数据库时间值统一转 ISO（含空值、数字、带时区字符串、无法解析原样返回）
- 单位换算符合定义与两条路径一致性
- 按东八区切分自然日与非法输入抛 TypeError
- ULID 长度与唯一性、雪花 ID 十进制字符串与正值
- 工具函数在边界输入下的行为（chunk、omitUndefined、assertDefined）
- 业务异常携带错误码、状态码与字段级详情
- 关键词检索双模口径：likePattern 对 `%`、`_`、反斜杠的转义，keywordHits 的逐字段、大小写不敏感与缺字段不参与匹配

authz.spec.ts 独立覆盖守卫语义：
- 未开启守卫时一律放行；enforce 下公开路径免身份、缺身份 401
- sessionPaths 仅需登录、读写方法选择、通配权限放行、403 提示所需权限、pathPermissions 覆盖与尾部斜杠归一
- 设备回调凭证：callbackPaths 下有效 x-device-token 放行，凭证错误/缺失回退用户身份判定（无身份 401、缺写权限 403、带写权限放行）；未配置 DEVICE_CALLBACK_TOKEN 时空凭证永不放行；constantTimeEquals 对空串、等长不等值、不同长度的判定
- identityHeaders：只透传身份三项、缺失项不写空值、authorization/cookie 不外泄；透传头让被调方守卫按原权限放行或拒绝

```mermaid
flowchart TD
Test1["shared.spec.ts"] --> C1["分页/时间归一/单位/自然日/标识/工具/异常/关键词口径"]
Test2["authz.spec.ts"] --> C2["守卫开关/公开与会话路径/读写与覆盖/回调凭证/身份头透传"]
C1 --> Verify["断言期望行为与退化输入"]
C2 --> Verify
Verify --> Pass["通过"]
```

**图表来源**
- [packages/shared/test/shared.spec.ts:22-100](file://packages/shared/test/shared.spec.ts#L22-L100)
- [packages/shared/test/authz.spec.ts:22-123](file://packages/shared/test/authz.spec.ts#L22-L123)

**章节来源**
- [packages/shared/test/shared.spec.ts:1-100](file://packages/shared/test/shared.spec.ts#L1-L100)
- [packages/shared/test/authz.spec.ts:1-123](file://packages/shared/test/authz.spec.ts#L1-L123)
- [apps/web/test/geo.spec.ts:57-87](file://apps/web/test/geo.spec.ts#L57-L87)