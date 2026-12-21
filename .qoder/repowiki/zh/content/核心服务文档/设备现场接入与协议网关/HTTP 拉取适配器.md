# HTTP 拉取适配器

<cite>
**本文档引用的文件**
- [pull-adapter.ts](file://apps/iot-service/src/pull-adapter.ts)
- [pull-spool.ts](file://apps/iot-service/src/pull-spool.ts)
- [pull-adapter.spec.ts](file://apps/iot-service/test/pull-adapter.spec.ts)
- [main.ts](file://apps/iot-service/src/main.ts)
- [docker-compose.yml](file://infra/docker-compose.yml)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖分析](#依赖分析)
7. [性能与容错特性](#性能与容错特性)
8. [部署与运维](#部署与运维)
9. [排错指南](#排错指南)
10. [结论](#结论)

## 简介
HTTP 拉取适配器是 iot-service 新增的第三方 IoT 平台接入通道。当厂商只暴露 HTTP JSON 数据接口而不开放 MQTT 直连时，平台通过该适配器按固定周期拉取遥测数据，经 mapping 层映射为平台统一的遥测 report 模型，再转发给 telemetry 服务落库；其契约与 MQTT 直连上报相同，从而保持下游系统对设备上报来源无感。

适配器提供“先落盘、再投递”的边缘断网续传能力：首次拉到点后立即冻结 recordedAt 并入队持久缓存；只有当遥测报告成功送达或收到 4xx 永久拒绝后，才从队头移除对应条目。网络异常或远端 5xx 保留在队列中等待 flush 重试，进程重启后从磁盘恢复未消费队头继续补传。FIFO 容量由 capacity 控制，超限淘汰最旧点，避免长时间断网撑满内存或磁盘。

## 项目结构
与本主题直接相关的代码集中在 iot-service 模块中：

```mermaid
graph TB
  subgraph "iot-service"
    A["pull-adapter.ts<br/>适配器实现与调度"]
    B["pull-spool.ts<br/>MemoryPullSpool / FilePullSpool"]
    C["main.ts<br/>环境变量启动入口"]
    D["test/pull-adapter.spec.ts<br/>功能与边界测试"]
  end

  E["infra/docker-compose.yml<br/>iot-pull-spool volume"] --> C

  A --> B
  C --> A
  D --> A
  D --> B
```

**图示来源**
- [pull-adapter.ts:1-4](file://apps/iot-service/src/pull-adapter.ts#L1-L4)
- [pull-spool.ts:1-20](file://apps/iot-service/src/pull-spool.ts#L1-L20)
- [main.ts:7](file://apps/iot-service/src/main.ts#L7)
- [pull-adapter.spec.ts:1-4](file://apps/iot-service/test/pull-adapter.spec.ts#L1-L4)
- [docker-compose.yml:137-141](file://infra/docker-compose.yml#L137-L141)

## 核心组件

### PullSourceConfig：拉取源配置

| 字段 | 类型 | 默认 / 含义 |
|---|---|---|
| name | string | 日志标识；由解析器回退到 url |
| url | string | 厂商 HTTP 接口地址，必须非空 |
| method | GET \| POST | 缺省 GET；POST 时使用 body |
| headers | Record<string,string> | 可选请求头，可覆盖全局头 |
| body | unknown | 仅 method=POST 时发送 |
| intervalMs | number | 拉取周期毫秒数，下限 1000 |
| extract | string | 响应体中的点数组路径，如 `data.items`，缺省根即数组 |
| mapping | Record<string,string> | 厂商字段名到平台字段名的映射，未给出则按同名取 |

mapping 支持 metric、value、deviceNo、deviceId、plotCode、unit、recordedAt、depthCm 等透传字段重写；其中 metric、value 必填，value 必须为有限数值，否则整条记录丢弃。

**章节来源**
- [pull-adapter.ts:17-48](file://apps/iot-service/src/pull-adapter.ts#L17-L48)
- [pull-adapter.ts:86-150](file://apps/iot-service/src/pull-adapter.ts#L86-L150)

### PullAdapter：对外 API

| 方法 | 行为 |
|---|---|
| start() | 为每个 source 启动即时首轮拉取和 setInterval 轮询；interval 最小值 1000ms；多源且启用缓存时启动 5 秒 flush 定时器 |
| stop() | 标记停止、清理定时器并等待活跃任务完成 |
| pullOnce() | 同步遍历全部 source，立即执行一轮；返回成功转发的点数 |
| flush() | FIFO 依次尝试重放缓存头部条目；成功或删除队头，遇永久拒绝跳过但继续后续项 |
| spoolSize() | 返回当前待补传缓存条目数 |

适配器在每次成功 deliver 后调用 onDeviceActivity(deviceId)，以便上层把设备标记为在线。

**章节来源**
- [pull-adapter.ts:61-77](file://apps/iot-service/src/pull-adapter.ts#L61-L77)
- [pull-adapter.ts:252-307](file://apps/iot-service/src/pull-adapter.ts#L252-L307)

### MemoryPullSpool：纯内存 FIFO 缓冲

MemoryPullSpool 使用普通数组维护 FIFO：
- size 读取内部 entries.length；
- enqueue 将一批 PullSpoolEntry 追加到尾部；
- peek 取队头；removeHead 弹出队头；
- persist 为空操作。

它是默认构造器的 fallback 路径，也是 filePath 未指定时的实现；由于没有 fsync 或 rename 语义，仅适合测试和不要求容器重启恢复的场景。

**章节来源**
- [pull-spool.ts:20-41](file://apps/iot-service/src/pull-spool.ts#L20-L41)

### FilePullSpool：PID 临时文件原子快照持久化

FilePullSpool 实现面向磁盘的持久化队列：
1. 构造函数用 path.resolve 规范化 filePath；
2. mkdirSync(path.dirname(filePath), { recursive: true }) 保证父目录存在；
3. 若已有 filePath，JSON.parse(readFileSync(...)) 加载为内部 entries 数组；非数组抛错；
4. 启动期如果 entries.length > capacity，裁剪到 capacity 并立即 persist()；
5. enqueue 追加后计算 dropped，删除超过容量的最旧项，并在有新写入或发生淘汰时调用 persist()；
6. persist() 打开 `${filePath}.${process.pid}.tmp`，writeFileSync 写出 JSON，fsyncSync 刷新磁盘，finally closeSync，然后 renameSync 原子覆盖目标文件。

因此它不是对原文件就地 append，而是以 PID 临时文件 + fsync + rename 构造“原子快照”。这种设计让进程重启后能恢复一致状态，避免写入到一半的文件破坏整个队列。

注意：pull-adapter.ts 构造 spool 时包裹了 try/catch，会把 FilePullSpool 构造函数抛出的损坏错误降级为 MemoryPullSpool 并输出告警，所以单个损坏缓存文件不会阻止服务启动。

**章节来源**
- [pull-spool.ts:42-94](file://apps/iot-service/src/pull-spool.ts#L42-L94)
- [pull-adapter.ts:115-128](file://apps/iot-service/src/pull-adapter.ts#L115-L128)
- [pull-adapter.spec.ts:175-233](file://apps/iot-service/test/pull-adapter.spec.ts#L175-L233)

### main.ts：运行期开关与环境变量

main.ts 负责把环境变量注入 createPullAdapter：

| 环境变量 | 缺省值 | 行为 |
|---|---:|---|
| IOT_PULL_ENABLED | false | 小写 `1`、`true` 才解析并创建拉取源 |
| IOT_PULL_SOURCES | 空字符串 | parsePullSources 返回数组；非法整体被忽略 |
| IOT_PULL_SPOOL_CAPACITY | 5000 | Number(...) 验证，非整数或负数回退 5000；capacity=0 关闭缓冲直接投递 |
| IOT_PULL_SPOOL_PATH | /app/data/iot-pull-spool.json | 传给 options.spool.filePath，用于磁盘持久缓存 |

spool 构造传入时：
- capacity 取自 Number.isInteger(configuredSpoolCapacity) && configuredSpoolCapacity >= 0 ? configuredSpoolCapacity : 5000；
- filePath 取自 process.env.IOT_PULL_SPOOL_PATH ?? '/app/data/iot-pull-spool.json'。

createPullAdapter 内再次计算 `spoolCapacity = Math.max(0, options.spool?.capacity ?? 5000)`，并把 filePath 转为 FilePullSpool；若构造失败则降级内存缓存。

**章节来源**
- [main.ts:144-169](file://apps/iot-service/src/main.ts#L144-L169)
- [pull-adapter.ts:110-128](file://apps/iot-service/src/pull-adapter.ts#L110-L128)

## 架构总览

```mermaid
sequenceDiagram
  participant Schedule as "定时调度器"
  participant Adapter as "PullAdapter"
  participant Spool as "PullSpool(内存/文件)"
  participant Vendor as "厂商 HTTP 接口"
  participant Telemetry as "telemetry 服务端"

  Note over Schedule: start()/setInterval(intervalMs)
  loop 每 intervalMs
    Adapter->>Vendor: GET/POST 请求
    alt 2xx
      Vendor-->>Adapter: JSON 数据
      Adapter->>Adapter: extractArray + mapItem(mapping)
      loop 每个有效点
        Adapter->>Telemetry: POST /api/v1/telemetry/report
        alt 2xx
          Telemetry-->>Adapter: 成功
          Adapter->>Adapter: onDeviceActivity(deviceId)
        else 4xx
          Telemetry-->>Adapter: 400/404
          Adapter->>Adapter: drop（不入缓存）
        else 5xx 或网络异常
          Telemetry-->>Adapter: 5xx/throw
          Adapter->>Spool: freeze(point)+enqueue
          Spool->>Spool: persist()
        end
      end
    else 非 2xx 或请求异常
      Vendor-->>Adapter: 非 2xx/错误
      Adapter->>Adapter: 跳过本轮 source
    end
  end

  Note over Adapter: flush() 串行回放缓存
  Adapter->>Spool: peek()
  loop 队头元素
    Adapter->>Telemetry: 按原 recordedAt 重试
    alt 成功或永久拒绝
      Adapter->>Spool: removeHead()
      Spool->>Spool: persist()
    else 仍需重试
      Adapter->>Adapter: 继续下一项，不 shift
    end
  end
```

**图示来源**
- [pull-adapter.ts:115-200](file://apps/iot-service/src/pull-adapter.ts#L115-L200)
- [pull-adapter.ts:252-307](file://apps/iot-service/src/pull-adapter.ts#L252-L307)
- [pull-spool.ts:42-94](file://apps/iot-service/src/pull-spool.ts#L42-L94)

## 详细组件分析

### “先落盘再投递”的一致性语义

PullAdapter 的实际行为如下：

1. 拉到一个厂商原始点，resolveDeviceId 得到 platform deviceId；
2. 调用 deliver(report)；
   - 成功 2xx：调用 onDeviceActivity(deviceId)，计数+1；
   - 4xx（400/404）：视为永久脏数据，drop 且不入缓存；
   - 非 ok 或非 4xx，包括 throw：返回 retry；
3. retry 路径进入 enqueue：
   - splice 队尾；freeze(point) 生成带有记录的 recordedAt 的点；
   - spool.enqueue(entries) 写入数组并触发 FilePullSpool.persist()；
   - 若返回 dropped>0，记录“边缘缓存已满，淘汰最旧点”；
4. 拉取结束后检查 spool.size，如有残留输出“遥测暂存待补传”提示；
5. flush() 按 peek→deliver 顺序处理队头；
   - sent 或 drop：removeHead() 并从持久队列移除；
   - retry：留在队首，flush() 不再向前移动，等待下次 flush；
6. FilePullSpool 每次增删都调用 persist()，写出 `${filePath}.${process.pid}.tmp`，fsyncSync 后 renameSync 原子替换；
7. 进程 restart 后，新 FilePullSpool 构造函数从 filePath 读入队列，flush 从已存在的队头恢复补传。

这个流程意味着：断网期间每条有效记录都会尽快写盘；正常链路恢复后，同一批记录可能在内存中重复参与多次 flush 扫描，但最终达到稳定态。

**章节来源**
- [pull-adapter.ts:115-200](file://apps/iot-service/src/pull-adapter.ts#L115-L200)
- [pull-spool.ts:42-94](file://apps/iot-service/src/pull-spool.ts#L42-L94)
- [pull-adapter.spec.ts:175-233](file://apps/iot-service/test/pull-adapter.spec.ts#L175-L233)

### 数据从厂商到遥测报告的处理流

```mermaid
flowchart TD
  Start(["拉取一轮"]) --> Fetch["请求厂商 URL"]
  Fetch --> ResponseOK{"响应是否 2xx"}
  ResponseOK -->|否| SkipSource["记录警告并跳过该 source"] --> Done(["返回转发计数"])
  ResponseOK -->|是| ReadJson["解析 JSON"]
  ReadJson --> Extract["extractArray(path)"]
  Extract --> ForEach{"遍历原始项"}
  ForEach --> MapOk{"mapItem 有效？"}
  MapOk -->|否| NextItem["跳过脏点"] --> ForEach
  MapOk --> ResolveId["resolveDeviceId(deviceNo)"]
  ResolveId --> HasId{"能否得到平台 deviceId"}
  HasId -->|否| WarnSkip["记录告警并跳过"] --> ForEach
  HasId --> Deliver["deliver(report)"]
  Deliver --> Result{"结果"}
  Result -->|sent| ForwardInc["转发计数+1，onDeviceActivity"] --> ForEach
  Result -->|retry| Freeze["freeze(point) 带 recordedAt"] --> Enqueue["spool.enqueue(persist)"] --> ForEach
  Result -->|drop| Drop["永久拒绝，不入缓存"] --> ForEach
  ForEach --> FlushCheck{"缓存有残留？"}
  FlushCheck -->|是| LogPending["记录 pending 日志"]
  FlushCheck --> Done
```

**图示来源**
- [pull-adapter.ts:115-200](file://apps/iot-service/src/pull-adapter.ts#L115-L200)

#### 关键算法说明

1. **extractArray(payload, path)**
   - 按 `.` 拆分路径逐级读取属性；遇到 null/undefined/非对象返回空数组；
   - 最终值不是数组也返回空数组；适配 `{ data: { items: [...] } }` 等多层嵌套响应。

2. **mapItem(raw, mapping)**
   - 先经 mapping 取厂商键，再以平台字段名填充；
   - metric 必须非空，value 必须 `Number.isFinite`；无效值返回 null；
   - depthCm 只接受整数形式深度，浮点被忽略；
   - recordedAt 保持字符串，允许空值供 freeze 处理。

3. **deliver(point, deviceId)**
   - POST 到 `/api/v1/telemetry/report`，带 x-tenant-id、x-device-token 头；
   - AbortSignal.timeout(5000) 使网络超时或 fetch 异常统一转化为 retry；
   - response.ok → sent；status 400/404 → drop；其余 → retry。

4. **freeze(point)**
   - 已带 recordedAt 的点原样透传；
   - 未带时间戳的点插入 ISO 时间字符串，使补传仍反映真实采集时刻而非 flush 瞬间。

**章节来源**
- [pull-adapter.ts:86-200](file://apps/iot-service/src/pull-adapter.ts#L86-L200)
- [pull-adapter.spec.ts:24-79](file://apps/iot-service/test/pull-adapter.spec.ts#L24-L79)

### 定时轮询、flush 串行与进程恢复

- start() 会为每个 source 立即调用 pullSource，再以 setTimeout/setInterval 轮询；
- intervalMs 运行时受 `Math.max(1000, source.intervalMs)` 约束；
- active Promise 集合跟踪活跃拉取任务，stop() 等待所有任务结束；
- flush() 自保护：调用方 await 一个 flushing Promise，第二次 flush 复用上一次未完成的任务，从而避免并发竞争同一缓存；
- 拉取与补统共用同一个 spool：拉取失败入队 flush，flush 成功后 removeHead。

pull-adapter.spec.ts 还覆盖了“进程重启后从磁盘恢复缓存并补传，发送成功后持久移除”的行为，这由 FilePullSpool 的持久序列化与构造函数加载共同支撑。

**章节来源**
- [pull-adapter.ts:208-307](file://apps/iot-service/src/pull-adapter.ts#L208-L307)
- [pull-adapter.spec.ts:201-260](file://apps/iot-service/test/pull-adapter.spec.ts#L201-L260)

### 配置解析：parsePullSources

parsePullSources 把 IOT_PULL_SOURCES JSON 文本解析为 PullSourceConfig[]：

| 输入位置 | 规则 |
|---|---|
| 整体 | 非字符串或未修剪空白返回空数组 |
| JSON 解析 | 非法抛错返回空数组 |
| 顶层类型 | 必须是数组；元素非对象跳过 |
| url | 必须非空；缺失项跳过 |
| name | 非空 trimmed string，否则回退 url |
| method | POST 才设为 POST，其他归为 GET |
| intervalMs | 有限正数保留；否则回退 60000 |
| headers/body/extract/mapping | 校验类型后选择性保留 |

测试断言中“缺省周期为 60000”来自解析阶段；start() 又将其约束为最低 1000ms，两条约束共同生效。

**章节来源**
- [pull-adapter.ts:295-351](file://apps/iot-service/src/pull-adapter.ts#L295-L351)
- [pull-adapter.spec.ts:201-207](file://apps/iot-service/test/pull-adapter.spec.ts#L201-L207)

## 依赖分析

```mermaid
graph LR
  Main["main.ts<br/>环境驱动启动"] --> Adapter["pull-adapter.ts<br/>createPullAdapter"]
  Adapter --> Spool["pull-spool.ts<br/>MemoryPullSpool/FilePullSpool"]
  Test["pull-adapter.spec.ts"] --> Adapter
  Test --> Spool
  Adapter --> Telemetry["外部 telemetry 服务<br/>POST /api/v1/telemetry/report"]
  Adapter --> Vendor["外部厂商 HTTP 接口"]
  Compose["infra/docker-compose.yml<br/>iot-pull-spool volume"] --> DataDir["/app/data"]
```

**图示来源**
- [main.ts:144-169](file://apps/iot-service/src/main.ts#L144-L169)
- [pull-adapter.ts:1-4](file://apps/iot-service/src/pull-adapter.ts#L1-L4)
- [pull-spool.ts:1-20](file://apps/iot-service/src/pull-spool.ts#L1-L20)
- [pull-adapter.spec.ts:1-4](file://apps/iot-service/test/pull-adapter.spec.ts#L1-L4)
- [docker-compose.yml:137-141](file://infra/docker-compose.yml#L137-L141)

适配器与外围仅有两类耦合：
- 厂商 HTTP 端点：url、method、headers、body、extract、mapping；
- 平台 telemetry 上报端点：固定的 `/api/v1/telemetry/report`，携带 tenant-id、device-token 和设备载荷。

内部模块边界清晰：拉取、映射、缓冲、定时、上报职责分离；测试通过 injectable fetchImpl、now 指针和 mkdtemp 临时目录隔离网络、时间与文件系统。

**章节来源**
- [pull-adapter.ts:110-200](file://apps/iot-service/src/pull-adapter.ts#L110-L200)
- [pull-adapter.spec.ts:1-4](file://apps/iot-service/test/pull-adapter.spec.ts#L1-L4)

## 性能与容错特性

| 需求主张 | 实现验证 | 细节 |
|---|---|---|
| 新增第三方 IoT 平台 HTTP 定时拉取通道 | pull-adapter.ts + main.ts | 拉取与 MQTT 直连共享遥测 report 契约 |
| 按 IOT_PULL_SOURCES 配置 URL、周期、字段映射 | parsePullSources + createPullAdapter.sources | 每项独立 intervalMs、mapping、extract、method、headers、body |
| IOT_PULL_ENABLED=1 启用 | `['1','true'].includes(value.toLowerCase())` | 未启用不创建拉取源 |
| 支持 POST 请求体和 extract 路径 | createPullAdapter.options | 构造 fetchInit 时追加 body，extractArray 解析嵌套路径 |
| 断网续传 | deliver→retry→enqueue → flush | 5 秒 flush 定时器，FIFO 顺序回放 |
| MemoryPullSpool 作为默认/降级实现 | new MemoryPullSpool(spoolCapacity) | 用于 filePath 未指定或 FilePullSpool 构造失败 |
| FilePullSpool 原子持久化 | tmp 文件 + fsyncSync + renameSync | 每次增删触发 persist()，启动时 load 已存在队列 |
| 启动期损坏降级为内存缓存 | try/catch FilePullSpool 构造 | 输出“边缘缓存文件不可用，回退内存队列” |
| 缓存容量默认 5000 | options.spool?.capacity ?? 5000；main.ts 也设缺省 5000 | IOT_PULL_SPOOL_CAPACITY 可覆盖；0 关闭缓冲 |
| 入缓存条件为网络中断或 5xx | 捕获 throw 和非 ok 非 4xx 均重试 | 4xx 归为 drop |
| FIFO 淘汰 oldest | entries.splice(0, dropped) | 满仓记录丢点告警，持久后立即更新磁盘 |
| 每 5 秒 flush 补传 | setInterval 5000ms | 多源与 flush 相互独立 |
| 缺失 recordedAt 冻结时间戳 | freeze(point) 使用 now() | 补传沿用冻结值，而不是刷新瞬间 |
| 覆盖 pullOnce/spoolSize/flush | PullAdapter 接口明确返回这些方法 | pullOnce 返回成功转发点数 |
| 覆盖 mapItem/extractArray | 工具函数对外导出 | 测试覆盖嵌套路径、脏点、整数深度等行为 |
| 进程重启恢复未消费队头 | test 用例覆盖 mkdtemp + FilePullSpool filePath | 新进程 flush 后 send+removeHead+persist |

需要纠正的主张：
- “IOT_PULL_SOURCES 配置 URL/周期/字段映射” —— parsePullSources 确把 JSON 文本解析成 PullSourceConfig[]，但解析阶段的缺省周期是 60000 毫秒，并非示例可能暗示的其他值。
- “IOT_PULL_SPOOL_CAPACITY 默认 5000” —— main.ts 设置默认 5000，适配器构造函数也有 `options.spool?.capacity ?? 5000`；二者一致。
- “FilePullSpool 直接在原文件上追加” —— 源码实际是 PID 临时文件 + fsync + rename 原子替换，以避免部分写入文件污染完整队列。
- “main.ts 直接把 IOT_PULL_SPOOL_PATH 传入” —— 正确路径是通过 `spool: { capacity, filePath }` 选项注入 createPullAdapter。

**章节来源**
- [pull-adapter.ts:86-351](file://apps/iot-service/src/pull-adapter.ts#L86-L351)
- [pull-spool.ts:20-94](file://apps/iot-service/src/pull-spool.ts#L20-L94)
- [pull-adapter.spec.ts:144-260](file://apps/iot-service/test/pull-adapter.spec.ts#L144-L260)
- [main.ts:144-169](file://apps/iot-service/src/main.ts#L144-L169)

## 部署与运维

### 必需与可选环境变量

| 环境变量 | 推荐用途 | 缺省值 / 限制 |
|---|---|---|
| IOT_PULL_ENABLED | 开启/关闭 HTTP 拉取适配器 | `['1','true']` 以外值等效 false |
| IOT_PULL_SOURCES | 厂商拉取源 JSON 数组；name/url/method/headers/body/intervalMs/extract/mapping | 非法整体被忽略，不崩溃 |
| IOT_PULL_SPOOL_CAPACITY | 边缘缓存最大点数 | Number(...) 不足整数或负数回退 5000；0 关闭 |
| IOT_PULL_SPOOL_PATH | 本地持久缓存文件路径 | `/app/data/iot-pull-spool.json` |
| TELEMETRY_SERVICE_URL | telemetry 服务地址 | `http://127.0.0.1:3004` |
| DEVICE_CALLBACK_TOKEN | 遥测上报 device token | 可选 |
| TENANT_ID | 租户 ID | 回退 DEFAULT_TENANT |

capacity=0 时的效果是由 createPullAdapter 的 `spoolCapacity = Math.max(0, options.spool?.capacity ?? 5000)` 决定：spool 仍可创建，但 enqueue 最多保留 0 条，即新入队会立刻淘汰掉自身，从而等价于“直接投递、不落盘”。

### Docker Volume 持久化

docker-compose.yml 中已经定义 iot-pull-spool named volume，并通过 `../backups:/app/backups` 所在的 iot-service container 配置把 iot-pull-spool 挂载到 /app/data：

```yaml
services:
  ...
  iot-service:
    volumes:
      # ...
      - iot-pull-spool:/app/data
volumes:
  iot-pull-spool:
```

这使得容器镜像换装或重新创建时，/app/data/iot-pull-spool.json 可通过 Docker named volume 跨容器生命周期保存，从而实现进程重启后的断网续传恢复。

**章节来源**
- [main.ts:161-169](file://apps/iot-service/src/main.ts#L161-L169)
- [docker-compose.yml:137-141](file://infra/docker-compose.yml#L137-L141)

## 排错指南

| 现象 | 可能原因 | 定位建议 |
|---|---|---|
| 没有拉取任务启动 | IOT_PULL_ENABLED 不在 `['1','true']` 中，或 IOT_PULL_SOURCES 为空/非法 | 检查环境变量；main.ts 打印“拉取接入已开启但 IOT_PULL_SOURCES 为空或非法” |
| 某个厂商 source 无数据上报 | 上游 URL 非 2xx、JSON 无法解析、extract 路径不匹配 | 查看 `[pull-adapter]` 日志中“拉取源返回非 2xx”或“拉取源请求失败” |
| 缓存持续增长 | 连续 5xx 或网络异常，flush 仍反复重试但尚未成功 | 检查 telemetry 服务状态、网络连通性，以及 spoolSize() |
| 缓存被迅速清空 | 到达 capacity 后 oldest 被淘汰 | 检查 IOT_PULL_SPOOL_CAPACITY；关注“边缘缓存已满，淘汰最旧点” |
| 上报重复或时序异常 | 本适配器未在数据库层去重；幂等依赖 telemetry 端 `(deviceId, metric, depthCm, recordedAt)` | 确保上游记录包含稳定 recordedAt，避免同采集时间多次发送 |
| 设备未被点亮为在线 | resolveDeviceId 失败导致 deviceId 为空，点被跳过 | 检查厂商 deviceNo 是否能在台账映射到平台 deviceId |
| 字段映射无效 | mapping 中没有为 metric/value/deviceNo 指定厂商键，或 value 非有限数值 | 对照 PASSTHROUGH_FIELDS 与 mapping 配置 |
| POST 请求未发出 body | 未显式设置 method=POST，或 body 配置不正确 | 配置中写明 method 为 POST 并附带 body |
| 容器重启后缓存丢失 | IOT_PULL_SPOOL_PATH 未指向 docker volume 挂载目录 /app/data | 检查 docker-compose.yml 的 iot-pull-spool 挂载及环境变量 filePath |
| FilePullSpool 构建失败 | 目录不可写、JSON 格式损坏、entries 非数组 | 查看“边缘缓存文件不可用，回退内存队列”，确认 /app/data 权限与文件格式 |

关键日志关键词：
- “拉取源返回非 2xx”
- “拉取源请求失败”
- “拉取点未匹配到台账设备，已跳过”
- “拉取点上报遥测失败”
- “边缘缓存已满，淘汰最旧点”
- “遥测暂存待补传”
- “边缘缓存补传完成”
- “边缘缓存文件不可用，回退内存队列”
- “拉取源已启动”
- “拉取源首轮失败 / 轮询失败 / 边缘缓存补传失败”

**章节来源**
- [pull-adapter.ts:115-200](file://apps/iot-service/src/pull-adapter.ts#L115-L200)
- [pull-adapter.ts:252-307](file://apps/iot-service/src/pull-adapter.ts#L252-L307)
- [pull-spool.ts:42-94](file://apps/iot-service/src/pull-spool.ts#L42-L94)

## 结论
HTTP 拉取适配器把第三方厂商云平台的周期性 HTTP 查询纳入统一的设备接入模型。它的可靠性建立在三个机制之上：

1. **厂商差异隔离**：url、method、headers、body、extract、mapping 把协议和字段差异集中到配置层，更换品牌只改配置；
2. **统一遥测报告契约**：上报载荷与 MQTT 链路共享同样的 platform field 结构，下游监控与诊断无需区分数据来源；
3. **可恢复的边断网续传**：首次拉到点即冻结 recordedAt 入队 FilePullSpool，通过网络超时、5xx 或网络异常进入 FIFO 缓存，flush 按原采集时间串行进回放；容量满则保最新、弃最旧，进程重启后从 /app/data/iot-pull-spool.json 恢复未消费队头。

对于部署方，最重要的操作点是正确设置 IOT_PULL_ENABLED、IOT_PULL_SOURCES，并通过 IOT_PULL_SPOOL_CAPACITY 调整缓存规模；如需容器换装后续传，应保持 IOT_PULL_SPOOL_PATH 指向 docker-compose.yml 中的 iot-pull-spool volume 所挂载的 /app/data。对于扩展方，新增厂商应优先维护独立的 PullSourceConfig 和 mapping，而不是修改通用解析与投递逻辑。