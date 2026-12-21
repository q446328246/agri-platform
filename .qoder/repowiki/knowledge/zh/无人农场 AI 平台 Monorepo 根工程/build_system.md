## 1. 使用的系统与工具

- **包管理**: pnpm（通过 `Dockerfile` 全局安装），配合根 `package.json` 的 `workspaces: ["packages/*", "apps/*"]` 与 `pnpm-workspace.yaml` 组织 monorepo。
- **任务编排/缓存**: Turbo (`turbo@^2.11.10`)，在 `turbo.json` 中定义 `build`、`typecheck` 两个 task，均设置 `dependsOn: ["^build"]`（先于自身构建所有依赖包的 build），产物为各包的 `dist/**` 与根级 `*.tsbuildinfo`。
- **TypeScript 编译**: TypeScript，根目录 `tsc -b`（project references）做类型检查与增量编译；生产容器执行 `pnpm run build`（等价 `tsc -b`）后单独调用 `pnpm --filter @agri/web build`、`pnpm --filter @agri/mobile build` 分别产出前端 H5 与移动端静态资源。
- **测试框架**: Vitest，统一入口 `vitest.config.ts`，扫描 `packages/**/test/**/*.spec.ts` 与 `apps/**/test/**/*.spec.ts`。
- **性能压测**: Node.js 脚本 `scripts/perf-load.mjs`，无需外部基准工具——自行 spawn auth/gateway/iot/platform/telemetry 子服务进程并打接口，统计吞吐与 p50/p95/p99/max；通过根 `package.json` 的 `perf:devices` / `perf:users` npm 别名触发（每个均前置 `pnpm run build`）。文档（`.qoder/rules/testing.md`、`README.md`）将其列为 `pnpm smoke:*` 同级的标准运行命令。
- **容器化**: 单 `Dockerfile` 提供三个可 `--target app|edge` 选择的镜像阶段：
  - `build`（Node slim，全局安装 pnpm、`pnpm install --frozen-lockfile`、`tsc -b`，并额外构建 web/mobile 前端）。
  - `app`（只复制 `apps` / `packages` 及 `scripts`、`infra/postgres`，`pnpm install --prod --frozen-lockfile`，并通过 PGDG 源安装 PostgreSQL 客户端用于 `pg_dump/pg_restore`）。
  - `edge`（nginx:alpine，预先生成自签证书，`apps/web/dist` 挂载 `/`，`apps/mobile/dist` 挂载 `/m/`，反向代理至 `app` 的 8080）。
- **运行时启动顺序**（CMD）：当 `IOT_MQTT_AUTO_PROVISION_TEST_ONLY=true|1` 时先运行 `provision-emqx.mjs`，再执行 `migrate-postgres.mjs` → `init-minio.mjs` → `start-services.mjs`。
- **本地基础设施编排**: `infra/docker-compose.yml` 编排 PostGIS/Timescale、MinIO、EMQX、应用 `app`、边缘 `edge` 以及独立 `device-simulator` 容器；MQTT Broker 使用 EMQX 5.8，仅暴露端口 `8883`（MQTTS over TLS），并通过环境变量显式写入 Authentication / Authorization deny-all / Sources 配置以匹配 `provision-emqx.mjs` 的预期。Compose 中对 `postgres`/`minio`/`emqx`/`app` 服务均设置了 `healthcheck` 条件（如 app 使用 node `fetch` 轮询 `http://127.0.0.1:8080/health`），`device-simulator` 与 `edge` 通过 `depends_on` 绑定到 app healthy 状态才启动。
- **八种协议设备模拟**: Compose `device-simulator` 容器复用 `agri-platform:local` 镜像，通过 `node scripts/simulate-device-protocols.mjs --protocol=all --host=0.0.0.0 --interval=100 --telemetry-interval=10000 --history-hours=24 --history-interval=15` 启动 HTTP/MODBUS_TCP/MQTT/PLC_MODBUS_TCP/SIEMENS_S7/MITSUBISHI_MC/OPC_UA 全部模拟器；借助 `network_mode: service:app` 直接访问宿主机回环地址上报心跳与遥测，通过 `env_file` 继承仓库 `.env` 中的 MQTT 凭据，并以 `MQTT_URL=mqtts://emqx:8883` + 读取 `/run/secrets/mqtt-ca.crt` 连接 EMQX。

