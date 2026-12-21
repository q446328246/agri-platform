# Docker编排

<cite>
**本文引用的文件**
- [infra/docker-compose.yml](file://infra/docker-compose.yml)
- [infra/postgres/Dockerfile.timescale](file://infra/postgres/Dockerfile.timescale)
- [Dockerfile](file://Dockerfile)
- [scripts/provision-emqx.mjs](file://scripts/provision-emqx.mjs)
- [infra/edge/nginx.conf](file://infra/edge/nginx.conf)
- [infra/README.md](file://infra/README.md)
- [infra/postgres/migrations/059_timescale.sql](file://infra/postgres/migrations/059_timescale.sql)
- [apps/iot-service/src/mqtt-broker.ts](file://apps/iot-service/src/mqtt-broker.ts)
- [infra/postgres/migrations/089_device_protocol_simulators.sql](file://infra/postgres/migrations/089_device_protocol_simulators.sql)
- [scripts/simulate-device-protocols.mjs](file://scripts/simulate-device-protocols.mjs)
- [apps/iot-service/src/device-simulator.config.json](file://apps/iot-service/src/device-simulator.config.json)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系与网络通信](#依赖关系与网络通信)
7. [健康检查、持久化与重启策略](#健康检查持久化与重启策略)
8. [资源限制、日志与安全最佳实践](#资源限制日志与安全最佳实践)
9. [自定义镜像构建与扩展指南](#自定义镜像构建与扩展指南)
10. [故障排查](#故障排查)
11. [结论](#结论)

## 简介
本文件面向智慧农业平台的 Docker 编排，说明 `infra/docker-compose.yml` 中六类服务的配置参数、环境变量、端口映射与数据卷挂载：PostgreSQL（PG16 + PostGIS + TimescaleDB 自建镜像）、MinIO 对象存储、EMQX MQTT Broker、应用容器（单容器内编排 15 个 HTTP 服务）、边缘容器（HTTPS 终止、Web/移动端静态资源与 `/api` 反向代理）和 `device-simulator` 真机协议模拟器。文档同时覆盖服务间的依赖与健康检查门控、MQTT 凭据注入与首次启动自动配置流程、设备模拟器的七种现场协议仿真、数据持久化与重启策略、`env_file` 本地密钥加载、备份产物挂载、边缘缓存与代理超时口径，以及镜像重建与扩展方法。

编排遵循两条设计取向：
- **默认只起基础设施**：`app`、`edge`、`device-simulator` 均挂在 `profiles: ["app"]` 下，`docker compose up -d` 不带 profile 时只拉起 postgres / minio / emqx。
- **可插拔外部依赖**：现场协议网关、MQTT 接入、和风天气同步全部由环境变量开关控制；凭证缺失或设备未上线时自动降级为不启用，不影响平台自身启动。

## 项目结构
编排分为四层：边缘层（nginx）、应用层（单容器多服务）、接入层（MQTT Broker）、基础设施层（数据库与对象存储），并在 app profile 下新增设备协议模拟器作为同进程回环访问的测试工具。

```mermaid
graph TB
subgraph "边缘层"
EDGE["edge 容器<br/>agri-platform-edge:local<br/>nginx:1.27-alpine"]
CERTS["TLS 证书<br/>镜像内自签 / infra/certs 覆盖"]
end
subgraph "应用层"
APP["app 容器<br/>agri-platform:local<br/>node:24-bookworm-slim"]
GW["网关 0.0.0.0:8080<br/>其余 14 服务监听容器回环"]
SIM["device-simulator<br/>复用 app 镜像<br/>network_mode=service:app"]
end
subgraph "接入层"
EMQX["emqx 容器<br/>emqx/emqx:5.8<br/>8883 / 127.0.0.1:18083"]
end
subgraph "基础设施层"
PG["postgres 容器<br/>agri-postgres-timescale:local<br/>PG16 + PostGIS + TimescaleDB"]
MINIO["minio 容器<br/>pgsty/minio<br/>9000 / 9001"]
end
DEV["真实协议设备/PLC/S7/MC/OPC UA"] --> SIM
WEB["浏览器 / 移动端 H5"] --> EDGE
EDGE --> APP
APP --> GW
APP --> PG
APP --> MINIO
APP -.-> EMQX
SIM -.-> EMQX
PG --- VPG["卷 agri-postgres"]
MINIO --- VMINIO["卷 agri-minio"]
EMQX --- VEMQX["卷 agri-emqx"]
APP --- VBAK["宿主机 ./backups → /app/backups"]
```

**图表来源**
- [infra/docker-compose.yml:1-199](file://infra/docker-compose.yml#L1-L199)
- [Dockerfile:33-77](file://Dockerfile#L33-L77)
- [infra/postgres/Dockerfile.timescale:1-22](file://infra/postgres/Dockerfile.timescale#L1-L22)

章节来源
- [infra/docker-compose.yml:1-199](file://infra/docker-compose.yml#L1-L199)
- [infra/README.md:1-90](file://infra/README.md#L1-L90)

## 核心组件

### compose 服务总览

| 服务 | 镜像来源 | profiles | 端口映射 | 依赖门控 |
|------|----------|----------|----------|----------|
| `postgres` | `build.context: ./postgres` + `Dockerfile.timescale`，产物 `agri-postgres-timescale:local` | 无（默认启动） | `5432:5432` | — |
| `minio` | `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` | 无（默认启动） | `9000:9000`、`9001:9001` | — |
| `emqx` | `emqx/emqx:5.8` | 无（默认启动） | `8883:8883`、`127.0.0.1:18083:18083` | — |
| `app` | `build.context: ..` + `target: app`，产物 `agri-platform:local` | `["app"]` | 不映射宿主机端口 | `postgres`、`minio` 均需 `service_healthy`；`IOT_MQTT_ENABLED=true` 时还需 `emqx` |
| `device-simulator` | 复用 `agri-platform:local` 镜像 | `["app"]` | 不独立暴露端口 | `app.service_healthy` |
| `edge` | `build.context: ..` + `target: edge`，产物 `agri-platform-edge:local` | `["app"]` | `80:80`、`443:443` | `app` 需 `service_healthy` |

来源
- [infra/docker-compose.yml:1-199](file://infra/docker-compose.yml#L1-L199)

### PostgreSQL 服务
数据库镜像不再直接引用 `postgis/postgis:16-3.5`，而是由 compose 的 `build` 段用 `infra/postgres/Dockerfile.timescale` 现场构建 `agri-postgres-timescale:local`，在 PG16 上同时具备 PostGIS 与 TimescaleDB，供遥测时序数据使用。

| 配置项 | 取值 |
|--------|------|
| 账号/库 | `POSTGRES_DB=agri`、`POSTGRES_USER=agri`、`POSTGRES_PASSWORD=agri` |
| 端口 | `5432:5432` |
| 数据卷 | `agri-postgres:/var/lib/postgresql/data` |
| 初始化脚本 | `./postgres:/docker-entrypoint-initdb.d:ro`（只读） |
| 健康检查 | `pg_isready -U agri -d agri`，interval 5s / timeout 5s / retries 10 |
| TimescaleDB 预加载 | 由镜像内 `postgresql.conf.sample` 模板提供，initdb 生成的配置自动包含 |

来源
- [infra/docker-compose.yml:2-22](file://infra/docker-compose.yml#L2-L22)
- [infra/postgres/Dockerfile.timescale:9-21](file://infra/postgres/Dockerfile.timescale#L9-L21)

### MinIO 服务
- 命令：`server /data --console-address ":9001"`；根账号/密码 `minioadmin` / `minioadmin`
- 端口：`9000`（S3 API）、`9001`（Web 控制台）
- 数据卷：`agri-minio:/data`
- 健康检查：`mc ready local`，interval 5s / timeout 5s / retries 10

`agri` bucket 不在 compose 里创建，而是由 app 容器启动流程中的 `node scripts/init-minio.mjs` 幂等建桶。

来源
- [infra/docker-compose.yml:24-39](file://infra/docker-compose.yml#L24-L39)
- [Dockerfile:61-62](file://Dockerfile#L61-L62)
- [infra/README.md:1-90](file://infra/README.md#L1-L90)

### EMQX 服务
新增 `emqx` 服务承载设备高频遥测与指令下发。该版本固定节点名并强制仅 TLS 入站，把管理控制台绑定到本机地址：

| 配置项 | 取值 |
|--------|------|
| 镜像 | `emqx/emqx:5.8` |
| FQDN | `hostname: agri-emqx.local` |
| Mnesia 稳定名 | `EMQX_NAME=emqx`、`EMQX_HOST=agri-emqx.local` |
| 认证后端 | built-in database（SHA-256 后缀 salt，`enable=true`） |
| 默认授权 | 未匹配 deny，deny_action disconnect，source builtin |
| TLS | `EMQX_LISTENERS__SSL__DEFAULT__ENABLED=true`，绑定 `0.0.0.0:8883`，证书取自 volume |
| 端口 | `8883:8883`（设备只经 MQTT over TLS 接入）、`127.0.0.1:18083:18083`（管理台仅本机访问） |
| 数据卷 | `agri-emqx:/opt/emqx/data`、`./emqx/certs/{cert,key,ca}.pem` |
| 健康检查 | `emqx_ctl status`，interval 5s / timeout 5s / retries 10 |
| 重启策略 | `restart: unless-stopped` |

它是独立于 `app` profile 的基础设施服务：不带 profile 执行 `up -d` 时也会拉起；Broker 是否被平台侧接入，再由 iot-service 的环境变量决定（见“EMQX 与 iot-service MQTT 接入的关系”）。

来源
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:173-176](file://infra/docker-compose.yml#L173-L176)

### 应用服务（App）
单容器内由 `scripts/start-services.mjs` 拉起全部 15 个 HTTP 服务，仅网关对外。关键配置：

- **构建**：上下文为仓库根，`target: app`，构建参数 `VITE_TIANDITU_KEY: ${VITE_TIANDITU_KEY:-}` 注入前端地图 Key。
- **本地密钥加载**：`env_file` 以 `path: ../.env` + `required: false` 自动加载仓库根 `.env`，真 Key 只存本地且不进版本库；文件不存在时不阻断启动，便于 CI 与"仅基础设施"场景。
- **仓储模式**：固定 `AUTH/PLATFORM/PLOT/MESSAGE/CONTROL/IOT/TRACE/FINANCE_REPOSITORY_MODE: sql`，`WEATHER_REPOSITORY_MODE` 取 `${WEATHER_REPOSITORY_MODE:-sql}`（缺省 sql）。
- **鉴权**：`AUTH_GUARD_MODE=enforce`、`GATEWAY_AUTH_ENABLED="true"`；`INTERNAL_TOKEN`、`AUTH_SESSION_TTL_SECONDS`、`DB_POOL_SIZE` 可被环境覆盖。
- **对象存储**：`FILE_STORAGE_MODE=s3`、`FILE_S3_ENDPOINT=http://minio:9000`、`FILE_S3_BUCKET=agri`、`FILE_S3_REGION=us-east-1`，AccessKey/SecretKey 通过 `${MINIO_ROOT_USER:-minioadmin}` / `${MINIO_ROOT_PASSWORD:-minioadmin}` 从 compose 环境带出；`MINIO_HEALTH_URL=http://minio:9000/minio/health/live`（容器内 `127.0.0.1` 指向 app 自身，探活必须走服务名）。
- **现场网关开关**：`FIELD_GATEWAY_ENABLED: ${FIELD_GATEWAY_ENABLED:-}`，缺省为空即默认关闭。
- **MQTT 接入**：compose 已显式设置 `IOT_MQTT_ENABLED=true`、`MQTT_URL=mqtts://emqx:8883`、`MQTT_CA_PATH=/run/secrets/mqtt-ca.crt`；账号、口令、clientId、topic 与轮询间隔仍只从 `env_file` 注入（见后续小节）。
- **和风天气**：`QWEATHER_PRIVATE_KEY_PATH: ${QWEATHER_PRIVATE_KEY_PATH:-/run/secrets/qweather-private.pem}`；API Key 等仅来自 `env_file`，`environment` 中不再展开。
- **数据卷**：`../ed25519-private.pem:/run/secrets/qweather-private.pem:ro`、`./emqx/certs/ca.crt:/run/secrets/mqtt-ca.crt:ro`、`../backups:/app/backups`。
- **依赖门控**：`postgres`、`minio` 必需；当 `IOT_MQTT_ENABLED=true` 时还要求 `emqx: {condition: service_healthy}`，否则 MQTT 客户端反复重连会拖慢启动。
- **健康检查**：`node -e fetch('http://127.0.0.1:8080/health')`，interval 10s / timeout 5s / retries 12 / start_period 40s；**重启策略** `unless-stopped`。

来源
- [infra/docker-compose.yml:59-124](file://infra/docker-compose.yml#L59-L124)

### 设备协议模拟器（Device Simulator）
新增 `device-simulator` 用于在同一宿主机上以真实协议栈模拟灌溉泵，验证 HTTP 回调、Modbus TCP、MQTT、PLC Modbus TCP、Siemens S7、Mitsubishi MC、OPC UA 七种协议通道是否与 platform service、control-service、telemetry-service、iot-service 和 EMQX 联调可用。

| 配置项 | 取值 |
|--------|------|
| 镜像 | `agri-platform:local`（复用 app 镜像） |
| profiles | `["app"]` |
| network_mode | `"service:app"`，共享 app 的 loopback 与命名网络 |
| command | `node scripts/simulate-device-protocols.mjs --protocol=all --host=0.0.0.0 --interval=100` |
| env_file | `path: ../.env; required: false` |
| IOT_SERVICE_URL | `http://127.0.0.1:3003` |
| CONTROL_SERVICE_URL | `http://127.0.0.1:3008` |
| TELEMETRY_SERVICE_URL | `http://127.0.0.1:3004` |
| MQTT_URL | `mqtts://emqx:8883` |
| MQTT_CA_PATH | `/run/secrets/mqtt-ca.crt` |
| 数据卷 | `./emqx/certs/ca.crt:/run/secrets/mqtt-ca.crt:ro` |
| depends_on | `app.service_healthy` |
| restart | `unless-stopped` |
| 端口 | 无独立宿主机端口映射（共享 app 容器网络） |

因为 `network_mode` 设为 `service:app`，模拟器的所有服务发现都基于 app 容器自身的 DNS 解析：`http://127.0.0.1:3003`、`:3008`、`:3004` 分别命中 app 内的 iot-service、control-service、telemetry-service；MQTT URL 也使用 app 命名空间内的 `emqx:8883`，而不是宿主机的 IP。`--host=0.0.0.0` 表示模拟器本身开启的服务（如 OPC UA、S7、MC、PLC Modbus、Modbus TCP 监听器）监听在所有接口上，但只有回环可达的地址会被平台内部调用。

模拟器不会把端口额外映射给宿主，也不会接管 app 容器已有的端口；它通过以下路径实现“真机”行为：
- 注册夹具中的 7 台 `DZ-SIM-*` 设备，心跳走 iot-service 设备心跳接口，最终写入设备台账（迁移 `089_device_protocol_simulators.sql` 保证这些记录存在且初始 `OFFLINE`）。
- HTTP/MQTT 两条设备回调通路拉取 control-service 下发的指令，然后向 control-service 提交 receipt。
- 非 HTTP/MQTT 协议（Modbus TCP、PLC Modbus TCP、SIEMENS_S7、MITSUBISHI_MC、OPC_UA）每隔 `--interval=100`（单位毫秒）上报一次水表的累积用水量，最终落 telemetry-service。
- 急停/启停指令经对应协议的真实客户端或回调通道往返，回执保持 `DONE + confirmed=true`；锁定故障设备会在故障期间拒绝启动，但依然能完成指令闭环。

模拟器依赖 app 达到健康状态后才启动，确保 iot-service/control-service/telemetry-service 已在容器回环就绪；由于它复用 app 镜像，也可复用同一份 build 产物，不需要单独维护模拟器镜像。部署前需在仓库根 `.env` 中填入 `TENANT_ID` 和设备凭据（`MQTT_DEVICE_USERNAME` / `MQTT_DEVICE_PASSWORD` 等）；CA 证书以只读方式挂载到 `MQTT_CA_PATH`。

来源
- [infra/docker-compose.yml:126-152](file://infra/docker-compose.yml#L126-L152)
- [infra/postgres/migrations/089_device_protocol_simulators.sql:1-35](file://infra/postgres/migrations/089_device_protocol_simulators.sql#L1-L35)
- [scripts/simulate-device-protocols.mjs:1-56](file://scripts/simulate-device-protocols.mjs#L1-L56)
- [scripts/simulate-device-protocols.mjs:901-986](file://scripts/simulate-device-protocols.mjs#L901-L986)
- [apps/iot-service/src/device-simulator.config.json:1-99](file://apps/iot-service/src/device-simulator.config.json#L1-L99)

### 边缘服务（Edge）
- 镜像 `agri-platform-edge:local`，`target: edge`，`profiles: ["app"]`
- 端口 `80:80`、`443:443`
- 静态资源：`apps/web/dist → /usr/share/nginx/html`，`apps/mobile/dist → /usr/share/nginx/html/m`
- 反向代理：`/api/ → http://app:8080`，身份头与权限校验全部在网关侧完成
- 依赖 `app` 达到 `service_healthy` 后启动；`restart: unless-stopped`
- 生产证书：`./certs:/etc/nginx/tls:ro` 当前保留为注释，放置 `fullchain.pem`/`privkey.pem` 后取消注释即可覆盖镜像内自签证书

来源
- [infra/docker-compose.yml:154-176](file://infra/docker-compose.yml#L154-L176)
- [Dockerfile:64-77](file://Dockerfile#L64-L77)

## 架构总览

```mermaid
sequenceDiagram
participant Dev as "真实协议设备/PLC"
participant Sim as "device-simulator"
participant EMQX as "emqx:8883(TLS)"
 participant App as "app 容器（含 IoT/Control/Telemetry）"
participant Edge as "edge(nginx 443)"
participant Client as "浏览器 / 移动端 H5"
participant PG as "postgres:5432"
participant MinIO as "minio:9000"
Client->>Edge : HTTPS 请求（/ 或 /m/）
Edge->>Edge : TLS 终止 + 安全头 + 静态资源回落 index.html
Client->>Edge : /api/ 业务请求
Edge->>App : proxy_pass http://app:8080（超时 300s）
Sim->>App : 回调 /heartbeat + 指令回执 /control/device/receipt
Sim->>App : 遥测 POST /telemetry/report（水表累计值）
Dev->>Sim : 驱动端事件（Modbus/S7/MC/OPC UA）
alt IOT_MQTT_ENABLED=true
App->>EMQX : mqtts://emqx:8883 订阅 telemetry/receipt、发布 command
EMQX-->>Sim : agri/{tenant}/{deviceNo}/command
Sim-->>EMQX : .../telemetry 与 .../receipt
end
App->>PG : SQL（含 TimescaleDB hypertable 读写）
App->>MinIO : S3 文件读写
App-->>Edge : 统一响应
Edge-->>Client : HTTPS 响应
```

**图表来源**
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:72-152](file://infra/docker-compose.yml#L72-L152)

## 详细组件分析

### PostgreSQL 镜像：TimescaleDB 预加载的落点

#### 为什么不直接用 postgis/postgis:16-3.5
`postgis/postgis:16-3.5` 基于已 EOL 的 Debian 11 bullseye，PGDG 与 debian-security 源失效，`postgresql-16` 只能停在 16.9，而 timescaledb 包要求 PostgreSQL ≥ 16.13，依赖无法满足。因此改为在 `postgres:16-bookworm`（未 EOL，PGDG 与 packagecloud 源均正常，且官方镜像已预装 PGDG 源与 key）上叠加两套扩展：

- `postgresql-16-postgis-3`：来自已预装的 PGDG 源，提供地块/片区几何能力；
- `timescaledb-2-postgresql-16`：走 packagecloud 的 bookworm 源，源文件写入 `/etc/apt/sources.list.d/timescaledb.list`（`trusted=yes` 跳过签名）。

#### shared_preload_libraries 写入模板而非启动参数
`shared_preload_libraries` 是 postgres 启动参数而非 initdb 参数，镜像构建时用 `sed` 取消模板中该行的注释并置为 `'timescaledb'`，随后再用 `grep -q ... || echo ... >>` 兜底追加，确保 `/usr/share/postgresql/16/postgresql.conf.sample` 一定包含该配置。由于 initdb 会按模板生成数据目录里的 `postgresql.conf`，全新数据卷首次启动即自动预加载 timescaledb，`059_timescale.sql` 中的 `CREATE EXTENSION IF NOT EXISTS timescaledb`、`create_hypertable('telemetry_readings', 'recorded_at', chunk_time_interval => INTERVAL '7 day', migrate_data => TRUE)` 与连续聚合/保留策略才能正常执行。

#### 已有数据卷需手工补配置
模板只对"由 initdb 生成的配置"生效。已经存在的 `agri-postgres` 卷里 `postgresql.conf` 早已生成，不会因为换镜像而回写，必须手工处理：

```sql
ALTER SYSTEM SET shared_preload_libraries = 'timescaledb';
```

然后重启 `postgres` 容器（`ALTER SYSTEM` 落 `postgresql.auto.conf`，优先级高于 `postgresql.conf`）。未预加载 timescaledb 时，`CREATE EXTENSION timescaledb` 会报需要先加载库的错误，时序化迁移无法完成。

来源
- [infra/postgres/Dockerfile.timescale:1-22](file://infra/postgres/Dockerfile.timescale#L1-L22)
- [infra/docker-compose.yml:7-12](file://infra/docker-compose.yml#L7-L12)
- [infra/postgres/migrations/059_timescale.sql:1-22](file://infra/postgres/migrations/059_timescale.sql#L1-L22)

### EMQX 容器编排稳定性与凭据注入

#### 固定 hostname 与 Mnesia 稳定节点名
EMQX 使用节点名作为 Mnesia 数据目录定位；如果容器 IP 或 hostname 变化，认证用户表、ACL 与规则可能落到不同节点目录。Compose 已固定：

- `hostname: agri-emqx.local`
- `EMQX_NAME: emqx`
- `EMQX_HOST: agri-emqx.local`

三者配合保证 Broker 数据目录稳定，避免因编排层分配新 IP 而导致认证与 ACL 丢失。节点 Cookie 仍从宿主变量注入：`EMQX_NODE_COOKIE=${EMQX_NODE_COOKIE}`，避免重复扩缩容时的集群混淆。

来源
- [infra/docker-compose.yml:45-47](file://infra/docker-compose.yml#L45-L47)

#### 仅通过 env_file 注入 MQTT 凭据
EMQX 内置认证后端与 ACL 在 broker 层面禁止默认匿名接入（`NO_MATCH=deny`），实际用户名、密码、clientId、topic 前缀与租户 ID 不再写在 compose `environment:` 中，而是随 `IOT_MQTT_ENABLED=true` 和 `EMQX_API_URL=http://emqx:18083`，由 `env_file: ../.env` 提供以下变量：

| 变量 | 用途 |
|------|------|
| `MQTT_USERNAME` | 平台侧 service 登录 Broker 的用户名 |
| `MQTT_PASSWORD` | platform service 密码 |
| `MQTT_DEVICE_USERNAME` | 设备侧登录用户名 |
| `MQTT_DEVICE_PASSWORD` | 设备侧密码 |
| `MQTT_TOPIC_PREFIX` | topic 前缀，缺省 `agri` |
| `TENANT_ID` | 租户标识，缺省 `tenant-demo` |

这种写法保持两个特性：一是真实凭据只存在仓库根 `.env`（已被忽略），二是缺失凭据时容器仍可 `up`——没有 `env_file` 对应项时脚本会在启动阶段抛出错误并中止，而不是悄悄让 Broker 进入不安全状态。

来源
- [infra/docker-compose.yml:72-77](file://infra/docker-compose.yml#L72-L77)
- [infra/docker-compose.yml:94-101](file://infra/docker-compose.yml#L94-L101)
- [scripts/provision-emqx.mjs:3-18](file://scripts/provision-emqx.mjs#L3-L18)

#### Dockerfile CMD 在 MQTT 启用时先 provision 再启动服务
app 目标容器的 CMD 在检测到 `IOT_MQTT_ENABLED=true` 或 `1` 时，会优先执行 `node scripts/provision-emqx.mjs`；若该脚本退出非 0，则整个容器启动失败，不继续跑迁移与 HTTP 服务：

```text
CMD sh -c \
  "if [ '$IOT_MQTT_ENABLED' = 'true' ] || [ '$IOT_MQTT_ENABLED' = '1' ]; then node scripts/provision-emqx.mjs || exit 1; fi;" \
  && node scripts/migrate-postgres.mjs \
  && node scripts/init-minio.mjs \
  && node scripts/start-services.mjs
```

因此 MQTTS 通道的就绪顺序是：

1. Broker 由 compose 拉起并 healthy（TLS、built-in 认证已启用）。
2. app 容器收到依赖门控。
3. `provision-emqx.mjs` 等待 Dashboard API 可用，并以服务管理员账户登录。
4. 校验 / 刷新 built-in 认证后端与服务管理员口令。
5. 同步 service/device 用户、ACL 与 no_match/deny_action 策略。
6. 返回成功后才执行业务迁移与 15 个 HTTP 服务。

来源
- [Dockerfile:61-62](file://Dockerfile#L61-L62)
- [scripts/provision-emqx.mjs:154-176](file://scripts/provision-emqx.mjs#L154-L176)

### provision-emqx.mjs：首用口令轮换与异常模型

#### EmqxApiError 与 API 请求封装
脚本定义 `EmqxApiError(message, status)` 继承自 `Error`，`request()` 对非 2xx 响应捕获 JSON payload 并抛出带 HTTP status 的错误；204 返回 null，其余返回解析结果。这样调用方可区分认证失败（401/403）、目标已存在（409 Conflict）与普通网络/语法错误。

来源
- [scripts/provision-emqx.mjs:20-33](file://scripts/provision-emqx.mjs#L20-L33)

#### waitForDashboardLogin：30 秒轮询与首次口令轮换
脚本先读取 `EMQX_DASHBOARD_LOGIN_PASSWORD`（允许比最终口令不同的临时登录值）；若未设置则退化为 `EMQX_DASHBOARD_PASSWORD`，再通过 REST `/login` 轮询直到成功。每次失败记录上一次错误，遇到 401/403 则不会立即抛出，而是继续重试直到超时。

当初始凭据是默认管理员 `admin` 且 `EMQX_DASHBOARD_LOGIN_PASSWORD` 未显式设置时，脚本会在普通登录失败后尝试使用出厂管理员口令 `public` 登录。一旦成功：

1. 通过 `/users/${admin}/change_pwd` 把 admin 口令更换为本地配置的 `dashboardPassword`。
2. 重新用新口令登录并更新 token。
3. 此后所有操作都以配置的正式凭据进行。

轮询时限为 30 秒，超过后报错 `EMQX Dashboard 未在 30 秒内就绪`，容器启动失败，便于运维立刻区分"Broker 没起来"还是"凭据不对"。

来源
- [scripts/provision-emqx.mjs:52-88](file://scripts/provision-emqx.mjs#L52-L88)
- [scripts/provision-emqx.mjs:89-97](file://scripts/provision-emqx.mjs#L89-L97)

#### 认证后端、用户与 ACL 同步
脚本会找到 enable 为 true 的 built-in database authenticator；如果没有就创建一个 SHA-256 后缀盐的配置。然后对 service 与 device 两批用户先 POST 创建、再以 409 判断是否存在并转为 PUT 更新密码，`is_superuser=false`。

Authorization sources 同样先查找再创建；settings 会被覆盖为 `no_match=deny`、`deny_action=disconnect`。随后为 two accounts 分别写入 ACL：

- service：subscribe `.../{tenantId}/+/telemetry`、`.../{tenantId}/+/receipt`；publish `.../{tenantId}/+/command`。
- device：publish `.../{tenantId}/${deviceUsername}/telemetry`、`.../{tenantId}/${deviceUsername}/receipt`；subscribe `.../{tenantId}/${deviceUsername}/command`。

完成后调用 `/authorization/cache` 删除缓存并输出确认信息；任何非 409 的底层错误都会冒泡出来，导致容器启动失败。

来源
- [scripts/provision-emqx.mjs:99-176](file://scripts/provision-emqx.mjs#L99-L176)

### 应用服务：本地 .env 与密钥的处理边界

#### env_file 与 compose 插值优先级
`env_file` 使用带 `path` + `required: false` 的写法加载仓库根 `../.env`：文件缺失不报错，因此"仅起基础设施"或 CI 场景仍可正常 `up`。MQTT 接入所需的服务员名称和密码、设备员名称和密码、topic 前缀与租户 ID 都走这条通道进入容器。

对应地，`environment` 段刻意**不再**出现像旧写法那样的明文凭据展开。真正的明文 Key 只存在 `.env`，不会被 Compose 空插值覆盖掉。

来源
- [infra/docker-compose.yml:69-71](file://infra/docker-compose.yml#L69-L71)
- [infra/docker-compose.yml:72-77](file://infra/docker-compose.yml#L72-L77)
- [infra/docker-compose.yml:94-101](file://infra/docker-compose.yml#L94-L101)

#### 和风天气可插拔接入与私钥挂载
JWT 场景需要 Ed25519 私钥。compose 把仓库根 `ed25519-private.pem` 以只读方式挂到 `QWEATHER_PRIVATE_KEY_PATH` 默认值所指位置 `/run/secrets/qweather-private.pem`。服务侧解析规则：

- `buildJwtSignerFromEnv` 要求 `QWEATHER_KEY_ID`、`QWEATHER_DEVELOPER_ID`、`QWEATHER_PROJECT_ID` 三者齐备，缺一返回 `undefined`；
- 私钥值含 `-----BEGIN` 视为内联 PEM，否则按文件路径读取；`QWEATHER_PRIVATE_KEY` 优先于 `QWEATHER_PRIVATE_KEY_PATH`；读文件抛错（私钥缺失）或内容不含 `-----BEGIN` 一律返回 `undefined`，即签发器判为未启用；
- 客户端构造异常（如无法解析的 Host）被捕获后同样返回 `undefined`，只降级同步器，绝不让服务启动崩溃。

留空时行为与"接入和风之前"完全一致：气象服务继续使用库内/演示数据，不会因为没配外部凭证而报错。因此只读挂载缺失该文件时容器仍能启动——注意 Docker 对宿主机不存在的 bind 源会创建占位目录，若出现"私钥明明配了却仍降级"，应检查该路径是否为文件而非目录。

来源
- [infra/docker-compose.yml:102-109](file://infra/docker-compose.yml#L102-L109)

#### 现场协议网关开关
`FIELD_GATEWAY_ENABLED` 缺省为空字符串，只有取值 `1`/`true`（大小写不敏感）才实例化并启动 `FieldGateway`。语义上该开关只控制现场协议网关是否启动，不影响 iot-service 自身；未配置现场凭证时不常驻轮询，否则只会让 control-service 日志刷满未授权下发失败。冒烟脚本在测试现场网关时显式设 `1`。

来源
- [infra/docker-compose.yml:99-101](file://infra/docker-compose.yml#L99-L101)

#### 仓储模式开关的统一判定
各服务的模式判定采用同一口径：**只有显式 `memory` 或者没有 `DB_URL` 时才退回内存实现，其余一律 sql**。因此 compose 固定写 `sql` 是把"库在就必须落库"这一预期钉死，避免内存模式重启丢数据；调试时想跑内存模式需同时不提供 `DB_URL` 或显式覆盖该变量。

来源
- [infra/docker-compose.yml:76-84](file://infra/docker-compose.yml#L76-L84)
- [infra/docker-compose.yml:107](file://infra/docker-compose.yml#L107)

### 设备协议模拟器：七协议真机仿真链路

#### 支持的协议与模拟行为
脚本常量 `PROTOCOLS` 包括：`HTTP`、`MODBUS_TCP`、`MQTT`、`PLC_MODBUS_TCP`、`SIEMENS_S7`、`MITSUBISHI_MC`、`OPC_UA`。每种协议代表一类真实硬件的调试入口，不是 mock server，而是使用相应库（如 PLC 协议客户端、OPC UA 客户端、Node `net` 流等）主动连接平台已注册的地址。

| 设备编号 | 协议 | 连接/回调动机 | 遥测上报 |
|---------|------|---------------|----------|
| `DZ-SIM-HTTP` | HTTP | 定时回调 iot-service 获取指令，再上报 receipt | 否（通过回调链） |
| `DZ-SIM-MODBUS` | MODBUS_TCP | 连接夹具端口 `15020`，读开关/运行反馈/故障/水表 | 是（累计水量） |
| `DZ-SIM-MQTT` | MQTT | 以设备账户连 `mqtts://emqx:8883`，订阅 `.../command` | 是 + 收据经 MQTT |
| `DZ-SIM-PLC-MB` | PLC_MODBUS_TCP | 连接端口 `15021`，走驱动配置点位 | 是 |
| `DZ-SIM-S7` | SIEMENS_S7 | 连接端口 `15022`，走 DB1/X0.x + INT0 点位 | 是 |
| `DZ-SIM-MC` | MITSUBISHI_MC | 连接端口 `15023`，走 M/D 寄存器 | 是 |
| `DZ-SIM-OPCUA` | OPC_UA | 连接 `opc.tcp://127.0.0.1:15024`，匿名模式 | 是 |

模拟器会调用各协议的 `start*` 函数建立实际网络连接，然后每个设备发送心跳并把设备状态置为 `ONLINE`；HTTP/MQTT 走指令回调链路，其余协议由后台定时器周期性 `advanceMeter` 并调用 telemetry-service 上报。`DEVICE_SIM_FLOW_M3H` 控制流量刻度，缺省 10 m³/h；`--fault-after` 可在指定延迟后注入锁定故障，测试事故场景下的拒启逻辑。

来源
- [scripts/simulate-device-protocols.mjs:1-56](file://scripts/simulate-device-protocols.mjs#L1-L56)
- [scripts/simulate-device-protocols.mjs:901-986](file://scripts/simulate-device-protocols.mjs#L901-L986)
- [apps/iot-service/src/device-simulator.config.json:1-99](file://apps/iot-service/src/device-simulator.config.json#L1-L99)

#### 为什么复用 `agri-platform:local` 镜像
模拟器依赖平台侧导出的公共模块与 fixtures（例如 `../apps/iot-service/src/device-simulator.config.json`），使用相同 app 构建产物可以复用同样的 Node 运行时、依赖树和协议驱动包，而不必另起一个轻量镜像。它只负责发起出站连接，不负责承载平台 HTTP 服务，因此无需对外映射端口。

来源
- [infra/docker-compose.yml:126-133](file://infra/docker-compose.yml#L126-L133)
- [scripts/simulate-device-protocols.mjs:3-5](file://scripts/simulate-device-protocols.mjs#L3-L5)

#### device-simulator 与 iot-service、control-service、telemetry-service 的关系
模拟器是"设备侧视角"的反向角色：
- **心跳**：POST iot-service 设备心跳接口，让数据库中的 `DZ-SIM-*` 设备真正上线，而不是只留在台账里显示 `OFFLINE`。
- **指令回执**：将控制回执 POST 至 `CONTROL_SERVICE_URL` 的 `/api/v1/control/device/receipt`，保持与真实设备一致的 receipt 契约。
- **遥测上报**：以 `water_meter` + `m³` 计量指标调用 telemetry-service 的 `/api/v1/telemetry/report`。
- **MQTT 通道**：使用 `MQTT_URL=mqtts://emqx:8883` 与 `MQTT_CA_PATH` 连接 Broker，使 MQTT 协议设备与平台端的 iot-service MQTT 适配器走同一通道。
- **网络地址**：`IOT_SERVICE_URL= http://127.0.0.1:3003`、`:3008`、`:3004` 都命中 app 容器内部的三个 HTTP 服务，因为模拟器共享 app 的网络命名空间。

来源
- [infra/docker-compose.yml:134-149](file://infra/docker-compose.yml#L134-L149)
- [infra/postgres/migrations/089_device_protocol_simulators.sql:12-34](file://infra/postgres/migrations/089_device_protocol_simulators.sql#L12-L34)
- [scripts/simulate-device-protocols.mjs:303-315](file://scripts/simulate-device-protocols.mjs#L303-L315)

#### EMQX ACL 与 simulator 的设备凭据
模拟器的 `MQTT_DEVICE_USERNAME`/`MQTT_DEVICE_PASSWORD` 与 EMQX 内置认证、acl 条目同源：app 容器首次启动执行 `provision-emqx.mjs` 时，已基于 `MQTT_DEVICE_USERNAME` 和 `MQTT_TOPIC_PREFIX`/`TENANT_ID` 为设备账户创建凭据并赋予对应 subscribe/publish ACL。模拟器连接 `mqtts://emqx:8883` 时必须携带相同的设备账户，并使用挂载的 `./emqx/certs/ca.crt` 做 CA 校验。

来源
- [scripts/provision-emqx.mjs:120-176](file://scripts/provision-emqx.mjs#L120-L176)
- [infra/docker-compose.yml:137-151](file://infra/docker-compose.yml#L137-L151)

### 应用服务：备份产物持久化
`app` 容器把宿主机仓库根 `backups/` 挂到 `/app/backups`。服务侧备份目录解析为 `BACKUP_DIR`，未设置时取仓库根下的 `backups`，容器内工作目录即 `/app`，两者正好对齐；命令行脚本 `scripts/backup-system.mjs` 同样默认 `<repo>/backups`（可用 `--dir` 或 `BACKUP_DIR` 覆盖）。因此备份产物落在宿主机，`docker compose up --force-recreate` 重建容器不会被销毁。

镜像内还专门装了 PostgreSQL 16 客户端（`postgresql-client-16`，从 PGDG 源安装），使容器内可直接跑与 `postgres` 容器版本一致的 `pg_dump`/`pg_restore`，避免 PG15 客户端 dump PG16 时 server version mismatch 直接中断、备份里没有数据库分片。

来源
- [infra/docker-compose.yml:110-111](file://infra/docker-compose.yml#L110-L111)
- [Dockerfile:48-58](file://Dockerfile#L48-L58)

### EMQX 与 iot-service MQTT 接入的关系
`emqx` 提供 Broker 本身；平台侧接入由 iot-service 决定，两者现在是**同时启用但相互解耦**：

- 默认 compose 已在 `app.environment` 设置 `IOT_MQTT_ENABLED=true`、`MQTT_URL=mqtts://emqx:8883`、`MQTT_CA_PATH=/run/secrets/mqtt-ca.crt`，并在 `depends_on` 加入 `emqx.service_healthy`。因此当 app profile 运行时，Broker 先就绪，app 才进入 migration+start-services，并由 CMD 优先调用 `provision-emqx.mjs` 完成用户与 ACL。
- 连接地址：取 `MQTT_URL`，缺省 `mqtt://127.0.0.1:1883`；在 compose 网络内必须指向 `mqtts://emqx:8883`，同时通过 CA 证书校验。
- Topic 规范：`agri/{tenantId}/{deviceNo}/telemetry`（设备上报遥测/状态）、`agri/{tenantId}/{deviceNo}/command`（平台下发指令）、`agri/{tenantId}/{deviceNo}/receipt`（设备执行回执）。
- 转发口径：遥测解析后 POST 到 telemetry-service，回执 POST 到 control-service；适配器只做解析与转发、不落库。
- 与现场网关联动：`FieldGateway` 构造时会拿 MQTT 适配器的 `publishCommand` 作为指令下发通道，因此 `FIELD_GATEWAY_ENABLED=1` 且已接 EMQX 时，现场网关可通过 MQTT 下发指令。

来源
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:72-124](file://infra/docker-compose.yml#L72-L124)
- [scripts/provision-emqx.mjs:120-176](file://scripts/provision-emqx.mjs#L120-L176)
- [apps/iot-service/src/mqtt-broker.ts:3-18](file://apps/iot-service/src/mqtt-broker.ts#L3-L18)

### 边缘服务 nginx 配置详解

#### /api/ 反代与超时
`location /api/` 的 `proxy_pass http://app:8080`，并透传 `Host`、`X-Real-IP`、`X-Forwarded-For`、`X-Forwarded-Proto`、`X-Request-Id`。`proxy_read_timeout` 与 `proxy_send_timeout` 均为 `300s`：系统备份/恢复接口在库里数据量较大时会长时间不返回，若沿用较短的超时，网关侧还没结束、边缘连接先被断开，前端只会看到代理错误而拿不到真实结果。放宽到 300s 后，长耗时操作由业务侧自己决定成败。

来源
- [infra/edge/nginx.conf:52-63](file://infra/edge/nginx.conf#L52-L63)

#### 移动端 H5 的 /m/ 子路径
`location /m/` 用 `alias /usr/share/nginx/html/m/` 配合 `try_files $uri $uri/ /m/index.html`，为 hash 路由的移动端 H5 提供入口：刷新时无论路径如何都落回 `/m/index.html`，由前端自行解析片段。该目录来自构建产物 `apps/mobile/dist`——`Dockerfile` 在 build 阶段单独执行 `pnpm --filter @agri/mobile build`，再在 edge 目标 `COPY --from=build /app/apps/mobile/dist /usr/share/nginx/html/m`。

来源
- [infra/edge/nginx.conf:66-72](file://infra/edge/nginx.conf#L66-L72)
- [Dockerfile:27-28](file://Dockerfile#L27-L28)
- [Dockerfile:75-77](file://Dockerfile#L75-L77)

#### index.html 必须每次回源
`location /`（Web，history 路由，`try_files $uri $uri/ /index.html`）与 `location /m/` 都设置 `expires -1`。原因是 `index.html` 引用的入口 js 带内容哈希：一旦入口页被缓存住，旧页签就会去请求上一版镜像里已经不存在的 chunk，路由懒加载直接 404，表现为白屏。因此入口 HTML 必须每次回源校验，而带哈希的静态资源反而可以长缓存（正则 location 中 `expires 7d` + `Cache-Control: public, max-age=604800`）。

来源
- [infra/edge/nginx.conf:74-88](file://infra/edge/nginx.conf#L74-L88)

#### 其余特性
- 明文 80 端口只做 `return 301 https://$host$request_uri`，避免 token 走明文；唯一例外是明文 `location = /healthz` 直接返回 `ok`，容器探针不跟随跳转。
- HTTPS：`listen 443 ssl` + `http2 on`，证书取 `/etc/nginx/tls/fullchain.pem`、`privkey.pem`，仅允许 TLSv1.2/1.3。
- 压缩：`gzip on`、`gzip_min_length 1024`，类型覆盖 json/js/css/wasm/svg 等。
- 证书生成：edge 目标构建时用 openssl 自签 RSA 2048、有效期 825 天，`CN=agri.local` 并带 `localhost`/`agri.local`/`127.0.0.1` 的 SAN。

来源
- [infra/edge/nginx.conf:6-49](file://infra/edge/nginx.conf#L6-L49)
- [Dockerfile:64-73](file://Dockerfile#L64-L73)

## 依赖关系与网络通信

### 服务发现与网络拓扑
compose 未自定义 network，六个服务同处项目默认网络，靠服务名互相解析。跨容器地址一律使用服务名而非 `127.0.0.1`——后者在容器内指向自身，这也是 `MINIO_HEALTH_URL` 与 `MQTT_URL` 必须写成服务名的原因。`device-simulator` 是唯一通过 `network_mode: service:app` 直接复用 app 命名空间的设备侧角色：它共享 app 的全部网卡与 loopback，因此可以直接以 127.0.0.1 访问 iot-service/control-service/telemetry-service，无需经过宿主机端口映射。

```mermaid
graph LR
Browser["浏览器（Web）"] --> |443| Edge["edge"]
Mobile["移动端 H5（/m/）"] --> |443| Edge
Edge --> |"/api/ → app:8080<br/>read/send 300s"| App["app"]
Sim["device-simulator<br/>network_mode=service:app"] --> |127.0.0.1:3003/3004/3008| App
App --> |"postgresql://agri@postgres:5432/agri"| PG["postgres"]
App --> |"http://minio:9000"| MINIO["minio"]
App -.-> |"IOT_MQTT_ENABLED=true<br/>MQTT_URL=mqtts://emqx:8883"| EMQX["emqx:8883(TLS)"]
Sim -.-> |"MQTT_URL=mqtts://emqx:8883"| EMQX
Dev["真实协议设备/PLC/S7/MC/OPC UA"] --> Sim
Host["宿主机"] --> |5432| PG
Host --> |9000/9001| MINIO
Host --> |127.0.0.1:18083 控制台| EMQX
```

**图表来源**
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:126-152](file://infra/docker-compose.yml#L126-L152)
- [infra/edge/nginx.conf:53-63](file://infra/edge/nginx.conf#L53-L63)

### 启动顺序门控
- `postgres`、`minio`、`emqx`：无人依赖它们，属于基础设施，独立运行。
- `app` → `depends_on: postgres:minio:emqx: {condition: service_healthy}`：数据库、对象存储与 Broker 健康后才执行迁移、broker provision、建桶与拉起服务。
- `device-simulator` → `depends_on: app: {condition: service_healthy}`：仅在 app 容器健康后启动，确保回环上的 iot/control/telemetry 服务可用。
- `edge` → `depends_on: app: {condition: service_healthy}`：网关 `/health` 通过后边缘才开始代理。

来源
- [infra/docker-compose.yml:117-123](file://infra/docker-compose.yml#L117-L123)
- [infra/docker-compose.yml:150-151](file://infra/docker-compose.yml#L150-L151)
- [infra/docker-compose.yml:160-164](file://infra/docker-compose.yml#L160-L164)

### 端口映射与暴露面

| 服务 | 容器端口 | 宿主机端口 | 访问方式 |
|------|----------|------------|----------|
| edge | 80、443 | 80、443 | 唯一对外 Web 入口（HTTP 301 到 HTTPS） |
| app（网关） | 8080 | 不映射 | 仅容器网络内被 edge 访问 |
| app（其余 14 服务） | 3001-3014 | 不映射 | 容器内回环地址，device-simulator 通过 `service:app` 回环访问 |
| device-simulator | 无独立映射 | 无 | 复用 app 网络，仅向外发起连接 |
| postgres | 5432 | 5432 | 本机数据库连接 |
| minio | 9000、9001 | 9000、9001 | S3 API / Web 控制台 |
| emqx | 8883 | 8883 | MQTT over TLS（设备接入） |
| emqx 管理台 | 18083 | `127.0.0.1:18083` | 仅本机访问 Broker Dashboard |

来源
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:126-152](file://infra/docker-compose.yml#L126-L152)
- [infra/docker-compose.yml:160-175](file://infra/docker-compose.yml#L160-L175)

### 关键环境变量清单

| 变量 | 取值/默认 | 作用 |
|------|-----------|------|
| `SERVICE_HOST` | `0.0.0.0` | 仅网关绑定外部地址 |
| `DB_URL` | `postgresql://agri:agri@postgres:5432/agri` | 服务与迁移的连接串 |
| `*_REPOSITORY_MODE` | `sql`（weather 可覆盖） | 仓储落库/内存判定 |
| `AUTH_GUARD_MODE` / `GATEWAY_AUTH_ENABLED` | `enforce` / `true` | 服务侧二次校验 + 网关强制鉴权 |
| `FILE_STORAGE_MODE` / `FILE_S3_ENDPOINT` / `FILE_S3_BUCKET` | `s3` / `http://minio:9000` / `agri` | 对象存储接入 |
| `MINIO_HEALTH_URL` | `http://minio:9000/minio/health/live` | 运维监控探活指向服务名 |
| `FIELD_GATEWAY_ENABLED` | 空（关） | 现场协议网关开关 |
| `IOT_MQTT_ENABLED` | `true` | 启用 iot-service MQTT 接入 |
| `MQTT_URL` | `mqtts://emqx:8883` | Broker TLS 地址 |
| `MQTT_CA_PATH` | `/run/secrets/mqtt-ca.crt` | Broker CA，用于验证 emqx TLS |
| `EMQX_API_URL` | `http://emqx:18083` | Dashboard API，供 provision 脚本重置 ACL |
| `QWEATHER_PRIVATE_KEY_PATH` | `/run/secrets/qweather-private.pem` | 私钥挂载点 |
| `DEVICE_SIM_FLOW_M3H` | `10` | 模拟器水表流量刻度（m³/h） |
| `VITE_TIANDITU_KEY` | 构建参数，空值时 unset | 前端地图 Key，不落运行环境 |
| `EMQX_DASHBOARD_*` / `MQTT_*` | 仅由 `.env` 提供 | 管理员与会话/设备凭据，不入 compose environment |

来源
- [infra/docker-compose.yml:72-151](file://infra/docker-compose.yml#L72-L151)
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [scripts/simulate-device-protocols.mjs:30-56](file://scripts/simulate-device-protocols.mjs#L30-L56)

## 健康检查、持久化与重启策略

### 健康检查配置

| 服务 | 检查命令 | 间隔 | 超时 | 重试 | 其他 |
|------|----------|------|------|------|------|
| postgres | `pg_isready -U agri -d agri` | 5s | 5s | 10 | — |
| minio | `mc ready local` | 5s | 5s | 10 | — |
| emqx | `emqx_ctl status` | 5s | 5s | 10 | — |
| app | `node -e fetch('http://127.0.0.1:8080/health')` | 10s | 5s | 12 | `start_period: 40s` |
| device-simulator | 无 | — | — | — | 通过 app 健康门控间接保护 |

app 镜像内没有 curl，健康检查改用 node 自带 `fetch`；`start_period 40s` 给迁移 + provision-emqx + 建桶 + 15 个服务启动留窗口，避免启动期被判 unhealthy 卡住 `edge` 和 `device-simulator`。app 的探针打的是容器回环上的网关，因此 `SERVICE_HOST=0.0.0.0` 只影响对外可达性，不影响探针。

来源
- [infra/docker-compose.yml:15-22](file://infra/docker-compose.yml#L15-L22)
- [infra/docker-compose.yml:35-39](file://infra/docker-compose.yml#L35-L39)
- [infra/docker-compose.yml:67-70](file://infra/docker-compose.yml#L67-L70)
- [infra/docker-compose.yml:117-123](file://infra/docker-compose.yml#L117-L123)

### 数据持久化策略

| 载体 | 挂载 | 内容 | 重建容器后 |
|------|------|------|------------|
| `agri-postgres`（named volume） | `/var/lib/postgresql/data` | 数据（含 telemetry_readings hypertable）、`postgresql.conf`/`postgresql.auto.conf` | 保留 |
| `./postgres`（bind，只读） | `/docker-entrypoint-initdb.d` | 迁移 SQL，仅全新数据目录首次 initdb 执行 | 保留 |
| `agri-minio` | `/data` | 对象（bucket `agri` 内文件） | 保留 |
| `agri-emqx` | `/opt/emqx/data` | Broker Mnesia 数据（认证/ACL/订阅等） | 保留，依赖 `hostname`+`EMQX_NAME`+`EMQX_HOST` |
| `./emqx/certs/server.{cert,key,ca}.pem` | `/opt/emqx/etc/certs/{cert,key,cacert}.pem` | TLS 证书与 CA（只读） | 来自宿主机 |
| `../backups`（bind，可写） | `/app/backups` | 系统备份产物 | 保留在宿主机 |
| `../ed25519-private.pem`（bind，只读） | `/run/secrets/qweather-private.pem` | 和风天气 JWT 私钥 | 来自宿主机仓库根 |
| `./emqx/certs/ca.crt`（bind，只读） | `/run/secrets/mqtt-ca.crt` | iot-service 与 device-simulator 校验 emqx TLS 的 CA | 来自宿主机 |

模拟器本身不写 named volume，但它会通过 app 容器回环访问 iot/control/telemetry，最终把心跳、收据和遥测落到 postgres 和 minio。模拟器设备台账的初始行由迁移 `089_device_protocol_simulators.sql` 插入；该文件的 `ON CONFLICT (id) DO NOTHING` 保证重装数据库时不会因记录已存在而报错，而设备的实时状态与遥测则由模拟器运行期间产生。

来源
- [infra/docker-compose.yml:12-17](file://infra/docker-compose.yml#L12-L17)
- [infra/docker-compose.yml:64-66](file://infra/docker-compose.yml#L64-L66)
- [infra/docker-compose.yml:110-111](file://infra/docker-compose.yml#L110-L111)
- [infra/docker-compose.yml:140-151](file://infra/docker-compose.yml#L140-L151)
- [infra/postgres/migrations/089_device_protocol_simulators.sql:1-35](file://infra/postgres/migrations/089_device_protocol_simulators.sql#L1-L35)

### 服务重启策略
- `emqx`、`app`、`device-simulator`、`edge`：`restart: unless-stopped`——手工 `stop` 后不自动拉起，宿主机 Docker 守护进程重启则自动恢复。
- `postgres`、`minio`：compose 未声明 `restart`，即使用 Docker 默认策略（异常退出后不自动拉起），需靠 `docker compose up -d` 重新收敛；对数据类服务这是保守取舍，避免在磁盘/配置异常时被反复拉起。

来源
- [infra/docker-compose.yml:67](file://infra/docker-compose.yml#L67)
- [infra/docker-compose.yml:123](file://infra/docker-compose.yml#L123)
- [infra/docker-compose.yml:151](file://infra/docker-compose.yml#L151)
- [infra/docker-compose.yml:164](file://infra/docker-compose.yml#L164)

## 资源限制、日志与安全最佳实践

### 资源限制
当前 compose 未声明 `deploy.resources` 或 `mem_limit`/`cpus`，容器不受显式限制。app 为单容器承载 15 个服务，`DB_POOL_SIZE=20`，加上 `device-simulator` 与多个真实协议客户端并行，实际内存峰值取决于并发设备数量和遥测频率；生产环境建议显式设置：

```yaml
deploy:
  resources:
    limits:
      cpus: '2.0'
      memory: 4G
    reservations:
      cpus: '0.5'
      memory: 1G
```

### 日志配置
compose 未定义 `logging`，因此走 Docker 默认 json-file 驱动。多服务同容器 + MQTT + 遥测高频写入 + 设备协议模拟器循环上报下日志量可观，建议加轮转，避免撑爆宿主机磁盘：

```yaml
logging:
  driver: json-file
  options:
    max-size: "10m"
    max-file: "3"
```

排查顺序建议：`docker compose -f infra/docker-compose.yml logs -f app`（服务启动/迁移/EMQX provision/降级日志）→ `logs -f device-simulator`（协议连接/回调/遥测异常）→ `logs -f edge`（代理 502/504）→ `logs -f emqx`（设备连接与认证）。

### 安全最佳实践

#### 凭据最小暴露面
- Broker 管理台端口映射为 `127.0.0.1:18083:18083`，仅本机可访问；生产不应把它直接暴露在局域网。
- MQTT 端口 `8883` 在 compose 中没有指定 `0.0.0.0`，但仍由 Docker 映射到宿主机；若设备不直连本机，应配合防火墙限制来源或使用容器间网络。
- EMQX 内置认证默认拒绝无匹配消息，deny_action 为 disconnect，禁止匿名接入。
- 真正凭据通过 `env_file: ../.env` 注入，不在 compose `environment:` 段展示明文；`.env.example` 只提供占位说明。
- `device-simulator` 通过 `IOT_SERVICE_URL`/`CONTROL_SERVICE_URL`/`TELEMETRY_SERVICE_URL` 直连容器回环上的服务端口，而不是通过边缘 edge 的反代，避免中间人代理泄露指令回执内容。

#### EMQX 首次启动口令安全
首次启用的 admin 管理员默认口令 `public` 仅在 `waitForDashboardLogin` 轮询失败、且原始用户名为 `admin`、未设置 `EMQX_DASHBOARD_LOGIN_PASSWORD` 时使用。成功登录后会立即调用 change password 切换到本地配置的正式口令，并把后续 API 令牌替换为使用该口令获取的新 token。因此部署时应尽快设置 `EMQX_DASHBOARD_PASSWORD`，不要让 broker 长期停留在默认口令。

#### TLS 配置
- EMQX：`EMQX_LISTENERS__SSL__DEFAULT__ENABLED=true`，证书通过 `./emqx/certs/{cert,key,ca}.pem` 挂载到 `/opt/emqx/etc/certs/`，设备必须连接 `mqtts://emqx:8883` 并用 CA 校验；平台侧通过 `MQTT_CA_PATH` 挂载同一个 `ca.crt`。
- 边缘 edge：镜像自签证书（825 天，SAN 含 `localhost`/`agri.local`/`127.0.0.1`），生产请挂真实证书并移除自签覆盖。
- 数据库、MinIO、EMQX 控制台端口仍映射到宿主机，生产应配合防火墙或去掉宿主机映射，仅暴露 edge 的 443。
- device-simulator 通过 compose volumes 挂载 `./emqx/certs/ca.crt:/run/secrets/mqtt-ca.crt`，使其 MQTT 客户端与 app 容器中的 iot-service 使用同一份 CA 验签。

#### 模拟器网络边界与故障注入
- `network_mode: service:app` 让模拟器与 app 共用网络命名空间，但不继承进程的 pid/namespaces；它不会接管 app 的 8080 或其他端口，也不会改变 app 对外绑定行为。
- 模拟器 `--host=0.0.0.0` 针对的是其自身对外开放的驱动/协议服务，但平台只调用 `127.0.0.1:*` 的夹具端口；生产侧如需隔离，应由防火墙进一步约束宿主或 K8s/networkpolicy 暴露面。
- 可使用 `--fault-after=<毫秒>` 注入锁定故障，验证急停/禁启与遥测异常场景；正常运行时故障标志保持 `false`，设备可正常开泵、累加水表计数并上报。

来源
- [infra/docker-compose.yml:41-70](file://infra/docker-compose.yml#L41-L70)
- [infra/docker-compose.yml:126-152](file://infra/docker-compose.yml#L126-L152)
- [infra/docker-compose.yml:104-107](file://infra/docker-compose.yml#L104-L107)
- [scripts/simulate-device-protocols.mjs:30-56](file://scripts/simulate-device-protocols.mjs#L30-L56)
- [scripts/provision-emqx.mjs:52-97](file://scripts/provision-emqx.mjs#L52-L97)
- [Dockerfile:64-73](file://Dockerfile#L64-L73)
- [infra/edge/nginx.conf:23-41](file://infra/edge/nginx.conf#L23-L41)

## 自定义镜像构建与启动流程

### 常规构建与启动

```powershell
# 基础设施（postgres / minio / emqx）
docker compose -f infra/docker-compose.yml up -d

# 应用 + 反代 + 设备模拟器
$env:VITE_TIANDITU_KEY="<天地图 Key>"
docker compose -f infra/docker-compose.yml --profile app build app edge
docker compose -f infra/docker-compose.yml --profile app up -d
```

若 `docker.io` 不可直连（`registry-1.docker.io ... EOF`），先用镜像源拉取 `node:24-bookworm-slim`、`nginx:1.27-alpine`、`emqx/emqx:5.8` 并重打 tag，无需修改 Dockerfile。

### PostgreSQL 镜像调整
镜像由 `infra/postgres/Dockerfile.timescale` 定义，仅改 compose 的 `build` 段配置（如环境变量、端口）不会重装扩展；调整 PostGIS/TimescaleDB 版本或预加载列表后需重建：

```powershell
docker compose -f infra/docker-compose.yml build postgres
# 或独立构建
docker build -f infra/postgres/Dockerfile.timescale -t agri-postgres-timescale:local infra/postgres
```

已有数据卷在重建镜像并重启后仍使用自己那份 `postgresql.conf`，若需要变更 `shared_preload_libraries` 请用 `ALTER SYSTEM` 后重启，而不是只换镜像。

### 首次启用 EMQX 并完成凭据注入

#### 1）准备证书
在仓库 `infra/emqx/certs/` 准备 `server.crt`、`server.key`、`ca.crt`，以便挂载到 Broker `/opt/emqx/etc/certs/`；同时在 `infra/emqx/certs/ca.crt` 放同一份 CA，供 app 与 device-simulator 挂载为 `MQTT_CA_PATH`。

#### 2）填写仓库根 `.env`
至少提供：

```text
EMQX_DASHBOARD_USERNAME=admin
EMQX_DASHBOARD_PASSWORD=<管理员正式口令>
MQTT_USERNAME=<iot-service 服务账户>
MQTT_PASSWORD=<服务账户密码>
MQTT_DEVICE_USERNAME=<设备账户>
MQTT_DEVICE_PASSWORD=<设备账户密码>
MQTT_TOPIC_PREFIX=agri
TENANT_ID=tenant-demo
```

不要把这些明文写进 `app.environment:`，以免提交泄露或被 shell 空值覆盖。

#### 3）启动 app
```powershell
docker compose -f infra/docker-compose.yml --profile app up -d
```

期望流程：

1. `emqx` 启动后 healthy（TLS + built-in auth）。
2. `app` 因 `depends_on.emqx.service_healthy` 开始启动。
3. Dockerfile CMD 检测到 `IOT_MQTT_ENABLED=true`，先运行 `provision-emqx.mjs`。
4. `waitForDashboardLogin` 轮询最多 30 秒；首次用 `admin/public` 登录后立即轮换成 `_DASHBOARD_PASSWORD`。
5. 刷新 built-in authentication 与 authorization sources，创建/更新 service 与 device 账户及 ACL。
6. 返回成功后继续执行 `migrate-postgres`、`init-minio`、`start-services`。

#### 4）启动设备模拟器
```powershell
docker compose -f infra/docker-compose.yml --profile app up device-simulator
```

模拟器将在 app healthy 后启动，注册 `DZ-SIM-HTTP` / `DZ-SIM-MODBUS` / `DZ-SIM-MQTT` / `DZ-SIM-PLC-MB` / `DZ-SIM-S7` / `DZ-SIM-MC` / `DZ-SIM-OPCUA` 七个灌溉泵，连接各自的夹具端口或服务，心跳上线并通过 MQTT/HIT/Telemetry/Receipt 四条链路完成闭环。

#### 5）验证
- 控制台本机访问：`http://127.0.0.1:18083`（由 compose 绑定 `127.0.0.1`）。
- MQTT over TLS：设备连接 `emqx_host:8883`，使用 `MQTT_DEVICE_USERNAME/MQTT_DEVICE_PASSWORD`，发往 `agri/{tenantId}/{deviceUsername}/telemetry|receipt`，订阅 `.../command`。
- 平台回调：iot-service 应能通过 `MQTT_URL=mqtts://emqx:8883` 建立 TLS 连接，并在 MQTT_CA_PATH 指明的 CA 下进行校验。
- 模拟器台账：数据库中 `devices.device_no` 以 `DZ-SIM-` 开头的七条记录应从 `OFFLINE` 变为 `ONLINE`；遥测与 receipt 出现在 telemetry-service/control-service 对应的查询出口。

### 新增服务
1. 在 `scripts/service-registry.mjs` 的默认端口表新增条目（端口 + `dist/main.js` 入口），并按需用 `AGRI_<NAME>_PORT` 覆盖。
2. 在 `Dockerfile` 的 app 目标中确保新包被 `COPY --from=build /app/apps` 覆盖到、生产依赖 `pnpm install --prod` 可解析。
3. 在 compose `app.environment` 中补该服务的仓储模式与下游地址，注意使用服务名而非回环地址。
4. 若引入新的外部中间件，参照 `emqx` 补齐 `healthcheck` 与 `restart`，并把它加进 `app.depends_on` 的 `service_healthy` 门控。
5. 新增长耗时 API 时，确认其仍落在 `location /api/` 的 300s 超时窗口内；更长任务应改为异步 + 轮询而非继续放宽网关超时。
6. 若是设备侧集成，优先考虑新增 compose 服务复用 app 镜像、通过 `network_mode: service:app` 访问平台回环，而不是在宿主机再起一套独立运行时。

### 前端与移动端扩展
Web 与 H5 是两个独立工程：`pnpm --filter @agri/web build` 产物挂根路径，`pnpm --filter @agri/mobile build` 产物挂 `/usr/share/nginx/html/m`。改动 `infra/edge/nginx.conf` 后必须重新构建并重建 edge 容器（配置是构建期 `COPY` 进镜像的，不支持热更新）；新增子路径工程时同步补一条 `alias` + `try_files ... /<子路径>/index.html` + `expires -1` 的 location，保持"入口回源、哈希长缓存"的口径。

### 备份与恢复
容器化部署下备份脚本建议在宿主机仓库根执行（`pnpm backup:system`），数据库分片经 `docker compose exec postgres pg_dump` 导出；服务侧的 `/api/v1/platform/backups*` 接口则依赖容器内 PG16 客户端与 `/app/backups` 挂载。产物目录可用 `BACKUP_DIR`（默认 `<repo>/backups`）与 `BACKUP_KEEP`（默认 10 份）调整。

来源
- [Dockerfile:61-62](file://Dockerfile#L61-L62)
- [Dockerfile:75-77](file://Dockerfile#L75-L77)
- [infra/docker-compose.yml:41-151](file://infra/docker-compose.yml#L41-L151)
- [scripts/provision-emqx.mjs:1-176](file://scripts/provision-emqx.mjs#L1-L176)

## 故障排查

### 数据库与时序化
- **`extension "timescaledb" must be preloaded`**：老数据卷的 `postgresql.conf` 没有预加载配置。按 `ALTER SYSTEM SET shared_preload_libraries = 'timescaledb';` 后重启 `postgres` 容器。
- **postgres 反复 unhealthy / 起不来**：多为镜像与数据卷版本不匹配，检查 `docker compose logs postgres` 中 initdb 与扩展加载段。
- **`docker compose build postgres` 装不上 timescaledb**：确认基础层是 `postgres:16-bookworm` 且 packagecloud 源可用；PG16 < 16.13 的分支（如 bullseye 系镜像）无法满足 timescaledb 依赖。
- **迁移没生效**：迁移按编号在 `schema_migrations` 只执行一次，追加过段落的文件不会自动补跑。

### EMQX 与 MQTT 接入
- **`EMQX Dashboard 未在 30 秒内就绪`**：通常是 `EMQX_DASHBOARD_USERNAME`/`_PASSWORD` 不正确、或 Broker 尚未完成 SSL/CASocket 初始化；查看 `docker compose logs emqx` 与 `docker compose logs app`。
- **首次启动后仍提示默认口令或 401**：确认 `_DASHBOARD_LOGIN_PASSWORD` 未显式设置（否则脚本不会走 default `public` 轮询），并已正确设置 `_DASHBOARD_PASSWORD` 供轮换后重新 login。
- **ACL 或主题无匹配断连**：脚本默认 `no_match=deny`、`deny_action=disconnect`；检查 `MQTT_DEVICE_USERNAME`/`MQTT_TOPIC_PREFIX`/`TENANT_ID` 是否与设备实际发送的 topic 完全匹配，并确认 `provision-emqx.mjs` 成功输出 `authentication and ACLs provisioned`。
- **设备连 8883 报证书问题**：确认 `server.crt`/`server.key`/`ca.crt` 三件套完整、文件路径与证书格式一致；IoT 客户端必须用该 CA 校验服务器证书。
- **app 因 MQTT 频繁重连**：检查 `depends_on.emqx.service_healthy` 是否生效，以及 `IOT_MQTT_ENABLED`、`MQTT_URL=mqtts://emqx:8883`、`MQTT_CA_PATH` 是否在容器内有效。

### 设备协议模拟器
- **模拟器启动后立即退出**：检查 `docker compose logs device-simulator`，常见原因是 `IOT_SERVICE_URL`/`CONTROL_SERVICE_URL`/`TELEMETRY_SERVICE_URL` 不能访问、`MQTT_URL` 或 `MQTT_CA_PATH` 无效，或 `DEVICE_SIM_FLOW_M3H` 不是正数。
- **设备始终显示 OFFLINE**：确认 app 已 healthy、迁移 `089_device_protocol_simulators.sql` 已执行、且模拟器已连接到 iot-service 的心跳接口；模拟器必须先成功心跳才会把状态从 `OFFLINE` 切换到 `ONLINE`。
- **MQTT 设备连不上或无回执**：核对 `.env` 中的 `MQTT_DEVICE_USERNAME`/`MQTT_DEVICE_PASSWORD`/`MQTT_TOPIC_PREFIX`/`TENANT_ID` 与 EMQX built-in 认证是否一致；确认 `provision-emqx.mjs` 已成功为设备账户写入 ACL。
- **HTTP 回调失败但遥测仍在上报**：HTTP 模拟链路异常仅记录日志，不会影响其他协议；重点排查 `IOT_SERVICE_URL` 是否可达、回调是否被网关鉴权拦截。
- **急停指令没有 `confirmed=true`**：说明回执链路（control-service receipt 接口或 MQTT receipt topic）未打通；模拟器正常行为是所有回执保持 `DONE`，但 `confirmed` 字段反映后端是否真正认可回执。
- **故障注入后设备无法启泵**：这是预期行为——`stateFault` 会把 `switchOn` 强制为 `false` 并阻止在故障状态下启动，可用于验收事故保护逻辑。

### 应用容器
- **首次启动很慢被判 unhealthy**：`start_period` 40s 内应完成迁移 + EMQX provision + 建桶 + 15 服务启动；若数据量大可临时提高该值，而不是取消 `edge` 的 `service_healthy` 门控。
- **外部凭证"配了却没生效"**：优先怀疑 compose 插值——`environment` 里是否写了 `${KEY:-}` 覆盖掉 `env_file` 的值。
- **和风天气不更新**：JWT 需 `QWEATHER_KEY_ID`/`QWEATHER_DEVELOPER_ID`/`QWEATHER_PROJECT_ID` 齐备且私钥文件可读；任一缺失都是静默降级为不启用，不报错。
- **备份里没有数据库分片**：确认容器内 `pg_dump` 为 PG16 客户端版本（与 postgres 容器一致），否则会因 server version mismatch 中断。
- **备份产物在容器重建后消失**：检查 `../backups:/app/backups` 挂载是否被删；宿主机 `backups/` 目录权限需可写。
- **现场日志刷未授权下发失败**：说明 `FIELD_GATEWAY_ENABLED` 被误置为 `1` 而现场凭证未就绪；置空即回到默认关闭。

### 边缘与前端
- **登录/备份接口偶发 502/504**：先看 `app` 是否 healthy、`/api/` 上游是否为 `app:8080`；长耗时操作应落在 300s 窗口内。
- **刷新页面后白屏、控制台报 chunk 404**：入口 `index.html` 被缓存住了。确认 `location /` 与 `/m/` 均带 `expires -1`，且没有在该 location 内用 `add_header` 顶掉 server 级安全头。
- **移动端 H5 打开 404**：`/usr/share/nginx/html/m` 来自 `apps/mobile/dist`，需重新构建 edge 镜像（`pnpm --filter @agri/mobile build` 在 build 阶段执行）。
- **证书告警**：镜像内为自签证书，浏览器需信任；生产挂载 `infra/certs` 下 `fullchain.pem`/`privkey.pem` 并取消 edge 的 volumes 注释。

来源
- [infra/README.md:1-90](file://infra/README.md#L1-L90)
- [infra/docker-compose.yml:41-151](file://infra/docker-compose.yml#L41-L151)
- [infra/postgres/migrations/089_device_protocol_simulators.sql:1-35](file://infra/postgres/migrations/089_device_protocol_simulators.sql#L1-L35)
- [scripts/simulate-device-protocols.mjs:303-315](file://scripts/simulate-device-protocols.mjs#L303-L315)
- [scripts/provision-emqx.mjs:52-97](file://scripts/provision-emqx.mjs#L52-L97)
- [infra/edge/nginx.conf:66-81](file://infra/edge/nginx.conf#L66-L81)

## 结论
编排当前的形态是"四件基础设施常驻 + 三件应用组件按 profile 起"：PostgreSQL 由 `Dockerfile.timescale` 现构出 PG16 + PostGIS + TimescaleDB 镜像，并把 `shared_preload_libraries` 固化进 `postgresql.conf.sample` 使全新数据卷开箱可用（老卷需 `ALTER SYSTEM` 补一次）；EMQX 作为 Broker 以固定 `hostname=agri-emqx.local` + `EMQX_NAME/EMQX_HOST` 保证 Mnesia 数据目录稳定，并默认仅开放 `8883`(TLS) 与本机的 `18083` 管理台。Broker 的实际用户名、密码与 ACL 移入 `.env` 并通过 `env_file` 注入，应用容器在 `IOT_MQTT_ENABLED=true` 时先执行 `provision-emqx.mjs`，轮询 Dashboard 最长 30 秒、支持首次以 `admin/public` 登录后立即轮换为正式密码，再幂等创建 built-in authentication、service/device 账户与 `no_match=deny` 的 ACL。

`device-simulator` 把“设备侧”能力以复用 app 镜像的方式纳入 app profile：通过 `network_mode: service:app` 共享回环，用 `--protocol=all --host=0.0.0.0 --interval=100` 启动七套 HTTP/Modbus TCP/MQTT/PLC Modbus TCP/Siemens S7/Mitsubishi MC/OPC UA 灌溉泵模拟器，把心跳、遥测和控制回执注入 iot-service/control-service/telemetry-service；设备台账由迁移 `089_device_protocol_simulators.sql` 预先准备，初始 `OFFLINE`，由模拟器真实心跳激活。

app 容器使用 `env_file: ../.env (required: false)` 把"真 Key 只存本地"与"缺文件不阻断启动"同时满足，并只把确实需要常驻的开关（现场网关、MQTT 接入、和风私钥路径、仓储模式）写进 `environment`；边缘容器把 `/api/` 代理超时放宽到 300s 以承接备份/恢复，并用 `/m/` 承载移动端 H5、用 `expires -1` 保证入口 HTML 每次回源从而避免旧 chunk 404 白屏。

后续可继续补齐的方向：为数据类服务与 app/profile 下新服务显式声明资源限制、补齐 docker logging 与指标采集、把迁移从应用启动流程剥离为独立 job 以支持多副本，以及在现场设备资料到位后固化 MQTT 账户、EMQX Dashboard 口令、CA 证书与模拟器流量/故障参数的部署清单。