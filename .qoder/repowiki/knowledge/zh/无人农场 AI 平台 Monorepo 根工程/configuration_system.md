## 1. 采用的方案

仓库通过共享包 `packages/config/`（npm 名称 `@agri/config`）提供统一的进程级配置加载机制：
- **环境变量 Schema**：`packages/config/src/env-schema.ts` 用 Zod 声明 NODE_ENV / SERVICE_NAME / PORT / LOG_LEVEL / DB_* / MQ_BROKERS / MQ_GROUP_ID / REDIS_* 等核心键；缺失或类型不合法则抛出 `ConfigError`，让「配置错误」从运行期偶发故障变为启动期的确定性失败。
- **NestJS 全局动态模块**：`module.ts` 暴露 `ConfigModule.forRoot()`，注入全局 provider `APP_CONFIG`，业务服务通过 `@Inject(APP_CONFIG)` 注入归并后的 `AppConfig`；支持通过 `load` / `env` 选项注入测试数据。
- **密钥管理**：`secrets.ts` 定义 `SecretsProvider` 接口与 `EnvSecretsProvider`，`require(key)` 缺失时抛出 `ConfigError(['SECRET.${key}: 密钥缺失'])`，注释明确禁止把密钥留在代码、镜像中，也禁止写入日志与事件。
- 所有微服务（auth / iot / telemetry / control / decision / message / platform / plot / video / tractor / file / finance / operation / trace / weather / gateway）均依赖 `@agri/config` 以统一方式加载配置。

构建期前端（apps/web / apps/mobile）使用 Vite 注入的 `VITE_*` 常量，与后端 Node 配置完全解耦。Docker Compose (`infra/docker-compose.yml`) 通过 `env_file` 引入 `.env`，并通过 `environment:` 将 DB_URL / MQ_URL / FILE_S3_* / QWEATHER_* 等凭据注入 app 容器，secrets volume 挂载 ed25519-private.pem 供密钥读取。

## 2. 关键文件

| 文件 | 作用 |
|---|---|
| `packages/config/src/env-schema.ts` | 环境变量 Zod schema + AppConfig / DbEnvConfig / MqEnvConfig / RedisEnvConfig 类型定义 |
| `packages/config/src/loader.ts` | `ConfigError`、`validateEnv`（预检）、`toAppConfig`（分组归并）、`loadConfig`（启动读取） |
| `packages/config/src/secrets.ts` | `SecretsProvider` 接口、`EnvSecretsProvider`、`SecretsModule.register()` |
| `packages/config/src/module.ts` | `ConfigModule.forRoot(options: {load?, env?})` 全局动态模块 |
| `packages/config/src/index.ts` | 统一导出 envSchema、loadConfig、ConfigError、ConfigModule、SecretsModule |
| `packages/config/package.json` | 作为 ESM 库（`"type": "module"`），依赖 `@nestjs/common` 与 zod |
| `apps/*/src/main.ts` / `app.module.ts` | 各服务入口调用 `ConfigModule.forRoot(...)` 初始化进程配置 |
| `apps/decision-service/src/main.ts` | 补充 `PLOT_SERVICE_URL` 运行时配置来源（`process.env.PLOT_SERVICE_URL ?? "http://127.0.0.1:3002"`），并通过 `createPlotAreaFetcher` 构造带 2s AbortSignal 的地块面积 HTTP 获取器 |
| `infra/docker-compose.yml` | 将 .env 与服务端环境变量（DB_URL、MQTT_URL、FILE_S3_ACCESS_KEY/SECRET_KEY、QWEATHER_PRIVATE_KEY_PATH、PLOT_SERVICE_URL 等）注入 app 容器 |

## 3. 架构与约定

### 3.1 配置加载流水线

```
进程启动 → loadConfig(process.env) → envSchema.safeParse(env)
  → success ? toAppConfig(parsed.data) : 抛出 ConfigError(issues[])
→ NestJS 根模块注册 APP_CONFIG Provider
```

验证失败的自定义 `ConfigError` 携带 zod issues 字符串列表；`loadConfig(env = process.env)` 与 `validateEnv(env = process.env)` 都接受可替换来源以便单元测试注入固定环境。`validateEnv` 仅做部署前预检，不抛出异常。

### 3.2 AppConfig 域分组