## 2. 关键文件

- `Dockerfile` — 三阶段镜像构建与 CMD 启动序列（含 EMQX 健康轮询后的 provision 前置条件）
- `turbo.json` — Turbo task 定义（build/typecheck 共享 `^build` 依赖序）
- `package.json` — 根脚本（含 `perf:devices`、`perf:users`）、engines 约束
- `pnpm-workspace.yaml` — workspace 成员列表与允许 esbuild/vue-demi/@vue/devtools-api/element-plus/@parcel/watcher/**@serialport/bindings-cpp** 的白名单
- `infra/docker-compose.yml` — Compose 编排，包含 `device-simulator` 服务（复用 app 网络、按 app healthy 后重启、挂载 mqtt CA，profiles: ["app"]）
- `scripts/perf-load.mjs` — 自拉起型压测总入口，spawn auth/gateway/iot/platform/telemetry dist 进程并按 scenario 执行 devices/users 两场景
- `scripts/migrate-postgres.mjs` — PostgreSQL 版本化迁移器，按文件名升序依次执行 SQL（支持 `--status` / `--target <version>`），每个文件独立事务，失败回滚整份迁移
- `scripts/provision-emqx.mjs` — EMQX 管理员登录（含就绪轮询 + public 口令回退 + 密码轮换）、认证后端启用、服务与设备账号创建、ACL 规则部署
- `scripts/start-services.mjs` — 进程内并发拉起全部微服务，除 gateway 外绑定 `127.0.0.1`
- `scripts/service-registry.mjs` — 默认服务的 name/port/entry 清单，可通过 `AGRI_<SERVICE>_PORT` 覆盖端口
- `scripts/simulate-device-protocols.mjs` — 七种协议模拟器总入口，读 fixture 启动 TCP/HTTP/MQTT 客户端，周期性回调 `http.ts` 的心跳接口并上报遥测，支持 `--protocol/all|...`、--duration/--interval/--speed/--fault-after` 等参数
- `scripts/device-telemetry.mjs` — 按 `DEVICE_TELEMETRY_PROFILES` 生成一天周期波形遥测（上海时区 UTC+8），包含 IRRIGATION_PUMP 模板

## 3. 架构与约定

- **monorepo 分两层**：`packages/*`（共享库）与 `apps/*`（每个 NestJS 微服务一个包 + `apps/web` Vue + `apps/mobile` Vite）。两者都被 turbo 的 `build` 扫描到，跨包构建由根 `turbo run build` 触发。
- **依赖构建次序被强制**：Turbo `dependsOn: ["^build"]` 保证消费者包 dist 在依赖包 dist 之后产生。
- **自拉起压测模式**：`scripts/perf-load.mjs` 定义固定隔离端口常量，用 `start(name, port, entry, extraEnv)` spawn Node 进程直接执行业务 `dist/main.js`，统一注入 `DB_URL`、`SERVICE_MODE=http`、`PORT`、`DB_POOL_SIZE=20`。压测流程先对所有被 spawn 的服务执行 `waitHealth(port)`（最多 30s / 每 200ms 轮询一次 `/health`），再通过 `runWorkers(run, concurrency, durationSec)` 拉平指定并发数下的请求，收集 `performance.now()` 延迟样本后汇总 rps / p50 / p95 / p99 / max 及错误状态分布。
- **Devices / Users 场景**：devices 直 POST telemetry/report；users 直连 DB 批量 INSERT 后并发登录取 token 反复请求 gateway 只读接口。结果可持久化到 `--out` 路径。
- **EMQX 安全启动链路**：compose 以 FQDN 避免 Mnesia 数据目录因 IP 变化换库，同时把 Authentication/Authorization 声明式固定，确保 `provision-emqx.mjs` 能直接命中预期状态。Docker CMD 在其它服务启动之前完成 MQTT 账户/ACL 注入。
- **服务发现零配置**：新增或剔除服务只需在 `service-registry.mjs` 的 defaults 数组中添加/移除一条 `[name, port, "apps/<svc>/dist/main.js"]` 元组。
- **服务间调用协议**：非 gateway 服务均以 `SERVICE_HOST=127.0.0.1` 启动，URL 通过 `NAME_SERVICE_URL` 注入；gateway 作为反向代理对外暴露 8080（compose 中改为 `SERVICE_HOST=0.0.0.0`）。
- **前端键值注入**：`VITE_TIANDITU_KEY` 作为 Dockerfile ARG 传入 build 阶段，未传则 `unset`；mobile 独立构建，产物挂在 nginx 下 `/m/`。
- **数据库迁移随镜像携带**：`infra/postgres` 下 SQL 迁移在容器启动前执行；PG 客户端版本固定与 `postgis/postgis` 匹配；`migrate-postgres.mjs` 按文件名升序依次加载，已应用记录于 `schema_migrations(version, applied_at)`，单文件一事务。
- **九种协议设备接入**：protocol_check 经 `096_device_lorawan.sql` 扩展至 HTTP/MODBUS_TCP/MQTT/MODBUS_RTU/LORAWAN/PLC_MODBUS_TCP/SIEMENS_S7/MITSUBISHI_MC/OPC_UA，每种协议映射固定 driver_id（如 LORAWAN→`LORAWAN_UPLINK`）；`binding_json` 仅在 MODBUS_TCP/MODBUS_RTU/LORAWAN 三协议上要求非空，其他协议必须为 NULL；`plc_config_json` 仅限四种 PLC/UA 协议，LORAWAN 明确置空。
- **协议接入契约由三处同步**：SQL migration、`DEVICE_PROTOCOL_DRIVERS`/`DEVICE_PROTOCOLS` 描述、前端表单字段。
- **RS-485 断网拉取磁盘队列**：`FilePullSpool` 通过 PID 临时文件 + fsyncSync + renameSync 实现原子快照；`pull-adapter.ts` 入队即持久化并在远端投递成功或 4xx 时 removeHead。
- **设备心跳接口约束**：IoT 服务的 `/api/v1/device/heartbeat` 仅接受 POST，要求租户头并在设备表中存在对应记录。
- **LoRaWAN 上行契约**：NS 集成的上行帧经 `lora-uplink` 路由后，devEui 比对经 `text().toLowerCase()` 归一化；payload 为空直接跳过不落库；join event 与有 payload 的数据帧均会 `markActive` 点亮设备在线；CAYENNE_LPP 通过字节码自动映射默认三项（温度 0x67、湿度 0x68、气压 0x73），RAW 模式靠 binding.channelMap 覆盖输出字段名；field-gateway 执行写线圈/读反馈/收口回执成功后同样调用 `markActive` 以主站交互口径补齐活跃。
- **Telemetry → IoT 活动回调**：telemetry-service 在 HTTP 回调设备上报告送成功后，best-effort POST `IOT_SERVICE_URL/api/v1/internal/devices/activity`（默认 `http://127.0.0.1:3003`，`AbortSignal.timeout(2000)`），请求携带 `x-internal-token: INTERNAL_TOKEN`；该内部接口注册在 iot http 中间件的 `publicPaths`，绕过用户权限校验但要求 `x-internal-token` 等于 `INTERNAL_TOKEN` 或默认值 `agri-internal`，返回 `{ deviceId, status: "ONLINE" }`。
- **质量判定对累计量/运转指标特殊处理**：`CUMULATIVE_METRICS` 放行 `water_meter`、`workingArea`、`runningHours`，`ZERO_IS_VALID_METRICS` 放行 `flowRate`、`pumpSpeed`、`engineSpeed` 等停机零值。
- **控制服务补灌面积兜底链路**：`main.ts` 的 `createPlotAreaFetcher(plotUrl)` 以 SERVICE_IDENTITY 发送带 2s 超时的 HTTP 取地块面积；处方或越限事件中若 areaMu 缺失，取到面积则自动执行指令，取不到返回 undefined 使 envelopeBlocked 拦截生效，绝不猜一台设备代替执行。该调用目标由 `PLOT_SERVICE_URL` 注入，默认 `http://127.0.0.1:3002`。
- **Frontend「机耕道」绘制**：dashboard/Index.vue 菜单新增 ROAD 项且常显不关闭；MapShapeEditor.startLine 接受 `'ROAD'`，lineTypeOfCat/catColor 支持 ROAD；types/index.cat 枚举新增 `'ROAD'`；infraLine.ts 将 Road Line 与 plot/zone/road 分类关联展示。

## 4. 约定与约束

- **Node 版本**：根 `package.json` 声明 engines.node，Docker 基础镜像均为 `node:bookworm-slim`（build/app 阶段）/`nginx:alpine`（edge 阶段）。
- **pnpm 锁定**：构建阶段两次使用 `--frozen-lockfile`（源码构建与 `--prod` 安装）。
- **依赖隔离**：app 镜像构建完成后删除 node_modules，再重新 `pnpm install --prod --frozen-lockfile`，排除开发依赖。
- **PNPM 构建脚本白名单**：`pnpm-workspace.yaml` 中 `allowBuilds` 必须显式声明需要执行 native 安装的包（esbuild、vue-demi、@vue/devtools-api、element-plus、@parcel/watcher、`@serialport/bindings-cpp`），否则运行器会抛出 `ERR_PNPM_IGNORED_BUILDS`。
- **Modbus RTU 串口环境约束**：生产侧 `SerialPortLike` 由 `dynamic-import()` 载入 `serialport`，仅在检测到本机拥有串口时才激活；无串口环境通过注入假端口进行单元测试。
- **MODBUS_RTU 连接参数互斥**：`parseModbusBinding` 要求 `serialPort` 与 `host/port` 二选一，波特率、数据位、奇偶校验、停止位与单元标识必须通过校验。
- **RTU CRC16 算法唯一性**：采用多项式 0xA001、初值 0xFFFF 的低字节优先反射算法，任何字节错位都会导致整个总线无应答。
- **RTU 事务排他性**：RS-485 为半双工总线，`ModbusRtuClient` 仅允许同一时刻存在一个 inflight 请求，后续请求进入内部 pendingQueue 串行等待；端口创建通过 `portPromise` 串行化。
- **断网拉取可靠性约束**：`FilePullSpool.persist` 必须以 PID 后缀的临时文件 + fsyncSync + renameSync 写入；`removeHead` 仅在远端投递成功或明确 4xx 时执行。
- **拉取队列持久化路径**：默认位于 `/app/data/iot-pull-spool.json`，可通过 `IOT_PULL_SPOOL_PATH` 环境变量覆盖。
- **EMQX 接入环境约束**：MQTT 功能开启时必须同时提供 `MQTT_USERNAME`、`MQTT_PASSWORD`、`MQTT_DEVICE_USERNAME`、`MQTT_DEVICE_PASSWORD`；用户名、密码、主题前缀不允许包含空白字符以及 `/`、`+`、`#`。
- **服务端口约定**：默认端口在 `service-registry.mjs` 集中声明；唯一对外服务是 gateway。
- **服务清单维护方式**：新增业务服务应同时在 `scripts/service-registry.mjs` 的默认数组追加一条 `[name, port, "apps/<svc>/dist/main.js"]` 元组。
- **压测入口不可绕过构建**：`perf:devices` / `perf:users` 在 `package.json` 中均为 `pnpm run build && node scripts/perf-load.mjs --scenario=<...>`，必须先产出 `dist`。
- **压测子进程生命周期约束**：`perf-load.mjs` 通过 `children.push(child)` 跟踪 spawn 出的业务进程，`finally` 块中 `kill(9)` 强制清理；所有服务启动后统一使用 `waitHealth(port, name)`（30s 时限、200ms 间隔）确认健康。
- **压测数据隔离与清理约束**：devices 场景使用 `P-PERF-{index%N}` 的 plotCode 前缀；users 场景以 `perf-user-{i}` 命名账号；`cleanupDb` 严格按这些 LIKE 前缀 DELETE。
- **压测密码算法一致性约束**：`perf-load.mjs` 内嵌 scrypt 哈希参数必须与 `auth-service/src/password.ts` 保持一致。
- **压测统计口径约束**：rps = total / (durationSec * 1000)，p50/p95/p99 取索引下界，`status=0` 表示 JS 层抛错而非 HTTP 响应码。
- **默认负载规模**：`--devices=5000`、`--users=500`、`--concurrency=100`、`--duration=20`，需提前在 `DB_URL` 指向已有数据库且 PG 已初始化 schema。
- **Compose 依赖顺序严格化**：app 服务要求 postgres/minio/emqx 进入 `healthcheck` healthy 状态才启动；`device-simulator` 必须依赖 app 健康后才启动（`depends_on` + `condition: service_healthy`）。
- **协议剖面现场核验规范**：`docs/设备协议剖面现场核验模板.md` 为九种协议建立统一核验表，新增协议须在 fixture、`PROTOCOLS`/`DEVICE_PROTOCOL_DRIVERS` 数组、migration 约束及 Compose 相应位置同步。
- **PG 备份客户端版本强匹配**：Debian bookworm 默认源仅提供低版本 PG 客户端，通过 PGDG 源显式安装匹配的 `postgresql-client-16`。
- **Edge HTTPS 证书策略**：默认自签 `CN=agri.local` 并扩展 SAN 包含 localhost/agri.local/127.0.0.1，用于 compose 开箱即用；生产环境通过在镜像启动前挂入 `/etc/nginx/tls` 替换自签证书。
- **遥测入库原子性约束**：读取→事件出队→告警→质量日志的写路径必须处于同一个 `db.$transaction`；Outbox enqueue 仅发生在事务提交成功后。
- **MQ 位点语义**：事件处理器成功才提交位点，失败事件不阻塞后续 offset；`idempotency.ts` 的 `isDuplicate` 只做查不做写，offset 落盘失败触发批次回滚重试。
- **PostgreSQL 迁移事务约束**：`scripts/migrate-postgres.mjs` 对每个 SQL 文件执行 `BEGIN → 执行 → INSERT schema_migrations → COMMIT`，任一 SQL 报错执行 ROLLBACK 并终止后续文件；支持 `--status` 与 `--target <filename>`。
- **协议驱动契约三元组不变式**：新增任意协议必须同步维护 `infra/postgres/migrations/XXX_device_xxx.sql` 中的 protocol/driver_id/check 约束、`device-binding.ts` 中的 `DEVICE_PROTOCOL_DRIVERS` 条目，以及前端设备配置 UI 字段，三者缺一会导致运行时校验失败或无法注册该协议。
- **控制服务补灌面积调用不变式**：`fetchPlotArea` 仅从 `areaMu` 取值且要求为正有限数值，任何非法值回退为 undefined；调用超时（2s AbortSignal.timeout）或响应非 2xx 同样返回 undefined，最终由「no area → skip」路径丢弃指令，不得伪造数据。
- **设备活动标记统一入口**：活跃点亮不区分数据来源——MQTT presence、LoRa uplink（data frame 非 join）、FieldGateway 交互、HTTP 回调设备上报，均调 `devices.markActive(tenantId, deviceId, now)`；HTTP 回调场景使用 `onDeviceReport` best-effort 回调，失败不影响读数落库。
- **内部 API 鉴权契约**：`/api/v1/internal/devices/activity` 注册为 `publicPaths` 绕过用户权限，但要求 header `x-internal-token` 精确等于 `INTERNAL_TOKEN` 或默认值 `agri-internal`，由调用方 telemetry-service 以 `process.env.INTERNAL_TOKEN ?? "agri-internal"` 注入；鉴权失败返回 401 与消息 `"内部令牌无效"`。
- **LoRa devEui 归一化**：lora uplink 路由匹配台账时 `text(lora.devEui).toLowerCase() === text(body.devEui).toLowerCase()`，避免大小写差异导致 404。
- **机耕道路径类型契约**：前端新增 ROAD 枚举后必须同时在 dashboard 菜单、MapShapeEditor startLine/catColor/lineTypeOfCat 以及 types/index.cat 枚举四处在同步出现，否则绘制 UI 或分类图标将无法识别新类型。