## 1. 使用的框架与工具

- NestJS 子服务统一使用自研 `@agri/observability` 包提供的结构化日志，**不依赖 winston/pino/bunyan** 等第三方日志库。
- 日志输出为**单行 JSON**（`JSON.stringify(record) + '\n'`），默认直接写入 `process.stdout`；测试或自定义场景可通过 `sink` 选项替换为采集函数。
- 已装配 `LoggerService` + `configureDecorators` 的 Nest 服务入口：`apps/decision-service/src/main.ts`、`apps/telemetry-service/src/main.ts`、`apps/weather-service/src/main.ts`、`apps/plot-service/src/main.ts`、`apps/tractor-service/src/main.ts`。
- 未使用 `LoggerService`、仍以 `console.log/console.warn/error` 输出非结构化文本的服务包括：`iot-service`、`control-service`、`auth-service`。其中 `control-service` 通过 `[control-service] ...` 前缀的 console 输出诊断信息，不符合 LoggerService JSON 规范；`iot-service` 在 `main.ts` 中使用原生 `console` 打印服务启动、MQTT/拉取网关接入状态和离线扫描结果，未接入 observability。

## 2. 核心文件与包

- `packages/observability/src/logger.ts`：定义 `LOG_LEVELS`、`LogLevel`、`LogRecord`、`LoggerOptions` 与 `LoggerService` 类（零外部依赖）。
- `packages/observability/src/decorators.ts`：`@Traced` / `@Metered` 方法装饰器，自动记录耗时并写入 debug/error 日志。
- `packages/observability/src/index.ts`：统一导出 logger/metrics/trace/collectors/decorators，并在顶部注释中声明“日志、链路与指标三者共享同一套上下文标识”。
- 标准装配示例（决策/遥测/天气/地块/拖拉机服务）。
- `scripts/perf-load.mjs`：性能压测脚本仍通过 `process.stdout.write('[perf] ...')` 输出进度，未使用该 LoggerService。

## 3. 架构与约定

### 3.1 日志记录结构

`LogRecord` 固定字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `timestamp` | string (ISO) | 记录时间 |
| `level` | `debug`\|`info`\|`warn`\|`error` | 级别 |
| `service` | string | 服务名（构造时传入） |
| `message` | string | 业务消息 |
| `traceId` | string? | 链路标识（可选） |
| `[key: string]` | unknown | 扩展上下文字段 |

所有字段经 `JSON.stringify + '\n'` 换行输出，便于外部采集端逐行解析。

### 3.2 级别策略

- 内置四级：`debug`(10)、`info`(20)、`warn`(30)、`error`(40)，数值越大越严重。
- 默认级别为 `info`；决策服务等侧通过 `parseLogLevel(process.env.LOG_LEVEL)` 白名单解析后覆盖，对未知值一律回退到 `info`。
- `LoggerService.write` 内部按 `LEVEL_WEIGHT` 比较，低于当前级别的日志直接丢弃，不在 sink 中做字符串格式化以提升性能。

### 3.3 上下文与子日志器

- `child(context, level?)` 合并 base 上下文，支持派生带固定上下文的子 Logger。
- `withTrace(traceId)` 是 `child({ traceId })` 的便捷方法，用于跨服务请求串联。
- 每个 Logger 实例携带 `serviceName`、`base`、`sink`。

### 3.4 可观测性集成

- `configureDecorators({ logger, metrics? })` 将全局 logger/metrics 注入装饰器。
- `@Traced()` 自动记录方法起止耗时，成功写 debug，失败写 error，附带 span、durationMs、reason。
- `@Metered()` 记录 HTTP 请求时长与错误计数，标签取类名与方法名。
- decorators.ts 注释明确：**不要在循环体内使用装饰器**，否则会产生大量跨度与指标标签拖慢服务。

## 4. 约定与约束

- **每条日志必须携带 `service` 与 `traceId`**：logger.ts 顶部注释明确要求“所有日志必须携带服务名与链路标识，否则跨服务排查时无法把一次请求串联起来”。
- **日志级别由 `LOG_LEVELS` 常量枚举控制**，新增级别需同步更新 `LEVEL_WEIGHT` 映射与类型推导，否则会破坏排序与过滤逻辑。
- **结构化字段扩展通过 context 参数传入**，而非字符串拼接 message，以保证下游可检索维度（如 tractor-service 中 `{ phase, message }`、`{ jobId, message }` 等）。
- **sink 默认写 stdout**，测试或生产可替换为自定义采集函数（如写入文件、远端收集器）。此行为在 `LoggerOptions.sink` 字段的 JSdoc 中明确约定。
- **装饰器需在应用启动时通过 `configureDecorators` 注入依赖**，否则装饰器内 `deps.logger` 为空，不会输出日志。
- **禁止在循环体中使用 `@Traced` / `@Metered`**：decorators.ts 注释显式警告会产生大量跨度与指标标签拖慢服务。

## 5. 服务装配现状与差异

| 服务 | 是否使用 LoggerService | 替代方式 | 备注 |
|---|---:|---|---|
| decision-service | 是 | `LoggerService` + `configureDecorators` | 同时注入 AI 客户端工厂 |
| telemetry-service | 是 | `LoggerService` + `configureDecorators` | 同时注册 MetricsService；设备回调处理调用 iot-service 的 `/api/v1/internal/devices/activity` 来点亮设备在线 |
| weather-service | 是 | `LoggerService` + `configureDecorators` | 天气探测接口异常时记 warn/info |
| plot-service | 是 | 通过 AppModule provide/useFactory 构造 | exports 暴露给其它模块 |
| tractor-service | 是 | `LoggerService` + `configureDecorators` | executor/safety/recovery 回调中记录关键异常流程 |
| iot-service | 否 | `MqttBrokerLogger` / `PullAdapterLogger` + `console.log(warn/error)` | MQTT、拉取、网关、LoRa 上行各模块独立包装，新增 `/api/v1/internal/devices/activity`（x-internal-token=INTERNAL_TOKEN）供 telemetry-service 回调点亮设备；未接入 observability |
| control-service | 否 | `console.log` / `console.error` / `console.warn` | `main.ts` 以 SERVICE_IDENTITY 调用下游 HTTP，消费方 `onSkip`/`onError` 及启动提示均走 console；未接入 observability |
| auth-service | 否 | `console.log` / `console.error` | 仅进程启动提示与会话清理输出 |
| file-service/finance-service/message-service/platform-service/gateway-service/operation-service/trace-service/video-service/mobile/web | — | grep 未引用 LoggerService | 未在本次验证范围内 |