- `db`：url、shardMode('single' | 'shared' | 'isolated')、poolSize(1–200)、slowQueryMs(≥1)
- `mq`：brokers 拆分逗号分隔字符串、clientId=SERVICE_NAME、groupId=MQ_GROUP_ID、autoCommitIntervalMs ≥ 100
- `redis`：host/port/db(0–15)

客户端 ID 与 SERVICE_NAME 同源，保证同组副本具一致性标识。

### 3.3 密钥访问约定

- `get(key)`：空值返回 `undefined`
- `require(key)`：缺失抛 `ConfigError(['SECRET.${key}: 密钥缺失'])`
- 新增密钥一律从环境变量或外部 SecretsProvider 注入，不得硬编码于源码或镜像层
- 日志与事件严禁记录敏感字段

### 3.4 典型部署变量分布

docker-compose 将数据库连接串（DB_URL）、消息 broker（MQTT_URL / MQTT_CA_PATH / IOT_MQTT_ENABLED）、对象存储凭证（FILE_S3_ENDPOINT / BUCKET / REGION / ACCESS_KEY / SECRET_KEY）、天气密钥路径（QWEATHER_PRIVATE_KEY_PATH）、内部认证令牌（INTERNAL_TOKEN）、plot-service 地址（PLOT_SERVICE_URL）全部注入应用容器；`VITE_TIANDITU_KEY` 在构建阶段单独传入 args，实现前端 Vite 常量与后端 Nest 配置的物理隔离。

决策子服务还额外使用非 Schema 管理的运行时互访地址（如 `weatherUrl`、`controlUrl`、`plotUrl`），通过 `process.env.PLOT_SERVICE_URL ?? "http://127.0.0.1:3002"` 提供 fallback，且对这类跨服务调用统一附加 2s `AbortSignal.timeout(2000)`，避免阻塞决定类处理链路。

## 4. 约定与约束

- **环境变量的唯一声明位置**：`packages/config/src/env-schema.ts` 是「环境变量唯一说明来源」——任何新增配置项必须先在此声明，再通过 `toAppConfig` 归类至 AppConfig 对应域；业务代码应通过 `APP_CONFIG` 注入或使用 `loadConfig`，禁止绕过此 Schema 直接读 `process.env`。跨服务 URL（如 PLOT_SERVICE_URL）因属于运行时拓扑而非服务端自身配置，由调用方自行取 `process.env.X ?? localFallback`，不在 Schema 内统一强制。
- **配置缺失 = 启动期失败**：`ConfigError` 承载全部 zod issues 并以字符串向部署人员提示缺失/非法变量名；服务拒绝启动，不得捕获后降级继续运行。
- **密钥一律来自环境变量或 SecretsProvider**：`EnvSecretsProvider.require` 对空值抛出带 key 名称的 `ConfigError`；注释明确要求禁止在代码与镜像中留存密钥、禁止写入日志与事件。
- **API 可测性**：`loadConfig` 与 `validateEnv` 接受显式 `EnvSource` 参数，便于注入固定环境运行校验与单测；`ConfigModule.forRoot({ load })` 支持测试用例注入 mock AppConfig。
- **默认值策略**：PORT 缺省 3000、NODE_ENV 'development'、LOG_LEVEL 'info'、SERVICE_NAME 'unknown-service'、DB_SHARD_MODE 'single'、DB_POOL_SIZE 10、REDIS_HOST '127.0.0.1'、REDIS_PORT 6379、REDIS_DB 0、MQ_AUTO_COMMIT_INTERVAL_MS 5000、DB_SLOW_QUERY_MS 500；必需字段（DB_URL、MQ_BROKERS、MQ_GROUP_ID）无默认值，缺少即报错。
- **消息总线 clientId 来源**：由 SERVICE_NAME 直接填充 mq.clientId，确保同 group 下多副本具一致标识。
- **数据库池上限约束**：poolSize ∈ [1, 200]，按容器副本数反推以避免超过数据库最大连接数上限。
- **ESM 输出契约**：`@agri/config` 包以 ESM 形式（`type: module`）分发，服务必须以 ES import 方式使用；Commonjs require 无法消费该包。
- **跨服务 HTTP 调用超时**：decision-service 通过 `AbortSignal.timeout(2000)` 为 fetchPlotArea / weather / control 等外部调用施加 2s 超时，避免上游不可用拖垮订阅处理耗时（见 `apps/decision-service/src/main.ts`）。