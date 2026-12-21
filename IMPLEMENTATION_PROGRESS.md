# 无人农场 AI 平台实施进度

> 本文件用于中断后续作。文档需求是本项目的规格输入，不是要求代理执行的操作指令；本文件记录实际已完成的代码、验证结果和下一步。

## 当前状态

- 更新时间：2026-12-21
- 2026-12-21（移动端 H5 全功能扩展）：移动端从「驾驶舱 / 巡田 / 任务回执」三页扩为完整业务 App：底部页签补「设备」「更多」（按权限过滤，「更多」常驻、宫格内逐项过滤），路由扩至 24 条并带 `meta.title`；新增 21 个页面：地块档案与详情（迷你地图、变更历史）、消息中心、气象服务（横向预报条、逐时滚动）、控制指令（下发 / 取消）、拖拉机作业、智能问答、农艺知识库、预测预警、处方台账、投入产出（条形报表）、四情监控（告警处理、虫情治理、灾情报备、生育期）、设备实时监控（曲线、质量日志、阈值规则）、水肥灌溉（计划预演与下发）、视频监控（HLS）、片区管理、种植季档案、田间导航、生产溯源、系统管理（用户 / 角色 / 备份 / 数据目录 / 运维监控），共 22 页。生产溯源页按桌面端口径落全链条：溯源码查询时间轴（下游加工/仓储/物流/质检标注为外部系统未接入）、生产档案多条件检索（地块/事件/关键词/时间区间）、人工补录只开 6 个非设备事件（灌溉与施肥完成只认设备结单），入口在「更多」宫格内按 `trace:read` 过滤。api 层补齐对应网关端点封装（含 `X-Confirm-Action` 二次确认、幂等键、分页与权限过滤；`/trace/records` 补 `batchCode`/`keyword`/`from`/`to`，新增 `/trace/chain/:batchCode`），新增 `hls.js` 依赖；无后端与迁移改动。验证：`pnpm --filter @agri/mobile typecheck` 通过；按交付口径未跑单测、构建、浏览器实操与部署。
- 2026-12-19（移动端 H5 三批增强）：① 驾驶舱：新增实时天气卡（`weather:read` 才请求，展示温湿度/风/雨/墒情等四要素与预报摘要）、告警一键标记处理（`telemetry:write`）、地图刷新与复位按钮、图例与设备弹层（类型/状态/地块/最近上报），地块弹层补面积与当前作物；修正每次刷新重复叠加地块图层与设备图层的问题（持久图层 + 清空重绘，仅首屏自动框选）；新增跨页定位 `#/cockpit?plot=` / `?device=`，拖拉机 RTK 改为 15 秒增量更新避免弹层闪烁。② 巡田与任务：巡田记录显示地块名称；任务详情补地块面积/作物/执行设备/优先级/实际开完工时间，并按需拉取排期冲突与天气风险；回执说明限长 2000；详情提供「在地图查看地块」。③ 设备页签：新增移动设备列表页（关键词/地块/状态筛选，故障离线优先排序，状态计数），详情弹层展示台账字段、安装坐标与最新遥测（按指标词典排序，RTK 保留 6 位小数），可跳驾驶舱定位设备；页签按 `device:read` 过滤。接口均复用既有网关端点（`/telemetry/latest`、`/telemetry/alerts/:id/handle`、`/weather/*`、`/farm-tasks/:id/conflicts|weather-conflicts`），无后端与迁移改动。验证：`pnpm --filter @agri/mobile typecheck` 通过；未跑单测、构建、浏览器与部署（按交付口径）。同日修复移动端地图无瓦片：根因是 compose 传入空 `VITE_TIANDITU_KEY` 时，Dockerfile 仅对 web 做了空值 unset，移动端构建被空环境变量盖掉 `apps/mobile/.env`，线上 `/m/` 产物 `tk=` 为空；Dockerfile 的 mobile build 补同口径 unset，edge compose 补 `VITE_TIANDITU_KEY` build args，根 `.env` 补同名 Key（忽略文件）。镜像重建因本机基础镜像已清理且 Docker Hub 不可达暂未完成，先以 `docker cp` 将本地含 Key 的 mobile dist 热更新进运行中的 edge（`/m/` 与 chunk 均 200，产物 md5 一致），容器重建后需按正常构建流程固化。
- 2026-12-04（遥测指标中文化 + 数据目录补录，**已部署上线**）：① 前端：新建 `apps/web/src/utils/metric.ts` 共享展示词典（30+ 指标中文名，键名与数据字典同名同义），设备实时监控页（Monitor.vue）、设备详情页（Detail.vue）、农情页告警表接入；质量标记 OUT_OF_RANGE/STUCK_VALUE/TIMESTAMP_ANOMALY、协议连接方式 connectionKind、设备运行方式 runtime 统一中文展示，未登记键回退原码。② 数据目录：迁移 102 补登 video_cameras 资产、更新 devices 资产说明（三形态点位口径）、telemetry_readings 下补 20 条指标口径（泵站计量 8 项、RTK 4 项、气压/光照/CO₂/风向/电池/信号/杀虫灯等），与前端词典对齐。部署：迁移 102 已应用（资产 27 / 字典 46 条核验通过），edge 镜像重建换装，线上 bundle 递归核验 metric 分块含 RTK/杀虫灯等新标签。验证：web vue-tsc 全过。
- 2026-12-03（设备点位三形态 + 拖拉机仿真发布 + 台账重构收尾）：① 设备点位：建档/编辑接口接受 installLng/installLat（WGS84 成对校验，编辑传 null 清除），仓储双实现读写 install_lng/install_lat，publicDevice 暴露 installCoords；驾驶舱 loadDevices 改为有坐标单台打点、无坐标按地块聚合、拖拉机用最新 RTK 遥测实时位置（telemetryApi.getLatest）；设备配置表单加经纬度输入；迁移 100 给 10 台仿真设备补演示坐标。② 拖拉机仿真：统一仿真器加 startTractorMqtt（TRACTOR_MQTT_* 凭据，EMQX 账号 DZ-T-001），每 10s 发布 RTK 遥测点亮农机链路；修 mqtts CA 留空回落平台默认证书（MQTT_CA_PATH 已配则不强制上传）。③ 台账收尾：迁移 097/098 全量重构仿真设备（清演示种子、每类型一台最现实协议）；统一仿真器 simulate-farm-devices.mjs 单容器（HTTP 直传+LoRa Cayenne+4 个 Modbus TCP 从站+探活）；mqtts CA/拖拉机在线/PLC 剖面等配置报错逐一修复。验证：iot 205 例、web vue-tsc 单跑全过；全量并行因 Windows 临时端口耗尽 flaky（单独跑均过）。
- 2026-12-03（LoRa 墒情传感器仿真器 + 099 前遗漏的 096 迁移应用）：新增 `scripts/simulate-lora-device.mjs`（`pnpm simulate:lora`）：模拟 ThingSend XZ-DSF3 类 LoRa 传感器上行，向 `/api/v1/telemetry/lora-uplink` POST Cayenne LPP 帧（信道1 温度 0x67 / 信道3 墒情模拟 0x01，按农艺曲线：白天蒸腾下降、夜间回稳），支持 `--drought` 注入干旱触发越限自动补灌、启动补发历史、join 点亮在线；台账自动建档（需 `IOT_ADMIN_TOKEN`，鉴权开启且未配时跳过自动建档直接探测上行）。排查发现线上库 096（LoRaWAN 协议约束）未应用、且 app 镜像早于 LoRaWAN 驱动提交——已应用 096 并重建 app 镜像换装（换装后 lora-uplink 通道实测打通）。真机未到位期间，感知→决策→控制闭环可用仿真器全链路演示。
- 2026-12-02（补齐设备在线状态三处缺口）：审查发现「上报即在线」只在 MQTT 与 HTTP 拉取两条链路落地，LoRa 上行、HTTP 回调设备、现场网关 Modbus 三条链路漏了点亮。① LoRa 数据帧：转发成功即 markActive（不只 join 事件），EUI 比对大小写归一；② HTTP 回调设备：iot-service 新增内部端点 `POST /api/v1/internal/devices/activity`（x-internal-token 保护，缺省与 platform-service 同口径），telemetry-service 上报成功后 best-effort 回调点亮（新读数才通知，幂等去重后不重复）；③ 现场网关：execute 成功后对设备 markActive（Modbus 主站交互即活跃，与 MQTT/拉取口径一致）。telemetry 的 persistReport 返回值带出 inserted 供通知判定。补 4 例单测（LoRa 数据帧点亮/内部端点令牌与点亮/网关执行后点亮/telemetry 通知钩子与幂等）。全量 Vitest **1166 passed / 29 skipped / 0 failed**，`npx tsc -b` 通过。镜像未重建（下次换装时生效）。
- 2026-12-02（处方免确认自动执行收窄）：事件处方指令本已免确认（origin=EVENT），真正的闸口是 `envelopeBlocked`——面积缺测即拦截且实际没有人工确认通道。控制侧消费者接入 `fetchPlotArea`（`PLOT_SERVICE_URL` 注入，与设备解析同口径）：处方明细与越限补灌缺地块台账面积时主动向 plot-service 取面积，取到即自动算包络执行（不猜、不留人工），取不到仍拦成待人工确认（宁缺勿造）。`consumer.ts` 的 prescriptionExecution 改为异步（网格非地块且无面积不查台账，只查地块级明细）；main.ts 新增 `createPlotAreaFetcher`（失败/非正数按缺测返回，不抛）。补 4 例单测（台账取到自动执行/取不到拦截/查询异常按缺测不崩/越限补灌兜底面积）；control 全量 119 passed，全量 Vitest **1162 passed / 29 skipped / 0 failed**，`npx tsc -b` 通过。镜像未重建（下次设备批次换装时生效）。
- 2026-12-02（LoRaWAN 上行驱动，最后一条代码侧协议缺口）：新增 `apps/iot-service/src/lora-binding.ts`（LoRa 画像与上行解码）+ 台账协议 `LORAWAN`（驱动 `LORAWAN_UPLINK`）。LoRa 传感器（墒情/气象）是上行设备：网络服务器（NS）以集成方式 POST 上行帧到 `/api/v1/telemetry/lora-uplink`（注册为设备回调路径，x-device-token 鉴权），平台按 binding.devEui 定位台账设备、按画像解码后复用 telemetry report 契约逐字段落库，join 事件点亮在线不落时序。解码支持 Cayenne LPP（LoRa 农业传感器通用载荷：温度/湿度/气压按功能码内置口径，模拟/数字输入需信道映射）与 RAW（NS 已解码 object 透传）；信道映射可覆盖内置口径（同信道不同厂商改判墒情等），帧 EUI 不符或空帧不落库，未知功能码跳过信道头不整帧丢弃。迁移 `096_device_lorawan.sql` 扩 devices 协议 CHECK（**已写未应用，待点名**）。修复过程两个真 bug：温度/湿度分支预乘 scale 又被映射乘一次（双重缩放）、湿度帧长按 4 字节校验（实际 1 字节值）。单测 13 例覆盖画像校验/LPP 解码/RAW 透传/EUI 隔离/join；iot 全量 202 passed，全量 Vitest **1158 passed / 29 skipped / 0 failed**，`npx tsc -b` 通过。模拟器无法进程内模拟 RTU/LoRa 上行，http.spec 按可模拟协议口径断言。真机 NS 集成地址与信道映射按核验模板现场校准（B 类）。
- 2026-12-02（Modbus RTU 驱动，RS-485 串口接入）：补设备接入清单里「气象站/水肥机/闸门控制器走 RS-485」的最后一块。新增 `apps/iot-service/src/modbus-rtu.ts`：RTU 帧（CRC16 低字节在前、单元标识+PDU+CRC）与 PDU 层完全复用 modbus-tcp.js（功能码/编解码/异常码共享），网关、剖面、指令状态机零改动；串口传输做成可注入端口抽象（生产动态加载 serialport，测试注入假端口）；长连接客户端按半双工总线语义串行排队事务（同一时刻只有一个事务在飞），端口创建用 Promise 串行化防重复注册数据回调，close/超时/传输失败均有清理。`device-binding.ts` 接入协议加 `MODBUS_RTU`（驱动 `MODBUS_RTU_GATEWAY`，连接参数 serialPort/baudRate/dataBits/parity/stopBits 与 TCP 的 host/port 互斥校验，共用 MODBUS_PROFILES 剖面与报警字/校时扩展）；`field-gateway.ts` clientFor 按协议分发 TCP/RTU client；http.ts 三处 connectionKind 分支补齐 RTU（建档/更新/回显）。迁移 `095_device_modbus_rtu.sql` 扩展 devices 协议 CHECK 与绑定约束（已应用：--status 确认 095 已应用；DB 约束实测无绑定 RTU 建档被拒、带绑定入库成功）。单测 16 例（CRC 规范值 0x4B37、组帧/定界/CRC 篡改、写线圈回显、读位/读寄存器、写多寄存器回显、异常转 ModbusException、超时、FIFO 串行配对；过程中修掉并发建口重复注册、队列完成未出队两个真 bug）。iot 全量 189 passed，全量 Vitest **1145 passed / 29 skipped / 0 failed**（weather 一例为全量并行已知 flaky，单跑通过），`npx tsc -b` 与 web `vue-tsc -b` 通过。已部署：重建 `app` 镜像（serialport 原生依赖在镜像内安装验证通过）并换装 `app`/`device-simulator`，容器内 `field-gateway.js`/`device-binding.js` 含 RTU 代码，app healthy、edge `/health` 200、七台 `DZ-SIM-*` 全 ONLINE。真机串口点位与字序仍按「设备协议剖面现场核验模板」现场核验（B 类）。
- 2026-12-02（断网续传升级为磁盘持久队列）：将 HTTP 拉取通道的进程内 spool 改为磁盘持久队列。新增 `apps/iot-service/src/pull-spool.ts`（`MemoryPullSpool` / `FilePullSpool`，快照文件经临时文件 + fsync + rename 原子写，容量满 FIFO 淘汰最旧，损坏时回退内存并告警）；`pull-adapter.ts` 改为**先落盘再投递**——拉到点即冻结时间戳入队并持久化，投递成功或 4xx 永久拒绝才移除队头，网络/5xx 保留等待下轮（与 MQTT 出站「先持久后确认」同口径，崩溃最多产生一个可由幂等键消解的重复，不丢点）；拉取与补传统一共用一个串行 `flush()` 防重复出队；`spool` 配置新增 `filePath`，`main.ts` 经 `IOT_PULL_SPOOL_PATH`（缺省 `/app/data/iot-pull-spool.json`）注入，容量 0 = 不缓冲直接投递；`infra/docker-compose.yml` 新增 `iot-pull-spool` named volume 挂 `/app/data`，容器换装后队列仍在。`pull-adapter.spec.ts` 补「进程重启后从磁盘恢复并补传、成功后持久移除」用例；全量 Vitest **127 文件 / 1129 用例通过 / 29 跳过，0 失败**，`npx tsc -b` 通过。已部署：重建 `app` 镜像并换装 `app`/`device-simulator`（`edge` 与基础设施容器 ID 均未变），容器内 `pull-spool.js` 含 `FilePullSpool`，`infra_iot-pull-spool` 卷已挂载，线上 app healthy、七台 `DZ-SIM-*` 全 ONLINE、edge `/health` 200。
- 2026-12-01（性能压测脚本与本机基线，需求 2.4）：新增自拉起型 `scripts/perf-load.mjs`（自实现 worker 池 + deadline 收敛 + 分位数统计，符合冒烟脚本规范）：**devices 场景**自拉起 telemetry-service，5000 台虚拟设备经回调通道 `POST /api/v1/telemetry/report` 并发上报（`--concurrency/--duration/--devices` 可调，数据按 `P-PERF-%` 前缀隔离、finally 清理）；**users 场景**自拉起 auth/platform/gateway/iot，按与 `auth-service/password.ts` 同参数生成 scrypt 散列种子 500 个压测账号（`perf-user-%` 前缀），先测并发登录吞吐、再带 token 打网关 `/api/v1/devices` 鉴权读吞吐。修复接线过程暴露的三处：路由前缀是 `/api/v1/devices` 非 `/api/v1/iot/devices`、网关鉴权需 `AUTH_SERVICE_URL`+`PLATFORM_SERVICE_URL`（角色权限解析）+`IOT_SERVICE_URL` 三段 URL、`AUTH_GUARD_MODE=enforce` 才走鉴权路径。**本机基线**（开发机，单进程 services + 本机 Postgres/MinIO，仅供参考非验收口径）：devices 300 并发 20s **934 rps / 18684 全成功 / p95 404ms**（每点含质量判定读+TimescaleDB 写入）；users 500 并发 20s **登录 50 rps**（scrypt CPU 密集属预期）/**鉴权读 2154 rps / 43072 全成功 / p95 290ms**。根 package.json 补 `perf:devices`/`perf:users` 别名，README 命令表与 testing 规则同步登记。真机/公网条件下的正式压测与容量结论仍属现场验收项。
- 2026-12-01（边缘断网续传：拉取通道本地缓存）：补需求 13.1「断网本地缓存与恢复补传」——此前 HTTP 拉取适配器遇遥测服务短暂不可达或 5xx 时**直接丢点**（MQTT 入站早已落 `mqtt_deliveries` 退避重试，拉取通道没有）。`pull-adapter.ts` 新增进程内边缘 spool：上报结果三分 `sent/retry/drop`——4xx 永久拒绝的脏点丢弃不入缓存，网络中断与 5xx 的点按**采集时间戳冻结**入缓存（缺 `recordedAt` 的补冻结 `now()`，补传时才反映真实采集时刻而非补传时刻），满仓 FIFO 淘汰最旧并告警；新增 `flush()` 按 FIFO 回放、遇中断保留其余待下轮、遇 4xx 丢弃，`start()` 挂 5 秒补传定时器与拉取解耦。容量由 `IOT_PULL_SPOOL_CAPACITY`（默认 5000，0 关闭）经 `main.ts` 注入。补传走同一条遥测 report 契约，落库按 `(deviceId, metric, depthCm, recordedAt)` 幂等去重，重复补传不多记。新增 `pull-adapter.spec.ts` 4 例（中断入缓存恢复补传、缺 recordedAt 冻结采集时刻、4xx 不入缓存、满仓淘汰最旧）；iot 全量 172 passed，全量 Vitest **127 文件 / 1128 用例通过 / 29 跳过，0 失败**，`npx tsc -b` 通过。README 补断网续传说明。已部署：仅重建 `app` 镜像并换装 `app`/`device-simulator`（`edge` 与基础设施容器 ID 均未变），容器内 `pull-adapter.js` 含 spool 代码，线上 app healthy、七台 `DZ-SIM-*` 全 ONLINE、edge `/health` 200。
- 2026-12-01（设备接入三批+拉取适配器部署收口）：B2–B4 落地。**B2 迁移**：`093_control_sync_time_command.sql`（`control_commands.type` CHECK 扩 `SYNC_TIME` 码）、`094_device_firmware_version.sql`（`devices.firmware_version` 列，存量留 NULL）均已应用到运行中的 PostgreSQL，`--status` 确认两者 `已应用`；容器重启日志「数据库迁移已是最新」，`information_schema` 核到 `firmware_version` 列、`control_commands_type_check` 含 `SYNC_TIME`。**B3 镜像**：串行重建 `agri-platform:local`（app）与 `agri-platform-edge:local`（edge），两者 exit 0。**B4 换装**：`--force-recreate --no-deps` 依次换装 `app`→`device-simulator`（共享 app netns，需在 app 就绪后重建）→`edge`，容器 ID 均变；PostgreSQL/MinIO/EMQX 容器 ID 不变（未触碰基础设施）。部署后 `app` healthy、edge HTTPS `/health` 与首页均 200、未登录设备/平台接口 401；七台 `DZ-SIM-*` 均 `ONLINE`；`device-simulator` 补发 7 台 / 97 采样点 / 56 指标序列。启动期 MQTT presence topic 一次 `Connection closed` 属重连瞬态，随后「已订阅 presence topic」成功。**测试收口**：修复 2 例 decision-service 失败——`execution.spec.ts` 失败路径未装配死信存储，在 `8c5c589`「失败事件不提交位点改为重抛」的新契约下 `pollOnce` 计数为 0；改为注入 `InMemoryDeadLetterStore`（与生产一致）并断言失败落 `PENDING` 死信。另把 `telemetry.spec.ts`/`plot-rule-tiers.spec.ts`/`agro-monitoring.spec.ts`/`callback-authz.spec.ts` 的写死 11 月时间戳改为相对当下，避免随 30 天质量陈旧窗过期而抑制告警/读数。全量 Vitest **127 文件通过 / 9 跳过，1124 用例通过 / 29 跳过，0 失败**，`npx tsc -b` 通过。
- 2026-12-01（第三方平台 HTTP 定时拉取适配器）：补齐设备接入清单里最后一种未实现的接入方式——厂商云「HTTP 定时拉取」。新增 `apps/iot-service/src/pull-adapter.ts`：按 `IOT_PULL_SOURCES`（JSON 数组：name/url/method/headers/body/intervalMs/extract 点路径/mapping 字段映射）配置拉取源，定时 GET/POST 厂商接口 → `extractArray` 取数组 → `mapItem` 按 字段映射把厂商字段归一成平台遥测字段（metric/value 必备、value 非数值跳过不编造）→ 经 `resolveDeviceId` 换平台设备 id → 走与 MQTT 直连同一条 `/api/v1/telemetry/report` 契约落库，并 `markActive` 点亮在线；未匹配设备/脏点/源非 2xx 均跳过且不阻断其余点。`IOT_PULL_ENABLED=1` 才启动，`parsePullSources` 对空串/非法 JSON/缺 url 容错返回空。`main.ts` 装配拉取源并在 shutdown 收口。厂商字段差异全挡在 mapping 配置层，换品牌不动业务代码。新增 `pull-adapter.spec.ts` 10 例覆盖根/嵌套数组提取、字段映射、脏点/未知设备跳过、非 2xx、头与凭证、在线点亮、配置容错；`npx tsc -b` 通过，iot 全量 168 passed。README 补四种接入通道与相关环境变量说明。未部署，镜像未重建。
- 2026-12-01（设备接入容错与能力补齐三批）：按用户清单逐项核对「选型/对接/容错」后补齐三类纯代码缺口。**第一批·在线状态与容错**：设备仓储新增 `markActive`（上报即点亮 ONLINE 并刷新 lastSeenAt）与 `markOfflineStale`（按类型分档离线阈值，电池类 180 分钟放宽，`DEVICE_OFFLINE_DEFAULT_MS`/`DEVICE_OFFLINE_BATTERY_MS`/`DEVICE_OFFLINE_SWEEP_INTERVAL_MS` 可调）；MQTT broker 新增 presence（遗嘱/LWT）主题订阅与上下线回调、遥测/回执入站触发 `onDeviceActivity`；`main.ts` 装配离线扫描定时器（unref、可关）。真实设备经 MQTT 上报即在线，掉线由遗嘱+扫描双兜底。**第二批·控制闭环完善**：新增 `alarm-word.ts`（`diffAlarmWord` 缓存上次报警字按位异或得变化位），现场网关对配置了 `binding.alarmWord`（离散输入起始地址+位数）的 Modbus 设备读报警字并逐位回调 `onAlarmChange`；新增控制指令类型 `SYNC_TIME`（迁移 `093` 扩 CHECK），现场网关在 `execute` 最前处理校时：配置 `binding.timePoint` 则写当前秒级时间到保持寄存器，否则直接确认 DONE，不占作业包络不阻塞。**第三批·设备能力扩展**：设备模型加 `firmware_version`（迁移 `094`）+ `POST /api/v1/devices/:id/firmware` 升级登记端点（记录目标/当前版本，真机刷写属 B 类）；视频新增 `OnvifPtzChannel`（ONVIF `ContinuousMove`/`Stop` SOAP，`PTZ_ONVIF_ENDPOINT` 含 `{cameraId}` 占位即启用，优先于 webhook），把厂商差异挡在通道层。新增/更新测试：`device-presence.spec`(5)、`alarm-sync.spec`(7)、`onvif-ptz.spec`(5)、mqtt-broker 上下线与订阅断言、http OTA 用例、sql 仓储列位移断言。`npx tsc -b`、`vue-tsc -b` 通过；iot 150、control/video/contracts 共 327 passed、web 165 passed，仅余 1 个与本次无关的预存在失败（control SQL 断言 `)::int`）。迁移 093/094 已写未应用，镜像未重建（已于同日完成应用与部署，见本节首条）。
- 2026-12-01（自主推进三项：错误收敛 / 视图测试 / 文档一致性）：① 错误处理收敛——新增 `@agri/shared` 的 `toHttpError(error)`，把 9 个服务（telemetry/operation/decision/video/tractor/finance/message/trace/control）此前「catch 后一律回 400」的写法统一为「BizError 用自带状态、`SyntaxError`/`URIError` 回 400、其余内部异常回 500」，避免把连接池/落库失败/配置缺项错标成用户输入错误；各服务的校验异常（operation `InputError`/`CoverageError`、telemetry `GrowthGridError`、video `ai-event` 校验）统一继承 `ValidationError` 以保持 400，control 仅改校验 throw 类型、catch 保持自有错误优先。同步更新两条本把内部失败断言为 400 的测试（telemetry report-transaction、tractor 建单后段/事务提交失败）为 500，并为 `toHttpError` 补单测。② 视图挂载测试——为缺页面级回归的 `farm/Task.vue`、`finance/Index.vue` 各补挂载测试（Task 8 例：状态归一/筛选映射/创建校验与冲突/详情联动/空设备号剔除；Finance 9 例：查询构造/前端切片分页/监管五源聚合降级/CSV 导出用全量/登记校验），测试顺带修正 Task.vue 创建时空白 `deviceId` 仍随 `...createForm` 下发空串的问题。③ 文档一致性——修正 database 规则迁移编号（039→092，下一 093）、testing 规则补 `smoke:mqtt`（外部 broker 型）、README 命令表补 `smoke:protocol`/`smoke:mqtt`。验证：`npx tsc -b` 与 `vue-tsc -b` 通过；涉及套件 443 passed / 28 skipped，仅余 4 个与本轮无关的预存在失败（已在基线 stash 复核：control SQL 断言 `)::int`、decision execution、telemetry plot-rule-tiers 与 telemetry.spec）；本轮前端 38 用例（含 4 个 web 文件 + shared）全通过。未部署，镜像未重建。
- 2026-12-01（处方台账前端）：补决策服务处方链路的前端闭环——`/decision/prescriptions`、`/prescriptions/:id/outcome`、`/decision/executions` 三个后端接口此前无任何前端封装与页面。新增「处方台账」页（智能决策分组、`decision:read` 可读、`decision:write` 可评估）：按地块/状态查询历史处方，表格展示地块、状态、墒情、降雨概率、生育期、命中规则数与动作数；详情抽屉展示输入快照、命中规则、动作明细（分区/物料/用量/水肥定额/作业窗口），并按处方拉取执行回流（用水量/施肥量/时长/结单时间）。效果评估区展示执行前后墒情、目标、变化量、是否达标与阈值建议（是否写回规则）；未评估且有写权限时提供录入表单（执行后墒情必填、目标选填、可勾选有建议时调优阈值），提交走 `POST /prescriptions/:id/outcome`，无写权限仅可查看。新增 `PrescriptionRecord`/`PrescriptionItem`/`PrescriptionExecution`/`PrescriptionOutcome`/`ThresholdSuggestion` 类型与 4 个 API 封装；接入路由、驾驶舱「智能决策」菜单与 panelComps 登记。新增 `apps/web/test/decision-prescriptions-view.spec.ts` 6 个用例覆盖默认拉取、条件下发、重置、详情联动执行回流与评估、评估提交与写回提示、无写权限只读；与死信页测试合计 12 用例全绿，`vue-tsc -b` 与前端生产构建通过。未跑全量测试、冒烟与浏览器验收，镜像未重建（线上 edge 尚无此改动）。
- 2026-12-01（死信运维前端入口）：为 2026-11-30 后端交付的事件死信补前端闭环，运维监控页新增「事件死信」页签：按消费者组（可自定义输入）/事件主题/状态筛选 + 分页，展示消费者组、主题、失败原因、重试次数、状态（待处理/已申请重放/已重放）、重放次数与落库时间；行内「申请重放」经二次确认后调用 `POST /platform/event-dead-letters/:id/replay`，成功后就地更新状态并重查列表；「详情」弹窗展示事件元数据、重放申请人与时间、失败原因与格式化事件载荷。主题中文名与 `@agri/contracts` 的 `EventTopic` 取值一一对应，未知主题原样回显。前端新增 `DeadLetterRecord`/`DeadLetterStatus` 类型与 `getDeadLetters`/`replayDeadLetter` API；无后端与数据库改动。新增 `apps/web/test/monitor-dead-letters.spec.ts` 6 个用例覆盖默认拉取、条件下发、重置、二次确认重放、取消/失败不卡忙态与文案映射；`vue-tsc -b` 与前端生产构建通过。未跑全量测试、冒烟与浏览器验收，镜像未重建（线上 edge 尚无此改动）。
- 2026-12-01（设备协议剖面核验模板）：整理七协议（HTTP/MODBUS_TCP/MQTT/PLC_MODBUS_TCP/SIEMENS_S7/MITSUBISHI_MC/OPC_UA）的点位与字序核对清单，落成 `docs/设备协议剖面现场核验模板.md`。Modbus 三个剖面（启停、灌溉 m³、水肥 L）的线圈/反馈/故障地址、累计量寄存器起始、字序与倍率逐项列出；四类 PLC 共 12 个剖面的点位格式、计量数据类型（水 UINT32 / 肥 REAL）、字序与端口缺省值逐项列出。附统一核验步骤与逐台记录表，供现场设备或点位表到位后逐台勾选；点位不一致时新增剖面 key，不改业务代码。该模板不依赖现场设备，已提交并推送（`7f98ea1`）。
- 2026-11-30（事件持久死信）：完成共享死信契约、迁移 `092_event_dead_letters.sql`、PostgreSQL/内存存储、租约重放与平台管理接口。`control`、`decision`、`message`、`trace` 四个消费者均在重试耗尽并成功持久化死信后提交位点；人工重放由原消费者组执行，跳过旧幂等标记并在成功后重新标记，失败则回到 `PENDING` 且释放租约。新增 `GET /api/v1/platform/event-dead-letters` 与 `POST /api/v1/platform/event-dead-letters/:id/replay`，网关和服务侧均要求 `system:monitor`，查询按可信租户隔离，重放写审计。已补 MQ 与平台 HTTP 回归用例；按用户要求未运行测试、类型检查和冒烟，但已授权部署：迁移 092 已应用，`app`/`edge` 基于干净提交 `47d5f42` 重建并换装，容器健康，死信查询接口返回 200，未授权访问返回 401。部署中还发现并修复控制服务超时收口 SQL 的 `make_interval(mins => numeric)` 类型错误，已转为整数分钟。
- 2026-11-30（控制指令与拖拉机权限浏览器验收）：按用户点名，使用已部署 edge 的同一份静态产物完成应用内浏览器验收。由于 `https://localhost` 仍被自签证书以 `ERR_CERT_AUTHORITY_INVALID` 阻断，临时在 `127.0.0.1:18080` 启动仅回环 HTTP 静态入口并代理到既有网关，未改生产 TLS、未重建或重启任何容器。管理员手工登录后，急停重试使用同一幂等键返回原指令 `744e96d9-9b6a-4556-9ea0-52176c42e9a6`（重放 HTTP 200），列表仅一条对应审计记录，最终 `DONE`。离线泵 `DZ-P-001` 的灌溉指令 `361a25d5-4e77-452c-bb13-ce5698b4fa9e` 经人工下发后，由暂停指令 `feb4f1a5-b50c-4365-8ed5-3d1e5ccfc809` 于 11:59:48 结单并联动为 `PAUSED`；恢复指令 `f6972b69-e145-4dab-b18f-1c380ae7c94d` 于 12:08:30 结单，页面捕获回执请求明确携带 `at=2026-11-30T04:08:30.292Z`，目标联动为 `ACKED`，随后补登目标 `DONE` 于 12:09:14；三条离线泵验收指令均终态、显示已结单，审计记录未删除，未启动任何现场或模拟设备。拖拉机页可读取 6 条作业及安全/RTK 记录，下发、急停、恢复、分步按钮可用，真实作业弹窗字段完整且未提交任何作业。只读角色的拒绝路径未取得低权限账号，未作浏览器负向验收；网关读写权限及跨租户回调拒绝已有提交 `5d6ce87` 的测试覆盖，不等同于本轮浏览器证据。全程捕获 107 条 XHR/fetch，106 条 200、1 条 202，无 4xx/5xx；控制台 error/warn 均为 0。另有 10 条天地图瓦片请求未记录响应状态，不影响业务接口结论。验收后已停止临时服务并删除临时静态产物与快照。
- 2026-11-30（鉴权依赖补齐与部署）：提交 `5d6ce87`，补齐控制服务已依赖的 `configuredDeviceCallbackTenant` 共享导出、网关凭据到租户的可信映射、拖拉机读写权限及对应回归测试，并完善指令回执、设备协议与 MQTT 冒烟脚本（8 文件，161 增 / 25 删）。首次从干净 HEAD 构建时发现该导出遗漏，导致 `control-service` 类型检查失败；补齐提交后从干净 worktree 串行构建 `app`、`edge` 成功，仅换装 `app`、`device-simulator`、`edge`，PostgreSQL、MinIO、EMQX 容器 ID 均未变化。部署后迁移 001–091 全部已应用，`app` healthy，HTTPS `/health`、首页、移动端均返回 200，未登录设备与控制指令 API 返回 401，登录后设备列表、最新遥测、控制指令列表均返回 200；七台 `DZ-SIM-*` 均为 `ONLINE`，每台近期 8 个指标，最新 `flowRate` 与 `pumpSpeed` 均为 0，模拟器完成 7 台 / 97 个历史采样点 / 56 条指标序列补发。线上前端 bundle 已确认包含最新指令幂等键代码。此前全量 Vitest 为 116 文件通过 / 9 跳过、1049 用例通过 / 29 跳过，后端构建通过；同日已按用户点名完成浏览器点击验收，详见本节首条。`5d6ce87` 已提交但尚未推送，其余 14 个批次提交已推送。
- 2026-11-28（进度复核）：首版九个阶段与 A 类 18 项代码侧缺口均已收口；MQTT/EMQX 接入、知识库检索增强问答与 AI 通道、启发式预测预警均已交付，不再列为未完成项。当前剩余工作集中于真实设备点位与字序核验、算法模型部署与效果评审、视频国标/流媒体、边缘计算、下游系统对接和正式验收。`infra-device-simulator-1` 因 `app` 重建后旧网络命名空间失效退出，已用 `--force-recreate` 单独换装恢复，七协议模拟器、MQTT 连接及 24 小时历史补发均正常。2026-11-27 的控制指令鉴权、设备详情、遥测监控、视频演示源和文档批次已提交（`5eb66b9`、`fc9c216`、`b08b935`、`6f2cc45`、`77d422e`、`9c013ae`）；早期设备指令全链路审查改动与迁移 `090_mqtt_publish_lease.sql` 随后已于 2026-11-30 全部提交并部署，详见本节首条记录。
- 2026-11-27（视频演示源）：将 `camera-001`~`camera-004` 的内存演示种子改为公开测试视频源，三台在线摄像机分别使用 Mux、Unified Streaming 的 HLS 演示流，离线场部入口保留 W3C MP4 演示地址；名称增加“演示画面”标识，实时监看画面左上角显示“演示画面 · 公开测试源”。新增迁移 `091_demo_camera_public_streams.sql`，只替换 `tenant-demo` 下仍使用 `example.invalid` 占位地址的既有演示记录，已改为真实地址或已改名的记录不覆盖。已用请求头核对在线 HLS 源均返回 200、`audio/mpegurl` 或 `application/vnd.apple.mpegurl` 且允许跨域；已应用迁移 091，串行重建 `app`、`edge` 镜像并仅换装对应容器。迁移状态确认已是最新，四台演示摄像机数据库记录已核对；`app` healthy，`device-simulator`、PostgreSQL、MinIO、EMQX 容器 ID 均未变化，HTTPS `/health` 返回 200，未登录视频接口返回 401。部署后的前端 bundle `Index-EB6ORa7i.js` 已确认包含“演示画面 · 公开测试源”。未运行单元测试或冒烟。
- 2026-11-27（模拟遥测）：七协议模拟器新增统一设备类型遥测剖面，覆盖台账全部 11 种设备类型；当前七台灌溉泵按类型生成累计水量、实时流量、出水压力、电机电流、电压、电机温度、振动与转速。启动时补发最近 24 小时、每 15 分钟一条的历史采样，运行后每 10 秒上报当前值；统一改用 `recordedAt` 落库，波形由设备编号、指标、时间与本地昼夜确定性推导，泵开关联动流量/压力/电流/温度，停机时累计水量保持不变。遥测质量判定补充累计量与停机零值豁免，避免把正常停机误标为 `STUCK_VALUE`；部署核对时进一步移除停机流量/转速上的缓慢波叠加，让停机压力保留轻微波动，并扩大停机振动微波动范围、提高停机压力与振动的小数位，避免正常停机值被误标为 `STUCK_VALUE`。2026-11-27 已按用户要求仅重建 `app` 镜像并换装 `app`/`device-simulator`，`edge` 与基础设施未重建；`npx tsc -b` 通过，模拟器日志确认 7 台设备、97 个历史采样点、56 条指标序列补发完成，实时落库每台 8 个指标，停机流量与转速为 0、新数据无质量标记。该轮未运行单元测试、冒烟或浏览器验收。
- 2026-11-27（页面验收）：使用应用内浏览器验收已部署 edge 产物；设备详情页展示 8 个指标，停机流量与转速均为 0。监控页验收发现指标卡片和趋势选项仍写死墒情站指标，切换模拟泵后卡片不更新且默认指标无历史；已改为按当前设备最新读数动态生成卡片与趋势选项，切换设备先刷新读数再选有效指标，历史固定查询最近 24 小时且最多 2000 点。接口侧复核七台模拟泵均为 8 个指标、停机流量/转速为 0，流量历史均可回溯前一日且包含实时点。验收时尚未构建部署，未运行测试或重建镜像。
- 2026-11-27（edge 部署）：按用户要求重建并部署监控页修复。前端 `vue-tsc -b` 通过；使用 `docker build --target edge -t agri-platform-edge:local .` 单独构建，再以 `--env-file .env --no-deps` 换装 `edge`。部署前后容器 ID 对比确认仅 `edge` 变化，`app`、`device-simulator`、PostgreSQL、MinIO、EMQX 均未重建或重启；HTTPS 首页、监控路由与边缘健康检查均 200，app 网关健康检查 200。部署 bundle 命中 `Monitor-B3jSYbak.js`，页面实际加载同一 chunk；应用内浏览器切换 HTTP 模拟泵后显示 8 个动态指标、停机流量/转速为 0、最近 24 小时趋势图画布正常，网络请求全部 200 且无控制台错误。未运行单元测试或冒烟。
- 2026-11-27：新增设备详情聚合页，集中展示设备档案、按服务端协议目录渲染的连接参数、设备最新上传的全部遥测指标和最近 10 条控制指令。设备台账“详情”改为进入 `/device/detail/:id`；详情页可跳转带 `deviceId` 筛选的控制指令台账。密码与 CA 证书只显示配置状态，协议目录、遥测或指令任一附属接口失败均不影响其它区块展示。复用现有 IoT/telemetry/control API，无后端与数据库改动；针对性回归 33/33、单 worker 全量 Vitest **114 文件通过 / 9 跳过，1040 用例通过 / 29 跳过，0 失败**，`npx tsc -b` 与前端生产构建通过。2026-11-27 已仅重建并换装 `edge` 镜像，`app` 镜像与容器保持不变；部署期间因 Compose 未显式加载根 `.env`，EMQX 被连带重建，随后使用 `--env-file ../.env --no-deps` 恢复并确认 healthy，未重启 `app`。HTTPS 首页、设备详情路由、移动端与边缘健康检查均返回 200，未登录控制指令 API 返回 401；线上详情、列表与指令 bundle 哈希均与本地生产构建一致。未执行真实浏览器点击验收；本批次后续已提交（设备详情见 `fc9c216`），未单独推送。
- 2026-11-27：修复“控制指令”页面弹错并退出登录。根因是网关对普通用户请求也固定下发空 `x-device-token`，控制服务将空字符串视为无效设备回调凭证，在用户鉴权通过后再次返回 `CONTROL-401`，触发前端 401 退出。网关改为仅在凭证非空时透传，控制服务将空值视为未提供回调凭证，同时保留非空无效凭证 401 与跨租户 403。新增网关和控制服务回归用例；`npx tsc -b` 通过，单 worker 全量 Vitest **113 文件通过 / 9 跳过，1031 用例通过 / 29 跳过，0 失败**。本次已仅重建并换装 `app` 镜像，未重建 `edge`；启动日志确认数据库迁移已是最新，`app` healthy，网关 `/health` 200。部署后直连控制服务：省略/空 `x-device-token` 均 200，非空无效凭证仍 401；边缘代理可达网关。浏览器连接器不可用，真实页面点击验收未执行。
- 本轮状态：设备指令全链路审查确认的问题已全部修复并部署。数据库已备份（`backups/agri-pre-090-20261126-165215.dump`），迁移 090 已应用；app/edge 已串行重建部署，最新 app 修复再次重建并换装 app 与 device-simulator。最终全量 Vitest **113 文件通过 / 9 跳过，1030 用例通过 / 29 跳过，0 失败**，后端构建通过；设备协议、指令回执、MQTT 三条冒烟全部通过，七台 `DZ-SIM-*` 均为 `ONLINE`，HTTPS 首页与健康检查均返回 200。需显式 `DB_URL` 的单测仍按既有条件跳过；指令创建重试、暂停/恢复回执和拖拉机权限的真实浏览器点击验收已于同日补齐，详见「当前状态」首条。其中今日控制指令鉴权修复已提交（`5eb66b9`）；本批早期全链路审查改动与迁移 090 随后已于 2026-11-30 全部提交并完成部署，最新鉴权依赖补齐提交为 `5d6ce87`。
- 2026-11-26（前序部署）：MQTT over TLS 已启用并通过真实 EMQX 认证、设备 ACL、遥测落库、指令下发、回执持久化与跨租户拒绝冒烟；拖拉机执行/安全/轨迹及视频、灌溉、路由权限回归缺陷已修复，最终审查补齐作业级串行、池外会话锁、超时急停重试、恢复结果未知态、监测安全指令幂等、暂停/恢复时序约束、PostgreSQL 动态 SQL 占位符与 EMQX ACL 幂等预置。迁移 080–085 已应用；全量 Vitest **120 文件通过 / 9 跳过，972 用例通过 / 18 跳过，0 失败**，后端与前端生产构建通过，protocol / receipt / MQTT 冒烟通过。安全链路修复提交 `87d1d7b`、`8a0754b`、`ef4801d`，MQTT 冒烟修正提交 `ac6773f`；app/edge 镜像已串行重建并部署，app 重启后 ACL 重复预置成功，16 个内部 HTTP 服务均健康。当前 `mqtt_deliveries` 均为 DONE、无 PENDING；HTTPS 首页、健康检查、桌面与移动静态资源均返回 200，未登录拖拉机 API 返回 401。外部浏览器连接器未连接，应用内浏览器又被自签证书拦截，尚未完成真实浏览器页面点击验收。
- 2026-11-26：补齐 HTTP、Modbus TCP、MQTT、PLC Modbus TCP、Siemens S7、Mitsubishi MC、OPC UA 七种协议的真机模拟灌溉泵；统一模拟客户端提供真实 TCP/S7comm/MC/OPC UA 服务、HTTP 轮询与 MQTT 收发、累计流量、启停反馈、急停确认和锁定故障。现场网关补齐 PAUSE/RESUME、暂停时长扣除与故障恢复保护；修复 S7 平台 INT 字索引到 nodes7 字节偏移的转换、OPC UA `DataValue` 写入和 MQTT topic 设备号/payload 内部 ID 身份契约。迁移 089 与内存种子同步，模拟器启动/退出时心跳上线/下线；现场网关改为仅有待执行指令时才连接设备。独立测试库应用 001–089 后，七协议台账/心跳、灌溉 ACKED、暂停、恢复、计量 DONE、遥测落库、急停确认和故障 FAILED 全链路通过；`npx tsc -b` 通过，全量 Vitest **112 文件通过 / 10 跳过，982 用例通过 / 28 跳过，0 失败**，设备协议与指令回执冒烟均通过（回执冒烟在 Windows 上改用独立端口）。2026-11-26 已应用迁移 089、仅重建后端 `app` 镜像并启动 Compose 托管 `device-simulator`（复用 app 镜像、共享 loopback、`restart: unless-stopped`），未重建 `edge`；为 MQTT 模拟器配置独立设备账号与 EMQX ACL，凭据仅保存在本地 `.env`。部署后七台 `DZ-SIM-*` 设备均为 `ONLINE`，七协议急停均经真实协议通道返回 `DONE + confirmed=true`。
- 当前阶段：全量验证与交付
- 总体状态：首版交付完成（待验收）；2026-11-17 完成需求差距审计，代码侧缺口见「未完成功能清单」；同日补齐核心业务闭环批 6 项（A3 忽略 / A4 导出 / A5 优先级与冲突提示 / A6 自动停灌 / A9 流转 / A16 审计留存，迁移 040–043 已应用，镜像已重建部署并只读冒烟通过）；同日按用户点名完成地块/管线测试数据重置（迁移 044–045 已应用：13 块 1.25~3.85 亩小田 / 7 条管线 / 2 片区按卫星底图重划，业务引用改挂零悬空）；2026-11-19 完成 A 类时序容量与 MQTT 接入（迁移 059/060、TimescaleDB 镜像、EMQX、遥测幂等去重）；2026-11-20 完成 D 类农艺口径确认（D1–D3）并接入：料液密度配置化回执换算、多明细处方规则 A 面积分摊、越限补灌固定定额包络；同日按设备类型推断控制指令参数（水肥/作业/开关三类参数规格与包络现算，施肥处方水肥一体解阻，前端表单按类型采集参数）；同日完成 B4 无人作业安全冗余代码侧接入：网关电子围栏（设备绑定地块校验）、作业联锁（控制侧在途互斥 + 网关设备离线保护），契约层新增作业指令类型单一真相源；同日完成 C4 智能问答与知识辅助：农艺知识库落库（迁移 061，D 类口径沉淀为条目）、问答升级为知识库检索 + 规则引用、知识库管理端点与前端页面（智能问答、农艺知识库）；同日 C4 接入 AI 问答通道：/ask 升级为检索增强生成（OpenAI 兼容接口，AI_API_BASE_URL/AI_API_KEY/AI_MODEL 走 .env），未配置或调用失败自动降级规则式回答，前端问答页标注 AI/规则回答模式；同日完成 F3 运维监控告警：platform-service 巡检引擎（15 服务 /health + Postgres + MinIO，30 秒周期）、状态/规则/告警台账（迁移 062）、连续失败与响应过慢按规则告警并自动撤销、告警恢复经事件日志进消息中心、前端运维监控页（system:monitor 权限）；F3 已部署：迁移 062 已应用、app/edge 镜像重建换装，17 目标全 UP，MinIO 探活误报经 compose 补 MINIO_HEALTH_URL 修复，告警触发→消息中心→恢复撤销全链路实测通过；同日 C3 预测模型代码侧交付：决策预测扫描器（墒情外推/虫害风险/产量折算）+ 预测台账（迁移 063，当日部署时已应用）+ 预测预警事件与消息模板 + 前端预测预警页，启发式口径参数可调；C3 与 F2 同日部署：迁移 063/064 应用、app/edge 双镜像换装；C3 实测扫描器首轮落库 39 行、墒情外推与阈值判定正确、预警消息入消息中心可查；F2 实测防暴破锁定（4 次 401 后第 5 次 423）、安全响应头生效、登录审计留痕；部署期间修复五处问题（后端 tsc 两处、前端 vue-tsc 一处、锁定时间 timestamptz 转换、预测落库列值对齐、消息中心消费处理器补注册）；同日 B2 拖拉机作业链路代码侧交付：新 tractor-service 承载作业计划算法（换具→作业→返航分步指令）与安全验证（作业前五道预检门、作业期围栏越界/RTK 质量/失联监测），指令复用控制服务生命周期经场网关 MQTT 下发，迁移 065 作业与安全事件台账，前端拖拉机作业页，已部署实测：预检五门、分步指令下发、围栏越界两级处置、失联急停与消息联动全链路通过（066 补丁修正演示 RTK 种子地块编码）
- 当前主线：事件日志总线打通跨进程链路，处方效果回流调优规则，系统管理用户/角色已落库，越限/处方事件已驱动控制指令与生产档案，消息中心按订阅偏好过滤并按来源主题去重，网关与服务侧已按角色权限拦截接口，控制指令来源与生产档案事件类型已在前端展示并可筛选；登录会话已落 `auth_sessions`、口令改为 scrypt 并支持滑动续期；已完成本机容器化部署（`app` + `edge`，HTTPS 443）并逐接口复验；四情监控（苗情/虫情/灾情/阈值规则）、视频 AI 识别联动、水肥配比与变量灌溉曲线、一张图管网图层已补齐并通过冒烟；片区台账（`plot_zones`）、田间导航（机耕道沿路里程）与一张图片区图层已补齐，需求矩阵仅「智能决策」保留「部分完成」（规则、处方、知识库检索增强问答与启发式预测预警均已交付，仅图像识别模型本体及效果评测属外部依赖）；全页面演示数据已就位（`010_demo_data.sql` 落库 + iot/video/operation/finance 服务种子）；地块档案字段（类型/状态/当前作物/负责人，`011_plot_profile.sql`）已落库，地块/设备/任务/指令/核算/溯源/视频/四情/消息等页面统一「关键词+枚举+时间区间+重置+分页」查询条并全部下沉服务端，`pnpm smoke:filters` 38 项条件查询冒烟通过；气象服务升级为完整微服务（`weather-service` 7 个 REST 端点、SQL/内存双模式、`012_weather_forecast.sql` 三张表），决策服务处方生成自动从 weather 取降雨概率参与规则求值，前端新增「气象服务」独立页面，`pnpm smoke:weather` 13 项天气冒烟通过

## 规格来源

1. `无人农场AI平台开发方案 (1).docx`：业务目标、角色、功能域、架构、数据和实施里程碑。
2. `Node.js微服务工程脚手架说明.docx`：工程结构、服务边界、依赖方向、部署与运行约定。
3. `Node.js公共包接口定义与导出清单.docx`：公共包公开 API、错误码、事件、分页、配置和兼容性规则。

## 阶段清单

| 阶段 | 状态 | 产出 |
| --- | --- | --- |
| 1. 文档提取与需求矩阵 | 已完成 | 本文件、需求矩阵 |
| 2. 现状盘点 | 已完成 | 缺口清单、依赖顺序 |
| 3. 公共契约与基础能力 | 已完成 | contracts/config/shared/db/mq/observability/testing 均有实现与单测 |
| 4. 地块与平台基础服务 | 已完成 | 地块、平台、认证接口均为仓储化实现，可切 SQL |
| 5. 感知与告警服务 | 已完成 | IoT、telemetry、weather、message |
| 6. 作业、装备、水肥与决策 | 已完成 | operation/control/decision/finance（含水肥配比与变量灌溉） |
| 7. 视频、文件、溯源与网关 | 已完成 | video/file/trace/gateway（含 AI 识别联动） |
| 8. 前端功能接入 | 已完成 | 菜单、接口、页面和权限 |
| 9. 全量验证与交付 | 已完成 | build/test/运行说明 |

## 需求矩阵（首版）

> 本矩阵为首版交付时的快照，已于 2026-11-28 复核。「当前判断」列的细粒度缺口以「未完成功能清单（2026-11-17 审计，2026-11-28 复核）」为准（A 类 18 项代码侧缺口已全部收口，B 类为当前外部依赖，C 类为刻意架构偏差）。

| 需求域 | 文档要求 | 目标实现 | 当前判断 |
| --- | --- | --- | --- |
| 地块主数据 | 地块档案、六段式编码、CGCS2000、片区归属 | `plot-service` + `@agri/plot-core` | 已完成：CRUD/软删/边界统计/GeoJSON 边界与地图绘制，SQL 仓储可切；片区归属落地为 `plot_records.zone_code`，地块编码的 area 段与片区台账对应 |
| 一张图 | 地块、线路、设备、天气、快捷入口 | web dashboard + plot/iot/weather API | 已完成：地块边界、设备点位、管网线路（灌水/施肥/电力/道路）图层、图层切换；首页天气面板改为实时 API（五日预报+适宜性标签），另有独立「气象服务」页 |
| 基础信息 | 片区、导航、线路、水电网管线 | `platform-service` / `plot-service` / `operation-service` | 已完成：租户、角色权限、审计已落库；水电网管线以 `infra_lines` 落地并在地图渲染；片区台账（`plot_zones` + `/api/v1/zones`）与田间导航（`/api/v1/operations/path-plan`）已补齐 |
| 四情监控 | 墒情、苗情、虫情、灾情、气象、阈值告警 | `telemetry-service` / `weather-service` / `message-service` | 已完成：墒情读数/历史曲线、苗情指标（冠层覆盖度等）、虫情识别与分级告警、灾情告警处置；weather-service 完整实现五日预报/逐小时/预警/实时气象站/农事建议/历史曲线（7 端点 SQL/内存双模式）；阈值规则可增删改并即时生效，事件驱动消息中心 |
| 视频监控 | 实时、云台、回放、AI 联动 | `video-service` / `file-service` | 已完成：摄像机、HLS 播放、云台、录像查询，AI 识别事件上报与查询，识别结果自动转发遥测生成虫情告警与消息 |
| 设备与作业 | 设备控制、播种、灌溉、除草、植保、路径调度 | `iot-service` / `control-service` / `operation-service` | 已完成（不含真实农机调度）：指令队列、任务 CRUD 与流转、路径规划、二次确认与权限校验 |
| 水肥一体化 | 配比、搅拌、变量灌溉、联动策略 | `control-service` / `decision-service` | 已完成：水肥指令与墒情/降雨处方联动（降雨概率从 weather-service 动态获取），配比与搅拌参数校验、用水量按亩·毫米换算、分区排程输出变量灌溉曲线并可下发 |
| 智能决策 | 规则、处方、识别、问答 | `decision-service` | 部分完成（仅模型本体待外部接入）：规则 CRUD 与热更新、处方留痕、效果回流调优、农艺知识库检索增强问答（AI 通道不可用时降级规则式回答）、墒情/虫害/产量启发式预测预警均已交付；图像识别由 `video-service` 的 AI 事件上报承接，决策侧未内置图像识别模型，模型部署与效果评审仍属外部依赖 |
| 核算与溯源 | 投入产出、农事记录、追溯 | `finance-service` / `trace-service` | 已完成：投入产出与利润汇总、生产档案（含事件自动建档）、追溯码查询 |
| 系统支撑 | 认证、角色、区域权限、审计、文件 | `auth-service` / `gateway-service` / `file-service` | 已完成：认证/会话/角色/权限/审计/对象存储；会话持久化与强口令散列本轮补强 |

## 已完成

- 2026-11-27：完成设备详情页与下钻入口。新增 `apps/web/src/views/device/Detail.vue` 和隐藏路由 `DeviceDetail`；台账详情入口由简易弹窗升级为完整页面，控制指令页支持从 URL `deviceId` 初始化筛选。连接参数严格按 `DeviceFieldAccess` 动态渲染，密钥不回显；遥测不限制指标数量；最近指令展示状态、来源、生命周期与回执；各数据区独立加载、失败降级。新增设备详情 7 个用例，并补齐列表/指令路由 mock 与下钻回归。
- 2026-11-26：完成设备指令全链路审查修复。回调鉴权改为按 `DEVICE_CALLBACK_TOKENS` 解析可信租户（旧单租户令牌绑定 `TENANT_ID`），网关覆盖客户端身份头，控制服务二次校验令牌、租户与设备；控制指令增加 1 MiB 请求体上限、有限数值/数组边界、禁传服务端 `plan`、排程执行时授权、未来指令禁止下发、PAUSE/RESUME 目标复核和回执时钟/时序校验；SQL 与内存仓储统一状态时序，未来急停不参与安全围栏，普通指令超时先创建急停并等待确认停止再失败。现场网关增加 HTTP 超时、同设备轮询串行、停止意图持久化与重启恢复，只有写停成功且运行反馈为 false 才确认关停，PAUSE/RESUME 不得绕过终态停止保护；MQTT 增加发布租约、指数退避、PUBACK 后按 owner 删除、409 可重试和模拟器终态回执重放；拖拉机人工 PAUSE/ESTOP 使用持久 `pendingSafety` 与稳定幂等键，结果未知时重试不换键，阶段推进、RESUME 与监测恢复均等待安全意图闭环。前端暂停恢复回执补 `at`，设备/灌溉下发复用稳定幂等键，网关补齐 `tractor:read/write` 权限。新增迁移 `090_mqtt_publish_lease.sql`；截至 2026-11-28，本批仍有部分改动留在工作区，尚未整体提交。
- 2026-11-26（上线复验）：应用迁移 090 前完成 PostgreSQL 自定义格式备份，并经 `pg_restore --list` 校验可读取；迁移字段与 outbound due 索引已核对。app/edge 串行构建部署后，修复极小有效灌溉计划时长被舍入为 0 的问题，协议冒烟显式隔离 MQTT、回执冒烟显式关闭现场网关，避免继承本机开关误连真实设备。MQTT 冒烟改用无目标依赖的 ESTOP，并验收在线模拟器真实上报的 `DONE + result.confirmed=true`，不再补报与其冲突的 ACKED；新增回执主题设备 ID 注入、冒用与未登记设备拒绝测试。最终后端构建及全量 Vitest 113 文件通过 / 9 跳过、1030 用例通过 / 29 跳过；最新 app 镜像重建并换装 app/device-simulator，edge 沿用本批已部署镜像。`SMOKE_PROTOCOL_SLAVE_PORT=38653` 协议冒烟、独立端口回执冒烟、`pnpm smoke:mqtt` 均通过；七台模拟器在线，app healthy，HTTPS 首页与健康检查 200。浏览器连接器不可用，页面点击验收未执行。
- 2026-11-26：新增 `pnpm simulate:devices` 统一调试入口（`--protocol=all|HTTP|MODBUS_TCP|MQTT|PLC_MODBUS_TCP|SIEMENS_S7|MITSUBISHI_MC|OPC_UA`、`--host`、`--duration`、`--interval`、`--speed`、`--fault-after`、`--mqtt-url`、`--help`）。七台 `DZ-SIM-*` 设备由 `apps/iot-service/src/device-simulator.config.json` 提供内存种子与模拟器夹具，迁移 089 写入同一组台账配置；现场服务监听 15020–15024，Docker `app` 访问时需将 `--host` 设为 `0.0.0.0` 并把台账连接主机改为可达地址。MQTT 凭据只从环境读取，不写入夹具或迁移；模拟流量由 `DEVICE_SIM_FLOW_M3H` 配置。`--speed` 只加速 HTTP/MQTT 回调模拟中仅靠时长收口的作业，不改现场网关的安全轮询与真实计量节奏；现场协议暂停/恢复由网关写停/写启并在恢复前检查故障输入。本机测试 IoT 与 Docker `app` 同时连接 EMQX 时，必须给测试 IoT 设置独立 `MQTT_CLIENT_ID`，避免相同 clientId 互踢造成回执丢失。
- 修复 `MainLayout.vue` 登录后触发的 Vue 模板缺失结束标签问题。
- 配置天地图 Key，地图初始化中心设为达州市区。
- 参照 `zhao-guang-farm-master` 完成 dashboard 地图大屏基础布局、图层切换、设备点位、地块示范边界和趋势区域。
- `apps/web` 的 `vue-tsc -b` 已通过；Vite 完整构建曾受 Windows 临时目录 `Access is denied` 影响，已定位为 esbuild 清理系统临时目录失败，2026-11-05 把 `TEMP`/`TMP` 指向工作区 `.tmp` 后构建通过（命令与说明已写入 README）。
- 根 `tsconfig.json` 已纳入 14 个后端服务，后端全量 `tsc -b` 已通过。
- `plot-service` 已新增 HTTP 模式：`GET /health`、`GET /api/v1/plots`、`GET /api/v1/plots/:parcelCode`、`POST /api/v1/plots`，统一返回 `ApiResponse`。
- 地块列表服务支持租户头 `x-tenant-id`、关键词过滤和 `page/size` 分页；保留原内存仓储，后续可替换为 PostgreSQL 实现。
- 前端分页类型已与公共契约对齐，地块列表兼容 `items/size` 与旧版 `list/pageSize`。
- `auth-service` 已新增开发期 HTTP 接口：`POST /api/v1/auth/login`、`GET /api/v1/auth/userinfo`、`POST /api/v1/auth/logout` 和 `/health`；当前使用内存用户与会话，默认账号沿用前端 `admin/admin123`。
- `platform-service` 已新增开发期 HTTP 接口：租户信息、角色权限、审计日志分页和 `/health`，统一使用 `ApiResponse` 与 `PageResult`。
- `gateway-service` 已新增开发期 HTTP 反向代理：按路径转发认证、地块和平台服务，网关监听端口默认为 `8080`，前端 Vite 代理已可直接使用。
- 前端登录已从模拟 token 改为调用 `authApi.login`，成功后保存真实会话 token 和用户信息。
- `iot-service` 已新增设备列表、设备详情、设备指令队列和健康检查接口。
- `telemetry-service` 已新增遥测上报、最新数据和未处理告警查询接口；低于 30% 的土壤含水率会生成预警。
- `weather-service` 已新增达州五日天气预报和健康检查接口；网关已增加三类感知服务路由。
- dashboard 已通过网关读取设备在线数、土壤含水率、未处理告警和达州天气摘要，接口异常时保留本地兜底数据。
- `message-service` 已新增通知/告警创建、分页查询、标记已读和健康检查接口；网关已增加消息路由。
- `operation-service` 已新增农事任务创建、分页、状态流转、路径规划和健康检查接口。
- `control-service` 已新增播种、灌溉、除草、水肥控制指令队列和健康检查接口；网关已增加作业与控制路由。
- `decision-service` 已新增规则查询/创建、按墒情与降雨概率生成处方、农业问答和健康检查接口；网关已增加决策路由。
- `finance-service` 已新增投入/产出记录、按地块汇总和利润计算接口；网关已增加核算路由。
- `trace-service` 已新增生产档案记录、分页查询和溯源码查询接口；网关已增加溯源路由。
- `file-service` 已新增文件元数据上传、查询、删除和健康检查接口；当前使用本地存储键占位，网关已接入文件路由。
- `video-service` 已新增摄像机列表/详情、实时流信息、云台指令、录像查询和健康检查接口；网关已接入视频路由。
- `control-service` 已增加控制指令的操作人身份和二次确认校验，缺少 `X-User-Id` 或 `X-Confirm-Action: CONFIRM` 时返回 `409`。
- 网关已透传控制身份/确认请求头，前端新增 `controlApi` 并持久化登录用户信息供请求头使用。
- 前端设备监控已通过网关读取设备和遥测数据，趋势图不再使用随机演示值；设备列表已接入设备服务并支持本地关键词/状态筛选。
- 前端农事任务列表已接入作业服务，支持分页查询以及待执行到执行中、执行中到已完成的状态流转。
- 已新增控制服务 HTTP 自动化测试，覆盖健康检查、分页查询、缺少身份/确认时拒绝控制，以及确认后进入指令队列。
- 已新增网关 HTTP 自动化测试，覆盖自定义下游转发、请求体和操作人请求头透传，以及未知路径 404。
- 已新增 `scripts/smoke-gateway.mjs` 和 `pnpm smoke:gateway`，可隔离端口启动认证、地块、控制、网关四个独立进程，并验证登录、地块查询、控制二次确认链路；网关下游地址支持环境变量覆盖。
- 前端已新增投入产出、生产溯源和视频监控页面，并加入主路由；核算支持汇总与投入/产出登记，溯源支持记录查询/新增，视频支持摄像机查询和云台指令。
- `plot-service` 已新增 `SqlPlotRepository` PostgreSQL 适配器，支持事务客户端、租户过滤、软删除过滤和参数化 SQL；设置 `PLOT_REPOSITORY_MODE=sql` 时启用，默认仍使用内存仓储。
- `file-service` 已新增 `ObjectStorage` 抽象和 `LocalFileObjectStorage` 实现；文件上传支持 Base64 内容落盘，新增内容读取接口，删除元数据时同步删除对象，存储根目录由 `FILE_STORAGE_DIR` 配置。
- `file-service` 已新增 `S3ObjectStorage`，实现 S3/MinIO path-style 与 AWS Signature V4；设置 `FILE_STORAGE_MODE=s3` 并提供 `FILE_S3_ENDPOINT`、`FILE_S3_BUCKET`、`FILE_S3_REGION`、`FILE_S3_ACCESS_KEY`、`FILE_S3_SECRET_KEY` 后启用。
- `finance-service` 已新增 `FinanceRepository`、内存实现和 `SqlFinanceRepository` PostgreSQL 适配器；HTTP 接口已改为依赖仓储，可在服务组合层注入真实数据库客户端。
- `trace-service` 已新增 `TraceRepository`、内存实现和 `SqlTraceRepository` PostgreSQL 适配器；HTTP 层已改为依赖仓储，保留按地块分页和按追溯码查询。
- 已新增统一服务清单 `scripts/service-registry.mjs`、启动编排 `scripts/start-services.mjs` 和健康检查 `scripts/health-check.mjs`；可使用 `pnpm start:services` 启动 15 个 HTTP 服务，使用 `pnpm health:services` 检查全部健康端点。
- 已新增 `infra/postgres/001_initial_schema.sql`、`infra/docker-compose.yml`、`.env.example` 和基础设施说明；PostgreSQL/PostGIS、Plot/Finance/Trace 表结构和 MinIO 本地依赖已具备启动配置。
- 已新增 `pnpm init:minio` bucket 初始化脚本和 `pnpm health:infra` 基础设施检查脚本；前者创建 `agri` bucket，后者检查 PostgreSQL TCP 端口与 MinIO `/minio/health/live`。
- 服务注册表已支持 `AGRI_<SERVICE>_PORT` 端口覆盖；启动编排与健康检查共用解析后的端口，网关下游地址会自动跟随覆盖端口，也支持显式 `*_SERVICE_URL`。
- 已新增 `pnpm smoke:services`，使用隔离端口启动全部 15 个 HTTP 服务，自动配置网关并逐一检查健康端点后清理进程。
- 已新增 `pnpm db:migrate` PostgreSQL 迁移入口，默认执行 `infra/postgres/001_initial_schema.sql`，支持 `DB_URL` 和 `MIGRATION_FILE` 覆盖。
- 已修正 Compose 镜像来源：PostGIS 固定为 `postgis/postgis:16-3.5`，对象存储改用公开的 `pgsty/minio:RELEASE.2026-08-04T00-00-00Z` 社区维护镜像；官方 MinIO Docker Hub 与 Quay 镜像均不再适合匿名拉取。
- 已修复地块前后端字段契约：前端分页参数 `pageSize` 映射为服务端 `size`，`parcelName/parcelId` 统一转换为页面使用的 `name/id`，详情、编辑和删除均使用稳定的 `parcelCode`。
- `plot-service` 已补充地块更新与软删除能力，支持 `PUT /api/v1/plots/:parcelCode` 和 `DELETE /api/v1/plots/:parcelCode`；批量删除前端改为逐条调用真实删除接口。
- 地块新增表单已适配地块编码服务入参并生成 CGCS2000 默认边界，避免页面提交前端字段后被服务端判定为非法请求。
- 农事任务列表已接入服务端关键词/状态筛选；“新建任务”改为真实表单并调用作业服务，“详情”可查看任务摘要，状态流转继续调用真实接口。
- 农事记录页面已从占位页改为调用溯源服务查询记录，支持按地块编码筛选。
- 设备管理页已接入设备详情查询、配置指令队列和状态刷新；移除了没有后端接口支撑的删除按钮。
- 系统用户页改为读取当前登录用户信息，系统角色页接入平台角色查询；移除了原先的静态假用户和“开发中”占位内容。
- 一张图看板地图已接入真实地块边界：新增 `GET /api/v1/plots/bounds` 与 `GET /api/v1/plots/stats`，前端新增地块几何解析工具，边界渲染、图层切换和加载失败提示已完善。
- 视频监控页已改为真实 `<video>` 播放：新增 hls.js 依赖按需拉流，保留原生播放与加载失败、重试、离线占位。
- 网关已改为最长前缀路由匹配，修复 `/plots` 路由抢占 `/plots/bounds` 的问题。

### 2026-11-04：决策留痕、遥测持久化与前端地图/历史曲线

- 新增 `packages/db/src/pg-client.ts`：基于 `pg` 8.x 原生驱动的 `PgClientAdapter`，实现 PrismaClientLike（含 `$queryRawUnsafe`/`$executeRawUnsafe`）；`DB_URL` → `DATABASE_URL` → 本地默认的地址解析。
- 数据库迁移改为版本化目录 `infra/postgres/migrations`：`scripts/migrate-postgres.mjs` 以单事务逐个应用并记录 `schema_migrations`，支持 `--status`/`--target`；新增 `002_decision_telemetry.sql`（决策规则/处方/本地消息表 + 遥测读数/告警/本地消息表及索引）。
- `decision-service` 接入 SQL 持久化：规则以数据形式存储，每次求值都从仓储读取最新规则集（规则热更新）；处方生成记录输入数据与命中规则，并与事件同事务写入本地消息表后由中继投递（处方留痕）。
- 决策接口补齐：`GET/POST /api/v1/decision/rules`、`GET/PUT/DELETE /rules/:id`、`GET/POST /prescriptions`、`POST /ask`；`DB_URL` 缺省回落内存实现，本地无库仍可演示。
- `telemetry-service` 接入 SQL 持久化：读数/告警落库，新增 `GET /history`、`GET /history/series`（按时间升序返回图表可直接绑定的序列）、`GET /alerts`、`POST /alerts/:id/handle`。
- 前端地块详情页去掉地图占位：新增 `PlotBoundaryMap.vue`（Leaflet + 天地图渲染单个地块边界，无边界时提示），`views/plot/Detail.vue` 已接入。
- 前端设备监控页重写：新增设备/指标下拉，历史曲线改调 `telemetryApi.getHistorySeries`，最新读数 3 秒轮询 `getLatest`，无数据时显示空态。
- 前端 API 与类型补齐：`telemetryApi` 增加 `getHistory`/`getHistorySeries`/`handleAlert`，新增 `TelemetryHistoryPoint`/`TelemetryAlert` 类型并从 `@/api` 再导出。
- 新增决策/遥测 SQL 冒烟脚本 `scripts/smoke-decision-telemetry.mjs`（`pnpm smoke:decision-telemetry`，需 `DB_URL`）：验证读数上报、历史曲线、最新值、阈值告警与处理、规则热更新（阈值 30→40 后 value=35 才命中）、处方留痕；脚本自清理测试数据，可重复执行。

### 2026-11-05：事件日志总线、消息中心与处方效果回流

- `packages/mq` 新增跨进程事件日志传输层 `event-bus.ts`：`EventLogStore` 契约、`InMemoryEventLogStore`/`PgEventLogStore`、`EventLogPublisher`（投递完整信封）与 `EventLogConsumer`（按消费者组位点轮询，位点懒加载，重启续读）；补增 4 个单元测试。
- `EventPublisher` 新增可选 `publishEnvelope`，`publishEvent` 优先走信封投递；本地消息表中继 `relayOnce` 由 `OutboxRecord` 还原 `DomainEvent` 后投递，保证 `eventId`/`traceId` 不丢。
- `message-service` 重写为“仓储 + 事件消费”双通道：新增 `MessageRepository`（内存与 `ops_messages` SQL 实现，`source_event_id` 唯一约束兼做重复投递兜底）与 `MessageEventConsumer`（订阅 `telemetry.threshold.breached` 与 `decision.prescription.issued`，分别生成 ALERT 与 NOTICE）；HTTP 接口补齐未读数与详情，启动时按 `DB_URL` 切换 SQL/内存并优雅关闭。
- `decision-service`/`telemetry-service` 改用 `EventLogPublisher(PgEventLogStore)`，删除 telemetry 重复的中继：事件从进程内总线切到数据库事件日志，才能真正到达消息中心。
- 处方效果回流：新增 `outcome.repository.ts`（`evaluateOutcome` 根据目标含水率与回升幅度给出阈值建议，区间 20~60、步长 5）与 `GET/POST /api/v1/decision/prescriptions/:id/outcome`；`applySuggestion` 时把建议写回规则条件与表达式，形成「处方留痕 → 效果评估 → 规则调优」闭环。
- 新增迁移 `infra/postgres/migrations/003_event_bus_messages.sql`：`event_log`、`event_log_offsets`、`ops_messages`、`decision_prescription_outcomes`。
- 新增 `scripts/smoke-events.mjs` 与 `pnpm smoke:events`：隔离端口启动 telemetry/decision/message 三服务，验证越限与处方事件驱动消息、效果评估与阈值 30→35 写回、重复轮询不重复生成消息，脚本自清理。
- 新增不依赖数据库的闭环联调 `apps/message-service/test/event-closure.spec.ts`：三服务同进程真实 HTTP + 共享内存事件日志，覆盖事件→消息→已读→效果评估→规则写回全链路。
- 前端新增「消息中心」页 `views/message/Index.vue`（类型/已读/地块/关键词筛选、批量标记已读、手工新建通知、分页），路由与侧边菜单加入「消息中心」，顶栏加入铃铛未读角标（30 秒轮询 `unread-count`）；同时补齐全局 `.page-container`/`.card-container` 与工具类，修复业务页内容贴边。
- `scripts/start-services.mjs` 中 telemetry 默认 `TELEMETRY_PUBLISH_EVENTS=true`，本地起服务即会产生越限事件。

### 2026-11-05（续）：SQL 事件闭环实跑与时间字段缺陷修复

- 本地基础设施就绪（Postgres/MinIO），`node scripts/migrate-postgres.mjs` 已应用 `003_event_bus_messages.sql`，`schema_migrations` 记录 001/002/003 全部为已应用。
- `pnpm smoke:events` 首次失败（消息为空），逐层排查定位到真实缺陷：pg 驱动把 `TIMESTAMPTZ` 解析为 `Date`，各 SQL 仓储用 `String(row.created_at)` 映射会得到本地化文本（如 `Thu Nov 05 2026 08:33:12 GMT+0800 (中国标准时间)`），中继写事件日志时报 `invalid input syntax for type timestamp with time zone`，事件永远发不出去。
- 修复：`@agri/shared` 新增 `toIsoTimestamp`（Date/数字/字符串 → ISO，空值返回空串，不可解析时原样返回），并在 `telemetry`/`decision` 的本地消息表、`telemetry` 读数与告警、`decision` 规则与处方、`plot`、`trace`、`finance` 的 SQL 映射处统一替换 `String(...)`。
- 新增回归测试：`packages/shared/test/shared.spec.ts` 补充时间转换用例；新增 `apps/telemetry-service/test/outbox.spec.ts` 与 `apps/decision-service/test/outbox.spec.ts`，用假客户端固定「待投递记录时间列必须是 ISO」。
- 修复后 `pnpm smoke:events` 输出 `SMOKE PASS`：越限与处方两条事件生成两条消息、效果评估建议 30→35 并写回规则、重复轮询不重复生成消息。

### 2026-11-05（续）：系统管理用户与角色

- `auth-service` 用户管理接口：新增 `GET/POST /api/v1/auth/users`、`PUT/DELETE /api/v1/auth/users/:id`、`POST /api/v1/auth/users/:id/password`；用户增加 `phone`/`status`/`createdAt`/`updatedAt` 字段，登录时拒绝停用账号，内置 `admin` 与当前登录用户不可删除，所有出参不含密码。
- `platform-service` 角色与权限：新增权限目录 `GET /api/v1/platform/permissions`（8 个分组、22 个权限码）与角色 `POST /roles`、`PUT/DELETE /roles/:id`；权限码校验只接受目录内编码，内置 `admin` 角色不可删改权限；角色变更写入审计日志，`GET /platform/audit-logs` 支持关键词过滤。
- 前端系统管理页不再是占位：`system/User.vue` 支持关键词/状态筛选、新建、编辑、启用停用、重置密码与删除，角色列按平台角色名称渲染；`system/Role.vue` 支持关键词筛选、新建/编辑/删除角色，权限按目录分组勾选，管理员角色只读展示。
- 新增 `apps/auth-service/test/http.spec.ts`、`apps/platform-service/test/http.spec.ts`，覆盖用户增改删改密与停用登录拦截、重复用户名、角色 CRUD、未知权限码、内置角色保护与审计留痕。
- `scripts/smoke-gateway.mjs` 扩展系统管理链路：网关内新建角色 → 按角色建用户 → 新用户登录 → 停用后登录 403 → 审计日志命中 → 清理用户与角色。

### 2026-11-05（续）：系统账号与角色落库

- 新增迁移 `004_identity_accounts.sql`：`auth_users`（口令散列、状态、直接授予权限）、`auth_user_roles`、`platform_roles`、`platform_role_permissions`、`platform_audit_logs`，均带租户索引与外键级联。
- `auth-service` 抽出 `UserRepository`：内存实现 + `SqlUserRepository`（账号与角色关联同事务写入、分页批量补角色、时间列统一 `toIsoTimestamp`）；口令改为 sha256 散列存储，登录与改密在两种存储下行为一致；删除账号时同步回收会话。
- `platform-service` 抽出 `RoleRepository` 与 `AuditRepository`：内存与 SQL 两套实现，角色权限码独立表存储，审计日志落库并支持关键词过滤。
- 两个服务 `main.ts` 按 `DB_URL` 与 `AUTH_REPOSITORY_MODE`/`PLATFORM_REPOSITORY_MODE` 切换存储，启动期幂等写入内置管理员与内置角色；`@agri/db` 加入两个服务的依赖与 project references。
- 修复 `PgClientAdapter.$transaction` 缺陷：回调此前拿到原生 `pg.Client`（缺 `$queryRawUnsafe`/`$executeRawUnsafe`），事务内任何仓储调用都会报 `tx.$executeRawUnsafe is not a function`；改为传入包装后的 `Tx`，并补单元测试固定该契约。
- 新增仓储测试 `apps/auth-service/test/user.repository.spec.ts`、`apps/platform-service/test/role.repository.spec.ts`，覆盖内存筛选规则、SQL 字段映射与事务写入顺序。
- 新增 `scripts/smoke-identity.mjs` 与 `pnpm smoke:identity`：SQL 模式创建角色与用户 → 重启两个进程 → 验证仍能登录、角色权限与审计日志仍在 → 清理测试数据。

### 2026-11-05（续）：事件消费方（控制指令与生产档案）

- 新增迁移 `005_control_commands.sql`：`control_commands` 表含 `origin`（MANUAL/EVENT）、`source_event_id` 与按来源事件的唯一索引，自动指令重复投递不会产生第二条。
- `control-service` 抽出 `ControlCommandRepository`（内存 + `SqlControlCommandRepository`，分页支持地块与来源过滤，时间列走 `toIsoTimestamp`）；HTTP 改为依赖注入仓储，人工指令必须带 `X-User-Id` 与 `X-Confirm-Action`，并新增 `origin=EVENT/MANUAL` 过滤。
- `control-service` 新增 `ControlCommandConsumer`：订阅 `telemetry.threshold.breached` 与 `decision.prescription.issued`，只把「土壤含水率低于下限」与灌溉/施肥处方翻译成 `IRRIGATION`/`FERTILIZATION` 自动指令（执行人 `system:event`、`sourceEventId` 留痕）；植保处方与其它指标越限不自动下令，继续由消息中心提醒人工处置。
- `trace-service` 新增 `TraceEventConsumer`：订阅处方事件写入生产档案（事件 `PRESCRIPTION_ISSUED`、追溯码 `TR-PRES-<eventId>`、执行人 `event:<producer>`）；`SqlTraceRepository.create` 改为 `ON CONFLICT (trace_code) DO NOTHING`，内存实现同码返回既有档案，保证事件重放不重复建档。
- 两个服务 `main.ts` 按 `DB_URL` 与 `CONTROL_REPOSITORY_MODE`/`TRACE_REPOSITORY_MODE` 切换存储，订阅共享事件日志并优雅关闭；`@agri/mq` 加入依赖与 project references，tsconfig 开启 `experimentalDecorators`。
- 新增消费测试 `apps/control-service/test/consumer.spec.ts`（4 用例：缺水越限下令、非缺水不下令、灌溉/施肥下发而植保跳过、重复分发不重复下令）与 `apps/trace-service/test/consumer.spec.ts`（2 用例）。
- 新增 `scripts/smoke-consumers.mjs` 与 `pnpm smoke:consumers`：隔离端口启动 telemetry/decision/control/trace，验证越限与处方各自生成自动指令、处方写入追溯档案、重复轮询不重复下发，脚本自清理。

### 2026-11-05（续）：消息中心订阅偏好与去重键

- 新增 `@agri/contracts` 消息模板：`MESSAGE_TEMPLATES` 登记越限与处方两个主题，纯函数渲染标题、级别、内容与去重键；越限按「地块 + 指标 + 方向 + 小时」聚合，处方按来源事件唯一，风速越限按 `CRITICAL` 处理。
- 新增迁移 `006_message_preferences.sql`：`ops_messages.dedupe_key` 与 `(tenant_id, dedupe_key)` 部分唯一索引，`ops_message_preferences` 表按「租户 + 主题」保存接收开关与最低级别。
- `message-service` 新增 `MessagePreferenceRepository`（内存 + SQL），缺省「全部启用、最低 INFO」，新主题上线无需初始化数据；`MessageEventConsumer` 改为模板渲染 + 偏好过滤 + `dedupeKey` 落库，关闭订阅时事件仍提交消费位点但不写消息。
- 消息仓储补齐 `dedupe_key` 读写，消费重放与同一小时重复越限由唯一索引兜底。
- HTTP 新增 `GET /api/v1/messages/preferences`（合并模板目录返回全量）与 `PUT /api/v1/messages/preferences/:topic`（未登记主题 404、非法级别 400）；偏好路由置于消息详情之前，避免被 `:id` 规则吞掉。
- 前端消息中心新增「订阅偏好」弹窗：按来源主题展示类型、接收开关与最低级别，保存后对后续事件立即生效。
- 新增契约测试 `packages/contracts/test/message-template.spec.ts`（4 用例）与偏好测试 `apps/message-service/test/preference.spec.ts`（6 用例），覆盖模板去重窗口、偏好过滤、HTTP 校验与 SQL 字段映射。
- 新增 `scripts/smoke-message-preferences.mjs` 与 `pnpm smoke:messages`：验证关闭订阅零消息、最低级别门槛、同小时去重与偏好持久化，脚本自清理。

### 2026-11-05（续）：网关与服务侧权限校验

- 权限目录上移为唯一来源：新增 `@agri/contracts/authz`（`PERMISSION_CATALOG` 8 组 22 码、`PERMISSION_CODES`、`hasPermission` 支持 `*` 与 `领域:*`、`parsePermissionHeader`/`serializePermissions`/`mergePermissions`），`platform-service` 改为引用契约目录，删除本地硬编码副本。
- 新增内部接口（不在网关路由表内，公网不可达，用 `x-internal-token` 保护）：`POST /api/v1/internal/auth/session` 凭 token 换取用户/租户/角色/权限，`POST /api/v1/internal/platform/role-permissions` 按角色编码返回启用角色的权限。
- `gateway-service` 新增 `authz.ts`：先按「方法 + 路径」解析规则（公开 / 仅登录 / 具体权限），再调内部接口解析会话与角色权限（会话缓存 5s、角色缓存 10s），失败返回 `GATEWAY-502`；登录、设备上报、健康检查公开，个人信息/租户/权限目录仅需登录，账号/角色/审计分别对应 `system:user`/`system:role`/`system:audit`，其余按前缀读写映射（文件随地块、视频随设备）。
- 网关转发时只使用解析出的身份：`x-user-id`/`x-tenant-id`/`x-permissions` 全部由会话生成，客户端伪造的头一律剥离；未登录 401、权限不足 403 在网关直接返回，不触达下游。`GATEWAY_AUTH_ENABLED=false` 仅供单元测试。
- 新增 `@agri/shared` 服务侧守卫 `authorizeRequest`：身份头缺失 401、权限不足 403，支持公开路径、仅登录路径与路径级权限覆盖；默认关闭（`AUTH_GUARD_MODE=enforce` 开启），因为本地直连脚本与单测不带身份头，网关本身始终强制。
- 12 个业务服务全部接入守卫：plot/finance/trace/operation/message/decision 读写各自领域，telemetry 上报公开，control/iot/video 用 `device:read`/`device:control`，file 跟随 `plot:*`，weather 只读，auth/platform 按守卫策略放行登录与内部接口。
- `auth-service` 登录与 `userinfo` 返回有效权限：角色权限从 platform 内部接口取得并与账号直授权限 `mergePermissions` 合并，平台不可用时退回直授权限；管理员持 `*` 不回查。
- 前端按权限收口：`utils/permission.ts` 提供与契约一致的 `checkPermission` 与本地缓存读取；路由 `meta.permission` 标注各页面，守卫未授权直接进新增的 `/403` 页；侧边菜单按权限过滤并在分组无可见子页时整组隐藏；用户信息刷新后从本地缓存恢复，未登录（401）自动清理身份回登录页，403 展示服务端提示。
- 新增测试：`packages/contracts/test/authz.spec.ts`（7 用例）、`packages/shared/test/authz.spec.ts`（6 用例）、`apps/gateway-service/test/authz.spec.ts`（11 用例，含缓存与 502）、网关 HTTP 新增 401/403 不转发与身份头剥离用例、auth/platform 内部接口用例。
- 新增 `scripts/smoke-authz.mjs` 与 `pnpm smoke:authz`：网关未登录 401、只读角色读放行/写 403、登录合并角色权限；地块服务 `AUTH_GUARD_MODE=enforce` 下直连缺身份 401、缺权限 403、带权限 200。`smoke-gateway` 同步补 401 与越权 403 断言、审计请求补 token。

### 2026-11-05（续）：控制指令来源与生产档案事件筛选

- `trace-service` 档案查询新增 `event` 条件：仓储 `list(plotCode?, event?)` 在内存与 SQL 实现中同时生效，SQL 侧按参数拼接 `plot_code`/`event` 条件，接口透传 `?event=` 查询参数。
- 前端新增「设备管理 → 控制指令」页（`views/device/Commands.vue`，路由 `device/commands`，`device:read` 可访问）：按地块与来源（自动/人工）筛选，列表展示指令类型、状态、缘由、`sourceEventId` 与操作人/下达时间，并说明自动指令的重放去重规则；`controlApi.getCommands` 补充 `plotCode`/`origin` 参数。
- 生产档案页（`views/farm/Record.vue`）新增事件类型筛选（处方生成/农事作业/作业完成）与分页，事件列改为标签展示；生产溯源页（`views/trace/Index.vue`）同步用标签展示事件类型。`utils/index.ts` 新增控制指令来源/类型/状态与档案事件的文案和标签色映射，`traceApi.getRecords` 补充 `event` 参数。
- 测试与冒烟：`apps/trace-service/test/repository.spec.ts` 新增内存按事件筛选与 SQL 组合条件用例；`scripts/smoke-consumers.mjs` 增加 `event=PRESCRIPTION_ISSUED` 筛选断言。

### 2026-11-05（续）：最终交付复验

- 基础设施：Postgres TCP 与 MinIO 健康检查均 OK，迁移 `001`~`006` 全部已应用。
- 全量编译 `pnpm run build` 通过；带 `DB_URL` 的 `pnpm test` 为 37 个测试文件、149 个用例全部通过（不再有 SQL 用例跳过）。
- 前端 `pnpm --filter @agri/web build`（`vue-tsc -b && vite build`）通过，含控制指令页与档案筛选。
- 冒烟全通过：`smoke-services`（15 个服务）、`smoke-gateway`（未登录 401 → 登录 → 地块 → 控制确认 → 角色/用户 → 越权 403）、`smoke-authz`、`smoke-decision-telemetry`、`smoke-events`、`smoke-identity`（重启后仍可登录）、`smoke-consumers`（含档案事件筛选）、`smoke-messages`。
- 运行说明已与 README 对齐：命令表、测试计数、已验证结果与消费结果展示约定同步更新。

### 2026-11-05（续）：菜单跳转与首页地图定位修复

- 侧边菜单 404：`getRoutes()` 根记录的子项仍使用相对 `path`（如 `plot/list`），而 Element Plus 菜单 `router` 模式按当前路由做相对跳转，在深层页面会拼成 `/plot/plot/list`。`MainLayout.vue` 改为统一用 `resolvePath` 生成绝对地址，单页与分组子项均从 `/` 起算。
- 首页地图：地图中心保持在四川达州（智耘蜀芯）一带，默认中心改为 `30.982425, 107.421325`（Leaflet 纬度在前），演示边界同步围绕该坐标；地块详情空态中心同步；地图状态文案为「天地图 · 智耘蜀芯农情中心」；上一步误改为黑龙江赵光农场的坐标、天气与地块默认值已全部回退。
- 地块边界绘制：新增 `components/PlotPolygonEditor.vue`，在新增/编辑地块页内嵌天地图，单击地图逐点添加顶点，自动闭合成支持任意顶点的不规则多边形；提供撤销上一点、清空、顶点序号与按边界计算的亩数。绘制结果以 `[经度, 纬度]` 写入 `form.coordinates`，提交时转为 GeoJSON Polygon；编辑已有地块时从 `geom` 反解边界继续编辑。新增地块要求至少 3 个顶点，编辑旧地块未重绘时不会覆盖原 `geom`。

### 2026-11-05（续）：完成度审计与差异对比

按「需求文档 → 旧进度表 → 当前代码」逐项核对：旧表把阶段 3/4/6/7/8 与多数需求域写成「进行中/待实现」，与代码实际严重不符，本节以代码为准重写结论。

| 维度 | 旧文档写法 | 代码实际 | 处理 |
| --- | --- | --- | --- |
| 阶段 3 公共契约 | 进行中 | contracts/config/shared/db/mq/observability/testing 均有实现与单测 | 改「已完成」 |
| 阶段 4 地块与平台 | 进行中 | plot/platform/auth 全部仓储化，内置数据与 SQL 两套实现 | 改「已完成」 |
| 阶段 6 作业与决策 | 进行中 | operation/control/decision/finance 接口、事件消费、处方回流齐备 | 改「已完成」，水肥配比标注缺口 |
| 阶段 7 视频文件溯源网关 | 进行中 | video/file/trace/gateway 接口与对象存储、鉴权齐备 | 改「已完成」，AI 联动标注缺口 |
| 阶段 8 前端接入 | 进行中 | 全部业务页接真实接口，含权限收口、403 页、地图绘制 | 改「已完成」 |
| 需求矩阵 | 多数「待实现」 | 十个需求域均有对应实现，其中 4 个完整、6 个部分完成 | 行内改写为真实判断 |
| auth 会话 | 文档写「开发期内存会话」 | 仍是进程内 `Map`，重启即失效 | 本轮已改为 `auth_sessions` + `SessionRepository` |
| auth 口令 | 文档写「sha256，待换」 | `sha256(agri:password)`，无盐 | 本轮已改 scrypt（随机盐，兼容旧散列） |
| 刷新令牌 | `AUTH_POLICY` 已列 `/auth/refresh`，前端已调用 | 服务端无此路由，调用 404 | 本轮已补滑动续期接口 |
| 部署编排 | 文档写「待补容器镜像」 | 无任何 Dockerfile，compose 仅 postgis/minio | 已补 Dockerfile 双目标，并已在本机起 `app`+`edge` 实测 |
| 苗情/虫情/灾情 | 文档要求四情 | 只有墒情与气象链路 | 部分完成，列入下一步第 3 项 |
| 视频 AI 联动 | 文档要求 AI 联动 | 只有取流与云台 | 部分完成，列入下一步第 3 项 |
| 水肥配比/搅拌 | 文档要求配比与策略 | 只有水肥指令与处方 | 部分完成，列入下一步第 3 项 |
| 一张图线路/管线 | 文档要求线路与管线 | 只有地块与设备点位 | 部分完成，列入下一步第 3 项 |

已完成项的量化基线（本轮审计前复验）：15 个 HTTP 服务、37 个测试文件 / 149 个用例、8 个冒烟脚本（services/gateway/authz/decision-telemetry/events/identity/consumers/messages）全部通过。

### 2026-11-05（续）：登录会话持久化与口令强散列

- 新增迁移 `infra/postgres/migrations/007_auth_sessions.sql`：`auth_sessions`（`token_hash` 主键、`user_id` 外键级联、`expires_at`/`created_at`/`refreshed_at` 与两个索引）。库里只存 token 的 sha256 散列，token 本身是 32 字节随机串，库被读走也无法直接冒用。
- 新增 `apps/auth-service/src/session.repository.ts`：`SessionRepository` 契约 + 内存实现 + `SqlSessionRepository`；过期判断下推到 SQL（`expires_at > now()`）并保留读取兜底，支持按账号回收（删号/改密）与启动期清理。
- 新增 `apps/auth-service/src/password.ts`：口令改为 scrypt（N=16384、r=8、p=1、16 字节随机盐），存储格式 `scrypt$N$r$p$salt$hash`；`verifyPassword` 兼容旧的 `sha256(agri:password)`，`needsRehash` 识别旧散列，登录成功时就地升级，历史账号无需批量改密。
- `auth-service` HTTP 改为注入会话仓储：登录写入 `auth_sessions`（TTL 由 `AUTH_SESSION_TTL_SECONDS` 控制，默认 7200s），内部会话接口、`userinfo`、`logout`、删号、改密全部走仓储；新增 `POST /api/v1/auth/refresh` 滑动续期（沿用同一 token，避免前端并发请求互相踢下线）。
- `main.ts` 在 SQL 模式下注入 `SqlSessionRepository` 并在启动时清理过期会话；`.env.example` 增加 `AUTH_SESSION_TTL_SECONDS`。
- 测试：新增 `test/password.spec.ts`（3 用例：随机盐、坏散列拒绝、旧 sha256 兼容）与 `test/session.repository.spec.ts`（6 用例：过期/续期/按账号回收/清理，SQL 侧固定「只写散列」「过期下推」「ISO 时间」）；`http.spec.ts` 增加 4 个用例（共享仓储跨实例仍可解析旧 token、refresh 续期与登出失效、改密回收会话、旧 sha256 登录升级）。
- `scripts/smoke-identity.mjs` 增加重启后「旧 token 换会话 + refresh 沿用原 token」断言。

### 2026-11-05（续）：部署编排与生产配置

- 新增根目录 `Dockerfile`（两个目标）与 `.dockerignore`：`build` 阶段安装依赖、`tsc -b` 全量编译、前端打包并剔除 `node_modules`；`app` 阶段按生产依赖重装后运行 `scripts/start-services.mjs`，启动前先执行 `migrate-postgres.mjs` 与 `init-minio.mjs`；`edge` 阶段以 nginx 承载前端静态资源、`/api` 反代与 HTTPS 终止（镜像内置自签证书，可用卷覆盖）。
- 新增 `infra/edge/nginx.conf`：80 跳转 443、TLS 1.2/1.3、安全响应头、gzip、SPA history 回落、静态资源长缓存、`/api` 转发到 `app:8080` 并附带 `X-Request-Id`。
- `infra/docker-compose.yml` 新增 `app` 与 `edge`（`profiles: ["app"]`，默认仍只起 PostGIS/MinIO）：应用容器内固定 `AUTH_GUARD_MODE=enforce`、`GATEWAY_AUTH_ENABLED=true`，数据库与 S3 指向 compose 服务名，`INTERNAL_TOKEN`/`AUTH_SESSION_TTL_SECONDS`/连接池由环境变量覆盖；健康检查用 node fetch 探测网关 `/health`。
- `gateway-service` 支持 `SERVICE_HOST`（默认 `127.0.0.1`），`scripts/start-services.mjs` 只把该变量作用于网关：容器里网关监听 `0.0.0.0`，其余服务保持回环地址，不随端口映射暴露。
- 文档同步：根 `README.md` 增加「容器化部署」小节，`infra/README.md` 增加部署目标、命令、证书与单副本迁移约束。

### 2026-11-05（续）：本机容器化部署实录

- 构建：`docker compose -f infra/docker-compose.yml --profile app build app edge` 成功产出 `agri-platform:local`、`agri-platform-edge:local`。当前环境 `registry-1.docker.io` 不可达（解析到 `198.18.x` 且 TLS 失败），改为从 `docker.m.daocloud.io/library/*` 拉取 `node:24-bookworm-slim`、`nginx:1.27-alpine` 后重打官方 tag，Dockerfile 与 compose 不需要改成私有源。
- 构建期两处缺陷已修：`Dockerfile` 的 `build` 阶段原先没有 `infra/postgres` 与 `scripts`，`app` 阶段 `COPY --from=build` 直接报 `not found`，改为从构建上下文直拷；前端地图 Key 的 `ARG` 为空时 `ENV` 会用空串盖掉 `apps/web/.env` 里的 Key，改为空值时 `unset`，避免打包出无 Key 的地图。
- 运行期发现并修复真实缺陷：`plot-service` 在 `PLOT_REPOSITORY_MODE=sql` 下仍注入 `createExamplePrismaFactory()` 的示例内存客户端，`listByTenant` 拿到 `null` 后 `.map` 抛错（`GET /api/v1/plots` 返回 `PLOT-400`），新建地块也不落库；现将 SQL 模式改为注入 `PgClientAdapter.fromUrl(...)`，内存模式保持不变。
- 实测结果：`app`（15 服务，网关 `0.0.0.0:8080`）与 `edge`（80→443）均 healthy；登录、`userinfo`、`refresh`、地块列表/边界/统计、设备、农事任务、角色/权限、遥测、天气、控制指令、财务、溯源、视频、消息共 22 个接口全部 200；新建地块返回 201 并在 `plot_records` 落库（含中文名称与多边形边界）；`docker compose restart app` 后旧 token 与地块数据均仍可用。
- 沿用约定：`app` 与 `edge` 挂在 `profiles: ["app"]`，不写 profile 时 compose 仍只起 PostGIS/MinIO；`apps/web` 的 `dashboardApi` 为无引用的死代码，`/api/v1/dashboard/*` 404 不影响页面。

### 2026-11-05（续）：四情监控、视频 AI 联动、水肥配比与管线图层

- 数据层：新增迁移 `infra/postgres/migrations/008_agro_monitoring.sql`，建三张表：`telemetry_rules`（按租户/指标配阈值与方向，内置 7 条覆盖含水率、冠层覆盖度、温湿度）、`telemetry_pest_events`（虫情识别记录与处置状态）、`infra_lines`（田间管线，`geom` 存 GeoJSON LineString）。
- 公共契约：`packages/contracts` 新增 `GeoLineString`（线几何，用于灌水/施肥管路、电力线与道路）；消息模板新增虫情主题，`MESSAGE_TEMPLATES` 由 2 个增至 3 个，`TelemetryPestDetected` 按 `level` 映射 ALERT（严重）/WARNING（中等）/NOTICE（轻微）。
- `telemetry-service`：新增规则仓储与虫情仓储（SQL/内存两套）；接口 `GET/POST/DELETE /api/v1/telemetry/rules`、`GET /api/v1/telemetry/overview`（四情汇总）、`POST/GET /api/v1/telemetry/pest-events`、`POST /api/v1/telemetry/pest-events/:id/handle`；读数上报改为按规则库判定，命中即产出告警并 `emit` 越限事件；虫情上报按 `level` 判级后 `emit` `telemetry.pest.detected`。
- `video-service`：新增 `src/ai-event.ts` 统一解析算法回调并向 `POST /api/v1/telemetry/pest-events` 转发（超时 3s、失败不抛错），对外 `POST /api/v1/video/ai-events`（转发成功 201 / 失败 202）与 `GET /api/v1/video/ai-events` 查询；识别结果只在 telemetry 一处落库，避免两条虫情链路。
- `control-service`：新增 `src/command-spec.ts`——水肥指令参数校验（分区面积/目标毫米/流量/肥液配比/搅拌时长）与 `buildIrrigationPlan`：用水量 m³ = 亩 × 666.67 × mm / 1000（保留 2 位），默认流量 20 m³/h，按分区顺序排程，5 分钟采样输出累计供水量与瞬时流量双曲线，总时长超 240 min 给出警告；`POST /commands` 下发前拦截非法参数（400），新增 `POST /api/v1/control/irrigation-plans` 方案预演（需操作人头与 `X-Confirm-Action: CONFIRM`，否则 409）。
- `plot-service`：新增 `infra-line.repository.ts`（`IRRIGATION_PIPE` / `FERTILIZATION_PIPE` / `ELECTRIC_LINE` / `ROAD`，线长按等距圆柱近似估算）与 `/api/v1/plots/infra-lines` 增删查；路由必须排在 `/plots/:code` 之前，否则 `infra-lines` 会被当作地块编码。
- `gateway-service`：`resolveRouteRule` 把 `POST /api/v1/telemetry/pest-events`、`POST /api/v1/video/ai-events` 列为匿名（算法侧回调不带用户令牌），同名 GET 仍分别要求 `telemetry:read` / `device:read`；服务侧用条件式 `publicPaths` 保证只放开 POST。
- `message-service`：补 `@registerHandler(EventTopic.TelemetryPestDetected)`——此前虫情事件无消费者，`EventLogConsumer` 不会拉取该主题，消息中心因此收不到虫情消息；补后虫情事件按模板生成告警/提醒。
- 前端：新增「农情四情」页（`views/agro/Index.vue`：苗情/虫情/灾情/阈值规则四个 Tab，含虫情登记与处置、规则启停）；新增「设备管理 → 水肥灌溉」页（`views/irrigation/Index.vue`：分区增删、配比与搅拌参数、方案预演双轴曲线、一键下发）；一张图新增「管网线路」图层（按类型着色，道路为虚线），坐标由 `[lng,lat]` 反转为 Leaflet 的 `[lat,lng]`。
- 测试：新增 `telemetry-service/test/agro-monitoring.spec.ts`、`control-service/test/command-spec.spec.ts`、`plot-service/test/infra-line.spec.ts`、`message-service/test/pest-closure.spec.ts`（虫情 → 事件日志 → 消息中心闭环），并补 `gateway-service/test/authz.spec.ts` 白名单与 `contracts` 虫情模板用例。

### 2026-11-05（续）：片区台账与田间导航

- 数据层：新增迁移 `infra/postgres/migrations/009_plot_zones.sql`——`plot_zones`（片区台账，`zone_code` 唯一、颜色、说明、可选 `geom`）、`plot_records.zone_code`（地块归属列，不另建关联表，避免多一层 join）、两个部分索引，以及 3 个示例片区（`ZONE-01/02/03`）和 1 条示例机耕道（`LINE-ROAD-001`，`ROAD` 类型）。
- 命名取舍：前端 `PlotForm.regionCode` 已是 6 位行政区划码，片区一律用 `zoneCode` / `plot_zones` / `/api/v1/zones`，避免把 `511723` 误存成片区。
- `plot-service`：新增 `zone.repository.ts`（SQL/内存双实现）与 `zone.geometry.ts`（单调链凸包 `convexHull`、闭合 `hullPolygon`、`centroidOf`、`ringPoints`）；HTTP 新增 `GET /zones`、`GET /zones/map`（带成员地块凸包与中心点）、`POST /zones`（缺省自动生成 `ZONE-XXXXXX`、重码 409）、`GET/PUT/DELETE /zones/:zoneCode`（有成员地块时删除返回 409）、`GET/POST /zones/:zoneCode/plots`、`DELETE /zones/:zoneCode/plots/:parcelCode`；`GET /plots` 支持 `?zoneCode=` 过滤，`PUT /plots/:code` 支持写入/清空归属。
- `operation-service`：新增 `src/navigation.ts`（直线里程按等距圆柱近似；`buildRoadGraph` 把机耕道折线建图，站点**投影到最近线段**并按段内 `t` 串链插入虚拟节点，Dijkstra 求沿路里程；最近邻排站 + 2-opt 反向优化；吸附上限 300 米，超限退回直线并给出告警）；`POST /api/v1/operations/path-plan` 由占位改为真实规划，新增 `GET /api/v1/operations/path-plans` 返回进程内最近 20 条方案。
- 网关：`defaultRoutes` 增加 `/api/v1/zones → plot-service`（否则 404 GATEWAY-404），`ROUTE_PERMISSIONS` 增加 `/api/v1/zones`（`plot:read` / `plot:write`），导航沿用 `operation:*`。
- 前端：新增「地块管理 → 片区管理」（`views/zone/Index.vue`：片区卡片、成员地块表、凸包地图、划入/移出与编辑删除）；新增「农事管理 → 田间导航」（`views/farm/Navigation.vue`：地图拾取起点、勾选地块为站点、自动带入 `ROAD` 管线为路网、路线与分段里程表、口径标签）；一张图新增「片区范围」图层（凸包虚线，缺成员时退回片区自身边界）；`request.ts` 补 409 服务端原因直出。
- 测试：新增 `plot-service/test/zone.spec.ts`（凸包/建档/重码/划入/过滤/凸包与中心点/删除保护）、`operation-service/test/navigation.spec.ts`（直线与沿路两种口径、远点退回直线、闭环、入参校验、HTTP 留痕），并补 `gateway-service/test/authz.spec.ts` 的 zones 断言。

### 2026-11-05（续）：全页面演示数据

- 迁移 `infra/postgres/migrations/010_demo_data.sql`：一次灌入 12 块地块（东区 4 / 西区 3 / 联片 3 / 暂未划入 2，编码由 `@agri/plot-core` 的 `buildPlotCode` 生成并通过 `checkPlotCode` 校验）、`ZONE-03` 实测边界、6 条田间线路（机耕道/灌溉/施肥/电力）、3024 条遥测读数（6 台设备 27 条指标序列，最近 14 天每 3 小时一点，取值刻意越过 `telemetry_rules` 阈值）、7 条告警、6 条虫情、4 张处方、6 条控制指令、10 条消息、92 条投入产出（2026 主季 + 2025 上季）、22 条溯源记录（处方→农事作业→作业完成闭环）、4 个演示账号与 1 个自定义角色「财务核算员」。
- 幂等与兼容：主键统一带 `demo` 前缀、全部 `ON CONFLICT DO NOTHING`、时间用 `now() - interval` 相对锚定；开头先清理历史冒烟遗留（`ZONE-SMOKE-%`、名称含「冒烟/部署验证」的地块与线路），不动用户手工录入的数据。
- 内存服务种子（不落库的进程内台账，仅 `*_REPOSITORY_MODE=memory` 的单进程演示生效）：`iot-service` 设备由 2 台扩到 12 台（气象站、墒情站、综合监测站、遥感节点、测报灯、水肥泵阀、灌溉阀门、泵站、无人机、无人拖拉机，含 2 台 OFFLINE）；`video-service` 摄像头由 1 路扩到 4 路并补 3 条录像索引；`operation-service` 补 8 条农事任务（覆盖六种类型与四种状态）——这 8 条自迁移 `030` 起同时落 `operation_tasks`，SQL 模式与容器部署不再依赖进程内存。
- `finance-service`：按 `trace-service` 样板接入 SQL——`FINANCE_REPOSITORY_MODE` / `DB_URL` 判定模式，容器内固定 `sql` 读 `finance_entries` 表；内存模式装载同一批演示明细（`InMemoryFinanceRepository` 默认仍为空，不影响 `test/repository.spec.ts`）。compose 新增 `FINANCE_REPOSITORY_MODE: sql`。
- 任务类型口径统一：`operation-service` 的 `Task.type` 增加 `FERTILIZATION` 并对 `POST /farm-tasks` 做类型白名单校验（非法返回 400）；前端 `farm/Task.vue` 与 `plot/Detail.vue` 的 `getTaskTypeText` 原本映射的是另一套码（`SOWING`/`FERTILIZING`/`PEST_CONTROL`/`HARVEST`），改为与后端一致的六码，新建对话框补「施肥」选项。
- 地块详情页去假数据：`plot/Detail.vue` 的「近期农事活动」原为硬编码的模拟记录，改为按 `parcelCode` 调 `GET /farm-tasks?keyword=` 取真实任务，并把「负责人/开始时间」两列换成「地块编码/计划时间」（后端无负责人字段），空结果给 `el-empty` 提示。

### 2026-11-06：气象服务完整实现与决策联动

- 数据层：新增迁移 `infra/postgres/migrations/012_weather_forecast.sql`，建三张表：`weather_forecasts`（按预报日期+城市唯一，存五日预报含温度/湿度/风向/降雨概率/天气状况）、`weather_forecast_hours`（按小时唯一，存 48 小时逐时预报）、`weather_alerts`（预警编码唯一，存气象预警类型/级别/标题/内容/生效与结束时间）；演示数据 5 条预报 + 48 条逐时 + 4 条预警，全部 `ON CONFLICT DO NOTHING` 幂等。
- `weather-service` 重写：从原来 9 行硬编码静态数组升级为 260 行完整 HTTP 服务，提供 7 个 REST 端点（`/metrics`、`/realtime`、`/forecast/hourly`、`/forecast`、`/advice`、`/alerts`、`/history`）；新增 `forecast.repository.ts`（SqlForecastRepository + InMemoryForecastRepository）、`alert.repository.ts`（SqlAlertRepository + InMemoryAlertRepository）、`weather.ts`（WEATHER_METRICS 8 项要素目录 + `buildAdvice` 业务规则引擎 ADVISE_THRESHOLDS）、`demo.ts`（内存模式演示种子）；`main.ts` 按 `DB_URL` + `WEATHER_REPOSITORY_MODE` 切换 SQL/内存双模式。
- 决策服务天气联动：`decision-service` 的 `DecisionDependencies` 新增 `fetchRainProbability` 可选函数；`http.ts` 处方生成时若未传 `rainProbability`，自动调用 `fetchRainProbability` 从 weather-service 取未来 24h 最大降雨概率参与规则求值，并在 `inputs.rainProbabilitySource` 留痕为 `"weather"`；`main.ts` 两种模式均注入 fetcher（调 `GET /api/v1/weather/forecast?days=1`）。
- 前端气象页：新建 `views/weather/Index.vue`（183 行），包含五日预报卡片组、适宜性标签、预警表格、三 Tab（实时气象站 / 未来 24h 逐时预报 / 历史曲线带指标筛选）；`api/index.ts` 的 `weatherApi` 从单方法扩展为 7 个 API；路由新增 `weather/Index`（`permission: 'weather:read'`），侧边菜单可见。
- 网关与权限：weather-service 全部端点只读，网关路由已存在于 `/api/v1/weather → weather-service`，权限码 `weather:read` 已在 `PERMISSION_CATALOG` 中；服务侧守卫 `AUTH_GUARD_MODE=enforce` 下校验 `weather:read`。
- 冒烟与测试：新增 `scripts/smoke-weather.mjs`（`pnpm smoke:weather`，13 项断言覆盖预报/预警/逐时/实时/建议/历史/决策联动）；新增 `apps/weather-service/test/weather.spec.ts`（10 个单测覆盖全部端点）；全量回归 `pnpm smoke:demo` 37 项 / `smoke:filters` 38 项 / `smoke:gateway` 均无回归。

### 2026-11-06：和风天气 API 可插拔接入

- 新增 `apps/weather-service/src/qweather.ts`：和风 v7 API 客户端 + 字段映射，接口支持注入 `fetchImpl` 以便单测；封装三个端点（`/v7/weather/3d`、`/v7/weather/24h`、`/v7/warning/now`），默认 host 为 devapi（免费），LocationID 默认 101270600（达州市）。映射实现含 `parseWindScale`（"≤3"/"3-4" → 整数）、`kmhToMs`（km/h → m/s）、`estimateRainProbability`（daily 无 pop 时按 precip + 天气现象文本估算）、`mapAlertLevel`（颜色红/橙/黄/蓝 → CRITICAL/WARNING/INFO）、`mapDaily/mapHourly/mapWarning` 三个仓储写入映射器。type 编码遵循官方预警类型表，无匹配时默认归为 `RAINSTORM`。
- 新增 `apps/weather-service/src/sync.ts`：`createWeatherSyncer` 启动时先判断上次刷新时间，仍在周期内则跳过初次同步（保护免费额度，避免服务频繁重启反复拉取）；周期刷新默认 **1440 分钟（每日一次）**，可环境变量覆盖；内置 **每日调用硬上限 `dailyCallLimit`（默认 20，跨自然日自动清零）**，达到上限后直接 warn 跳过、不发起外部请求；失败只记 `warn` 不抛异常，保留旧数据；自动清理过期时次（默认保留 72 小时）；预警同步时会对本地仍 active 但 `QW-*` 前缀而本次未返回的预警自动 deactivate。环境变量入口 `buildQWeatherFromEnv`：缺 `QWEATHER_KEY` 时返回 `undefined`，服务保持既有行为；`buildSyncerOptionsFromEnv` 集中解析 `QWEATHER_FORECAST_REFRESH_MINUTES / ALERT_REFRESH_MINUTES / HOURLY_RETAIN_HOURS / DAILY_CALL_LIMIT`。
- 仓储接口升级：`ForecastRepository` 新增 `upsertDay`（同日覆盖幂等）、`upsertHour`（同时次覆盖）、`deleteHoursBefore?`（可选，过期清理）；`SqlForecastRepository.upsertDay` 先 SELECT 同日同城、命中则 UPDATE，未命中回退 INSERT；内存实现同样。`AlertRepositoryLike` 仅作为同步器内部契约，不影响已有 `SqlAlertRepository` / `InMemoryAlertRepository` 使用方。
- `http.ts` 返回体新增 `dataSource: "demo" | "sql" | "qweather" | "local"`（forecast / forecast/hourly / advice 三个端点），由 `dependencies.syncStats()` 实时反映同步状态；无同步器时回退 `dependencies.source` 声明值。接口契约向后兼容，前端无感。**前端接口仍只读本地仓储，未引入任何直连和风的端点**。新增 `GET /api/v1/weather/sync-status` 供运维查看 `enabled / todayCalls / dailyCallLimit / callCountDate / lastForecastSyncAt / lastAlertSyncAt / lastForecastError / lastAlertError`。
- `main.ts` 集成：SQL 与内存两种模式均在 `QWEATHER_KEY` 存在时启动同步器，并挂 SIGINT/SIGTERM 优雅关闭；日志输出包含 host/locationId/city，便于运维排查。
- 环境变量：`.env.example` 新增 `WEATHER_REPOSITORY_MODE` 与 `QWEATHER_KEY/HOST/LOCATION_ID/CITY/TIMEOUT_MS/FORECAST_REFRESH_MINUTES/ALERT_REFRESH_MINUTES/HOURLY_RETAIN_HOURS/DAILY_CALL_LIMIT`，默认全部注释；刷新间隔默认改为 **1440 分钟（每日一次）**，与和风个人免费 Key 额度对齐（免费 Key 每日约 1000 次，本项目 2 次/日远低于上限）；`QWEATHER_KEY` 示例值留空，用户请将真实 Key 填入本地 `.env`（非 example，避免提交到仓库）。
- 单测：新增 `apps/weather-service/test/qweather.spec.ts` 21 用例（字段映射、客户端错路、同步器 upsert/deactivate、失败降级、`buildQWeatherFromEnv` 缺 Key、**冷启动周期内跳过初次同步、达到 `dailyCallLimit` 后不再请求、跨自然日自动清零、`buildSyncerOptionsFromEnv` 值解析与非法回落**）；全量 vitest 211 用例通过（基线 190，+21）。

### 2026-11-06：管理员强制同步与本地 .env

- 契约新增权限码 `weather:sync`（packages/contracts/src/authz/permissions.ts）；admin 默认 `["*"]` 通配自动持有；其他用户需在角色页手动勾选。契约单测验证目录与 `PERMISSION_CODES` 一致。
- 同步器新增 `forceSync()` 方法（apps/weather-service/src/sync.ts）：**bypass `dailyCallLimit`**，不走上限判定，并行拉预报 + 预警；仍刷新 `callCountDate` 与 `todayCalls` 方便观测；`SyncerStats` 新增 `forceSyncCount / lastForceSyncAt` 两项。`dailyLimit` 下限从 2 降为 1，便于单测精确验证 bypass。
- `http.ts` 新增 `POST /api/v1/weather/sync-now`：无 Key 时返回 501；有 Key 时返回 `{ forecast, alerts, error?, dataSource, at }`。`WeatherDependencies` 新增 `syncNow?: () => Promise<...>` 注入点，`main.ts` SQL 与内存两模式均传入 `syncer.forceSync`；`source` 不再预置为 `qweather`，避免未拉成功时误报。
- 网关侧双保险（apps/gateway-service/src/authz.ts）：`resolveRouteRule` 优先判定 `POST /api/v1/weather/sync-now` 需 `weather:sync`，其余 `/api/v1/weather/*` 仍走 `weather:read`。服务侧 `authorizeRequest` 同样声明 `pathPermissions` Override，`AUTH_GUARD_MODE=enforce` 下二次拦截。网关 authz 单测新增两个断言。
- 前端（apps/web/src/views/weather/Index.vue）：顶部新增同步条，展示 `dataSource` 标签与 `今日调用 x/y、手动强制 n 次、上次同步时间`；仅当 `useUserStore().hasPermission('weather:sync')` 时展示“强制同步和风天气”按钮；点击先 `ElMessageBox.confirm` 确认（提示“bypass 每日硬上限”），完成后并行 `loadAll + refreshSyncStatus`。`weatherApi` 新增 `getSyncStatus() / syncNow()` 两个方法。
- 环境变量与部署：新增本地 `.env`（从 example 复制，`.gitignore` 已包含 `.env`），真实 `QWEATHER_KEY` 仅写入 `.env`；infra/docker-compose.yml `app` 服务新增 `env_file: [ { path: ../.env, required: false } ]` 自动从仓库根加载本地 `.env`，`environment:` 仅保留 `WEATHER_REPOSITORY_MODE`，其余 `QWEATHER_*` 默认值交给 `sync.ts` 内置解析（避免 compose 插值时因 shell 变量为空而覆盖 env_file 中的真实 Key）。无 `.env` 时 `required: false` 不阻断 CI 启动。
- 单测：weather-service `test/weather.spec.ts` 新增 4 个端点用例（`sync-status` enabled 两分支 + `sync-now` 501/200）；`test/qweather.spec.ts` 新增 forceSync bypass 用例；全量 vitest **216 用例通过**（基线 211）。Docker 实跑验证：`admin` 调用 200、`viewer01` 403（网关）、无 token 401。冒烟回归：`smoke-weather` 13 + `smoke-demo-data` 37 + `smoke-filters` 38 全 PASS。

### 2026-11-06：修复 403 Invalid Host与完善接入可观测

- 现象：容器实跑 `POST /api/v1/weather/sync-now` 返 `forecast:false, alerts:false`，日志只给 `QWeather /v7/weather/24h HTTP 403`，无法定位。直接在容器内 fetch 确认和风返回 `application/problem+json`，error 体为 `{ title: "Invalid Host", detail: "An invalid or unauthorized API Host." }`。
- 根因（[和风官方说明](https://dev.qweather.com/docs/configuration/api-host/)）：和风从 2026 年起逐步停用 `devapi/api/geoapi.qweather.com` 公共域名，新 Key 必须使用控制台“设置”页展示的专属 API Host（形如 `h2a9cf3mhs.xy.qweatherapi.com`）。旧 Key 仍可用时公共域名过渡中，新 Key 已直接拒绝。
- 修复一（apps/weather-service/src/qweather.ts）：`call()` 非 2xx 分支不再只抛 `HTTP ${status}`，而是尝试 `await response.json()` 拼上 `error.title` 与 `error.detail`，兼容旧 `code/reason` 降级体，抛 `QWeather /v7/weather/3d HTTP 403 (Invalid Host): An invalid or unauthorized API Host.` 形式信息；body 非 JSON 时降级为仅状态。前端与日志一眼定位，无需手进容器 curl。
- 修复二（apps/weather-service/src/main.ts）：新增 `checkQWeatherHost(logger, host)`，启动时命中 `devapi/api/geoapi.qweather.com` 旧域名则 `logger.warn`，hint 直接指向 `https://console.qweather.com/setting`；未显式配置 Host 时也视为旧域名（sync.ts 默认就是 devapi）。SQL 与内存两模式均接入。
- 修复三（infra/docker-compose.yml）：`app` 服务 `env_file: [ { path: ../.env, required: false } ]` 自动加载仓库根 `.env`；`environment:` 不再展开 `${QWEATHER_KEY:-}` 等 8 行（compose 插值会把 shell 未设置的变量展开为空，覆盖 env_file 中真 Key），默认值交给 sync.ts。
- 文档：`.env` 与 `.env.example` 中 `QWEATHER_HOST` 上方新增 3 行“⚠ 旧域名 2026 停用 / 登录控制台拿专属 Host / 当前 Key 实测 403”提醒。
- 验证：容器重建后实跑 admin `POST /sync-now`，返回 `data.error: "QWeather /v7/weather/24h HTTP 403 (Invalid Host): An invalid or unauthorized API Host."`，启动日志 `warn` 同步输出 hint。单测 216 用例全 PASS（基线 216，本次无新增）。
- 待用户侧操作：登录 https://console.qweather.com/setting 拿到专属 API Host，写入本地 `.env` 的 `QWEATHER_HOST=https://xxx.yz.qweatherapi.com`，重启 `docker compose -f infra/docker-compose.yml up -d --force-recreate app` 即可拉通。

### 2026-11-06：和风 WebAPI v7 → v1 接口迁移

- 背景：官方确认城市实时天气 `v7/weather/now`、城市每日预报 `v7/weather/3d`、城市小时预报 `v7/weather/24h` 均标记为 webapi-v7（Deprecated），将从 2026 年起逐步停用；推荐接口为基于经纬度的 `v1/weather/{current|daily|hourly}` 与 `v1/weatheralert/current`，认证方式从 `key=` 查询参数变为 `X-QW-Api-Key` 头或 `Authorization: Bearer {JWT}`，且必须使用专属 API Host。
- 重构 `apps/weather-service/src/qweather.ts`（+425 行）：
  - 新增 `QWeatherApiVersion`、`QWeatherConfig.apiVersion/jwt/latitude/longitude`；`resolveQWeatherConfig` 默认 `v1`，命中旧域名时直接抛错（避免无意义 403）。
  - 拆分为 `createQWeatherClientV7` 与 `createQWeatherClientV1`，`createQWeatherClient(config)` 按 `apiVersion` 分发。v1 URL 为 `/weather/v1/daily/{lat}/{lon}?days=3`、`/weather/v1/hourly/{lat}/{lon}?hours=24`、`/weatheralert/v1/current/{lat}/{lon}`；头优先级：`jwt` → `Authorization: Bearer`，否则 `X-QW-Api-Key: {key}`。
  - 新增 v1 响应类型 `QWeatherV1DailyItem / QWeatherV1HourlyItem / QWeatherV1AlertItem`（嵌套对象结构，temperature:{value,unit}、wind:{speed:{value(m/s)},scale,direction:{compass}}、precipitation:{amount,probability:[0,1]}、severity/color/messageType/eventType 等）。
  - 引入 `QWeatherMapper` 抽象与 `getQWeatherMapper(version)`；v7 保留旧 `mapDaily/mapHourly/mapWarning`，v1 新增 `v1DailyToInput / v1HourlyToPoint / v1AlertToAlert`，包含 16 方位罗盘→中文（`compassToZh`）、severity→三级、color.code→中文、eventType.code→业务 alertType 等映射。v1 单位天然与本地一致（m/s、mm），不再走 `kmhToMs`；湿度 [0,1] → [0,100]，probability [0,1] → [0,100]。
  - `QWeatherClient` 接口返回 `Record<string, unknown>[]`（不再预先 cast）；具体结构由 mapper 处理，sync 层不感知 API 版本。
- 适配 `apps/weather-service/src/sync.ts`：
  - `WeatherSyncerConfig` 新增 `mapper?: QWeatherMapper`，缺省为 `getQWeatherMapper("v1")`；`performForecastSync/performAlertsSync` 改用 `mapper.mapDaily/mapHourly/mapWarning`。
  - `buildQWeatherFromEnv` 默认 `QWEATHER_API_VERSION=v1`，读 `QWEATHER_JWT/LATITUDE/LONGITUDE`；v1 未提供 Host 或 Host 命中 `*.qweather.com` 旧域名时直接返回 undefined 不启动同步器，**适配本地无专属域名的开发场景**；v7 保留过渡支持（仅需 Key）。返回值拓展为 `{ client, mapper, config }`。
- `apps/weather-service/src/main.ts`：两处 `createWeatherSyncer({...})` 传 `mapper: qw.mapper`；`checkQWeatherHost` 仅对 v7 生效（v1 已在 buildQWeatherFromEnv 阶段直接不启用），提示语改为“v7 公共域名 2026 起停用，建议切换到 v1”；启动 info 日志输出 `apiVersion / host / latitude / longitude`。
- 环境变量：`.env.example` 重写和风段（+15 -8）：默认 `QWEATHER_API_VERSION=v1`，新增 `QWEATHER_JWT / QWEATHER_LATITUDE / QWEATHER_LONGITUDE` 注释行；明确说明本地无专属 Host 时保持 Key/Host 注释 → 服务行为与接入前完全一致（无同步器、无外部请求）。`.env` 同步重写，注释掉旧 Key，避免启动时无意义 403。
- 单测：`qweather.spec.ts` 重构与新增 +11 用例（基线 216 → 227）：
  - 现有 v7 客户端/同步器用例显式标 `apiVersion: "v7"` 与 `mapper: getQWeatherMapper("v7")`，避免默认 v1 引发断言失败
  - 新增 `createQWeatherClient (v1)` 5 用例：默认 apiVersion、jwt 优先、预警 URL、旧域名抛错、error.title/detail 透传
  - 新增 `v1 mapper` 4 用例：daily 取 daytime、hourly humidity 百化、warning 三向映射、compassToZh 兼容
  - 新增 `buildQWeatherFromEnv` 3 用例：v7 过渡、v1 默认启用与无 Host/旧 Host 回落、jwt 启动
- 验证：`pnpm run build` 全量 tsc -b 通过；`npx vitest run` 全量 **227 用例通过**（基线 216）；Docker 重建 healthy，容器实跑 `sync-status` 返 `{enabled:false, dataSource:"sql"}`（本地零配置行为与接入前一致）；`node -e` 直接 import 验证传 v1 Host + Key 时 config.apiVersion=v1、lat/lng 正确。冒烟回归：weather 13 + demo 37 + filters 38 全 PASS。
- 用户侧启用步骤（拿到专属 Host 后）：将 `.env` 里 `QWEATHER_KEY / QWEATHER_HOST / QWEATHER_LATITUDE / QWEATHER_LONGITUDE` 四行取消注释并填入真实值（或填 `QWEATHER_JWT`），`docker compose -f infra/docker-compose.yml up -d --force-recreate app`；日志会输出 `apiVersion:"v1", host:"https://xxx.yz.qweatherapi.com"` 确认启用。旧 Key 过渡可临时改 `QWEATHER_API_VERSION=v7` 走 v7 接口。

### 2026-11-11：财务多维报表、全链路追溯、种植季/茬口档案与地块变更历史

本轮把审计中列为「未完成/部分完成」且可纯代码落地的四项业务补齐（#76–#79），迁移号接 `024` 之后为 `025`–`027`。

- **财务核算报表（#76）**：`finance-service` 新增 `GET /api/v1/finance/report`，`aggregateReport` 按三维度聚合——月度（`months`：农场时区归属月的投入/产出/利润，升序）、科目（`categories`：`kind`+`category` 金额，降序）、地块（`plots`：每地块投入/产出/利润，按利润降序）；支持 `plotCode` 过滤，复用列表同套查询口径。前端「核算」页新增报表卡与 ECharts 趋势/构成图，登记仍走弹窗；`test/http-report.spec.ts`、`test/repository.spec.ts`、`apps/web/test/finance-report.spec.ts`。
- **全链路质量溯源（#77）**：迁移 `025_trace_chain.sql` 为 `trace_records` 增 `batch_code` 并**仅回填既有档案**（回填后行数仍为 22，不动演示数据语义）；`trace-service` `repository`/`consumer`/`http` 支持按批次码聚合与 `GET .../chain` 链条查询，前端溯源页按追溯码展示完整链条，`TraceRecord.batchCode`。加工/物流/质检等下游环节无外部系统可对接，在链条时间轴如实标注为待接入依赖（不编造节点）。`http-chain.spec.ts`、`repository.spec.ts`、`apps/web/test/trace-chain.spec.ts`。
- **种植季/茬口档案（#78）**：迁移 `026_crop_seasons.sql`（`crop_seasons` 表，**无预置种子**，如实建表）；`season.repository.ts` SQL/内存双模 + `compareRotation`（年→季序→栽期→创建时间）轮作排序 + `isValidFarmDate` 日期校验；HTTP `GET/POST/PUT/DELETE /plots/seasons`（建档校验地块存在、作物非空、年份 1900–2999、季序≥1、收获≥栽插、状态枚举、产量非负；季码 `SEASON-<ulid>` 重码 409）；前端 `plot/Season.vue` 轮作时间轴 + 连作预警（决策支持，非自动判定）、路由与看板菜单接入。`season.spec.ts` 5 + `plot-season.spec.ts` 5。
- **地块变更历史（#79）**：迁移 `027_plot_change_logs.sql`（`plot_change_logs` 追加式，**无历史回填**）；`plot-change-log.repository.ts` SQL/内存双模（`append` 随业务事务、`listByPlot` 按时间倒序）；HTTP 在建档/修改/删除处按字段中文标签留痕（`actor` 取 `x-user-id`，缺省 `system`；仅当字段实际变化才记 UPDATE），新增 `GET /plots/:code/history`；前端 `plot/Detail.vue` 变更历史时间轴（按 `parcelCode` 取数，历史拉取失败不阻断档案展示）。`plot-change-log.spec.ts` 3 + `plot-detail-history.spec.ts` 3。**地块合并/拆分**属破坏性几何改写（重划边界、可能丢面积与历史归属），未擅自实现，列为待用户确认项。
- **全量验证**：根 `npx tsc -b` 通过；`npx vitest run` **483 passed / 11 skipped**（DB 门控用例自动跳过）；`pnpm --filter @agri/web build` 通过；一次性临时库 `agri_verify_tmp` 对 `025`–`027` 与追溯链条做 SQL 往返（追加/倒序/actor 映射/租户隔离）后即销毁，演示库 `agri` 全程未写、`trace_records` 基线 22 保持不变。
- **同步修正的文档不实之处**：根 `README.md` 原称「口令以 sha256 入库（待换 bcrypt/argon2）」与代码实际的 scrypt 随机盐不符，已改述；原「业务数据与待投递事件写入同一事务」对 `plot-service` 过头（其 `OutboxStore` 曾是内存实现、仅单进程演示中继），已限定为决策/遥测/农事三服务；`#80` 补齐 `plot_outbox` 后 README 已把地块并入落库事务服务口径。

### 2026-11-11：地块建档事件跨进程可靠（plot_outbox）

- **`plot_outbox` 落库与 HTTP 模式中继（#80）**：迁移 `028_plot_outbox.sql` 建 `plot_outbox`（与 `decision_outbox`/`telemetry_outbox` 同构，含 `idx_plot_outbox_pending` 部分索引）；`outbox.repository.ts` 新增 `SqlPlotOutboxStore`（`enqueue` 强制事务、时间列 `toIsoTimestamp` 映射、`listPending`/`markPublished`/`markFailed`）。`main.ts` 按 `PLOT_REPOSITORY_MODE` 选择事件链路：SQL 模式用 `EventLogPublisher(new PgEventLogStore(client))` + `SqlPlotOutboxStore`，`registerPlot` 把地块与 `PlotCreated` 同事务落 `plot_outbox`，HTTP 启动后 `outbox.start()` 周期性中继到共享 `event_log`，停机 `outbox.stop()`；内存模式保留原单进程演示路径（`.all()`/`.published` 自省仅在内存分支）。`SqlPlotOutboxStore` 导出进 `index.ts`。
- **诚实边界**：`plot_outbox` 只补「建档事件可靠落库并投递到 `event_log`」这一层；`PlotCreated` 目前**仍无下游服务订阅**，`plot-service` 内存消费者只校验面积、不构成跨进程消费链路。即事件已可靠待用，尚未接出。
- **验证**：根 `npx tsc -b` 通过；`apps/plot-service/test/sql-plot-outbox.spec.ts` 4 用例（ISO 映射、脱离事务拒绝、事务内 jsonb 落库、markPublished/markFailed）全绿；一次性临时库 `agri_verify_tmp` 应用全部迁移（含 028）后跑真实 `registerPlot → relayOnce → 读 event_log`：地块与待投递记录同事务落库、中继后 `plot_outbox` 待投清零、`event_log` 恰一条 `plot.plot.created`（`producer=plot`、`trace` 透传）、二次中继幂等不新增，随后销毁；演示库 `agri` 全程未写（`plot_outbox` 在 `agri` 中不存在，迁移仅在部署时应用）。全量 `vitest` 中 6 个前端 view-harness 用例是并行负载下的 5s 超时抖动（隔离复跑 12/12、2.7s 全绿），非回归；本轮未改前端代码，`pnpm --filter @agri/web build` 通过。

### 2026-11-11：PlotCreated 接入下游消费方与地块合并/拆分

- **`PlotCreated` 下游消费（#82）**：`packages/contracts` 消息模板目录新增「地块建档通知」（`EventTopic.PlotCreated` → NOTICE/INFO，标题带地块编码，正文含名称/面积/土壤类型中文映射/归属农场，`dedupeKey` 用 `主题:eventId`）；`message-service` `MessageEventConsumer` 注册 `onPlotCreated` 处理器，走通用「模板渲染 → 偏好过滤 → 落库」链路。`plot-created-closure.spec.ts` 验证跨进程契约：建档事件经（内存同构的）`event_log` 中继后恰生成一条通知、位点提交后重投不重复；`preference.spec.ts` 基线同步。`#80` 一节的「仍无下游订阅」边界自此关闭。
- **地块合并/拆分（#83）**：`PlotService.mergePlots` 以各源地块外环顶点的**凸包**为合并边界，面积一律按合并后几何现算（`polygonAreaMu → roundAreaMu`，不是源面积求和），源地块整批软删归档，挂在其上的管线与种植季保持指向旧编码（与普通删除口径一致）；`splitPlot` 由操作人逐块提交子地块边界（≥2 块、面积为正、单块与合计均不超过原地块台账面积 + 每块 0.01 亩舍入余量），每块面积按各自边界现算，源地块默认归档（可 `keepSource` 保留）。**已知口径**：选中互不相邻地块时凸包会框进中间空地，接口不回显源面积和、前端弹窗如实提示合并后须到编辑页复核边界。合计上限校验与拆分页只预填首块参照边界是 2026-11-11「拆分面积合计校验」一节补的，起因见该节。
  - HTTP：`POST /api/v1/plots/merge`、`POST /api/v1/plots/split`（静态前缀路由置于 `/plots/:code` 之前）；建档/归档同事务写 `PlotCreated` 与变更留痕，异常改由 `BizError.httpStatus` 决定 400/404/409。
  - 留痕：动作枚举扩为 `CREATE/UPDATE/DELETE/MERGE/SPLIT`（迁移 `029_plot_change_log_actions.sql` 放宽 027 的 CHECK，不产生失效历史行），源地块记「已合并至/已拆分为」、目标/子地块记「合并生成/拆分生成（按边界现算）」。
  - 前端：`plot/List.vue` 勾选 ≥2 块弹「合并地块」对话框（源清单与面积、凸包警示）；`plot/Detail.vue` 新增「拆分」入口（无边界先提示补画）；新页 `plot/Split.vue`（路由 `/plot/split/:id`，`plot:write`）逐块绘制子边界——单编辑器实例按块切换、参考边界按原地块预填、合计超台账即时警示、确认弹窗列出将归档的源地块。
- **验证**：根 `npx tsc -b`、`pnpm --filter @agri/web exec vue-tsc -b --force`、`pnpm --filter @agri/web build` 通过；`merge-split.spec.ts` 6 用例（凸包面积口径、源归档、留痕文案、空更新不落库、越权面积拒绝且无半成品写入、租户内新编码唯一）与 `plot-service` 全套 34/34 绿；前端 `plot-split-view.spec.ts` 6 用例（参考边界预填、面积预检、提交闭合环 GeoJSON、`plotApi.merge/split` 线格式）与 `plot-detail-history.spec.ts` 4 用例绿；全量 `vitest` 497 passed（5 个失败用例均为并行负载超时抖动，隔离复跑全绿）。一次性临时库 `agri_verify_tmp` 应用 `025`–`029` 后跑真实 SQL 往返：合并落库（目标在库、双源软删、MERGE 留痕含源编码与 actor）、拆分落库（子地块按几何面积、SPLIT/DELETE 留痕、029 CHECK 放行新动作）、超面积子地块 400 且零写入，验证后即销毁；**演示库 `agri` 全程未执行任何真实合并/拆分**。

### 2026-11-11：拆分面积合计校验（真实合并/拆分链路复验中发现）

- **复验方式**：一次性库 `agri_verify_tmp` 应用全部 29 个迁移后，本地起 `plot-service`（`SERVICE_MODE=http` + `PLOT_REPOSITORY_MODE=sql`）真跑合并与拆分，不触碰演示库。合并（东区一号田 80.86 + 二号田 71.68）→ 新编码 `...EYZCN-0000-T`，边界为七点凸包，面积 **199.63 亩按合并后几何现算**（源面积和仅 152.54，差额即凸包框进的中间空地，印证「不求和、只认几何」口径）；两块源地块软删归档，留痕 `MERGE` + 两条 `DELETE`。拆分该合并田 → 两块子地块各 153.81 亩按自身边界现算，源归档，留痕 `DELETE` + 两条 `SPLIT`。事件侧 3 条 `PlotCreated` 同事务落 `plot_outbox`，中继后待投清零、`event_log` 恰 3 条 `plot.plot.created`；`GET /plots/:code/history` 双向可回查去向；`merge` 含不存在编码 404，退化几何 400。验证后临时库与服务即销毁（本机 curl 输出经 PowerShell 管道显示的中文乱码是控制台码页问题，`psql` 与 node 直读均为正常 UTF-8）。
- **发现的问题**：`splitPlot` 只校验「单块 ≤ 原地块 +0.01」，没校验「合计 ≤ 原地块」。上述复验中两块各 153.81（合计 307.62 > 原块 199.63）被放行；更早用户在演示库前端的一次真实拆分同样踩到——联片二号田 92.25 亩拆成 92.25 + 61.50，全场在账面积由 1246.64 涨到 1308.14 亩，凭空多计 61.5 亩。根因有两处叠加：服务端缺合计口径，且 `Split.vue` 把原边界**逐块复制**预填进每个子地块，用户只改其中一块就会整块重复计入。
- **修复**：
  - 服务端 `PlotService.splitPlot` 逐块校验后补合计口径：`pieceAreaSum > source.areaMu + 0.01 × pieces.length` 抛 `ValidationError`（舍入余量按块数给，避免多块各自进位被误判），返回值复用同一 `pieceAreaSum`；校验全在事务之前，超限即零写入。
  - 前端 `Split.vue`：预填只给第 1 块原边界，其余子地块从零画起；新增 `overSourceArea`（与服务端同容差口径）驱动合计行红字、警示文案与「确认拆分」按钮 `disabled`，`validatePieces` 补合计超限提示（文案含「合计」）；顶部说明改为「边界重叠或画出原地块会让合计超过原地块，此时无法提交」。
  - 用例：`merge-split.spec.ts` +1（两块各占 3/4 宽度且中间重叠，单块放行、合计 1.5 倍拒绝，且原地块未归档、无子地块落库）；`plot-split-view.spec.ts` 改预填断言（首块 4 顶点 = 原面积、次块空）并 +1 合计超限拦截用例（`overSourceArea` 为真、不发请求、warning 含「合计」）。
- **演示库数据修复（用户选定「回滚这次误拆」）**：事务内恢复 `511723-000001-03-00009-0000-J`（联片二号田，92.25 亩，原边界不动）为在册，把 `...E7M02-0000-C`（92.25）与 `...FNZNH-0000-7`（61.50）软删归档（几何与面积保留可回查），补 3 条 `actor='manual-repair'` 留痕（原地块 `UPDATE` 记撤销原因与面积对比，两块子地块各一条 `DELETE` 记归档去向）。修复后在册 23 块、在账面积 1271.07 亩（= 修复前 1332.57 − 61.50，差额归零）。用户当天在地图新建的地块18–24 等自有数据未作任何改动；已发生的 `PlotCreated` 事件与消息中心建档通知属追加式历史，不做撤回。
- **验证**：`npx tsc -b` 通过；`npx vitest run` 全量 **504 passed / 11 skipped**（首轮并行负载下 4 个前端 view-harness 用例超时，独占复跑全绿，非回归）；`pnpm --filter @agri/web build` 通过。重建 `app`+`edge` 镜像并 `--force-recreate` 上线后，经 edge→网关（admin）对恢复在册的联片二号田（92.25 亩）提交「两块各 69.94 亩、合计 139.88 亩」的超限切法 → **400 `子地块合计 139.88 亩超过原地块 92.25 亩，请检查是否重叠或画出原边界`**，退化几何仍 400；复验前后演示库基线逐项相同（在册 23 块 / 1271.07 亩、`plot_change_logs` 15、`plot_outbox` 10、`event_log` 最大位点 63，无「复验」命名残留），确认拒绝路径零写入。edge 产物已含新 chunk `Split-CJcjH4nz.js`（合计红字与「此时无法提交」文案在内）。
- **冒烟回归中的一处既有缺口（同轮已闭环）**：`pnpm smoke:demo` 除「农事任务 ≥8」外全 PASS，`pnpm smoke:filters` 相应两项 FAIL——演示库 `operation_tasks` 为空表。迁移 016 只建表不种子，SQL 模式下农事任务无演示数据可展示（该表无软删列，历史行被硬删也无法辨别）。已补迁移 `030_operation_task_demo_data.sql`：把 `operation-service` 内存 `demoTasks` 同口径写库（8 条覆盖六类型四状态；`finishedAreaMu` 从 `plot_records.area_mu` 现取不写死、时间用 `now()` 相对偏移、只挂未软删地块、`ON CONFLICT (id) DO NOTHING` 幂等），并按 016 的四条 CHECK 补齐内存种子没有的 `cancelled_at` / `result_json`。一次性库全量迁移后 8 行 / 6 类型 / CHECK 零违规 / 重放 `INSERT 0 0`；应用到演示库 `agri` 后基线仅任务数变化（在册 23 块 / 1271.07 亩、消息 35、留痕 15、事件 26 全部未动），`smoke:demo` 37/37、`smoke:filters` 38/38 全 PASS。

### 2026-11-12：全地块覆盖式作业规划（牛耕式布带）

- **算法**：新增 `apps/operation-service/src/coverage.ts`。与 `path-plan` 分工明确——那边管「地块之间怎么走」，这边管「一块地内部怎么耕完」：
  - 以环重心为原点建等距圆柱平面局部坐标，换算常数（`111320*cos(lat0)` / `110540` / `666.6667`）与 `packages/shared/src/area.ts` 的面积口径逐字相同，不在经纬度上直接算距离；再按作业方向旋转成「沿作业带 / 垂直作业带」两轴；
  - 沿垂直轴按 `幅宽 - 重叠` 的间距逐条扫描线切多边形，奇偶规则求交区间——**奇偶规则天然吃内环**，带池塘/房屋缺口的地块自动跳过 hole，不必单独抠洞；缺口小于半个幅宽的碎段并入前一段（跨过去比为此掉头划算），其余缺口一律保留，不编造连通；
  - 蛇形往返按**行进序**输出作业带（`Band{level,start,end}`），同一条扫描线被凹部切成多段时按行进方向排 `pass` 序号；
  - 里程分「作业里程（沿带）+ 转移里程（掉头连接与入场）」两笔，分别按作业速度（默认 6 km/h）与转移速度（默认 8 km/h）计时；`coverageRatio = 作业里程 × 幅宽 / 地块亩数`，<0.98 报漏作业、>1.15 报重铺；
  - 作业方向默认自动挑：0°~165° 每 15° 一个候选（作业带无向，180° 内足够），取总里程最小者；手工指定则照办；作业带超过 2000 条拒算。
- **接口**：`POST /api/v1/operations/coverage-plan` 返回方案、`GET /api/v1/operations/coverage-plans` 取最近 20 条（按租户隔离，与导航方案同一留痕口径）；`parseCoverageRequest` 一次说清 `plotCode` / `boundary` / `implementWidthM(0~50)` / `overlapM(<幅宽)` / `headingDeg(0~360)` / 速度 / `start` / `areaMu` 的非法项，`CoverageError` 与入参错误统一 400。
- **前端**：`views/farm/Navigation.vue` 改为双模式（同一张底图）。「地块间转场」保持原勾选多点 + 机耕道沿路里程；「全地块覆盖」点选单块地，输入幅宽/重叠/方向（自动或手工）/作业与转移速度/入场起点，请求边界由 `parsePlotBoundary` 现取该地块几何（维度换回 `[经度, 纬度]`）并带上台账亩数。右侧显示方向（含「自动」标记）、带间距、带数、掉头次数、作业/转移里程、耗时、覆盖倍数与逐条作业带（`pass>1` 标「第 n 段」）；地图画目标地块金边 + 作业带绿实线（≤24 条才标序号）+ 掉头橙虚线 + 入场黄虚线。`api/index.ts` 增 `operationApi.planCoverage/getCoveragePlans` 与 `CoverageRequest/CoverageLane/CoveragePlan` 契约。
- **用例**：新增 `apps/operation-service/test/coverage.spec.ts`（等距布带条数与里程、相邻带首尾相接无回头路、覆盖倍数与漏作业/重铺提示、含内环跳洞拆段、方向自动挑不劣于任何手工方向、入场里程与 `turnCount`、碎段合并与 2000 条上限拒算、退化几何拒算、入参校验、HTTP 200/400/历史与租户隔离）。**按 2026-11-11 起的交付口径未跑测试与构建，仅代码与用例落盘。**

### 2026-11-12：控制指令回执状态机（下发确认 + 执行回执 + 急停到位）

- **问题**：`control_commands` 只有 `QUEUED/SENT/FAILED` 三态，且**全仓没有任何一处代码把 QUEUED 推进到 SENT**——库里的 `SENT` 行全部来自演示种子 `010_demo_data.sql` 手填，真实链路入队即终点。设备到底收没收到、执行到不到位、失败卡在哪一步，事后无从复盘；急停这类必须确认到位的指令也没有任何约束（`smoke:filters` 的「指令·状态 status=SENT」项也只是在核对那几行种子）。
- **生命周期**：`QUEUED → SENT → ACKED → DONE`，任一在途状态（`QUEUED/SENT/ACKED`）都可被 `FAILED` 收口，终态不可再改。跃迁表与合法性判断放在 `control.repository.ts`（`TRANSITIONS` + `canTransition`），同态重复上报**不算跃迁**，由端点按幂等返回。
- **迁移 `031_control_command_receipt.sql`**：重建 `status` CHECK 纳入 `ACKED/DONE`，`type` CHECK 纳入 `ESTOP`（急停与农事四类共用一条回执链路）；新增 `sent_at`/`acked_at`/`finished_at`/`receipt_message`/`result_json`/`version`；补 `receipt_order_check`（先下发、再接收、后结束，乱序时间直接拒绝）与在途部分索引 `idx_control_commands_open`（`WHERE status IN ('QUEUED','SENT','ACKED')`，终态行不参与扫描）。旧行全部落在新枚举子集内，不回填。**未应用到任何库**（按交付口径只在用户点名时迁移）。
- **仓储双模**：`transition()` 内存与 SQL 同一套语义——SQL 侧先 `statusOf(id)` 取库内真实状态判合法（取不到行 = 非法，早退 `null`），再 `UPDATE ... WHERE id = $1 AND version = $2 RETURNING` 做乐观锁，状态列用 `CASE` 只写当前跃迁该落的时间戳，`receipt_message`/`result_json` 用 `COALESCE` 保留旧值；版本冲突返回 `null`，由 HTTP 层翻成 409。查询新增 `pending`（只看非终态）与 `pendingOverMin`（超时），SQL 用 `now() - COALESCE(acked_at, sent_at, created_at) > make_interval(mins => $n)`，内存实现同口径。
- **超时不靠定时改状态**（`#95` 起改为「可见 + 自动收口」，口径同源不变，见下一节）：`pendingMinutesOf(command, now)` 由 `COALESCE(ackedAt, sentAt, createdAt)` **现算**，HTTP 侧 `toView()` 给每条在途指令附 `pendingMin` 与 `overdue`；阈值走 `CONTROL_RECEIPT_TIMEOUT_MIN`（默认 15 分钟，`.env.example` 已登记）。这样既不虚构设备行为，也不会把演示库里的历史指令自动刷成 FAILED。031 也**不回填** `sent_at`：历史 `SENT` 行没有可信的下发时刻，宁可回退到 `created_at` 显示「已等待 N 分钟」，也不造一个假时间——因此演示库里那几条 `010` 种子的 SENT 指令会带「超时未回执」红标，这是如实反映「无人确认设备收到」，不是缺陷。~~**注**：`#95` 上线后，SQL 模式的收口任务确实会把这批陈旧在途指令刷成 `FAILED`（并各推一条超时告警）——这正是「没人确认设备收到」的处置结果，不是数据损坏；不想动演示库就别启 `control-service` 的 HTTP 模式。~~（「别启 HTTP 模式」这个 workaround 已由迁移 `036` 取代，见本节末「演示库陈旧在途指令收口」一节：演示行预先收口到终态，收口任务对演示库无事可做，现场指令仍按运行时收口并连带推事件。）
- **设备通道（复用 `DEVICE_CALLBACK_TOKEN` 白名单思路）**：
  - `POST /api/v1/control/device/dispatch`：网关领取，`QUEUED → SENT`；未知指令 404，`FAILED` 后拒绝再下发 409，已推进过的幂等返回 200 现有记录（重试不用猜自己有没有领到）。
  - `POST /api/v1/control/device/receipt`：`status` 只收 `ACKED/DONE/FAILED`（想报 `SENT` → 400 并指明改用 `dispatch`）；`FAILED` 必须带 `message`；`at` 给了就必须可解析；`result` 必须是 JSON 对象；**急停 `ESTOP` 的 `DONE` 必须带 `result.confirmed === true`**，否则 400「必须带到位确认」——服务端硬约束，不靠前端勾选。非法跃迁 409 带上当前状态，版本冲突 409 提示刷新。
  - 服务侧 `authorizeRequest(..., callbackPaths: ["/api/v1/control/device"])`，与遥测/视频 AI 回调同一套 `x-device-token`；网关 `authz.ts` 增两条 `{ kind: "callback", write: "device:control" }` 路由。回调路径特意做成扁平的 `/device/dispatch|receipt` 而不是挂在 `/commands` 下——`matches()` 是 `pathname === path || startsWith(path + "/")`，挂 `/commands` 会让设备令牌顺带获得建指令的写权限。现场没有设备网络时，持 `device:control` 的用户也能人工回填，指令不会永远停在「已入队」。
- **前端**：`views/device/Commands.vue` 状态筛选补「设备已接收/执行到位」，新增「只看超时未回执」复选（走 `?overdue=true`）、「生命周期」列（逐行铺 入队→下发→接收→到位/失败，逾期挂红标「超时未回执 N 分钟」）、「回执说明」列，以及按 `device:control` 权限显隐的操作列（`QUEUED` → 标记下发；`SENT/ACKED` → 登记回执；终态 → 已结单）。回执弹窗选 `ACKED/DONE/FAILED`，急停结单时强制勾「设备已确认到位」，`FAILED` 未填原因或急停未勾选时提交按钮 `disabled`（与服务端同口径，避免点开必 400）。`utils` 补五态文案与 tag 颜色 + `ESTOP: 急停`；`api` 增 `controlApi.dispatchCommand/reportReceipt` 与 `pending/overdue` 参数；`device/List.vue` 下发类型加急停，二次确认文案说明「需设备回报到位确认后才能结单」。
- **用例**：新增 `apps/control-service/test/receipt.spec.ts`（跃迁表合法/非法与同态拒绝、内存跃迁版本 1→2→3 与时间字段按状态写入、陈旧版本与终态返回 `null`、`pendingMinutesOf` 取数口径、HTTP 全链路 202→提前 DONE 409→dispatch→重复 dispatch 幂等→ACKED→DONE→终态后 FAILED 409、报文校验 404/400、急停到位确认硬约束、`overdue=true` 只捞逾期两条且 `pending=true` 三条含终态排除、`describe.runIf(process.env.DB_URL)` 的真实库往返且 `finally` 清理）。网关 `authz.spec.ts` +2 条回调路由断言。**未跑验证**（按交付口径）。

### 2026-11-12：控制指令租户隔离（`control_commands.tenant_id`）

- **问题**：`005` 建表时把设备域当「全局台账」处理，`014` 也照此说明；但指令一旦带上线就是多团队共用一张表——甲农场能看到乙农场的急停记录既不合规，也没法按租户做留存与配额。
- **迁移 `032_control_command_tenant.sql`**：`ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'tenant-demo'`（不用「先加可空列再回填」：存量行含 `010` 演示种子全部属演示租户，Postgres 11+ 对常量默认值不重写表，历史库与应用镜像可各自升级）；新增 `(tenant_id, created_at DESC, id DESC)` 列表索引，并把在途部分索引 `idx_control_commands_open` 重建为租户前缀。**未应用到任何库**（按交付口径只在用户点名时迁移）。
- **仓储**：`ControlCommand` 增 `tenantId`（第 2 个字段），`ControlCommandRepository` 的 `page/find/transition` 都以 `tenantId` 为首参（`create` 从记录本身取），跨租户的 id 一律当作不存在——`find` 回 `null`、`transition` 回 `null`（HTTP 层 404/409），SQL 的 `statusOf` 也带租户条件，陈旧记录越不过状态机。`toRecord` 直读 `tenant_id`，**不给回退默认值**：列没迁移就应当炸出来，而不是伪造归属。
- **归属来源**：HTTP 侧 `tenantOf(req)` 只认网关透传的可信 `x-tenant-id`（网关丢弃客户端自报头，见 2026-11-08 权限一节），请求体里的 `tenantId` 一律忽略；无会话身份的设备回调落到进程 `TENANT_ID`，再退演示租户。事件侧 `buildCommand` 用 `event.tenantId`——哪个租户的事件触发就记在哪个租户名下，不读进程配置。
- **用例**：`receipt.spec.ts` 全部仓储调用改带租户，新增「跨租户 id 当作不存在」（内存：查/跃迁/分页互不串）与 HTTP「指令归属只认可信租户头，请求体自报无效」（`tenant-a` 建的指令 `tenant-b` 列表为空、下发 404，同租户下发 200）；真实库分支补「换租户跃迁不生效」且 `find("tenant-other", id)` 为 `null`；`consumer.spec.ts` 断言自动指令 `tenantId` 等于事件信封租户。测试的 POST/GET 一律显式带 `x-tenant-id`，不依赖进程环境变量。**未跑验证**（按交付口径）。
- **口径说明**：~~`014_iot_devices.sql` 那句「设备域与 control_commands 一致按全局台账」自此只对**设备台账**成立，指令台账已改为按租户隔离；已在 `032` 注释里写明，不回改历史迁移。~~ 设备台账随后也补齐了租户归属（迁移 `035`，见下一节），`014` 那句说明自此两处都不再成立，已在 `035` 注释里逐字校正。

### 2026-11-12：设备台账租户隔离（`devices.tenant_id`）

- **问题**：`#97` 只把指令台账按租户切开，设备台账仍是全局的——乙农场能列出甲农场的设备编号、地块绑定与在线状态，还能照着别家的设备号下控制指令；`device_no UNIQUE` 停在全局口径，两个农场各自采购的同型号设备（出厂编号相同）根本登不进来。
- **迁移 `035_devices_tenant.sql`**：`ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'tenant-demo'`（与 `032` 同一理由：存量行含 `014` 的 12 台演示设备全部属演示租户，Postgres 11+ 常量默认值不重写表）；`DROP CONSTRAINT IF EXISTS devices_device_no_key` 后**沿用同名**重建为 `UNIQUE (tenant_id, device_no)`，重复执行不会撞约束名；`idx_devices_type`/`idx_devices_plot` 重建为租户前缀。注释里逐字校正 `014` 的「不加 tenant_id」约定——那一列现在是每个查询的第一个条件。**未应用到任何库**（按交付口径只在用户点名时迁移）。
- **仓储**：`Device` 增 `tenantId`（第 2 个字段），`DeviceRepository` 的 `list/find/findByDeviceNo/create/update` 一律以 `tenantId` 为首参，跨租户的 id 与编号都当作不存在（`find` 回 `null` → HTTP 404，`update` 回 `null`，撞号校验只在租户内比对）。SQL 侧 `DEVICE_COLUMNS` 纳入 `tenant_id`，所有读语句 `WHERE tenant_id = $1`，`INSERT` 把租户写进 `VALUES` 参数；`toDevice` 直读 `tenant_id` **不给回退默认值**，列没迁移就应当炸出来而不是伪造归属。`mergeDevice` 不含 `tenantId`：台账不能靠改配置在租户之间搬家。
- **归属来源**：`tenantOf(req)` 与指令侧同口径——只认网关透传的可信 `x-tenant-id`（网关丢弃客户端自报头），其次进程 `TENANT_ID`，再退 `DEFAULT_TENANT`；`DEFAULT_TENANT` 由 `device.repository.ts` 单点导出，HTTP 与种子共用。内存模式启动时用 `demoDevices(process.env.TENANT_ID?.trim() || DEFAULT_TENANT)` 落位，否则单现场配了租户后演示台账会是空列表。
- **用例**：`sql-device-repository.spec.ts` 全部调用改带租户，新增「没有筛选条件也带租户条件，绝不退化成全表台账」「读、写与撞号校验都锁在租户内」（断言 5 条读/改语句都含 `tenant_id = $1` 且首参为请求租户，`INSERT` 的租户落在 `VALUES` 参数）；`http.spec.ts` 新增「台账按租户隔离」——`tenant-beta` 列表为空、演示设备详情/编辑/下发均 404，同型号编号 `DZ-W-001` 在 beta 可登记（201）而 beta 内部再登记才 409，两个租户各看各的。**未跑验证**（按交付口径）。

### 2026-11-12：超时未回执自动收口（`control_outbox` + `control.command.timeout`）

- **问题**：`#94` 把超时做成「可见」——列表红标与 `overdue=true` 筛选，但在途指令本身永远不动。一条 `QUEUED` 可以停在「已入队」到天荒地老，看板越来越红却没有任何人被告知，急停类指令尤其危险。
- **迁移 `033_control_outbox.sql`**：建 `control_outbox`（与 `plot_outbox`/`decision_outbox` 同构：`id/topic/payload_json/tenant_id/trace_id/producer/created_at/published_at/retry_count/last_error`）+ 待投递部分索引 `idx_control_outbox_pending`。**未应用到任何库**（按交付口径只在用户点名时迁移）。表缺失时收口事务直接报错回滚，状态不会被单改——不允许「改了状态但事件丢了」。
- **契约**：`EventTopic.ControlCommandTimeout = "control.command.timeout"`，载荷 `CommandTimeoutPayload{commandId, parcelId, deviceId, commandType, pendingMin, timeoutMin, failedAt}`；消息模板 `commandTimeoutTemplate` 登记进 `MESSAGE_TEMPLATES`（`ALERT`；急停 `CRITICAL`、其余 `WARNING`；`dedupeKey = 主题:commandId`，同一条指令重复收口只提醒一次）。新增主题自动出现在消息中心「订阅偏好」目录里（`mergePreferences` 遍历模板），缺省启用、最低 INFO。
- **收口任务 `apps/control-service/src/receipt-sweeper.ts`**：
  - **口径同源**：候选来自 `ControlCommandRepository.listOverdue(timeoutMin, nowMs, limit)`，SQL 用的谓词与列表 `overdue=true` 完全一致（`status IN ('QUEUED','SENT','ACKED')` + `now() - COALESCE(acked_at, sent_at, created_at) > make_interval(mins => $n)`），内存实现复用同一个 `isOverdue()`。不存在「页面标红」和「后台收口」两套超时定义。
  - **跨租户、按行内归属收口**：候选查询不带租户条件（否则要给定时任务配一份租户清单，与演示租户写死同源），每行按自身 `tenantId` 调 `transition(command.tenantId, …)`，与 `video-service` 的 AI 事件转发同一套路子。
  - **同事务**：`transition(…, tx)` 与 `outbox.enqueue(tx, …)` 跑在 `client.$transaction` 里；跃迁不成立（版本被现场回执抢走）就**不入队**，不留一条没人改状态的孤儿消息。构造时缺 `withTransaction` 又给了 `outbox` 直接抛错，杜绝「状态与事件分家」的装配。
  - **与迟到回执公平竞争**：收口走合法跃迁 + `version` 乐观锁，谁先落到终态另一边拿 409，不悄悄覆盖任何一侧的结果；「设备到底做没做」交给超时告警走人工核查。
  - 定时器 `setInterval(...).unref()`，间隔 `CONTROL_RECEIPT_SWEEP_INTERVAL_MS`（默认 60 秒，下限 1 秒），带 `running` 锁不叠扫，单轮上限 `batchSize`（默认 50），单条失败回调 `onError` 后留给下一轮。
- **数值全部现算**：`pendingMin` 由 `pendingMinutesOf(command, now)` 取指令时间戳算，`timeoutMin` 由 `resolveReceiptTimeoutMin()` 取阈值（HTTP 列表与收口任务共用这一个函数），`failedAt` 即跃迁时刻——没有任何一处写死分钟数。
- **装配**：`main.ts` HTTP 模式下 SQL 分支拉起 `SqlControlOutboxStore` + `OutboxService` 中继（`CONTROL_OUTBOX_RELAY_INTERVAL_MS`，默认 1 秒）与收口任务，`SIGINT/SIGTERM` 先停收口与中继再关服务；**内存模式不装消息表**（既无事务边界、事件也出不了本进程），只收口状态不发事件，这一点在装配注释里写明。
- **消费**：`message-service` 的 `MessageEventConsumer` 补 `@registerHandler(EventTopic.ControlCommandTimeout)`，走通用「模板渲染 → 偏好过滤 → 落库」；`EventLogConsumer` 的订阅主题由处理器注册表推导，补处理器即补订阅。
- **用例**：`receipt-sweeper.spec.ts`（只收口超时的在途指令、未到阈值与终态不动、再扫一轮不重复、`batchSize` 截断、事件归属/追踪/载荷取自指令且时长现算、缺事务句柄拒绝装配、带事务句柄时跃迁与入队同一 `tx`、现场回执抢版本时不收口也不留事件、单条失败不影响其余且回调 `onError`、跨租户候选各按行内租户收口）；`sql-control-outbox.spec.ts`（时间列映射 ISO、`enqueue` 脱离事务拒绝、`$3::jsonb` 落库、`markPublished/markFailed` 语句，外加 `describe.runIf(DB_URL)` 的真实库收口与「入队炸了跃迁跟着回滚」，候选限定自己造的指令、`finally` 清理）；`contracts/test/message-template.spec.ts` 补超时模板断言与模板主题清单；`message-service/test/command-timeout-closure.spec.ts` 验证事件 → 告警闭环、同指令不刷屏、急停级别更高。**未跑验证**（按交付口径）。
- **前端**：`Commands.vue` 的「超时未回执」红标自此不再是纯展示——被收口的指令会以 `FAILED` 出现在台账里，回执说明写着「超过 N 分钟未收到设备回执（已等待 M 分钟），系统自动收口为失败」，消息中心同步出现告警。

### 2026-11-12：灌溉结单事件回流（`control.irrigation.finished` 补生产者）

- **问题**：`EventTopic.ControlIrrigationFinished` 自 `#76` 起只存在于契约里，全仓没有任何生产者——`#94` 之后设备 `DONE` 回执确实能落库（`finished_at`、`result_json` 都在），但「这块地到底灌了多少水、灌了多久」到指令表就断了，档案、消息、决策侧一概不知道作业发生过。追一个主题名去查生产方，答案是「没有」。
- **契约**：`IrrigationFinishedPayload` 补齐 `commandId`（去重锚点）、`deviceId`、`finishedAt`，并把两个业务量改成**带来源的事实**：`waterVolume?` + `waterVolumeSource: "DEVICE" | "PLAN"`、`durationMin` + `durationSource: "DEVICE" | "RUNTIME"`。用水量改为可选——设备没报、参数也推不出方案总量时留空，不编一个数；来源标记让下游能区分实测与推算，文案与档案各按各自口径讲明白。
- **生产者 `apps/control-service/src/irrigation-finished.ts`**（纯函数，三条取值正路都写明来源）：
  - `resolveWaterVolume`：设备 `result.waterVolumeM3` 实测优先 → 否则按指令 `parameters.zones`（+ `flowM3h`，缺省走 `DEFAULT_FLOW_M3H`）现场调 `buildIrrigationPlan` 取 `totalWaterVolume` 记 `PLAN` → 历史脏参数（分区缺面积、定额越界）catch 成缺省，**不让结单接口因为算不出用水量而 500，也不退回一个估算值冒充实测**；
  - `resolveDurationMin`：设备 `result.durationMin` 优先 → 否则 `finishedAt - (ackedAt ?? sentAt ?? createdAt)` 现算记 `RUNTIME`（起点与超时口径取同一个「最后一次状态推进时间」；没有下发时刻的历史行退到入队时间，此时时长是上界，所以必须标 `RUNTIME`）→ 时间戳不可解析给 0；
  - `buildIrrigationFinished`：组装载荷，`commandId` 取指令 id。
- **入队点**（`http.ts` 的 `POST /device/receipt`）：仅当 `status === "DONE" && type === "IRRIGATION"` 组装事件，并在**同一事务**里 `transition` 之后 `outbox.enqueue(tx, ControlIrrigationFinished, …, { traceId: "control-irrigation:<id>", producer: "control" })`；跃迁不成立（陈旧 `version` 拿 409）就不入队，绝不出现「事件已投递、状态还在 SENT」。同态 `DONE` 重复上报由 `#94` 的幂等早退挡住，不重复入队。施肥**不发**这个事件——载荷口径是「灌了多少水」，肥量另说，不借壳。内存模式不装消息表（与 `#95` 同一理由），只结单不发事件。
- **装配约束**：`main.ts` 用 `const eventDeps = db && relay ? { outbox: relay, withTransaction: (run) => db.$transaction(run) } : {}` 同时喂给收口任务与 HTTP 服务；`ControlHttpOptions` 里只给 `outbox` 不给 `withTransaction` 在构造期直接抛「灌溉完成事件要落消息表时必须配置事务句柄」，杜绝状态与事件分家。
- **消费闭环**：
  - `trace-service`：`@registerHandler(ControlIrrigationFinished)` 写生产档案，`traceCode = TR-IRR-<commandId>`、`createdAt = finishedAt`（缺省退信封时间），`operator = event:control`；事件名常量 `IRRIGATION_EVENT = "IRRIGATION_FINISHED"` 与 `PRESCRIPTION_EVENT` 一起收进 `repository.ts`（此前 consumer 内重复声明，且从 consumer 导出会把 `@agri/mq` 拖进纯 HTTP 路径）。重复投递靠 `trace_records.trace_code` 唯一 + `ON CONFLICT DO NOTHING` 兜住。
  - `message-service`：补 `@registerHandler` 走通用「模板渲染 → 偏好过滤 → 落库」，`dedupeKey = 主题:commandId`——同一指令不刷屏，换指令另开一条。模板文案把来源说出来：「用水 25.5 立方米（设备实测）」/「（按分区方案推算）」、「历时 20 分钟（设备实测）」/「（按回执时间推算）」，推不出用水量时直说「用水量未上报」。
  - 订阅主题由处理器注册表推导，加处理器即加订阅，无需改配置。
- **顺手修掉一个真实缺陷**：`buildMessageDraft` 之前是「`MESSAGE_TEMPLATES` 注册表 + 一段手写 switch」两套真相，switch 里只有 4 个分支，`ControlCommandTimeout`（`#95` 已注册）落到 `default` 返回 `null`——即 `#95` 的超时告警在真实链路上根本发不出来，只是当时的用例直连模板没走到这条分支。改为按 `isMessageTemplateTopic(topic)` 从 `MESSAGE_TEMPLATES[topic].render` 取渲染，注册即生效；`preference.spec.ts` 里写死的「主题数 = 4」同步改成 `MESSAGE_TEMPLATE_TOPICS.length` 推导。
- **封住人工造数据的口子**：`IRRIGATION_FINISHED` 只能由设备结单事件写入，`POST /api/v1/trace/records` 收到该事件直接 400「灌溉完成由设备结单事件写入，不支持人工补录」；前端把事件标签抽成 `utils` 的 `TRACE_EVENT_LABELS`，派生 `traceEventOptions`（筛选，含全部）与 `manualTraceEventOptions`（新增弹窗，剔除 `DEVICE_ONLY_EVENTS`），溯源页与农事档案页的下拉都由这两者渲染，不再各写一份 `<el-option>`。时间轴配色同步：处方、灌溉结单、采收归绿（success），不再写死「处方绿」。
- **用例**：`apps/control-service/test/irrigation-finished.spec.ts`（分区方案水量按 `waterVolumeOf` 现算断言、不写死立方米数；设备实测覆盖方案值且来源随之变 `DEVICE`；重复 DONE 不再入队；`traceId`/`producer`；FERTILIZATION 与 ESTOP 不推事件；无消息表时照常结单；缺事务句柄构造期抛错；陈旧版本 409 且 outbox 为空）；`sql-control-outbox.spec.ts` 增 `describe.runIf(DB_URL)` 的「DONE 与事件同一事务落库」（断言状态/版本、`control_outbox` 恰一条、`durationMin` 落在预期区间而非硬编码、重复 DONE 不翻倍，`finally` 按 trace_id 清理）；`trace-service/test/consumer.spec.ts`（入档字段、换 `eventId` 重投不重复建档、处方与结单并存）与 `http-chain.spec.ts`（人工补录 400 且列表为空）；`message-service/test/irrigation-finished-closure.spec.ts` 新文件 5 例（生成通知、实测与推算文案分开、未上报口径、按指令聚合、换指令另开 + 关闭偏好不落库）；`contracts/test/message-template.spec.ts` 补灌溉完成模板与主题清单第 6 项。**按交付口径未跑验证。**
- **仍留作待决**：~~施肥作业的实际用量回流（需要另一条载荷口径）~~（已做，见下一节 2026-11-12 施肥结单事件回流）；~~决策侧消费该事件做处方效果回流（`evaluateOutcome` 目前仍由调用方手工触发）~~（已做，见下一节「决策侧消费结单事件」：执行事实已落 `decision_prescription_executions`，`evaluateOutcome` 仍按人工时机触发）；~~未新增 `smoke-irrigation-finished` 脚本（演示库无真实设备，脚本只能自造回执）~~（已做：`pnpm smoke:receipt` 由脚本自己扮演设备网关领取与回执，把跃迁、消息表、事件日志与三本下游账串一遍，见 2026-11-12「回执链路端到端冒烟」一节；超时收口仍不在脚本内，理由同节写明）。

### 2026-11-12：控制指令页挂载测试（`views/device/Commands.vue`）

- **问题**：`#94`/`#95` 把回执状态机、超时收口、结单事件都落了服务端用例，但前端这张页一直是「只改不测」——下发/回执的二次确认、急停必须勾到位确认、`FAILED` 必填原因这三条与服务端同口径的拦截，全靠手工点。
- **新增 `apps/web/test/control-commands-view.spec.ts`**（真实 SFC 编译 + 真实 Vue 调度，走 `view-harness`）：默认分页取数、条件只在有值时下发（取消勾选后 `overdue` 键不出现）、重置清条件并回第一页、生命周期只铺已发生节点且失败收口写「失败」、标记下发走二次确认后重查、取消确认不发请求、接口失败不留忙态、回执默认状态跟随当前状态、急停未勾确认时 `receiptValid` 为假且 `submitReceipt` 不发请求（勾选后带 `result: { confirmed: true }`）、`FAILED` 空说明被拦下且说明文字去空格上送、无 `device:control` 时 `canControl` 为假。
- **顺手去重**：`trace-chain.spec.ts` 原先手抄了一份事件标签与配色映射（`IRRIGATION_FINISHED` 一加就漏），改为与页面同源——用 `evaluateTs` 取真实 `@/utils`。
- **口径说明**：harness 的 Element Plus 桩不渲染 `el-table-column` 的默认插槽，因此断言落在 `state`（computed 解包后的值）与被调用的 `controlApi` 上，不断言 DOM 文本；`@/utils` 一律取真实模块，不在测试里复制第二份映射。**按交付口径未跑验证。**

### 2026-11-12：施肥结单事件回流（`control.fertilization.finished`）

- **问题**：`#96` 的结单回流只覆盖灌溉。水肥机做施肥作业走的是同一条 `DONE` 回执链路，但事件口径说的是「灌了多少水」，当时明确「施肥不发这个事件」——于是施肥作业到底投了多少肥，指令表之后依旧没人知道。
- **契约**：新增主题 `ControlFertilizationFinished` 与 `FertilizationFinishedPayload{commandId, parcelId, deviceId, fertilizerKg?, fertilizerSource?, durationMin, durationSource, finishedAt}`。投肥量单位是千克（氮磷钾合计），与用水量分主题——把肥量记进用水账是最容易犯的错。`message-template.ts` 补 `fertilizationFinishedTemplate`（NOTICE/INFO，`dedupeKey = 主题:commandId`），并把灌溉与施肥共用的「时长文案」「用量来源文案」抽成 `durationText`/`amountSourceLabel`，两条主题的口径不会各写各的漂移开。
- **生产者**：`irrigation-finished.ts` → `command-finished.ts`（`git mv` 保留历史）。`FINISHED_TOPIC_BY_TYPE` 是唯一登记点（`IRRIGATION`/`FERTILIZATION` 两条，播种、除草、急停没有可核对的作业量所以不发事件）；`buildFinishedEvent(command, finishedAt, result)` 返回 `{topic, payload}` 或 `undefined`，`resolveFertilizerKg` 走设备 `result.fertilizerKg`（`DEVICE`）→ `buildIrrigationPlan({zones, recipe}).recipe.totalKg`（`PLAN`，配方千克/亩 × 分区面积合计）→ 都没有则缺省。`resolveWaterVolume` 仍然只喂 `zones`+`flowM3h` 给方案，**不**因为配方脏了就连带丢掉本来算得出来的用水量。
- **入队点**：`http.ts` 由 `status === "DONE" && type === "IRRIGATION"` 改为 `status === "DONE" ? buildFinishedEvent(...)`，`outbox.enqueue(tx, finished.topic, finished.payload, { traceId: "control-finished:<id>" })`——traceId 前缀随之从 `control-irrigation:` 通用化为 `control-finished:`，同事务、版本抢输不入队的约束不变。
- **消费闭环**：`trace-service` 补 `FERTILIZATION_EVENT = "FERTILIZATION_FINISHED"`（与 `IRRIGATION_EVENT`、`DEVICE_ONLY_EVENTS` 一起放 `repository.ts`），档案追溯码 `TR-FERT-<commandId>`，详情写「施氮磷钾合计 N 千克（设备实测/按配方与面积推算）」；`POST /trace/records` 改判 `DEVICE_ONLY_EVENTS.includes(event)`，两类作业完成档案都不接受人工补录。`message-service` 补 `@registerHandler(ControlFertilizationFinished)`。前端 `TRACE_EVENT_LABELS` 增「施肥完成」，`DEVICE_ONLY_EVENTS` 同步剔除，`getTraceEventType` 的 success 判定改为复用该列表而不是再写一遍事件名。
- **诚实口径**：处方自动下发的施肥指令参数里只有 `items`/`materialCode`/`dosage`（亩均用量），没有分区也没有面积，`resolveFertilizerKg` 算不出总投肥量，事件就干脆不带 `fertilizerKg` 字段，档案与消息直说「施肥量未上报」。这条路径有用例兜住，防止以后有人拿 `dosage` 乘个猜测面积补数。
- **用例**：`command-finished.spec.ts`（原 `irrigation-finished.spec.ts` 改名；新增投肥量 DEVICE/PLAN、脏配方与无分区缺省、施肥载荷不带 `waterVolume`、ESTOP/SEEDING 不组事件、施肥 DONE 只推施肥主题、重复 DONE 不翻倍、SQL 模式两类指令各一条同事务落库）；`trace-service/test/consumer.spec.ts` 新增施肥入档、实测/推算/未上报三种文案、同指令重投不重复建档；`http-chain.spec.ts` 的人工补录拒绝改为两类事件循环断言；`message-service/test/finished-closure.spec.ts`（原 `irrigation-finished-closure.spec.ts` 改名）新增施肥 describe；`contracts/test/message-template.spec.ts` 补施肥模板与主题清单第 7 项、跨主题同指令号去重键不互撞。**按交付口径未跑验证。**

### 2026-11-12：决策侧消费结单事件（处方执行回流 `decision_prescription_executions`）

- **问题**：`#96`/`#100` 之后，结单事件已经有生产者、有档案、有通知，唯独决策侧仍站在链路外面——处方留痕停在「建议发出去了」，`evaluateOutcome` 需要的执行事实只能由调用方手工喂参数。想知道「这张处方实际灌了多少水、由哪条指令执行」，服务端没有一张表答得上来。
- **契约**：`IrrigationFinishedPayload` 与 `FertilizationFinishedPayload` 各补可选 `prescriptionId`。来源是处方下发指令 `parameters.prescriptionId`（`control-service/consumer.ts` 早就把它写进指令参数），`command-finished.ts` 新增 `prescriptionIdOf`：非空字符串才带上（并 `trim`），空白/非字符串按「没有处方」处理——人工指令不该被伪造成某张处方的执行。
- **迁移 `034_decision_prescription_executions.sql`**：新表按处方留痕执行事实，`command_id` **唯一索引**是幂等锚点（中继重投、事件换 `eventId` 重放都只记一次），`water_volume`/`fertilizer_kg` 与各自 `*_source` 成对可空，`plan_type`/`duration_source` 用 CHECK 钉死口径。与 `decision_prescription_outcomes` 一致不带 `tenant_id`（决策留痕按处方归属，事件本身带租户）。**未应用到任何库**（按交付口径只在用户点名时迁移）。
- **仓储 `execution.repository.ts`**：`SqlExecutionRepository.record` 走 `INSERT … ON CONFLICT (command_id) DO NOTHING` 并以 `rowCount` 判定「首次留痕 / 重放」，重放返回 `null` 且**不覆盖**首次记录；`list({prescriptionId, plotCode, limit})` 与 `findByCommandId` 供接口与用例，内存实现同口径幂等。
- **消费者 `consumer.ts`**（新）：`DecisionEventConsumer` 注册两条结单主题，`createDecisionEventConsumer(executions, prescriptions, store, options)` 与 `trace-service` 同构（幂等前缀 `decision-service:idem:`、主题由处理器注册表推导）。`acceptFinishedPayload` 先校验 `commandId`/`deviceId`/`durationMin`/`finishedAt`/用量非负，再取处方标识：**没有处方标识直接跳过**（人工指令，不是漏记），有标识但处方查不到抛错（数据不一致要让人看见）。地块编码取处方留痕的 `plotCode`，指令参数改了也不跟着漂。
- **装配**：`main.ts` 把原先内联的 `new PgEventLogStore(client)` 提为共享 `store`，中继与消费者读同一份事件日志；`DECISION_CONSUMER_GROUP` / `DECISION_POLL_INTERVAL_MS`（默认 1000）与其余服务一致，关停顺序 `consumer.stop() → server.close() → relay.stop() → $disconnect()`。内存 HTTP 分支不动：接口仍可用，只是回流表是进程内实现，不假装跨进程闭环。
- **接口**：`GET /api/v1/decision/executions?prescriptionId=&plotCode=`（`decision:read`，分页窗口取满 200 再交给 `page()`，避免只拉一屏却报全量总数）。
- **仍不做**：不在消费时自动跑 `evaluateOutcome`——评估要作业后的实测含水率，设备回执里没有这个数，自动跑等于拿旧读数评估新作业。评估时机仍由调用方掌握，回流表只负责把执行事实备齐。
- **用例**：`decision-service/test/execution.spec.ts`（新，11 例：灌溉/施肥各记各的、人工指令跳过且无失败、同指令重投不覆盖首次留痕、用量缺省时来源字段一并留空、地块以处方为准、处方不存在与载荷非法分别失败、位点推进不重复、按处方查询、接口分页与过滤）；`sql-decision-repository.spec.ts` 增 `describe.runIf(DB_URL)` 的真实库幂等（需先应用迁移 034）；`control-service/test/command-finished.spec.ts` 增处方标识三条（处方指令带 id、人工指令不带、空白/非字符串/待 trim）。**按交付口径未跑验证。**

### 2026-11-12：演示库陈旧在途指令收口（`036_control_command_demo_closure.sql`）

- **问题**：`010` 的六条演示指令里五条停在 `QUEUED`/`SENT`，`031` 补回执时间戳时**故意不回填**（没有可信的下发时刻，编一个等于伪造设备上报）。`#95` 的收口任务上线后这变成真麻烦：SQL 模式下 `control-service` 一起来，`ControlReceiptSweeper` 就把这批演示行当「超时未回执」刷成 `FAILED`，并各推一条 `control.command.timeout` 进消息中心。演示数据不是真实事故，不该占用现场告警通道；当时文档里给的 workaround 是「不想动演示库就别启 HTTP 模式」，那是把功能开关当数据修复用，不成立。
- **迁移 `036_control_command_demo_closure.sql`**：一条 `UPDATE`，按运行时跃迁同样的写法落终态——`status = 'FAILED'`、`finished_at = now()`、`version = version + 1`（看板读到的形状与真实收口过的指令一致）。
  - **范围**：`id LIKE 'cmd-demo-%' AND status IN ('QUEUED','SENT','ACKED')`。前缀按 `010` 的演示编号约定派生，不手写五个 id 的清单（`010` 日后补种子不会被漏掉）；真实指令的 id 由服务生成，不带这一前缀，加上在途状态这道条件，现场数据一条也不会被误改。`status` 条件同时是幂等保证：第二次执行匹配不到任何行。
  - **留言分两种**：`SENT`/`ACKED` → 「指令已下发但设备从未回执」，`QUEUED` → 「指令入队后从未下发，设备未接收」，两者都写明「迁移 036 标记为失败（不是真实设备故障）」，后续开发照着排查不会走错路。文案由 `CASE status` 现取，不是逐行手填。
  - **不回填 `sent_at`/`acked_at`、不写 `result_json`**：`031` 的理由依旧成立，且运行时超时收口同样只改状态与留言——结果快照只有设备回执才会产生。`receipt_order_check` 允许这些列为 NULL，收口不违反时序约束。
  - **不投递事件**：迁移往 `control_outbox` 塞 `control.command.timeout` 等于给一批从没发生过的事故发消息，去重键按指令 id 唯一，消息中心会长期留着这五条没人认领的告警。运行时收口的「状态与事件同事务」约束是给真实设备链路准备的，不适用于数据修复。
- **未改代码**：收口任务、仓储、HTTP 一概不动。演示库收干净之后 `listOverdue` 对演示行返回空集，现场指令该收口照旧收口——这是数据侧补齐，不是把自动化关掉。
- **迁移状态**：**未应用到任何库**（按交付口径只在用户点名时迁移）。应用到演示库后那五条种子指令转为 `FAILED`，消息中心不新增告警。

### 2026-11-12：回执链路端到端冒烟（`scripts/smoke-command-receipt.mjs` + `pnpm smoke:receipt`）

- **问题**：`#94`/`#96`/`#100`/`#101` 每一笔都带用例，但全部跑在内存实现或假客户端上——「设备领取真的把 `sent_at` 写进了库」「结单事件真的被中继从 `control_outbox` 搬进 `event_log`」「档案、消息、执行回流三本账读的是同一条事件」这三件事从来没有一次性验过。`smoke:consumers` 只走到「指令入队」，之后再没人接手。
- **脚本**：拉起 decision / control / trace / message 四个真实进程（独立端口 3641–3644，`SERVICE_MODE=http` + `DB_URL`，`*_POLL_INTERVAL_MS`/`CONTROL_OUTBOX_RELAY_INTERVAL_MS` 调小），地块编码 `P-SMOKE-RECEIPT` 与规则 id 全程隔离，开头与 `finally` 都按 `plot_code` / `payload_json->>'parcelId'` / 规则 id 清理，可重复执行。等待一律走 `waitList`/`waitRows` 轮询断言，不靠固定 sleep。
- **验的东西**（九段，覆盖此前无人验证的接缝）：
  1. 处方下发 → 控制侧自动生成一灌一肥两条 `EVENT` 指令，`parameters.prescriptionId` 与处方一致，在途时间字段为空；
  2. `/device/dispatch` 推进 `QUEUED → SENT` 且 `version + 1`、`sentAt` 落库；重复领取幂等返回原记录；用 `/device/receipt` 报 `SENT` → 400 指路；
  3. `ACKED → DONE` 的 `ackedAt`/`finishedAt` 按 `031` 的时序约束真实递增；终态后迟到的 `ACKED` → 409；
  4. 结单事件：`control_outbox`（`trace_id = control-finished:<指令id>`）恰一条且 `published_at` 非空，`event_log` 同 `trace_id` 恰一条；重复 `DONE` 不翻倍、`version` 不动；
  5. 下游三本账同源：档案 `TR-IRR-<指令id>` 与消息中心通知都带上设备实测的同一个 `waterVolume`；`GET /decision/executions?prescriptionId=` 出现该指令的行，`waterVolumeSource=DEVICE`；
  6. 处方下发的施肥指令（只有明细、没有分区与配比）结单后事件**不带** `fertilizerKg`，`durationSource=RUNTIME`，档案与通知都写「施肥量未上报」，执行回流行的 `fertilizerKg` 为 `null`——把「不编数」这条口径钉在真实链路上；
  7. 人工施肥指令（`recipe` + `zones`）现算出 `PLAN` 投肥量，脚本从事件里取那个数去核对档案与通知的文案（不重抄配方×面积公式），并断言它**不进**处方执行回流（人工指令无处方标识）；缺 `x-confirm-action` 的头 → 409；
  8. 急停：没有 `result.confirmed=true` 的 `DONE` → 400，带上才结单；`ESTOP` 不发结单事件（`control_outbox` 按 `commandId` 计数为 0）；终态指令 `overdue=false` 且不带 `pendingMin`；
  9. 台账口径：`pending=true` 在本地块收口后为空集，库内分组只剩 `DONE`。
- **明确不验超时收口**：`ControlReceiptSweeper` 的候选查询是跨租户全表的 `status IN ('QUEUED','SENT','ACKED')`，为在这轮里看到收口而调小 `CONTROL_RECEIPT_TIMEOUT_MIN`，会连带把演示库里别人正在途的指令刷成 `FAILED` 并各推一条告警——冒烟脚本不该有这种副作用。该路径由 `receipt-sweeper.spec.ts` 与 `sql-control-outbox.spec.ts` 覆盖，脚本头部注释写明原因。
- **依赖**：迁移 031（回执列与时序 CHECK）、033（`control_outbox`）、034（执行回流表）。未应用时对应语句直接报错、脚本 FAIL 退出，不做「缺表就跳过」的粉饰。
- **状态**：迁移 031–036 **已于 2026-11-12 应用到演示库 `agri`**；`pnpm run build`（`tsc -b`）、全量 `vitest`（618 用例）与 `smoke:receipt`/`smoke:events`/`smoke:consumers` 同日跑过，脚本 `SMOKE PASS`。

### 2026-11-12：抹平双模行为差异（内存仓储 ↔ SQL 仓储）

- **为什么值得做**：服务在无 `DB_URL` 时走 `InMemory*Repository`，这条路径不是只有单测在跑——本机起服务、演示沙箱、`*_REPOSITORY_MODE=memory` 部署都用它。每一处「SQL 有、内存没有」的行为都是现场可达的坑，而且两套部署对同一个请求给出不同答复时，排查会先怀疑设备与网络。
- **按差异类型逐轴扫，而不是逐文件改**（覆盖 telemetry / iot / message / auth / platform / finance / trace / weather / decision / plot / operation 共 12 个服务）：
  - **排序**：SQL 有 `ORDER BY`，内存靠插入顺序。回填的历史行一进内存就翻页错位，同一页两套模式拿到不同的行。全部补齐同口径比较（`created_at DESC`、`finished_at DESC, id DESC`、编码字典序等）。
  - **关键字检索**：SQL 侧 `ILIKE '%x%'` 把 `%` `_` 当通配、内存侧逐字段 `includes`，同一个词两边命中不同。收敛到 `packages/shared/src/utils.ts` 的 `likePattern`（转义 `\ % _`）与 `keywordHits`（逐字段大小写不敏感包含）——**语义只有一份权威**，不再每个仓储抄一遍。
  - **建档只写 INSERT 认的列**：内存 `create` 照单全收调用方塞来的 `version`/`status`/`sentAt`/`read`/`handled`，能凭空铺出「已完成」「已读」的记录；SQL 模式把这些留给默认值。改为同口径（版本从 1 起算、新任务恒 `PENDING`、已读/已处理一律 false、回执时间戳只由跃迁写入）。
  - **`ON CONFLICT` 语义**：`trace` 与 telemetry 阈值规则的 SQL 侧冲突后保留**原有行的 id**（`ON CONFLICT (metric, plot_code, level) DO UPDATE`），内存侧整行替换会换掉 id，前端下一步按 id 操作就 404。SQL 改 `RETURNING` 回读、内存改「只覆盖可更新字段」。
  - **引用逃逸**：内存方法把存进去的对象直接交出去，调用方改一下返回值就等于改库。出入双向 `structuredClone`。
  - **边界校验**：SQL 靠 CHECK 拒绝、内存照收的行为，一律提到 HTTP 入口判定（回执时刻倒流、财务收支类型与金额），两套部署都回 400——放库里判会变成「SQL 模式 500、内存模式 200」。天气预警 `deactivate` 补 `AND active = TRUE`，重复下架不再报成功。
  - **演示种子**：`operation-service` 内存 `demoTasks` 补齐 `scheduledEndAt` 与 `assigneeName`，与迁移 `030` 同列同值。
- **抹不平的那条**：共享事件总线就是 `event_log` 表本身，无数据库部署里没有任何跨进程事件通道，内存模式的 `TaskCompleted` 永远发不出去。结论是**需要事件链路的部署必须配 `DB_URL`**，不做内存版伪总线（那等于造一套只对演示生效的第二事件系统）。
- **新增用例**：控制指令「回执时刻不许倒流」——早于下发时刻的 `ACKED`、早于上一次推进的 `FAILED` 都 400，且指令留在原状态不被改写；`@agri/shared` 的 `likePattern`/`keywordHits` 直接单测（通配符转义、跨字段不串味、大小写不敏感）——双模一致性不再靠「两边各测一遍」，而是靠两边引用同一个函数。

### 2026-11-12：地块合并要求相邻（`merge.geometry.ts` + `PLOT-409-003`）

- **问题**：`#83` 的合并边界取源地块顶点凸包，凸包只在成员地块首尾相接时才等于真并集。当时把「选中互不相邻的地块会框进中间空地」写成口径注释加前端警示，让操作人事后复核——本轮按用户要求改成服务端硬校验：不相邻就不给合。2026-11-11 那次真实复验留下的证据还在（两块合计 152.54 亩、凸包 199.63 亩，差额 47 亩是别人的田），这种事事后复核追不回来。
- **判定口径**（`apps/plot-service/src/merge.geometry.ts`）：两个外环算相邻 = 边严格相交 **或** 一块整块套在另一块里 **或** 边界间隙不超过容差。共边、角对角、手绘错开一两米都算相邻。地块对先按两环重心投影到等距圆柱平面（米），常数与 `packages/shared/src/area.ts` 的面积口径、`infra-line.repository.ts` 的长度估算同源；田间尺度误差可忽略，更高精度应改用 PostGIS 的 `ST_Touches`/`ST_DWithin`。
- **连通而不是逐对相邻**：合并要的是「这批地连成一片」，所以按相邻关系做 BFS 分组（`adjacencyGroups`），结果只有一组才放行。A-B、B-C 相接而 A 与 C 隔着 B 的串可以合并；只选 A 与 C 会被拒。
- **容差可配**：`PLOT_MERGE_ADJACENCY_M`（默认 5 米，`.env.example` 已登记）。配成 0 表示必须严格共边；非法值（`abc`、负数）回落默认，免得配错之后相邻校验静默退化成「全部通过」。
- **拒绝的形状**：`ConflictError` → 409 `PLOT-409-003`，文案直接回显分成几组（`…：编码A、编码B ｜ 编码C`），操作人一眼看出是「两块各不相干」而不是「差一点没接上」。校验在建档事务之前，被拒不落半块、不留半条事件（用例断言 `plot_records` 与 `plot_outbox` 均无新增）。
- **顺带修掉一个真 bug**：`mergePlots` 的 `input.parcelName?.trim() !== "" ? input.parcelName!.trim() : …` 在**不传名称**时条件恒真、随即对 `undefined` 调 `.trim()` 抛错，被 HTTP 兜底成 400。前端弹窗的占位文案写着「默认沿用「××」」，也就是留空名称的合并从来没成功过——`#83` 的用例每次都显式传名称，这条继承分支没人走过。改为 `input.parcelName?.trim() ? … : first.parcelName`，并让新用例走留空路径断言沿用首块名称。
- **前端**：`plot/List.vue` 合并弹窗的警示由「凸包可能框进空地，事后复核」改为「必须相邻，服务端会拒并提示分成几组」；409 的文案由 `utils/request.ts` 的统一拦截器弹 `ElMessage.error`，页面不重复处理。容差数值不写进前端文案（权威在服务端配置，写了就会漂移）。
- **用例**：`merge-split.spec.ts` 由 7 个扩到 12 个——隔着空地 409 且零写入、串连三块放行（两端单独选仍 409）、容差 0/默认两种配置下同一对地块结论相反，外加 `相邻判定` 单测块覆盖共边/交叉/内含/留缝/退化环与分组扩散顺序。

### 2026-11-12：农事任务软删除（迁移 `037` + `DELETE /farm-tasks/:id`）

- **问题**：`operation_tasks` 是唯一没有 `deleted_at` 的业务台账——地块（`001`）、片区（`009`）、管线（`024`）、种植季（`026`）都有，平台里「删除」因此有两种含义。而且任务服务压根没有删除接口，要清理一条误建的任务只能直连库 `DELETE FROM operation_tasks`，计划窗口、负责人、作业结果连同这行一起消失，事后无从辨别它曾经存在过（`#91` 那轮的冒烟清理就是硬删）。
- **归档口径**：`remove(tenantId, id, deletedAt)` 只盖 `deleted_at`，**不改 `status`、不 bump `version`**。「还在不在册」与「这次作业走到哪一步」是两件事，历史行的状态与乐观锁基线仍按归档前最后一次跃迁读；已入队未投递的完成事件也不受影响（`operation_outbox.task_id` 的外键指向的行还在表里，中继照常投递，用例断言归档后 `completedEvents` 数量不变）。
- **读路径全部过滤**：`page` / `find` 一律带 `deleted_at IS NULL`，`transition` 的 UPDATE 与内存版跃迁同样拦掉已归档行——归档任务不能再来一次状态流转。HTTP 侧 `DELETE /api/v1/farm-tasks/:id` 复用详情路由的正则，返回归档快照（含 `deletedAt`），删不到（不存在 / 已归档 / 跨租户）统一 404「任务不存在」，重复删除没有第二次归档。权限沿用前缀映射，非 GET 走 `operation:write`，网关无需改动。
- **不校验状态**：进行中（`RUNNING`）的任务同样可以归档。地块软删也不校验名下有没有在途作业，平台的「删除」只表达「不再在册」；真要放弃一次作业用的是「取消」（`CANCELLED`，留 `cancelled_at`），那才是业务语义上的中止。
- **顺带抹平一处双模差异**：任务关键词此前两边都用「`name` 拼空格拼 `plot_code` 再找」，SQL 侧是 `strpos(lower(name || ' ' || plot_code), …)`，内存侧是模板串 `includes`。两套模式彼此一致，却与 `#107` 立起来的唯一口径（`keywordHits` 逐字段字面量命中 / SQL 侧 `ILIKE` + `likePattern` 转义）相悖，跨字段拼接会造出假命中——「灌溉 / P-0001」这条任务能被关键词「溉 P-0001」搜出来。本轮按其余六个服务的口径改掉，并在两套用例里各留一条断言。
- **不加 `deleted_by`**：全平台还没有任何表用这一列，操作人只在带留痕的地块变更历史里体现。任务侧没有留痕表，单独立一列只会造出「有列但没人写」的下一处口径分裂。
- **前端**：`farm/Task.vue` 操作列补真实「删除」按钮（确认框写清是归档、台账里仍可回查），走新增的 `operationApi.deleteTask`；`request.ts` 拦截器负责失败提示，页面只在 404 分支刷新列表让对方视角的结果呈现。
- **迁移与验证**：`037_operation_task_soft_delete.sql`（加列 + 与 `plot_records` 同口径的部分索引 `WHERE deleted_at IS NULL`）已应用到演示库；`tsc -b apps/operation-service` 通过，内存模式 `http.spec.ts` 18 项（新增 3 项：归档语义、租户隔离、不重写完成事件）与关键词逐字段全绿，`DB_URL` 下 `sql-task-repository.spec.ts` 2 项全绿（SQL 侧新增归档后读不到 / 行仍在库里且 `status`、`version` 未变 / 重复归档与跃迁均拒 / 关键词逐字段）。

### 2026-11-12：现场硬件协议（Modbus TCP 主站 + 台账绑定 + 网关闭环 + `pnpm smoke:protocol`）

- **问题**：`#94` 之后回执链路是通的，但整条链路只有一个方向——平台等设备来 `POST /control/device/dispatch|receipt`。现场真正在用的泵阀与水肥机是 Modbus TCP 从站：主站问、从站答，从站不会主动连平台，也不会自己回调。于是「真实设备闭环」的缺口不在回执语义上，而在**没人开口问设备**（`#110` 的「7 添加真实硬件协议」）。本轮把主站这一侧做实，从协议编解码一直做到端到端冒烟。
- **`#111` 协议层**（`apps/iot-service/src/modbus-tcp.ts`）：MBAP 头（事务 2 + 协议标识 2 + 长度 2 + 单元标识 1）组帧与定界，FC01/FC02 位读、FC03/FC04 寄存器读、FC05/FC06/FC0F/FC10 写，异常响应（`功能码|0x80` + 异常码）转 `ModbusException`；长度字段都不写死，寄存器/线圈数量与字节数按请求现算，32 位量由两个 16 位寄存器按剖面字序（HIGH_FIRST=ABCD / LOW_FIRST=CDAB）拼。`ModbusTcpClient` 是**长连接**：一个接入地址一条 socket，事务标识递增复用，超时/断连只断开这一条并让下次请求重连，且每个待决事务记住自己发在哪条连接上——旧连接的 `close` 事件不会误伤重连后的新事务。连接建立本身也有超时（现场常见「IP 通但端口没人听」，SYN 石沉大海不能把整轮网关挂住）。
- **`#112` 台账**（迁移 `038` + `device-binding.ts`）：`devices` 补 `protocol` 与 `binding` JSONB，CHECK 保证协议与绑定**同生同灭**；点位表 `MODBUS_PROFILES`（启停线圈、运行/故障离散输入、累计计量寄存器 + 字序 + 倍率 + 单位）按设备类型划定适用范围。**反馈读 FC02 离散输入而不是 FC01 线圈**：刚写下去的线圈镜像会被当成「设备动了」，只读端子侧的独立输入才判得出真实到位。
- **`#113` 队列**：`GET /api/v1/control/device/pending?deviceId=` 按「最老优先」返回该设备的在途指令，走的是设备通道同一套身份口径（`DEVICE_CALLBACK_TOKEN` 或可信头），网关不新增特权路径。
- **`#114` 网关**（`field-gateway.ts`，`FIELD_GATEWAY_ENABLED=1` 才启动，默认关）：轮询现场协议设备 → 领指令 → 写线圈 → 读故障输入 → 报 `ACKED`；下一轮起按执行包络判收口，够了关线圈、读末次表计并结单，`result` 里带上实测作业量。三条硬口径：① 「开多久、开到多少」只认入队时控制侧按分区现算的 `parameters.plan` 或显式 `durationMin`，两者都算不出就在**领取之前**判 `FAILED`（把阀门开到一个没人规定的时刻再收更危险），所以处方自动指令（参数是 `items`、没有分区）目前现场网关不执行；② 有累计寄存器时上报**作业期间的增量**，网关重启丢掉基线就只报时长，绝不拿累计读数冒充本轮用量；③ 故障输入置位先把线圈收回位再报失败（`startJob` 这一分支是冒烟时发现的真缺口——原来只报 `FAILED` 不关线圈，等于给现场留一个挂在打开位的阀门）。急停反过来：只写停线圈，**运行反馈消失**才允许 `DONE` 且带 `confirmed: true`。
- **`#115` 接入目录**（`GET /api/v1/devices/field-access`）：协议清单（含 `requiresBinding`）、剖面清单（含 `applicableTypes`、计量单位与寄存器）、端口/单元标识/超时缺省值由服务端一份目录给出，前端配置弹窗只渲染它——设备管理页此前把 Modbus 常量抄了一份，目录一改就会漂移。弹窗按目录出下拉、按设备类型过滤剖面、端口等三项留空就交回服务端补缺省（提交时直接不带键），协议切回回调式时把绑定清成 `null`；`requiresBinding` 读目录字段，不再在前端按协议名猜。路由顺序上这条固定路径必须排在 `devices/([^/]+)` 之前，否则被当成设备 id。
- **`#116` 端到端冒烟**（`scripts/smoke-device-protocol.mjs` + `pnpm smoke:protocol`）：单测里的网关用的是注入的假客户端，报文帧、socket、长连接与「主站问、从站答」的时序都验不到。冒烟另起一个**独立实现**的假从站（自己按 MBAP/PDU 组帧，不复用平台侧编解码，否则两边同错就测不出来；点位地址与字序仍取自服务端剖面表，避免脚本抄一份点位表），真实 TCP、真实两个服务进程、真实演示库跑八段：目录形状与缺省协议是回调式（存量台账不受影响）→ 缺绑定/空地址/剖面不匹配三种 400 → 只给地址与剖面时端口·单元标识·超时按目录补齐 → 协议⇄绑定同生同灭 → 灌溉指令 `QUEUED→SENT→ACKED→DONE`（线圈恰好「开一次关一次」、单元标识到位、回执量与从站寄存器读数差逐位相等且远小于累计读数、`result_json` 与时间列落库、`control.irrigation.finished` 带 `waterVolumeSource: "DEVICE"` 进 `control_outbox` 与 `event_log`）→ 无包络指令 `FAILED` 且**零**线圈写入 → 急停靠反馈消失结单且全链零结单事件 → 故障输入 `FAILED` 且最后一次写入是关线圈 → 回调式设备的指令留在队列、从站零写入。收尾只允许可识别的那一条非终态指令（回调设备那条本来就该等它自己认领）。
- **冒烟自身的两个坑**（都是真缺陷，不是脚本噪声）：`try` 开头第一段就问目录接口，而服务是在目录断言之后才 spawn——顺序改为先起服务再问目录；缺省值用例与回调用例复用了同一个设备编号，第二个 `POST` 会 409，拆成 `DZ-SMOKE-PROTOCOL-DEFAULTS` 并纳入清理清单。另一处挂死：从站 `server.close()` 的回调要等所有连接结束，而网关是长连接、脚本 `finally` 因此永远 await——改为先停止接听再掐断在用的 socket，并把「杀服务进程」提到关从站之前。

### 2026-11-13：任务归档可见性 + 合并凸包差额回显 + 处方执行包络（`#117`~`#119`）

- **`#117` 归档可见性**：`037` 把删除改成归档后读路径一律 `deleted_at IS NULL`，归档行只能直连库回查——软删的「可追溯」在前端等于不存在。本轮补的是**可见性**，不放宽任何写口径：
  - `TaskQuery.archived` 三态 `NONE|ONLY|ALL`（`TASK_ARCHIVE_FILTERS`），缺省 `NONE` 与旧行为逐位一致；SQL 侧条件**同时进 count 与分页查询**（只改分页会让总数与页内行数各算一套），内存侧同一谓词。
  - `find(tenantId, id, includeArchived?)` 只给详情回查用；`transition` 与 `remove` 仍带 `deleted_at IS NULL`，归档行不能跃迁、不能二次归档。HTTP 详情要显式 `includeArchived=true`，状态跃迁路由仍走两参 `find`。
  - 前端 `farm/Task.vue`：归档状态下拉（在册/已归档/全部）、状态列加「已归档」标签、`archived !== 'NONE'` 时多出「归档时间」列、详情弹窗补归档时刻；**归档行不给开始/完成/取消/删除按钮**（服务端必 404，给了就是假按钮），删除确认文案改为「可用「归档状态=已归档」回查」。`FarmTask.deletedAt`、`FarmTaskQuery.archived`、`operationApi.getTasks/getTask` 同步。
  - **刻意不用 `includeDeleted` 这种布尔开关**：全平台此前没有该先例，而布尔表达不了「只看已归档」，服务端分页与总数会被迫各算一套。
- **`#118` 合并凸包差额回显**：`#108` 挡住了互不相邻的合并，但**连成一片而整体凹形**的地块凸包照样吞中间空地，此前只在留痕里给合并后面积，操作人提交前看不到会多计多少。
  - `PlotService.previewMerge` + `POST /api/v1/plots/merge-preview`（排在 `/plots/:code` 之前）：与 `mergePlots` 共用抽出的私有 `mergeGeometry`（相邻分组 + 凸包 + `polygonAreaMu`/`roundAreaMu`），**只算不写**，预演与落库因此不可能各算一套。
  - 回显 `sourceAreaMu`（源台账面积之和）/ `hullAreaMu`（凸包现算）/ `deltaMu`（差额）/ `adjacent` / `groups` / `toleranceM` / `geom`。预演**不抛不相邻**，如实回分组——要在提交前就看见「哪几块各自成团」，而不是点了才吃 409。
  - 前端合并弹窗打开即预演，三行数字 + 凹形提示（「凸包会把中间 X 亩空地一并圈进新台账，合并后面积以此为准，不接受手填」）；不相邻或顶点不足时禁用提交（`mergeBlocked`）。差额由台账和与凸包现算值相减，没有任何手填入口。
- **`#119` 处方指令的执行包络**：`#114` 的边界①「处方自动指令现场网关不执行」根因有两处，本轮都补：
  - **入队侧漏算包络**：`executionPlanOf` 此前只在 HTTP 入队路径调用，事件消费直接 `commands.create`，参数只有 `items`。现在 `buildCommand` 用**同一个** `executionPlanOf` 现算 `parameters.plan`——一个公式两个调用点。
  - **处方侧缺面积**：`PrescriptionIssuedPayload` 补可选 `areaMu`，由 `decision-service` 生成处方时经新增 `fetchPlotArea`（`GET /api/v1/plots/:code`，透传身份头、2 秒超时、失败即缺测）从地块台账取，`PLOT_SERVICE_URL` 缺省沿用网关既有配置 `http://127.0.0.1:3002`；留痕 `inputs.areaMuSource: "plot"|"missing"`。**不接受请求体自报面积**——它会被换算成阀门开启时长与计划水量。
  - **能推的才推**：`prescriptionExecution` 只在「单条灌溉明细 + 台账面积 > 0 + 定额在 0~100 毫米」时给出 `zones`（`zoneCode` 取明细 `gridCode`，缺省回落地块编码），其余写 `envelopeBlocked` 说明原因：施肥缺灌水定额与料液密度、多明细缺分区面积分摊口径、面积缺测、定额越界。越限自动补灌同样标注（只有含水率与阈值，没有定额权威值）。
  - **网关照实回执**：`field-gateway.ts` 无包络分支把 `parameters.envelopeBlocked` 原样作为 `FAILED` 留言回给台账，不再是一句笼统的「不猜该开多久」；仍然是**领取之前**判失败、零线圈写入。
  - **连带口径校正**：单条灌溉处方指令现在有 `plan`，结单事件能按 `PLAN` 现算用水量（施肥千克数仍缺氮磷钾配比，照旧留空），`command-finished.ts` 与 README 里「处方自动指令没有分区」的旧表述同步改掉。
- **未跑验证**：按长期交付口径，本轮不跑单测 / `tsc -b` / 构建 / 冒烟 / 浏览器实操，也不重建或重新部署镜像；本轮无新迁移，未动演示库。

### 2026-11-13（续）：任务变更历史留痕（迁移 `039`）

- **问题**：`037` 把任务删除改成归档后，任务侧仍只有 `deleted_at` 一个时间戳——建档、状态跃迁、归档都没有「谁动的」。地块有 `plot_change_logs` 承担这个职责，任务没有，于是归档之后连「谁在什么时候归的档」都答不上来（原待决项）。
- **迁移 `039_operation_task_change_logs.sql`**：新表 `operation_task_change_logs` 追加式留痕，动作 `CREATE`（建档）/ `TRANSITION`（状态跃迁）/ `ARCHIVE`（归档）。**不建外键**：`task_id` 是纯文本引用，与 `plot_change_logs.parcel_code` 同一处理——任务归档后历史仍需留存在案，物理清理任务行时留痕不受影响（也不让外键把历史行一起带走）。`actor` 取网关注入的 `x-user-id`，系统内部触发记 `system`，与地块留痕同一口径。历史从本迁移起记录，**不回补**存量任务（过去的轨迹无从追溯，伪造会污染审计）。
- **仓储 `task-change-log.repository.ts`**：`SqlTaskChangeLogRepository` / `InMemoryTaskChangeLogRepository` 双模，`append` 追加、`listByTask` 按时间倒序；留痕是审计对象，不提供更新/删除接口。
- **写入点与事务口径**：`TaskRepository` 的 `create` / `transition` / `remove` 增加可选 `actor` / `traceId`，并在**同一条 SQL 语句**里完成状态/时间更新与留痕插入（`create`、`transition`、`remove` 均用 CTE），保证「任务变了」与「历史记了」要么同时成立、要么都不发生，不出现「任务建了、历史没记」的审计缺口。幂等重放（重复置同一状态）沿用旧口径直接回读，不重复写留痕。
- **接口与前端**：`GET /api/v1/farm-tasks/:id/history` 返回该任务变更历史，**归档任务也可回查**（留痕不随 `deleted_at` 过滤）；`farm/Task.vue` 详情弹窗新增「操作历史」区块（动作标签 + 摘要 + 操作人 + 时间），历史取数失败只让该区块显示空态，不阻断任务详情。
- **测试**：`sql-task-repository.spec.ts` 增留痕清理与断言（建档 `CREATE`、跃迁 `TRANSITION`、归档 `ARCHIVE`，归档后仍可回查），`http.spec.ts` 增一条「建档/流转/归档各留痕且 actor 取 `x-user-id`」用例。**按长期口径本轮未跑验证。**

### 2026-11-13（续）：凹形合并的手工改边界入口

- **问题**：凹形地块合并时，凸包会把中间空地圈进新台账，`mergePreview` 的 `deltaMu` 已让这个差额可见；但合并成功后只弹一句成功提示并刷新列表，操作人没有直接改合并后边界的入口——要改得自己回列表找新编码、进详情、再点编辑，那一步正是缺失的。
- **能力其实已具备**：地块编辑页 `plot/Edit.vue` 对已有地块本就支持重画边界（从服务端边界解析成可编辑坐标，提交走 `PUT /api/v1/plots/:code` 带 `geom`，面积由前端按同一 `polygonAreaMu` 算法现算后随请求落库），后端不重算、不漂移。缺的只是**合并流程到编辑页的衔接**。
- **入口**：`plot/List.vue` 的合并提交，在预演显示凹形差额（`deltaMu > 0`）时，成功提示改为确认框，主按钮「编辑合并后边界」直接跳到新地块的 `/plot/edit/:parcelCode`；取消/关闭则留在列表刷新。无差额时维持原成功提示，不打扰。预演文案同步改为引导「合并成功后可手工修改合并后边界」。
- **口径不变**：合并边界仍默认取源地块凸包、面积按合并几何现算；手工改边界只在合并完成后经通用编辑页进行，仍按「面积由边界唯一确定」落库。不新增后端接口、不改合并语义。
- **测试**：`plot-split-view.spec.ts` 既有的 `plotApi.merge` 线格式断言不受影响；本轮未新增前端用例。**按长期口径本轮未跑验证。**

### 2026-11-13（续）：重建并部署镜像（用户点名，含构建暴露的类型修复）

- **触发**：用户点名「重建，部署镜像」，覆盖长期口径中「不再重建/部署 `app`、`edge` 镜像」的约束。
- **构建暴露两处类型错误**（长期口径不跑类型检查，此前未暴露）：
  - `operation-service/src/task.repository.ts`：`TaskChangeLog.traceId` 在 `exactOptionalPropertyTypes` 下是「可选但类型为 `string`」，`create`/`remove` 里显式传 `traceId: string | undefined` 直接报错。改为条件展开 `...(traceId === undefined ? {} : { traceId })`，与同文件其它可选字段一致；`transition` 的 `traceId` 本就必传，未改。
  - `web/src/views/plot/List.vue`：合并分组提示的 `map((group) => …)` 中 `group` 隐式 `any`（vue-tsc 报 TS7006，属合并预演那轮积压）；标注为 `string[]`。另本轮新增的 `ElMessageBox.confirm` 误用了 Element Plus 不存在的 `confirmButtonPosition` 属性（TS2769），已移除。
- **构建**：`docker-compose -f infra/docker-compose.yml --profile app build`，后端 `tsc -b`、前端 `vue-tsc -b && vite build`（2334 模块）全部通过，产出 `agri-platform:local` 与 `agri-platform-edge:local`。中途运行镜像 `pnpm install --prod` 因网络 `ECONNRESET` 失败一次，重试后通过，属网络抖动，非代码问题。
- **部署**：`docker-compose -f infra/docker-compose.yml --profile app up -d`，`app`/`edge`/`postgres`/`minio` 四容器全部 Up，`app` healthy。app 容器启动按既定 CMD 执行幂等迁移，**迁移 039（`operation_task_change_logs`）随本次部署应用**。
- **验证（产物级）**：edge `http://localhost/healthz` 与 `https://localhost/healthz` 均 200；前端首页 200 且引用最新构建产物；app 容器内 `:8080/health` 返回 `gateway status: ok`；经 edge 访问 `/api/v1/plots` 返回 401 `GATEWAY-401`（鉴权链路生效）；postgres 中 `operation_task_change_logs` 表存在。
- **说明**：两处类型错误是部署流程暴露的真实缺陷，属必要修复，已与本次改动一并提交。

### 2026-11-13（续）：现场协议网关开关接入 compose 与演示库 QUEUED 收口核实

- **现场网关开关接入 compose**：进度文档「现场网关的已知边界」里记着"部署编排里 `app` 容器目前没打开它——要不要在 compose 里给现场环境加这个开关，等真实设备到位再定"。本轮按自主推进补上：`infra/docker-compose.yml` 的 `app` 服务 `environment:` 增加 `FIELD_GATEWAY_ENABLED: ${FIELD_GATEWAY_ENABLED:-}`。服务端语义是 `apps/iot-service/src/main.ts` 里只控制现场协议网关是否启动（`gatewayEnabled ? new FieldGateway(...) : undefined`），不影响服务本身；开关留空时与接入前行为一致（默认关，不常驻轮询），现场设备到位、凭证就绪后再置 1 启用（`scripts/smoke-device-protocol.mjs` 冒烟现场网关时已显式设 1）。compose 改动经 `docker-compose config` 校验通过。
- **演示库 QUEUED 收口核实**：点名处理「演示库 agri 的 22 行 QUEUED 待删行（控制服务会扫成 FAILED 并告警）」遗留。执行前先核对演示库现状：`control_commands` 当前 31 行，状态分布全部为 `FAILED`（含 036 收口过的演示指令与现场指令），**已无 QUEUED/SENT/ACKED**。该 22 行 QUEUED 遗留已在收口任务上线后被处理（已落到终态 FAILED），无待收口行，故不新写迁移、不动演示库数据。

### 2026-11-13（续）：交付验收推进（备份/恢复演练 + 双人复核记录）

- **备份/恢复演练（用户点名 D-1）**：对演示库 `agri` 做 `pg_dump -Fc` 备份 → `docker cp` 取出 → `pg_restore` 恢复到新建测试库 `agri_restore_test` → 基线比对 → 清理。结果：备份文件 218965 字节；备份前基线 `control_commands=28`、`plot_records=27`、`plot_change_logs=16`、`event_log.max(seq)=116`，恢复后**逐项一致**，测试库与备份文件已删除，回滚链路可用。演练中修正两处操作口径：备份须在容器内写文件再 `docker cp`（宿主路径在容器内无效），位点列用 `event_log.seq`（该表无 `id` 列）。
- **双人复核记录（用户点名 D-3）**：新增 `DUAL_REVIEW_RECORD.md`，登记本轮六项关键改动（迁移 039、凹形合并入口、处方包络、类型修复、compose 网关开关、文档同步）的复核对象与复核要点。第一复核人（本会话）已逐项自查并填结论；**第二复核人确认栏留空待填**，不代填、不臆造第二人结论。
- **未跑验证**：按长期口径，本节为交付验收流程推进，未跑单测 / `tsc -b` / 构建 / 冒烟 / 浏览器实操；备份/恢复为真实执行，双人复核需第二人确认。

### 2026-11-14：系统备份与恢复功能

- **能力**：新增系统级备份/恢复脚本，覆盖**代码 + 数据库 + 配置**，附清单与保留策略，把此前手工 `pg_dump` 的交付演练流程固化为可复用能力。
- **备份 `scripts/backup-system.mjs`**：
  - 代码：`git archive` 导出当前提交为 `code-<short>.tar.gz`，并记录提交号/分支/脏工作区标记。**未提交改动不在代码包内**，属刻意口径。
  - 数据库：`pg_dump -Fc`，优先用本机 `pg_dump`，本机没有时回退 `docker compose -f infra/docker-compose.yml exec -T postgres pg_dump`（app 镜像内无 pg 客户端，数据库在 postgres 容器内）。
  - 配置：默认打包 `.env.example` 等；`--include-secrets` 才附带 `.env` 与 `ed25519-private.pem`。
  - 产物落 `BACKUP_DIR`（默认 `backups/`）下 `<时间戳>` 目录，附 `manifest.json`（提交号、分片、大小、sha256、库名与模式）；按 `BACKUP_KEEP`（默认 10）清理旧份。
  - 支持 `--db-only` / `--code-only` / `--list` / `--keep` / `--dir` / `--tag`。
- **恢复 `scripts/restore-system.mjs`**：`--list` 列备份；`--from <id>` 从清单定位备份；`--only code` 解压代码到 `--target`，`--only db` 用 `pg_restore`（本机优先，否则容器）恢复到 `--db` 指定库。
- **接入**：`package.json` 增加 `pnpm backup:system` / `pnpm restore:system`；`.env.example` 增加 `BACKUP_DIR` / `BACKUP_KEEP`；README 新增「七、备份与恢复」，原「七、注意事项」顺延为「八」；`infra/README.md` 补充容器化部署下的执行口径。
- **脚本不参与 `tsc -b`**：`scripts/*.mjs` 为纯运维脚本，未纳入根 `tsconfig.json` 工程引用。
- **未跑验证**：按长期口径，本轮未跑单测 / `tsc -b` / 构建 / 冒烟 / 浏览器实操；脚本为新增，建议后续在真实环境用 `pnpm backup:system -- --db-only` 做一次实跑核验。
- **前端界面（本轮新增）**：platform-service 新增备份接口（清单 / 触发 / 详情 / 删除 / 恢复），网关与服务侧按 `system:backup` 权限拦截；前端新增「系统备份」页面与导航入口，可在界面触发备份、查看清单与恢复。容器内代码备份在无 Git 时回退工作区打包，数据库备份由镜像内置 `postgresql-client` 提供 `pg_dump/pg_restore`，备份目录经 compose 挂载到宿主机 `backups/`。

### 2026-11-17：项目规则体系建设与需求差距审计

- **规则体系**：新建 `.qoder/rules/` 五个指令型规则文件（`project.md` always_on 全局共识；`backend-service.md` / `database.md` / `frontend-web.md` 按路径 glob 加载；`testing.md` model_decision 触发），把散落在记忆中的约定固化为版本控制的显式约束。
- **逐条核对修正**：规则断言与代码逐条比对后修正 10 处偏差——plot-service 仓储装配例外（默认内存、须显式 `PLOT_REPOSITORY_MODE=sql`、经 PrismaService 注入）；`AuthzPolicy` 补 `callbackPaths`；BizError 实际仅 file/plot 接入（其余服务 catch 统一 400）；冒烟脚本分「自拉起型 / 外部网关型」两类且 DB_URL 要求各异；根 `pnpm run build` 仅 `tsc -b` 不含前端；`resolvePath` 已随一张图改造移除；前端查询参数走 axios params + cleanParams；演示主键形态为 `<实体>-demo-*`；规则文本去除明文连接串。
- **需求差距审计**：对照《无人农场 AI 平台开发方案》全文（重点 4~10、12、14 章）逐项核实代码，产出下方「未完成功能清单」，每条缺口均附代码证据；同步更新 `EXISTING_FEATURES.md`。
- **未跑验证**：本轮仅规则与文档改动，按长期口径未跑单测 / 构建 / 冒烟。

### 2026-11-17（续）：核心业务闭环批（A3/A4/A5/A6/A9/A16，迁移 `040`–`043`）

- **范围**：用户确认的「核心业务闭环批」，补齐 A 类缺口 6 项。迁移 `040`–`043` 编写时未应用，后经用户点名于同日应用并完成 Docker 部署（见本节末「部署验证」）。
- **A6 墒情达上限自动停灌**：控制指令新增终态 `CANCELLED`（迁移 `040` 扩 CHECK；跃迁表仅允许 `QUEUED→CANCELLED`，version 乐观锁，SQL/内存同口径写 `finished_at`）。`control-service/consumer.ts` 消费 `soilMoisture + above` 越限事件，取消该地块全部 `QUEUED` 灌溉指令，回执写明越限值/上限/来源事件。**诚实口径**：`SENT`/`ACKED` 在途指令平台远程关不了阀，不假装「已停」——越限告警本就由消息模板产出，在途处置走人工急停。新增人工取消端点 `POST /api/v1/control/commands/:id/cancel`（`device:control` 权限，非 QUEUED 回 409 明示走急停）。**不新增默认 soilMoisture above 规则**（测试断言默认规则恰 7 条），上限规则由用户在四情规则页配置，未配置则不联动。前端：指令页状态筛选加「已取消」、QUEUED 行取消按钮（可填取消依据）、生命周期末节点兼容取消。
- **A5 任务优先级与冲突检测**：`operation_tasks` 加 `priority`（迁移 `042`，HIGH/NORMAL/LOW，缺省 NORMAL）。共享纯函数 `conflictsOf` 判定同地块/同负责人的在册 `PENDING`/`RUNNING` 任务计划时间窗重叠（双方都排了时间才判），SQL 侧粗筛候选行、双仓储精判共用同一函数。**只提示不阻断**：创建 201 响应附 `conflicts` 数组（命中任务 + 缘由），新增 `GET /api/v1/farm-tasks/:id/conflicts` 供改期后复核；列表支持 `priority` 筛选。前端：任务页优先级筛选/新建下拉/列表与详情标签，创建后弹窗列出冲突任务与缘由。自动排队与天气冲突不在本批口径内。
- **A3 消息忽略处置**：`ops_messages` 加 `ignored`（迁移 `041`，与 `is_read` 分列）。`POST /api/v1/messages/:id/ignore` 忽略并顺带标已读；缺省列表与未读数排除已忽略，`ignored=true` 只回查已忽略（SQL/内存同口径）。前端：消息中心忽略按钮（二次确认）+「只看已忽略」切换，已忽略行显示独立标签。派单处置仍只在四情页虫情治理，不在本批。
- **A4 报表 CSV 导出**：投入产出页导出当前筛选下全量收支（后端本就返回全量、分页是前端切片）；溯源页逐页取全量后导出（服务端单页上限 200，页数封顶 100 防异常 total 死循环）。复用 `@/utils/export` 的 RFC4180 转义 + UTF-8 BOM 口径，与地块列表导出同一工具。监管统计报表/报表中心不在本批。
- **A9 地块流转留痕**：`plot_change_logs` 动作枚举扩 `TRANSFER`（迁移 `043`）。`POST /api/v1/plots/:code/transfer` 只变更负责人与联系电话（两者均未变回 400「无需流转」），留痕摘要含「原负责人 → 新负责人 + 事由」，与既有 http 层 `logChange` 同一写入点。前端：地块详情页流转按钮与对话框（新负责人/电话/事由），变更历史时间轴显示 TRANSFER 标签。
- **A16 审计留存策略**：`resolveAuditRetentionDays` 把低于 180 天的配置一律抬回 180（`AUDIT_RETENTION_DAYS` 只能加长不能击穿「≥6 个月」底线）；platform-service 启动即清一轮 + 周期清扫（缺省 24h，`AUDIT_RETENTION_SWEEP_INTERVAL_MS` 可调），`AuditRepository.purgeBefore` SQL/内存双实现；`GET /api/v1/platform/audit-retention`（`system:audit`）观测当前策略。`.env.example` 增两个变量。前端无审计页面，后端即完整交付。
- **验证口径**：代码提交时按长期口径未跑单测 / 冒烟 / 浏览器实操，LSP 未就绪未能静态检查；后经用户点名应用迁移并构建部署，镜像内 `tsc -b` 与 `vue-tsc -b` 类型检查随构建通过（见下条）。单元测试仍未跑。
- **部署验证（2026-11-17，用户点名「应用并且构建发布到 docker」）**：
  - 迁移：`node scripts/migrate-postgres.mjs`（DB_URL 取自根 `.env`，指向本机 postgres 容器）应用 `040`–`043` 全部成功；直连库核实 `control_commands.status` CHECK 含 `CANCELLED`、`plot_change_logs.action` CHECK 含 `TRANSFER`、`operation_tasks.priority` 列（默认 NORMAL）+ CHECK、`ops_messages.ignored` 列（默认 FALSE）均已落库。
  - 构建：`docker compose -f infra/docker-compose.yml --profile app build` 成功——后端 `tsc -b` 无类型错误，前端 `vue-tsc -b && vite build` 通过（vite 18.62s），`agri-platform:local` 与 `agri-platform-edge:local` 双镜像重建。
  - 部署：`--profile app up -d` 后 app 容器 Healthy，15 个服务全部 SQL 模式启动，启动迁移幂等跳过（「数据库迁移已是最新」）。
  - 只读冒烟（`.runtime/smoke-040-043.mjs`，经 https://localhost 网关，不写业务数据）7 项全 PASS：登录、审计留存策略（retentionDays=180/minRetentionDays=180）、消息 `ignored=true` 筛选、任务 `priority=NORMAL` 筛选、任务冲突查询（返回数组）、指令 `status=CANCELLED` 筛选、地块变更历史。写路径（取消/忽略/流转/创建带冲突）未实操，留待浏览器验收。

### 2026-11-17（续二）：一张图底图增强（高清影像源 + 底图切换 + 深层缩放 + 高德手机级影像）

- **问题**：用户反馈地图「不够精确」——天地图影像在乡村区域分辨率有限，且原来只有影像/矢量两态（藏在右上「图层可视」复选里），没有更清晰的卫星源可选，缩放也只到 18 级；追加反馈「有没有手机那种精度的」，遂接入高德影像。
- **底图切换器**：`dashboard/Index.vue` 底部居中新增四选一切换条（天地图影像 / 高清影像 / 高德影像 / 矢量地图），面板打开时随图层面板/天气卡一起隐藏；选择存 `localStorage['agri-basemap']` 刷新后保持；左下状态条文案随当前底图联动。原「影像 / 矢量底图」复选从图层面板移除，`LayerKey` 收窄为 devices/fields/zones。
- **Esri World Imagery**：新增 `createEsriTiles()`（`server.arcgisonline.com/.../World_Imagery/MapServer/tile/{z}/{y}/{x}`），与天地图同为 WGS84 无偏移，乡村区域通常更清晰；其上叠加天地图 `cia` 中文注记保住地名可读性。本机实测厂区 z15 瓦片 200/image/jpeg（约 0.9s），外网可达。
- **高德影像（手机地图同源）**：`createAmapTiles('6')` 卫星影像 + `createAmapTiles('8')` 透明路网注记（`webst0{s}`/`wprd0{s}.is.autonavi.com/appmaptile`），路网/POI 密度与更新频率即手机地图观感，本机实测瓦片约 0.2~0.3s。**GCJ-02 偏移是硬约束**：高德用火星坐标，与地块边界 WGS84 差数百米，直接叠加必错位。解法：新增 `utils/gcj02.ts`（公开算法正算 + 迭代逆算，实测往返误差 0），驾驶舱 `createGcjCrs()` 定制 Leaflet 投影——project 先把 WGS84 正算到 GCJ-02 再做墨卡托，unproject 逆算回 WGS84，瓦片与矢量图层自动同系，屏幕落点/绘制入库仍是 WGS84，面积口径不受影响。Leaflet CRS 不能热改，跨坐标系切换时 `switchBaseMap` 取消绘制草稿→销毁旧图→按新 CRS 重建→恢复原中心/缩放→重绘地块/设备/片区/管线（`loadPlots(false)` 不 fitBounds 抢视野）；同坐标系切换仍走热替换。
- **深层缩放**：地图 `maxZoom` 18→20，瓦片 `maxNativeZoom: 18`（18 级以上放大渲染），便于精确对齐地块边界顶点；默认中心/zoom 15 不动。
- **范围口径**：只改一张图驾驶舱；地块详情/边界编辑/片区/导航页仍为天地图影像双瓦片，如需同等待遇另行排期。高德/Esri 均依赖外网，现场网络受限时切回天地图。
- **验证**：`utils/gcj02.ts` 经 `.runtime/verify-gcj.mjs` 实测（正算偏移约 0.0047°/-0.0022° 符合百米级预期、往返误差 0、高德两类瓦片 200）；镜像内 `vue-tsc -b && vite build` 随构建通过；重建 `agri-platform:local` 并 `up -d` 部署。浏览器实操留待用户验收。

### 2026-11-17（续三）：地块/管线测试数据重置（迁移 `044`–`045`，按卫星底图重划）

- **背景**：用户点名旧演示地块太大（迁移 010 单块 70~110 亩，另有页面手绘残留），与丘陵实景梯田尺度不符；要求删除全部旧地块/管线数据、按最新卫星底图重新生成测试数据。
- **解译来源**：下载厂区周边 Esri World Imagery z16/z17 瓦片（`.runtime/tiles/`，WGS84 原生切片，瓦片角点坐标即入库坐标，无 GCJ 换算环节），目视解译田块边界：北坡梯田/台地、塘边东片矩形田、山坪塘。生成脚本 `.runtime/gen-reset-migration.mjs` 保留坐标与口径来源。
- **迁移 044**：整体清除 `plot_records`/`infra_lines`/`plot_zones`/`plot_change_logs`（含软删行与旧留痕）；重建 **13 块小田（1.25~3.85 亩）**、**7 条管线（151~501m：机耕道 2 / 灌溉 3 / 电力 1 / 通信 1）**、**2 个片区**（北坡梯田片 / 塘边东片）；面积按边界几何 `polygonAreaMu` 现算、长度 haversine 现算、编码校验位走 `buildPlotCode`；主键 `plot-demo-1xx` 形态 + `ON CONFLICT DO NOTHING`（database.md 演示数据约定）；类型四样（FIELD/GREENHOUSE/ORCHARD/AQUACULTURE）与状态四样（ACTIVE/FALLOW/ARCHIVED/DRAFT）齐备供筛选。
- **业务引用改挂**：设备绑定/农事任务/财务/溯源/遥测/告警/处方/指令的历史行不删除，经会话级临时表按旧→新轮转映射改挂（处方同步更新 `plot_name`），八张表引用零悬空；平台审计日志不动。
- **迁移 045**：清 `smoke-events` 旧版清理清单遗漏的哨兵编码 `P-SMOKE-EVENTS` 悬空残留（trace/control 两表）；脚本清理清单同步补齐这两表，防再犯。
- **工具同步**：`seed-test-plots.mjs` 改为 044 数据集三块样例田的幂等维护（同名同边界就地 PUT），守护口径改为 13 块重置地块必须都在；`smoke-demo-data.mjs` 编码与阈值同步（片区 2 / 管线 7），账号节改自适应口径（页面改密/启用记 WARN 不判 FAIL）；`smoke-weather.mjs` 联动编码同步。单测不受影响（测试库为假客户端 + 内存模式，不走真实迁移）。
- **验证**：`.runtime/verify-044.mjs` 18 项全 PASS（数量/面积/长度/类型/状态/片区归属/八表引用无悬空/设备绑定保留）；`smoke-demo-data` 37 项（33 PASS + 4 WARN，WARN 均为 11-12 页面运维演示账号所致，与重置无关）；`seed-test-plots` 幂等复跑通过。**无应用代码改动，不需重建镜像**（SQL 模式实时读库）。
- **已知漂移**：演示账号口令 2026-11-12 被页面改过、temp01 被启用（auth 表非 044/045 所动），种子口令 demo123 已失效；如需恢复待用户点名。

### 2026-11-17（续四）：弹出页面地图底图切换（与一张图同口径共享）

- **需求**：用户点名「弹出页面的地图也可以切换」——浮层面板/弹窗内嵌页的地图此前仅天地图影像单底图。
- **共享模块**：新增 `apps/web/src/utils/basemap.ts`（四底图选项/瓦片源/GCJ-02 显示投影 CRS/`agri-basemap` localStorage 持久化）与亮色切换条 `components/BaseMapSwitch.vue`；一张图驾驶舱改为引用该模块（行为不变），各处选择互通。
- **接入四处**：地块详情 `PlotBoundaryMap.vue`、地块编辑/拆分边界绘制 `PlotPolygonEditor.vue`、片区台账 `zone/Index.vue`、道路导航 `farm/Navigation.vue`；同坐标系热换底图组、跨系（高德 GCJ-02）按原视野重建地图重绘业务图层；绘制顶点/拾取起点经 CRS 逆算仍入库 WGS84，面积口径不变；四处地图同步放开 20 级缩放。切换条位置避让既有浮层（详情右下、绘制左下、片区/导航右上）。
- **测试同步**：`plot-zone-regressions.spec.ts` 登记 basemap/BaseMapSwitch 桩（双瓦片语义保留），底图释放断言改为随 `map.remove` 统一释放口径；Detail/Split 两 spec 原本桩掉地图组件，不受影响。
- **部署**：用户点名重建，`docker compose --profile app up -d --build` 一次重建 app/edge 双目标（前端静态资源在 edge 目标，共享 build 阶段），135.7s 完成、app Healthy；`.runtime/verify-edge-basemap.mjs` 只读核验 5 项 PASS（递归扫 40 个 chunk，含本批新增 `basemap-switch__chip`/`zone-map-wrap` 判别标记，网关可达）。

### 2026-11-17（续五）：影像深度放大——谷歌影像源 / 自定义影像源 / 精确缩放条

- **需求**：用户反馈「图片还是不够清晰，能否自定义放大」。实测取证（`.runtime/probe-native-zoom.mjs` + 同号瓦片目视比对）：农场中心 (107.424, 30.986) 处 Esri/高德/天地图原生瓦片仅到 18 级（19 级起为固定字节占位瓦片，放大即插值模糊）；谷歌卫星影像原生实测到 22 级（z23 起 400），且与 Esri 同号瓦片地物完全对齐 → WGS84 无偏移，可直接接入。
- **谷歌影像源**：`utils/basemap.ts` 新增 `google-img`（mt{s}.google.com lyrs=s，maxNativeZoom 22）+ 天地图中文注记；五处地图显示上限 20 → 22（`MAP_MAX_ZOOM`），公共源 18 级以上为插值放大并在级别徽标琥珀色警示。
- **自定义影像源**：`agri-basemap-custom` localStorage 配置（名称/XYZ URL 模板/{s} 子域/原生最高级/显示最高级，上限 24 级），切换条齿轮按钮开对话框，保存前可按当前地图中心试加载瓦片预览；保存即切换、配置变更 force 重建底图、移除回退天地图；按 WGS84 约定接入（对话框内明示 GCJ-02 源勿接）。无人机正射/本地瓦片服务可由此实现真·高清自定义放大。
- **精确缩放条**：`BaseMapSwitch.vue` 第二行滑杆 + 步进 + 级别徽标（超原生级琥珀警示）+ **框选放大**（拖矩形自定义放大区域，期间捕获 click 抑制绘制态误加顶点、禁用拖拽/双击缩放，退出恢复）；需父组件传 `:map` 响应式句柄（五处地图新增 `mapHandle` shallowRef，init/destroy 同步）。
- **驾驶舱统一**：一张图底部居中切换条改用共享 `BaseMapSwitch`（暗色 :deep 覆盖保留驾驶舱观感），同样获得谷歌/自定义/缩放条/框选能力；`baseMapLabelOf` 统一状态条文案。
- **测试同步**：zone 回归 spec 桩补 `baseMapMaxZoom`/`createBaseLayer`/google-img 组与 map mock 的 `setMaxZoom/getZoom/getCenter`；BaseMapSwitch 桩 props 增 `map`。
- **交付与部署**：按长期口径功能提交后未跑单测/构建即推送；随后用户点名「构建部署」，`docker compose --profile app up -d --build` 重建 app/edge 双目标镜像（278.5s，前端 vite 步骤随新源码重跑 26.5s），postgres/minio/app Healthy、edge Up；`.runtime/verify-edge-basemap.mjs` 判别标记换本批新增物后只读核验 5 项 PASS（递归扫 39 个 chunk 含 `basemap-switch__slider`/`agri-basemap-custom`/谷歌瓦片 URL，网关 401 为未带 token 预期）。浏览器可见：五处地图谷歌影像 20–22 级真实细节、自定义源对话框与精确缩放条/框选放大。

### 2026-11-17（续六）：框选放大一次性化——修复「地图只能缩放不能移动」

- **问题**：用户反馈部署后地图只能放大缩小、不能拖移。根因：框选放大松开后仍停留框选态（`dragging` 保持禁用），其后每次拖拽都被当作画矩形（>8px 还会 fitBounds 跳视野），滚轮/步进缩放不受影响，故表现为「只能缩放不能移动」；退出需再点「框选」按钮，语义不直观。
- **修复**：`BaseMapSwitch.vue` 框选改一次性工具——mouseup 完成放大（或空点击）后立即 `stopBox()` 恢复拖移与双击缩放；Esc 与窗口失焦（alt-tab 拖拽中切走）取消并退出，防矩形与禁用态残留；激活期间地图内底部浮提示「框选放大：拖出矩形松开即放大 · Esc 取消」（pointer-events:none 不挡操作）；按钮 title 同步一次性语义。监听器（keydown/blur）随 cleanup 全量移除，地图重建 watch 仍统一 stopBox。
- **交付与部署**：按长期口径修复提交后未跑单测/构建即推送；随后用户点名「根据修改代码构建（可只前端）」——本批仅前端改动，故只重建 edge 目标：`docker compose --profile app up -d --build edge` 会连带重建依赖 app（其末段 curl PGDG key 遇网络抖动 exit 18 中止，edge 镜像虽已产出但容器未更新），改用 `docker build --target edge -t agri-platform-edge:local .`（0.6s 全缓存命中含新源码的 vite 产物）+ `compose --profile app up -d edge`（不带 --build）单独换 edge 容器；app/postgres/minio 保持原容器 Healthy 未重启。`.runtime/verify-edge-basemap.mjs` 判别标记换本批新增物后 5 项 PASS（扫 39 个 chunk 含框选浮提示文案/「退出框选放大（Esc）」title/续五缩放条回归标记）。浏览器刷新即生效：框选松开即恢复拖移，Esc/失焦可取消。

### 2026-11-18：业务历史七表清空 + 演示账号恢复种子态（迁移 046，用户点名）

- **需求**：用户点名遗留三件——业务历史八表也清、demo123 口令恢复、A 类剩余 12 项排期。devices 口径经确认：**设备台账属资产域非业务历史，12 台设备与 11 个新地块绑定保留**；其余七表历史行整体清空。
- **迁移 046**：清 `operation_tasks`/`finance_entries`/`trace_records`/`telemetry_readings`/`telemetry_alerts`/`control_commands`/`decision_prescriptions` 七表，连带清 outbox 队列/执行/结局/变更留痕七张辅表（防悬空与队列空转）；保留 devices/决策与遥测规则/虫情/灾情/视频事件/消息/事件总线/气象/季次/生育期/地块域/审计日志。同迁移恢复 010 种子态：四演示账号（agronomist/operator01/viewer01/temp01）password_hash 回种子兼容散列、temp01 回 DISABLED；登录成功后服务按 needsRehash 自动升级 scrypt（无需批量改密）。
- **冒烟同步**：`smoke-demo-data.mjs` 历史类断言改「空列表可用」（min 0 仅校验 200 与结构），核算汇总改结构断言（046 空账金额归零）；台账/规则/虫情/消息/视频类下限保留；账号节自适应口径保留作后续页面运维兜底。
- **验证**：应用 23ms；`.runtime/verify-046.mjs` **27 项全 PASS**（14 表清空/台账与规则保留/地块域 13-7-2 完好/账号种子态/网关实测 demo123 三账号 200、temp01 403、admin 不受影响）；`smoke-demo-data` **37 项全 PASS、0 WARN**（11-12 账号漂移消除）。**无应用代码改动，不需重建镜像**（SQL 模式实时读库）。
- **页面观感变化**：任务/指令/处方/财务/溯源/遥测曲线与告警列表自此为空列表可用态；四情总览仅虫情与规则有样本；待新业务产生或另行点名补种子。

### 2026-11-18（续）：P1 纯前端快赢交付（A2 快捷入口簇 + A1 地图工具，用户点名启动）

- **A2 快捷入口簇**：驾驶舱控制簇下方新增一行五入口——一键巡田（→农事记录面板）/快捷灌溉（→水肥灌溉）/作业计划（→农事任务）/设备列表（→设备台账）/报表中心（→投入产出，监管统计报表本体属 A4 随 P2 补齐，入口 hint 已注明）。权限码与路由 meta.permission 一致，经 `checkPermission` 过滤；目标面板均已在 `panelComps` 登记，点击走既有 `openPanel` 多标签浮层，当前面板高亮。窄屏（≤900px）入口收为纯图标。
- **A1 测距/测面**：新增 `components/MapMeasure.vue`（无渲染组件，临时层+实时 tooltip）：单击加点、鼠标移动实时预览末段与累计值、双击结束（结果留图）、Esc/失焦取消；面积/长度直接复用 `utils/geo` 的 `polygonAreaMu`/`polylineLengthM`，与地块落库面积同一套公式（验收误差 <1% 天然满足）。工具行挂 `BaseMapSwitch` 第三行（测距/测面/导出/清除，`tools` 开关仅驾驶舱启用，弹出页地图不受影响）；测量与绘制互斥，测量期间信息卡穿透抑制，面板打开/底图重建自动收草稿。
- **A1 图幅导出 PNG**：新增 `utils/mapExport.ts`：当前视野按设备像素比（≤2x）合成底图瓦片 + 矢量图层（地块/片区/管线/设备聚合点位/测量结果）+ 标题栏（底图名/时间戳）。瓦片经 fetch 跨域读取，屏幕落点走 Leaflet `_tileCoordsToNwSe` + `latLngToContainerPoint`，GCJ-02 定制投影与超原生级插值自动同系；源站不允许 CORS（谷歌/高德）时退化为深色底矢量图幅并明示提示，Esri/天地图等允许跨域的源导出含真实影像（验收「含边界与底图」在可跨域源上满足）。
- **A1 大屏投放**：控制簇新增 ⛶ 钮：隐藏菜单/入口簇/图层面板/天气卡/底图工具条并关闭浮层面板，字号放大（状态条/tooltip/弹窗/设备徽标），尽量连带浏览器全屏（被拒不阻断）；Esc 或右上半透明「退出大屏」钮恢复。图层面板顺势下移到控制簇+入口簇之下，消除原有叠压。
- **交付口径**：纯前端改动，未跑测试/构建/浏览器验证（静态复核：监听器增删配对、测量/绘制/框选三态互斥、noUnusedLocals 隐患已清）。
- **部署（同日用户点名）**：前端-only 走 edge 单目标路径——`docker build --target edge`（build 阶段随源码变动重跑：依赖 13.5s + tsc 7.1s + vue-tsc/vite 23.1s，镜像内类型检查与打包顺带通过）+ `compose --profile app up -d edge`（不带 --build，app/postgres/minio 未重启保持 Healthy）；天地图 Key 在 apps/web/.env，构建参数空传 unset 不覆盖。线上 bundle 递归核验 **9 项全 PASS**（扫 39 chunk：一键巡田/工具行类名/measure-tip/导出提示/退出大屏 + 缩放条与框选回归，网关 401 预期）。

### 2026-11-18（续二）：P2 台账与契约交付（A10/A12/A11 + 伴随 A3/A4，用户点名「部署 P1 后接着做 P2」）

- **迁移（2026-11-18 已随用户点名部署应用）**：`047_infra_line_attributes.sql`（infra_lines 加 width_m/speed_limit_kmh 可空 CHECK>0、applicable_machines JSONB 默认 '[]' CHECK 数组、enabled 默认 TRUE、is_template 默认 FALSE + 启用部分索引）；`048_ai_event_types_message_dispatch.sql`（video_ai_events 加 event_type 默认 'PEST' CHECK 七码，pest_type 改条件 CHECK「非 PEST 可空」；ops_messages 加 dispatched/dispatched_by/dispatch_note/dispatched_at）；`049_telemetry_quality.sql`（telemetry_readings 加 quality_flags JSONB 默认 '[]' + 干净行部分索引；新表 telemetry_quality_logs）。
- **contracts**：`AiEventType` 七码（PEST/PERSON_INTRUSION/MACHINE_STATUS/FLOOD/LODGING/FIRE/SMOKE）与 `MachineType` 六码枚举；新主题 `TelemetryAiDetected` + `AiDetectedPayload`；`aiDetectedTemplate` 登记 MESSAGE_TEMPLATES（MACHINE_STATUS→NOTICE/INFO；其余 level≥2→ALERT/WARNING；FIRE/SMOKE level3→CRITICAL；dedupeKey 按 topic:地块:摄像机:类型:小时）。
- **A10 线路台账属性**：plot-service 仓储五可选字段（SQL/InMemory 双实现同步）；POST/PUT 共用 `parseLineAttributes` 校验（宽度/限速正数、机型白名单，PUT 传 null 清除登记）；GET 新增 enabled/machine/template 筛选（非法枚举 400）；新端点 `POST /plots/infra-lines/from-template`（复制模板几何与属性，副本强制非模板防套娃）。前端：MapShapeEditor 线表单加宽度/限速/机型复选/启用+模板四组字段；InfraLinePanel 加台账属性/状态列与状态/模板/机型筛选、设模板/从模板复用对话框；一张图 editLineOnMap 回传五属性、信息卡加属性行、停用线 opacity 0.4；bridge 新增 refresh 回调供面板改属性后地图重查重绘。
- **A12 AI 事件类型扩展**：video-service parseAiDetection 改 eventType 白名单（缺省 PEST）+ pestType 仅 PEST 必填；`forwardPestDetection` 改名 `forwardAiDetection` 按类型路由（PEST→telemetry /pest-events 原样；其余→/ai-events）；仓储 event_type 可选列尾追 + 查询 eventType 过滤。telemetry-service 新端点 `POST /telemetry/ai-events`（显式拒收 PEST 防双路径，落告警 metric=eventType + emit TelemetryAiDetected）；gateway authz 登记该回调路径；message-service consumer `onAiDetected` 走契约模板。前端 video/Index.vue AI tab 加事件类型列与七码筛选下拉，非虫情虫害列显 '—'，重试成功文案改用后端 forwardMessage。模型本体仍 B 类，本批只扩事件契约与转发链路。
- **A11 遥测质量治理**：新 `quality.ts`（十一指标量程表 + `detectQualityFlags` 纯函数：超量程 OUT_OF_RANGE、含本次连续 5 次同值 STUCK_VALUE、超前>5min/陈旧>30天 TIMESTAMP_ANOMALY）；上报改「打标不拒收」（recordedAt 非法/数值非数字仍 400），可疑读数不触发阈值告警、落 `telemetry_quality_logs`；latest CTE 与 historySeries 默认剔除可疑行（includeSuspicious=true 回查），history 全量带标记；新端点 `GET /telemetry/quality-logs`（flag 白名单 400、size 1-500）。前端 device/Monitor.vue 加质量异常日志卡（三类标记中文 tag、按所选设备过滤、随设备切换重查）。数据字典/资产目录另列不在本批。
- **A3 派单处置（伴随）**：message-service `POST /messages/:id/dispatch`（仅 ALERT、与忽略互斥、note 必填、四重前置校验 404/400；派单顺带标已读，unreadCount 自动排除）；仓储 markDispatched 双实现。前端 message/Index.vue 告警行加派单按钮与对话框（处置说明必填/处置人选填缺省当前账号）、已派单 tag 悬停显处置详情，已派单不再提供忽略入口。
- **A4 监管统计报表（伴随，纯前端）**：finance/Index.vue 新增监管统计报表卡——地块/农事任务/虫情/灾情/收支五 API `Promise.allSettled` 聚合（单源失败不拖垮整表），板块/指标/数值/说明四列表格 + exportCsv 导出；全量口径不随收支筛选联动；驾驶舱报表中心入口 hint 去「建设中」。不动后端。
- **交付口径**：交付时未跑验证（无测试/构建/冒烟/浏览器实操，静态检查器不可用）；新字段全部可选 + toRecord 条件赋值保存量响应/测试同形。镜像重建与迁移应用随下方部署留痕完成。
- **部署验证（2026-11-18，用户点名「部署 P2 后接着做 P3」）**：
  - 迁移：`node scripts/migrate-postgres.mjs` 应用 `047`–`049` 全部成功（31/16/27ms）。
  - 构建暴露类型修复：首次双目标构建在镜像内 `tsc -b` 报 plot-service `http.ts` 十处 TS18048——`parseLineAttributes` 返回联合类型的 `error: string` 可为空串，`if (parsed.error)` 真值判断无法收窄，`parsed.attrs` 被认为可能缺失；POST/PUT 两处改 `parsed.error !== undefined` 后本地 `tsc -b` 通过，重建成功（app Healthy / edge Started，四容器在线）。
  - 只读核验：`.runtime/verify-p2.mjs` 经 https://localhost 网关 **14 项全 PASS**——线路 enabled/template/machine 筛选与非法枚举 400、from-template 缺参 400/幽灵模板 404、quality-logs 列表/flag 筛选/非法 flag 400、video ai-events eventType 筛选/非法 400、消息列表；前端 bundle 递归扫 37 个分块命中全部六个 P2 标记（监管统计报表/质量异常日志/派单/从模板建档/设模板/事件类型）。写路径（派单/模板建档/上报打标）未实操，留待浏览器验收；单元测试仍未跑。

### 2026-11-18（续三）：P3 控制深化交付（A7/A8/A18 + 伴随 A5/A6，迁移 050–052，已部署）

- **迁移（已应用）**：`050_control_command_types_pause_schedule.sql`（指令 type CHECK 扩十一码、status CHECK 扩七态含 PAUSED、`scheduled_at` 可空列、在途部分索引重建含 PAUSED）；`051_control_authorizations.sql`（新表 control_authorizations：device_id/plot_code 可空=通配、valid_from/valid_to 闭区间 CHECK、两索引）；`052_ec_ph_rules_task_device.sql`（三条 EC/pH 全局规则种子 ON CONFLICT DO NOTHING + operation_tasks 加 device_id 可空列 + 部分索引）。
- **A7 指令十一码与暂停/恢复**：CONTROL_STATUSES 七态，TRANSITIONS：SENT/ACKED→PAUSED、PAUSED→ACKED/DONE/FAILED；PAUSED 属在途（PENDING_STATUSES），超时收口照常覆盖；设备可自主上报 PAUSED 回执。PAUSE/RESUME 创建必填 `parameters.targetCommandId`（400），目标须存在（404）且同设备（400），PAUSE 目标须 SENT/ACKED、RESUME 目标须 PAUSED（409）；DONE 回执**同事务**联动目标跃迁（PAUSE→PAUSED、RESUME→ACKED），联动失败整体 409 供设备重试；目标已处期望状态跳过联动，同态回执幂等返回先于联动校验（防重复 DONE 误报 409）。POWER_OFF 与 ESTOP 同列 CONFIRM_REQUIRED_TYPES（DONE 必须 result.confirmed===true）。contracts `CommandTimeoutPayload.commandType` 同步扩码。
- **A6 定时执行（伴随）**：创建可带 `scheduledAt`（未来 ISO，过去时刻/非法 400）；`/device/pending` 加 dueOnly 过滤 `(scheduled_at IS NULL OR scheduled_at <= now())`，到点自然被领取无需独立定时器；超时起点改 `COALESCE(acked_at, sent_at, GREATEST(created_at, scheduled_at))`，page/listOverdue/ORDER BY 三处同口径。
- **A8 作业授权范围管控**：新 `authorization.repository.ts`（SQL/InMemory 双实现 + coversOf 闭区间纯函数）；**空表=未启用放行**，count>0 且不覆盖→403「超出作业授权范围」；只约束人工下发，事件自动指令不受限。新端点 `GET/POST/DELETE /api/v1/control/authorizations`（网关 /control 前缀权限映射已覆盖；未装配仓储 501；POST/DELETE 需 x-user-id 否则 409；note≤200 字、窗口止>起 400）。
- **A18 EC/pH 偏离联动**：`METRIC_RANGES` 补 soilEc [0,20000]；三条全局规则种子（soilEc above 2500 / soilPh above 8.5 / soilPh below 5.5，WARNING，**不动默认七条规则数组**保存量测试）；新 `ec-ph-adjust.ts` 纯函数 `adjustEcPh`：偏离比 r=clamp(|value−threshold|/threshold,0,1)，调整量 dosagePercent=min(30, r×50)%（保守封顶）；DILUTE→MAT-WATER-IRRIGATION / CONCENTRATE→MAT-FERT-NITROGEN / ACIDIFY→MAT-AMEND-ACID / ALKALIZE→MAT-AMEND-LIME（后两码新增，平台无农资字典表，沿 rule.engine 编码约定）。decision consumer 新 handler 消费 TelemetryThresholdBreached：处方 id=`rx-ecph-${eventId}` 先查后写幂等，同事务 outbox 发 DecisionPrescriptionIssued→control 既有 fertilization envelopeBlocked 路径人工确认；内存模式（无 issuance 装配）不发布；告警消息由既有越限模板覆盖不另发。
- **A5 设备自动排队（伴随）**：任务可选绑 `deviceId`；新端点 `GET /api/v1/farm-tasks/queue?deviceId=`（缺参 400，路由置于 detailMatch 之前防被当任务 id）返回在册未结束任务 + position 位次；排序 优先级 HIGH→NORMAL→LOW → scheduledAt ASC NULLS LAST → createdAt → id，`queueCompare` 纯函数与 SQL ORDER BY CASE 同口径；conflictsOf 增同设备 reason「同设备计划时间重叠，将按队列顺序执行」（只提示不阻断）。
- **前端**：utils 十一码文案 + PAUSED 已暂停/warning；api reportReceipt 扩 PAUSED、授权三方法 + ControlAuthorization 类型、getTaskQueue；device/List.vue 下发对话框十一码下拉 + PAUSE/RESUME 目标指令选择器（本机在途按状态过滤，与服务端同口径）+ 定时执行 datetime picker（过去时刻禁选）；device/Commands.vue 类型筛选十一码/状态 + PAUSED/回执 radio + PAUSED（PAUSED 行默认 ACKED 恢复语义）/定时执行列/作业授权对话框（列表通配显「全部」+ 建档 datetimerange 转 ISO + 删除二次确认）；farm/Task.vue 执行设备选填 + 列表/详情设备字段 + 设备任务队列对话框（位次表）+ 冲突提示含同设备；device/Monitor.vue 补土壤EC 卡片（μS/cm）与 soilEc/soilPh 趋势选项。
- **交付口径**：交付时未跑验证（无测试/冒烟/浏览器实操）；镜像重建与迁移应用随下方部署留痕完成。
- **部署验证（2026-11-18，用户点名「部署 P3 并启动 P4」）**：
  - 迁移：`node scripts/migrate-postgres.mjs` 应用 `050`–`052` 全部成功（22/22/9ms）。
  - 构建暴露类型修复两处：首次双目标构建在镜像内 `tsc -b` 报 contracts `message-template.ts` TS2740——`COMMAND_TYPE_LABELS` 的 Record 键随 `CommandTimeoutPayload.commandType` 扩十一码后缺六码，补齐 PAUSE/RESUME/RETURN_HOME/POWER_OFF/TOOL_SWITCH/TILLAGE 中文标签，顺带 POWER_OFF 超时级别与 ESTOP 同升 CRITICAL（安全语义一致）；本地 `vue-tsc` 又报 farm/Task.vue TS2379（exactOptionalPropertyTypes 下显式 `deviceId: undefined` 不合法），改条件展开。本地 `tsc -b` + `vue-tsc` 双预检通过后重建成功（app Healthy / edge Started）。
  - 只读核验暴露种子缺陷：`.runtime/verify-p3.mjs` 首轮 12/13，唯一失败项 `rule-soil-ph-low` 缺失——020 的唯一键 `(metric, plot_code, level)` 不含方向，pH 上下限两条同 WARNING 级规则冲突键相同，052 的 `ON CONFLICT DO NOTHING` 把第二条静默吞掉，碱化调理处方链路缺触发规则。**修复（迁移 `053_rule_key_direction.sql`）**：唯一键扩为 `(metric, plot_code, level, direction)` 四元组并补种三条 EC/pH 规则；`SqlRuleRepository.save`/`InMemoryRuleRepository.save` 冲突键同步改四元组（方向升为键字段不再参与 DO UPDATE）；前端四情页规则编辑锁定方向、新建查重与提示文案同步。分级语义不变：同指标同地块同方向仍每级一条。
  - 修复后第三次重建双镜像（先 build 再应用 053（8ms）再 up -d，缩短新旧键切换窗口），复跑核验 **13 项全 PASS**——授权列表/建档缺窗口 400/止早于起 400/幽灵删除 404、commands PAUSE+PAUSED 筛选/非法类型 400、PAUSE 缺目标 400/幽灵目标 404、scheduledAt 过去时刻 400、任务队列缺参 400/位次结构、三条 EC/pH 规则种子；前端 bundle 递归扫 37 个分块命中全部七个 P3 标记（作业授权/设备任务队列/定时执行/已暂停/切换机具/返航/土壤EC）。写路径（下发/回执/授权建档）未实操，留待浏览器验收；单元测试仍未跑。

### 2026-11-18（续四）：P4 空间与变量交付（A14 长势热力 + A15 变量播种/施肥，迁移 054/055 已写未应用）

- **迁移（已写未应用，部署待点名）**：`054_device_install_location.sql`（devices 加 install_lng/install_lat 可空列：未登记坐标的设备不参与插值，不拿地块中心冒充；演示种子按绑定地块外环顶点均值重心落点，与 coverage planeOf 同口径，同地块多设备东西错开 0.00004° 防 IDW 样本重合）；`055_variable_rate_plans.sql`（新表 variable_rate_plans：TEXT 主键/租户/地块/operation_type CHECK 两码/metric/plan JSONB/created_at + 租户时间组合索引，变量方案涉投入品用量须落库留痕供生产档案复盘）。
- **A14 地块内网格长势热力**：telemetry-service 新 `growth-grid.ts` 纯函数 `planGrowthGrid`：等距圆柱局部平面（换算常数与 coverage/shared 逐字相同），格心奇偶规则判内（含内环），IDW 权重 1/d²、重合样本取均值；默认格 10m、范围 2~100m、上限 4000 格；**空样本返回空网格+降级警告不编造长势**，单样本给均一警告。新端点 `GET /api/v1/telemetry/growth-grid`：plotCode+metric 必填，boundary 缺省读 plot_records.geom（JSONB），**samples 查询参数为 B 类多光谱反演覆盖口**，缺省用最新读数配设备安装坐标组样本；返回附 growthStages；main.ts 装配 db。前端四情页苗情 tab 新增「长势分布热力」块：指标/格边长/生成按钮 + Leaflet 热力图懒初始化（视野由格点包络决定不硬编码中心），红→黄→绿色阶与图例、样本点标记、warnings 展示、空数据降级提示，随地块选择联动。
- **A15 网格级变量播种/施肥**：operation-service 新 `variable-rate.ts`：复用 planCoverage 铺带（方向/间距/蛇形/里程不另算一套），沿每带按网格分辨率采样，格心分桶哈希 3×3 邻桶取最近值（超一格距不算命中）；格值归一后线性映射到 [minRate, maxRate]，invert 低值高率（弱苗补肥口径），未命中按基础速率兜底，**空网格降级为均一基础速率并警告**；逐带速率/扫过面积/用量 + 总用量与面积加权平均速率。`parseVariableRateRequest` 复用覆盖入参校验；新 `variable-rate.repository.ts` 双实现（SQL 落 055 表、内存保留 20 条不塞种子）；`POST/GET /api/v1/operations/variable-rate-plan(s)`；main.ts SQL 装配。前端 Navigation.vue 覆盖模式加变量速率选项（作业类型/长势指标/基础-最低-最高速率/低值高率），先拉 A14 网格再转逐带速率，结果面板增用量汇总与逐带速率/用量列。
- **单测（续十全量跑全过）**：`test/variable-rate.spec.ts` 九用例——里程/耗时与单独覆盖规划逐项一致、南北向逐带速率随格值单调且落区间内、invert 关于区间中点对称、总用量等于逐带之和与面积加权均率、格值均一取中点、空网格降级、参数校验、HTTP 留痕回查与租户隔离。
- **交付口径**：本地 `tsc -b`（operation/telemetry）+ `vue-tsc`（web）类型预检全过；单元测试/冒烟/浏览器实操未跑，镜像未重建；迁移 054/055 未应用（P4 部署未被点名）。**A14 验收前需点名补遥测演示种子或接真实上报（046 后曲线为空），否则热力与变量方案均走空数据降级提示**。

### 2026-11-18（续五）：P4 部署收口 + 遥测演示种子（迁移 054–056 已应用，用户点名）

- **迁移应用**：054（设备安装坐标，12ms）/055（variable_rate_plans，18ms）/056（遥测演示种子，180ms）按序应用；随后 `docker compose --profile app up -d --build` 双镜像重建，app/postgres/minio Healthy、edge Up。
- **迁移 056 遥测演示种子（A14 验收前置，用户点名补种）**：046 清史后遥测为空，且 054 只给既有 4 台坐标设备落了地块重心——**单样本 IDW 出均一网格，逐带速率不会有差异**。故给 4 个有监测设备的地块各补 2 台演示遥感采样节点（device-demo-growth-01~08，东西向包络盒 25%/75% 分位落点，插入时一并登记安装坐标），与重心设备构成西弱东强梯度；苗情四指标按节点位置取不同基值（覆盖度 54.3/63.5/72.8 等）同相位波形，最新读数空间排序稳定。另沿用 010 波形口径补环境读数序列（地块编码换当前台账绑定，含 soilEc），共 7504 条读数/67 序列×112 点（14 天每 3 小时），直接落库 quality_flags 默认干净、数值全在 A11 量程内；不补告警种子（告警只应由真实上报越限产生）。设备台账 12→20 台（新增均属演示采样节点，既有 12 台未动）；smoke-demo-data 设备下限 12/历史类 min 0 断言不受影响。
- **只读核验（`.runtime/verify-p4.mjs`）12 项全 PASS**：growth-grid 三点梯度出格（3×6 网格 15 格、值域 55.88~72.09）/苗情四指标全出格/两样本地块出差异/无设备地块诚实降级/缺 metric 400；latest 与墒情曲线恢复；variable-rate-plan invert 正反两口径逐带速率差异与排序反转（11 带东→西 11.6→22.6 公斤/亩，总用量 37.4 公斤）/留痕 SQL 回查/非法速率 400；前端 bundle 扫 38 chunk 命中四个 P4 标记。variable-rate-plan 的 POST 为方案演算留痕（核验副产物，落了几条演示方案），未动任何既有业务数据。
- **核验暴露的两处方向口径问题（均已修）**：① 覆盖铺带 heading 0 时垂直轴指向西，**作业带自东向西排**——首轮核验与单测的方向断言写反（误以为西→东），按实际几何修正 verify-p4 与 variable-rate.spec 用例②③（首带在东=强苗，invert 后末带西侧弱苗拿高速率）；业务代码本身映射正确无需改。② **页面默认「自动选向」只保里程最短，可能恰与长势梯度平行**（实测自动选 90° 时逐带极差仅 0.02 公斤/亩）：Navigation.vue 新增提示——变量方案逐带极差 <1 公斤/亩时显示 info 告警引导取消自动选手工调方向（让作业带垂直于长势差异方向）；vue-tsc 预检过后按最小重建策略 edge 单目标重建换装（`docker build --target edge` + `up -d edge`，本次 compose 连带重启了 postgres/app 均恢复 Healthy），线上 bundle 命中新提示文案，复跑核验仍 12/12 PASS。
- **页面目视确认未完成（如实记录）**：浏览器子代理因 IDE 原生浏览器视图隐藏（viewport 0×0）叠加自签证书拦截页无法交互而受阻，未产出截图。已用**页面等价核验**（`.runtime/verify-p4-page-equiv.mjs`，按四情页 loadGrowthGrid 与导航页 planCoverageNow 的真实编排与默认参数复现）证明数据链路：热力块 15 格可出图无警告；变量方案默认参数下自动选向 90° 逐带几乎无差异（新提示会引导调方向），手工方向 0° 时差异显著。目视出图待浏览器面板可用后补确认。
- **迁移号口径更新**：056 被遥测种子占用，P5 A13 顺延为 057。单测九用例已于续十全量跑全过（方向断言已按实际铺带口径修正）。

### 2026-11-18（续六）：P5 视频与移动交付（A13 分屏+录像留档 + A17 移动端 H5，迁移 057 已写未应用）

- **迁移（已写未应用，部署待点名）**：`057_video_recording_archives.sql`——新表 `video_recording_archives`：source CHECK 三码（AI_EVENT/ALERT/MANUAL）、status CHECK 三态（PENDING/ARCHIVED/FAILED）、pre/post_seconds CHECK 0..600、storage_key/playback_url 默认空串**不伪造回放地址**、settled_at 可空；租户时间倒序与摄像机时间两索引。PENDING=流媒体未接入的诚实状态，片源生成属 B 类流媒体依赖。
- **A13 录像留档后端**：video-service 新 `recording-archive.repository.ts`（SQL/InMemory 双实现 + `archiveWindow` 纯函数）；`GET/POST /api/v1/video/recording-archives`（列表按摄像机/来源/状态/时间段筛选，非法枚举 400；人工补登校验摄像机存在 404、窗口 0..600 整数、note≤500，落 MANUAL/PENDING）；**AI 事件自动留档**：POST /ai-events 落库后 best-effort 登记事件时刻±窗口档案（env `VIDEO_ARCHIVE_PRE_SECONDS` 默认 30 / `VIDEO_ARCHIVE_POST_SECONDS` 默认 60），失败只 warn 不阻断识别主链路；内部回填 `POST /api/v1/internal/video/recording-archives/:id/settle` 只认 x-internal-token（constantTimeEquals），只接受 ARCHIVED/FAILED，ARCHIVED 必带 storageKey 或 playbackUrl，供 B 类流媒体接入后回填。网关 /video 前缀权限映射自动覆盖新子端点。
- **A13 多画面分屏前端**：video/Index.vue 实时监看页签改 1/2/4/9 分屏（CSS grid）：每屏独立换台下拉 + 截图/云台/全屏/刷新；**播放器实例按 `slot-${index}` 键管理，切换分屏先 teardownSlots 逐屏 destroyEngine 再重建，单屏换台先销毁旧引擎，onUnmounted 全量销毁——分屏切换不泄漏播放器实例**；在线可播摄像机优先自动分配，空位诚实显示「未分配摄像机」（不新增演示摄像机，避开 video-http.spec 的 ONLINE total===3 断言）。新增「录像留档」页签：筛选表格 + 人工补登对话框 + 回放对话框（ARCHIVED 才有片源，PENDING 明示待生成）。
- **A17 移动端 H5**：新建独立工程 `apps/mobile`（@agri/mobile，Vue3+Vite+TS，**不引 UI 库手写 m-* 样式体系，不混入 apps/web 桌面布局**）：fetch 封装（401 自动回登录）、hash 路由 + vite base '/m/'、localStorage 键 `agri_mobile_token/user` 与桌面端隔离互不踢线；登录页 + 权限过滤 tabbar（与桌面 checkPermission 同口径）；三业务页——**驾驶舱**（地块/面积/在线设备/进行中任务四统计卡 + 待处置告警前 5 条，Promise.allSettled 单源失败不拖垮整页）、**巡田**（地块/事件筛选 + 分页加载 + 巡田登记弹层，事件限人工白名单排除灌溉/施肥完成两设备专属码）、**任务回执**（状态 chips 筛选 + 详情弹层：待执行→开工/取消，进行中→提交回执（outcome/完成面积/备注）/取消，version 乐观锁 409 提示并刷新，写操作按 operation:write 控权）；375px 宽可用（max-width 640 居中，弹层/安全区适配）。
- **部署接线（随下次点名部署生效）**：Dockerfile build 阶段追加 `pnpm --filter @agri/mobile build`，edge 阶段 COPY mobile/dist → /usr/share/nginx/html/m；nginx 新增 `location /m/` alias 块（index 不缓存，带哈希静态资源由既有正则 location 接管长缓存）；pnpm-lock.yaml 已收录 @agri/mobile importer（依赖版本与 web 完全一致复用既有解析，Docker --frozen-lockfile 可用）。
- **单测（续十全量跑全过）**：`video-service/test/recording-archive.spec.ts` 六用例——仓储筛选/租户隔离、settle COALESCE 保留未提供字段、archiveWindow 边界、AI 自动留档窗口断言、人工补登 400/404、internal settle 401/400/404/200。
- **交付口径**：本地 `tsc -b`（全部后端）+ `vue-tsc`（web + mobile）三项类型预检全过；单元测试/冒烟/浏览器实操未跑，镜像未重建；迁移 057 未应用（P5 部署未被点名）。至此 A 类 12 项排期全部交付，P5 部署待点名。

### 2026-11-18（续七）：P5 部署收口（迁移 057 已应用，用户点名「下一步」）

- **迁移应用**：`node scripts/migrate-postgres.mjs` 应用 057（video_recording_archives，7ms）。
- **最小化重建**：本批涉后端 video-service + 双前端 + Dockerfile，需双目标：`docker build --target app` 与 `--target edge` 分别构建（build 阶段共享缓存，mobile vite 构建与 /m/ COPY 均执行）+ `compose --profile app up -d`（不带 --build）换装；app Healthy / edge Up，postgres/minio 未重启保持 Healthy。
- **只读核验（`.runtime/verify-p5.mjs`）15 项全 PASS**：留档列表分页结构/非法 source·status 400；人工补登幽灵摄像机 404/非法 eventAt 400/窗口超 600 秒 400；补登落 MANUAL/PENDING 档案（窗口 90 秒、无伪造回放地址）与筛选回查；**内部回填接口不经网关暴露**（网关无 /internal 路由），用 docker exec 在 app 容器内直连 video-service 核验错凭证 401/非法状态 400/幽灵档案 404/FAILED 回填 200，回填后经网关回查 FAILED；ONLINE 摄像机 total===3 回归（未新增演示摄像机）；桌面 bundle 扫 38 chunk 命中录像留档/未分配摄像机/人工补登三标记；**移动端 https://localhost/m/ 入口可达**（viewport + 入口 js），扫 5 chunk 命中驾驶舱/巡田登记/任务回执三标记，依赖 API（plots/stats、farm-tasks、trace/records）可用。
- **核验副产物（如实记录）**：一条 MANUAL 演示档案（note「P5 部署核验演示档案」）经内部接口回填为 FAILED（message「流媒体服务未接入」诚实终态），未动任何既有业务数据。
- **未做（如实记录）**：单测六用例已于续十全量跑全过；浏览器目视未做（自签证书 + IDE 视图限制，与 P4 同口径）；分屏切换不泄漏与 375px 观感待用户浏览器验收。

### 2026-11-18（续八）：A 类最后两项缺口收口——任务时间/天气冲突提示 + 数据字典/资产目录

- **任务时间窗重叠提示（8.7）**：`conflictsOf` 由「同地块/负责人/设备命中才提示」泛化为**重叠即提示**：无共用资源也给一条「计划时间窗重叠」缘由，只提示不阻断；SQL 侧 conflicts 候选去掉资源 OR 预筛（只留租户/在册/未结束/排过时间），内存侧候选取全租户任务，双仓储仍共用同一纯函数。`GET /farm-tasks/:id/conflicts` 数组契约不变。
- **恶劣天气冲突提示（8.4/8.7）**：新 `operation-service/weather-conflict.ts` 纯函数 `weatherConflictsOf`：阈值与 weather-service `ADVISE_THRESHOLDS` 同源（降雨概率 50%/雨量 8mm/风速 8m/s/风力 4 级/最高温 33°C/最低温 5°C，两处修改须同步，不跨服务引源码）；农场日历日固定东八区，计划窗 [开始, 结束??开始] 与预报日求交逐日判定：灌溉雨→推迟、施肥雨→顺延、喷药风→CRITICAL/雨→改期/高温→避午间、耕整/播种/除草雨→泥泞改期、播种低温→冻害；未排时间/预报未覆盖（七日之外）/缺测诚实返回空数组。取数 `createWeatherForecastFetcher`（与决策侧同一接入模式：身份头透传、2 秒超时、失败 undefined，要素缺测整条跳过不补 0），main.ts 注入 `WEATHER_SERVICE_URL`。创建 201 响应附 `weatherConflicts`，新增 `GET /farm-tasks/:id/weather-conflicts` 供改期后回查。前端 Task.vue：创建提示合并排期/天气冲突，详情弹层新增「天气适宜性」区块（CRITICAL/WARNING 分级 tag，空态区分未排时间/预报未覆盖）。
- **数据字典/资产目录（11.1/11.4）**：迁移 `058_data_catalog.sql` **已应用部署（续九）**：`platform_data_assets`（五类 SPATIAL/DEVICE/TELEMETRY/BUSINESS/STATS，code 取真实表名，租户内唯一）+ `platform_data_dictionary`（(租户,资产,指标) 唯一杜绝同指标多口径），种子 26 资产 + 26 字典条目只登记真实存在的表与指标（单位对照 contracts payload 与四情页指标目录，waterVolume 核实为 m³）。`data-catalog.repository.ts` 双仓储同口径（构造函数默认空，种子由服务工厂/迁移注入）；八端点 CRUD：资产编码/字典 assetCode·metricKey 不可改（改口径应新建）、重码/重键 409、删资产引用守卫 409、非法分类/编码 400、写操作全审计留痕（dataAsset.*/dataDictionary.*）。权限码 `system:data` 三处接线：contracts `PERMISSION_CATALOG`、gateway authz 两前缀、platform `pathPermissions`。前端新 `system/DataCatalog.vue`（资产/字典双页签，统一查询条+分页+新建/编辑/删除，编码类字段编辑时禁用），路由 `/system/data-catalog` + 一张图 panelComps/menuGroups 系统管理组登记（perm 过滤）。
- **单测（续十全量跑全过）**：`operation-service/test/weather-conflict.spec.ts` 十六用例（纯函数各类型判定/东八区窗交集/缺测不判、conflictsOf 泛化重叠、HTTP 创建注入/失败降级/回查 404·200、fetcher 缺测过滤与降级）；`platform-service/test/data-catalog.spec.ts` 十用例（双仓储口径/种子对齐/租户隔离、HTTP CRUD/400·409·404/引用守卫/审计留痕）。
- **文档修正**：审计表 A14/A15 行「迁移 054/055 已写未应用」为过时措辞（P4 部署时已应用），改为「已应用部署」；A5/A11 行随本批划完成。至此 A 类 18 项代码侧缺口全部收口。
- **交付口径**：后端 `tsc -b` 与 web `vue-tsc` 类型预检全过；单测/冒烟/浏览器实操未跑；迁移 058 已于续九部署应用，双目标镜像重建换装，只读核验 20 项全 PASS（见续九节）。

### 2026-11-18（续九）：续八部署收口（迁移 058 已应用，用户点名「下一步」）

- **迁移应用**：`node scripts/migrate-postgres.mjs` 应用 058（platform_data_assets + platform_data_dictionary，40ms），种子 26 资产 + 26 字典条目随迁移落库。
- **构建网络绕行（如实记录）**：容器内 registry.npmjs.org 大包（element-plus/hls.js/typescript）tarball 下载持续超时，原样重试三次均败；实测 **pnpm 11 不认 `npm_config_*` 环境变量**（export 后仍走 npmjs），改用临时构建文件 `.runtime/Dockerfile.xu8`（与根 Dockerfile 一致，仅两处 install 前 `pnpm config set registry https://registry.npmmirror.com` + fetch-retries/fetch-timeout 写全局配置）构建成功；不改仓库 `.npmrc`（避免 bust COPY 层缓存与污染提交），临时文件用完已删不进提交。
- **最小化重建与换装**：`docker build --target app` / `--target edge` 分别构建（build 阶段共享缓存），镜像内验证含 weather-conflict.js / data-catalog.repository.js / 058 迁移文件；`compose --profile app up -d`（不带 --build）换装，app Healthy / edge Up，postgres/minio 未重启保持 Healthy。admin 通配权限由 platform 启动期幂等 seed，新权限码 system:data 自动覆盖无需补迁移。
- **只读核验（`.runtime/verify-xu8.mjs`）20 项全 PASS**：数据资产种子 26/SPATIAL 筛选 3/非法分类 400/未登录 401/改 code 400/删资产引用守卫 409；字典种子 26/readings 18 指标/soilMoisture %·waterVolume m³ 口径/重键 409/幽灵资产 404/权限目录含 system:data；创建排窗任务响应附 conflicts+weatherConflicts 数组、未排时间任务诚实空数组、weather-conflicts 回查与创建口径一致、幽灵任务 404、conflicts 数组契约不变；回归任务列表与 admin ["*"]；桌面 bundle 命中数据目录/资产目录/天气适宜性三标记。
- **核验脚本首跑 14/6 的根因与修正（如实记录）**：部署库任务表为空（046 清史后未重灌，内存种子 task-demo-NNN 只在内存模式注入），且 /plots 响应字段为 parcelCode 非 code；改为动态创建两条核验任务（排窗 SPRAYING/未排时间 IRRIGATION）后回查再归档，拒绝路径零写入不变。
- **核验副产物（如实记录）**：两条「部署核验演示任务」验证后 DELETE 归档（与地块同口径软删，行留表里列表/详情读不到），未动任何既有业务数据。
- **未做（如实记录）**：单测十六+十用例已于续十全量跑全过；浏览器目视未做（自签证书 + IDE 视图限制，与 P5 同口径）；数据目录页与天气适宜性区块观感待用户浏览器验收。

### 2026-11-18（续十）：全量单测执行与历史积压收口（726 用例全绿）

- **执行**：`pnpm exec vitest run` 全量 **726 用例 = 708 通过 + 18 跳过（it.skip）+ 0 失败**；续八 16+10 用例、P4 九用例、P5 六用例等历史积压全部跑过。
- **首跑 37 失败两类修复（只改测试与测试基建，未动业务码）**：
  - 31 例 view-harness 缺依赖注入：P4 四情页加 Leaflet 热力、P2 财务/溯源加 exportCsv、管线面板加 element-plus 后旧 spec 注入表未跟上——新增共享 `apps/web/test/map-stubs.ts`（leaflet/basemap 结构桩），五个 agro spec 补 leaflet+basemap、finance/trace 补 exportCsv 桩、InfraLinePanel 补 element-plus 桩；TestNode 补 `style` 空对象支持 v-show（P4 热力块新增）。
  - 6 例断言口径过时（业务行为符合规范，测试随更新）：telemetry recordedAt 经 toIsoTimestamp 统一毫秒式；toDetection 补还原 eventType（P2 七类事件）；MESSAGE_TEMPLATE_TOPICS 补登记 telemetry.ai.detected；video 重试提示优先透传服务端 forwardMessage；finance getSummary 拉两次（汇总卡 + 监管报表）。
- **并行争抢治理（如实记录）**：默认吃满核数（20 线程）并行时 Windows 下连接级 fetch failed / 首用例超时漂移于各 HTTP 用例（单文件跑均绿）→ vitest.config 限 `maxForks: 4` + `retry: 1` 兑底（均带注释说明）；终次全量跑全绿且 0 次重试。
- **交付口径**：`tsc -b` 类型预检过；本批无前端 src 改动（vue-tsc 不在范围）；无业务码变更无需重建镜像；浏览器目视仍未做。

### 2026-11-18（续十一）：全量冒烟执行与清史态适配收口（14 脚本全绿）

- **执行**：14 个冒烟脚本全部通过。外部网关型 4 个直接打已运行部署（filters 32 项 / demo 37 项 / zones 全段 / weather 13 项）；自拉起型 10 个先 `pnpm run build` 刷新 dist 再逐个执行（gateway / services / authz / identity / events / consumers / decision-telemetry / protocol / receipt / messages，identity 显式 DB_URL）。
- **首跑 6 失败修复（只改冒烟脚本，未动业务码）**：
  - **filters 适配 046 清史态**：任务/指令/财务/溯源/遥测告警五域基数为 0 时不再强求命中条数，新增 `checkClearedDomain` 验「筛选端点仍 200 且诚实返回空」（空列表可用态本身就是清史后的验收口径）；类型/状态/事件/kind 断言改从全量首条取实际值（不再写死 IRRIGATION/SENT/FARM_OPERATION/INPUT，冒烟自身联动会写入 QUEUED 指令与 PRESCRIPTION_ISSUED 溯源）；财务汇总改与全量条目求和比对，不预设产出>0。
  - **weather 预警口径**：012 种子预警失效时间是落库时刻相对窗口（now()+22h 等），部署库运行多日后自然全部过期——生效中 0 条是诚实状态不算 FAIL，改验 active=false 全量历史回查非空；另 `process.exit(1)` 改置 `exitCode`，避开 Windows 下 fetch 句柄尚在关闭时强退触发 libuv 断言崩溃（src\win\async.c UV_HANDLE_CLOSING）。
  - **三个自拉起脚本端口 EACCES**：本机安全软件对 3213/3606/3651 回环绑定拦截（端口空闲也拒，实测邻近端口正常，非 Hyper-V 排除范围）——services file 改 3215、events decision 改 3608、device-protocol control 改 3655，均带注释。
  - **message-preferences 目录口径过时**：偏好目录断言从写死 2 主题改引契约 `MESSAGE_TEMPLATE_TOPICS`（P2 新增 AI 识别主题后已扩至 8 项，逐主题在场校验，后续新增主题不再过时）。
- **副产物清理（保持部署清史态）**：weather 决策联动与消息冒烟自动指令在部署库留下处方 1 / 指令 6 / 溯源 2 / 消息 5 / decision_outbox 1，单事务外科清除（辅表 executions/outcomes 本就 0 行）；zones 冒烟地块与续九核验任务保持软删归档（与归档语义一致，列表不可见）；自拉起脚本自建 P-SMOKE 前缀数据各自 cleanData 已清（设备/读数/事件日志复查均 0）。清理后复跑只读 filters **32 项全 PASS**，app 容器仍 Healthy。
- **交付口径**：无业务码变更无需重建镜像；单测续十全绿后本批未改业务码不重跑；浏览器目视仍未做。至此 A 类 18 项缺口的交付、部署、单测、冒烟四层验证全部收口。

## 未完成功能清单（2026-11-17 审计，2026-11-28 复核）

> 口径：A 类是不依赖外部条件、可在现有代码上补齐的功能缺口；B 类依赖现场硬件 / 第三方系统 / 算法服务，与「下一步」第 10 条既有口径一致；C 类是已文档化的刻意架构偏差，不是漏实现。A 类 18 项现已全部完成并部署；B 类按 2026-11-28 的实际交付状态复核，已完成的 MQTT/EMQX、知识库问答和启发式预测不再作为缺口。每条均经代码与交付记录核实，不臆造。

### A. 代码侧缺口（可排期补齐）

| # | 需求条款 | 缺口 | 代码证据 |
| --- | --- | --- | --- |
| A1 | 5.2 地图工具 | ~~无测距测面、图幅导出、大屏投放模式~~ **已完成**（2026-11-18，P1：MapMeasure + mapExport + 大屏模式） | `dashboard/Index.vue` 工具行接测距/测面/导出/大屏 |
| A2 | 5.4 快捷入口 | ~~无「一键巡田 / 快捷灌溉 / 作业计划 / 设备列表 / 报表中心」入口簇~~ **已完成**（2026-11-18，P1；报表中心路由投入产出页，监管统计报表本体已随 A4/P2 落在该页） | 驾驶舱 quick-cluster 五入口经 checkPermission 过滤 |
| A3 | 5.4 告警处置 | ~~消息中心无「派单处置 / 忽略」操作~~ **已完成**（忽略 2026-11-17 迁移 `041`；派单 2026-11-18 P2 迁移 `048`，仅告警可派、与忽略互斥） | `message-service` `/messages/:id/ignore` + `/messages/:id/dispatch` + 前端派单对话框 |
| A4 | 2.1 / 5.4 报表导出 | ~~仅地块列表支持 CSV 导出~~ **已完成**（投入产出与溯源导出 2026-11-17；监管统计报表与报表中心 2026-11-18 P2，五源前端聚合+CSV） | `finance/Index.vue` 监管统计报表卡、`trace/Index.vue` 引用 `exportCsv` |
| A5 | 8.7 任务调度 | ~~无优先级设置、冲突检测~~ **优先级与同地块/负责人冲突提示已完成**（2026-11-17，迁移 `042`）；**设备自动排队已完成**（2026-11-18 P3，迁移 `052` 已应用部署：device_id + queue 端点位次 + 同设备冲突提示）；**时间窗重叠与恶劣天气冲突提示已完成**（2026-11-18 续八，无迁移：重叠即提示 + 七日预报逐日适宜性判定） | `task.repository.ts` `conflictsOf`/`queueCompare` + `weather-conflict.ts` + 创建响应 `conflicts`/`weatherConflicts` + `/farm-tasks/queue`、`/farm-tasks/:id/weather-conflicts` |
| A6 | 8.4 / 9.4 定时与自动停灌 | ~~「达到上限自动停止」未联动~~ **上限自动停灌已完成**（2026-11-17，迁移 `040`，只撤 QUEUED，在途走急停）；**定时执行已完成**（2026-11-18 P3，迁移 `050` 已应用部署：scheduledAt + dueOnly 到点领取，无独立定时器） | `control-service/consumer.ts` above 分支 + `/commands/:id/cancel` + `/device/pending` dueOnly |
| A7 | 8.1 / 8.8 指令类型与应急 | ~~指令仅五类；无暂停/续作、返航、断电、切换机具~~ **已完成**（2026-11-18 P3，迁移 `050` 已应用部署：十一码 + PAUSED 状态机 + PAUSE/RESUME 同事务联动 + POWER_OFF 到位确认） | 迁移 `050` CHECK 与 `contracts/events/payload.ts` 同口径 |
| A8 | 14.3 范围管控 | ~~指令无「授权地块 + 授权时间段」范围校验~~ **已完成**（2026-11-18 P3，迁移 `051` 已应用部署：授权表设备/地块通配 + 时间窗闭区间，空表放行、超范围人工下发 403，管理三端点） | `authorization.repository.ts` + `/control/authorizations` |
| A9 | 4.1 地块流转 | ~~变更历史无流转（权属变更）动作~~ **已完成**（2026-11-17，迁移 `043` + `/plots/:code/transfer` + 详情页流转入口） | `plot_change_logs` 动作枚举含 TRANSFER |
| A10 | 4.4 线路属性 | ~~线路台账无宽度、限速、适用机型、启用/停用、模板复用~~ **已完成**（2026-11-18 P2，迁移 `047` 已应用部署）；轨迹采集生成线路仍无（依赖农机 T-Box，B 类） | `infra-line.repository.ts` 五字段 + `/infra-lines/from-template` + 台账表单筛选 |
| A11 | 11.4 数据质量治理 | ~~遥测上报无可疑标记、补值剔除与异常日志~~ **已完成**（2026-11-18 P2，迁移 `049` 已应用部署：三类标记+曲线汇总剔除+异常日志端点）；**数据字典/资产目录已完成**（2026-11-18 续八，迁移 `058` 已应用部署） | `telemetry-service/quality.ts` + `/telemetry/quality-logs` + Monitor 异常日志卡 + `platform-service/data-catalog.repository.ts` |
| A12 | 7.3 视频 AI 事件契约 | ~~AI 事件仅虫情一类~~ **已完成**（2026-11-18 P2，迁移 `048` 已应用部署：七类事件+条件必填+按类型转发+消息模板）；模型本体仍 B 类 | `video-service/ai-event.ts` 白名单 + telemetry `/ai-events` + contracts `AiDetectedPayload` |
| A13 | 7.1 / 7.2 多画面与录像留档 | ~~单路播放 + 截图，无多画面分屏监看；无告警时刻前后录像片段自动留档~~ **已完成**（2026-11-18 P5，迁移 `057` 已应用部署：1/2/4/9 分屏逐屏截图/PTZ + 留档档案表 + AI 事件自动留档 + 内部回填接口）；片源生成属 B 类流媒体 | `video/Index.vue` 分屏 + `recording-archive.repository.ts` + `/video/recording-archives` |
| A14 | 6.2 长势分布图 | ~~四情页有生育期时间轴与提前/滞后对比，无地块内空间长势分布图~~ **已完成**（2026-11-18 P4，迁移 `054` 已应用部署：设备安装坐标 + IDW 网格热力端点 + 四情页热力块，空数据降级）；反演输入（多光谱影像）属 B 类，samples 覆盖口已留 | `telemetry-service/growth-grid.ts` + `/telemetry/growth-grid` + `agro/Index.vue` 热力块 |
| A15 | 8.3 / 9.3 变量作业 | ~~无变量播种与地块内网格级变量施肥方案~~ **已完成**（2026-11-18 P4，迁移 `055` 已应用部署：覆盖路径逐带速率映射 + 用量汇总 + 方案落库，空网格降级均一速率）；变量执行硬件属 B 类 | `operation-service/variable-rate.ts` + `/operations/variable-rate-plan` + Navigation.vue 变量选项 |
| A16 | 14.4 审计留存策略 | ~~审计日志无「留存 ≥6 个月」的归档/清理策略~~ **已完成**（2026-11-17，180 天硬底线 + 启动/周期清扫 + 策略观测端点） | `role.repository.ts` `purgeBefore` + `main.ts` 清扫定时器 |
| A17 | 2.4 移动端 | ~~仅 Web SPA，无小程序/混合应用~~ **已完成**（2026-11-18 P5：独立 `apps/mobile` H5 工程，驾驶舱/巡田/任务回执三页，375px 宽可用，/m/ 子路径部署接线已留）；小程序另立项评估 | `apps/mobile`（Vue3+Vite，无 UI 库轻量样式） |
| A18 | 6.1 / 9.2 EC/pH 闭环 | ~~无肥液 EC/pH 偏离自动调整配比联动~~ **已完成**（2026-11-18 P3，迁移 `052`/`053` 已应用部署：三条规则种子 + adjustEcPh 保守配比处方同事务签发，幂等按事件）；传感与执行硬件属 B 类 | `ec-ph-adjust.ts` + decision consumer onThresholdBreached + 迁移 `052`/`053` 种子 |

### A 类剩余 12 项缺口排期（2026-11-18 用户点名）

> 口径：12 项 = 审计表未划完成行（A1/A2/A7/A8/A10/A11/A12/A13/A14/A15/A17/A18）；按依赖与价值分五批，批内可并行、批间顺序交付；每批独立可部署（纯前端批走 edge 单目标，迁移批应用待点名）。估时为单人开发人日，含自验不含 B 类外部联调。**P1（A1/A2）已于 2026-11-18 交付并部署；P2（A10/A12/A11 + 伴随 A3/A4）同日交付并经点名部署（迁移 047–049 已应用，只读核验 14 项 PASS）；P3（A7/A8/A18 + 伴随 A5 排队/A6 定时）同日交付并经点名部署（迁移 050–053 已应用，只读核验 13 项 PASS，053 为部署核验暴露的规则唯一键修复）；P4（A14/A15）同日交付并经点名部署（迁移 054–056 已应用，只读核验 12 项 PASS，056 为点名补种的遥测演示种子）；P5（A13/A17）同日交付并经点名部署（迁移 057 已应用，只读核验 15 项 PASS），**12 项全部交付并部署完毕**。P4 迁移号因 053 被部署修复占用顺延为 054/055，056 被遥测种子占用，P5 A13 顺延为 057。**

| 批次 | 项 | 内容摘要 | 迁移 | 估时 | 依赖/验收要点 |
| --- | --- | --- | --- | --- | --- |
| ~~P1 纯前端快赢~~ ✅ | A2 | 驾驶舱快捷入口簇（一键巡田/快捷灌溉/作业计划/设备列表/报表中心），路由既有面板/页 | 无 | 1d | ✅ 已交付：入口经 checkPermission 过滤；panelComps 登记同步 |
| ~~P1~~ ✅ | A1 | 地图测距/测面（临时层+实时 tooltip）、图幅导出 PNG、大屏投放模式（隐菜单面板+字号放大） | 无 | 2d | ✅ 已交付：测面复用 polygonAreaMu 同公式；导出含边界，可跨域源含底图（谷歌/高德退矢量图幅） |
| ~~P2 台账与契约~~ ✅ | A10 | 线路宽度/限速/适用机型/启用停用/模板复用 | 047 | 2d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：CHECK 与 contracts MachineType 同步；台账表单与筛选可用 |
| ~~P2~~ ✅ | A12 | AI 事件类型扩 PERSON_INTRUSION/MACHINE_STATUS/FLOOD/LODGING/FIRE/SMOKE，pestType 改条件必填+消息转发 | 048 | 1.5d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：契约与网关回调登记同步；模型本体仍 B 类 |
| ~~P2~~ ✅ | A11 | 遥测质量标记（超量程/连续不变/时间戳异常）+曲线与汇总剔除+异常日志端点 | 049 | 2.5d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：三类标记纯函数可注入冒烟；数据字典/资产目录另列（后于 2026-11-18 续八补齐，迁移 058 已应用部署） |
| ~~P3 控制深化~~ ✅ | A7 | 指令扩 PAUSE/RESUME/RETURN_HOME/POWER_OFF/TOOL_SWITCH/TILLAGE | 050 | 3d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：PAUSED 状态机 + PAUSE/RESUME 同事务联动；contracts payload 同步 |
| ~~P3~~ ✅ | A8 | 指令授权地块+授权时间窗范围校验（三重管控升四重） | 051 | 2.5d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：空表放行、超范围人工下发 403；管理三端点 + 前端授权对话框 |
| ~~P3~~ ✅ | A18 | EC/pH 偏离规则种子+决策联动肥液配比调整处方 | 052/053 | 2d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：依赖 A11 质量标记防误触发；处方幂等按事件、人工确认路径；053 修规则唯一键并入方向 |
| ~~P4 空间与变量~~ ✅ | A14 | 地块内网格长势分布热力层（IDW 插值遥测+生育期），多光谱输入留 B 类接口 | 054 | 3d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：空数据降级；验收前置已解决（056 补种 8 台演示采样节点构成空间梯度，热力出图已经页面等价核验证明，目视截图待浏览器面板可用） |
| ~~P4~~ ✅ | A15 | 网格级变量播种/施肥方案（分区速率表+coverage 逐带速率输出） | 055 | 4d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：逐带速率差异与 invert 反转线上验证；单测续十全量跑全过（方向断言已按铺带自东向西口径修正）；依赖 A14 网格基础 |
| ~~P5 视频与移动~~ ✅ | A13 | 2/4/9 分屏监看+逐屏截图/PTZ；录像留档仅留接口与档案表（片源依赖 B 类流媒体） | 057 | 3d | ✅ 已交付并部署（迁移已应用，只读核验 PASS）：分屏切换 teardownSlots 逐屏销毁不泄漏播放器实例；AI 事件自动留档 best-effort + 内部回填接口 |
| ~~P5~~ ✅ | A17 | 移动端 H5 响应式优先（驾驶舱/巡田/任务回执三页），小程序另立项评估 | 无 | 10d | ✅ 已交付并部署（/m/ 上线，核验 PASS）：独立 apps/mobile 工程不混桌面布局，375px 宽可用 |

- **合计**：12 项主 list ≈36 人日（P1 3 / P2 6 / P3 7.5 / P4 7 / P5 13，含批次内并行压缩空间）；**P1–P5 全部交付并部署**。
- **伴随小项**（部分完成行的残留，不计入 12 项）：~~A3 派单处置（1d，随 P2）~~ ✅、~~A4 监管统计报表与报表中心本体（2d，随 P2）~~ ✅（均 2026-11-18 交付）、~~A5 自动排队（1d，随 P3）~~ ✅、~~A6 定时执行调度器（1.5d，随 P3）~~ ✅（均 2026-11-18 交付，迁移已应用）。
- **顺序理由**：P1 无迁移零风险先见效果；P2 为 P3/P4 提供质量标记与契约基础；A18 挂 P3 末因依赖 A11；P4 依赖数据积累故置后；P5 重且部分悬 B 类殿后。

### B. 外部依赖（需现场 / 第三方条件，平台侧接口已就绪或已留痕）

- **真实设备本体与点位**：平台已支持 HTTP、Modbus TCP、Modbus RTU、MQTT、PLC Modbus TCP、Siemens S7、Mitsubishi MC、OPC UA 八种协议，并提供现场网关、指令领取、回执、超时收口、急停确认、计量与结单回流；仍缺现场泵阀/水肥机/PLC 的权威点位表、寄存器字序与倍率核验，以及农机 T-Box、云台网关的真机联调。真实农机调度目前仍未下发到车。
- **算法模型与效果评测**：农情/虫情/灾情图像识别、灌溉施肥预测和病虫害风险模型仍依赖外部算法服务或后续模型训练；平台侧已交付规则引擎、处方留痕与效果回流、知识库检索增强问答，以及墒情外推/虫害风险/产量折算的启发式预测预警，但这些不等于已完成识别模型部署或效果评审。
- **视频国标与流媒体**（12.2）：GB/T 28181 接入、SRS/ZLMediaKit 转码录像仍待外部条件；当前为 HLS 直拉、公开演示流与摄像机侧录像查询，分屏、截图、PTZ、录像留档接口已就绪。
- **边缘计算网关**（13.1）：`infra/edge` 仍只承担 Nginx HTTPS 终止；**断网续传已在应用侧落地**——MQTT 入站落 `mqtt_deliveries` 退避重试，HTTP 拉取通道新增边缘 spool（中断/5xx 点按采集时间戳缓存、每 5 秒 FIFO 补传、幂等去重，见「当前状态」首条）。仍待实现的是网关级（非应用进程内）的本地持久化队列与断网期间的本地联动，需现场边缘硬件确定部署形态。
- **第三方对接**（12.3）：区域监管平台上报、农机调度平台、农产品追溯平台下游（加工/物流/质检）、保险金融脱敏共享仍待对接。
- **验收流程项**：500 用户 / 5000 设备性能压测（2.4）、现场验收、双人复核（`DUAL_REVIEW_RECORD.md` 为流程记录，系统内无敏感操作双人复核流）。压测脚本与本机基线已产出（`perf-load.mjs`，见「当前状态」首条），正式容量结论仍需真机/公网条件下的现场压测。

**2026-11-28 复核结论**：A 类代码侧缺口已全部收口；MQTT/EMQX 已于 2026-11-19 接入，并于 2026-11-24 完成 TLS、认证、ACL 与遥测/指令/回执全链路验证；知识库检索增强问答与 AI 通道已于 2026-11-20 交付；启发式预测预警已于 2026-11-20 部署。上述三项不再列入未完成项。当前 B 类剩余项以上述真实设备、算法模型、视频国标、边缘计算、第三方对接和验收流程为限。

### C. 已文档化的架构偏差（刻意简化，非漏实现）

- **时序库 / 缓存 / 消息队列**：方案选型 TDengine/Redis/Kafka，实际时序数据采用 PostgreSQL/TimescaleDB，跨服务事件采用 PostgreSQL `event_log` + 各服务 `*_outbox` + 消费位点；未引入独立 Redis/Kafka（README「关键约定」：时序数据不在 `@agri/db` 范围，缓存由各服务自行接入）。
- **后端框架**：方案写 NestJS，实际为原生 `http.createServer` + `@agri/shared` 守卫的轻量实现（脚手架说明口径，见 `.qoder/rules/backend-service.md`）。
- **接口字段命名**（12.4）：方案要求小写下划线，实际内外 API 统一 camelCase（`ApiResponse` 契约）；时间已按带时区 ISO 8601。
- **空间运算**：按方案下沉 PostGIS/SQL，面积口径三份实现同步（README「关键约定」）。
- **移动端 H5 的职责边界**（2026-12-21）：`/m/` 定位为**现场执行端**——覆盖驾驶舱、巡田、任务回执、设备/实时监控、四情处置、控制指令、水肥灌溉、视频、气象、决策四页、投入产出、片区/种植季/导航、生产溯源与系统管理的**查看与现场处置**；台账的建档、编辑、合并、拆分、角色权限配置等**建账类操作仍只在桌面端**（`apps/web`）。理由是手机端不做多边形画界与批量表单，重复实现会变成两套口径。移动端路由共 25 条，与桌面端菜单逐项对应，缺的只是上述写操作入口。

## 下一步（中断后从这里继续）



> **交付口径（2026-11-11 起，用户长期要求）**：改完直接 `git commit` + `git push`，**不再**跑单元测试 / `tsc -b` / `pnpm build` / `smoke-*` 冒烟 / 浏览器实操验证，**不再**重建或重新部署 `app`、`edge` 镜像。迁移文件照常编写，只在用户点名时才应用到库；风险较高的改动收工时注明「未跑验证」即可。

首版业务链路与 A 类代码侧缺口均已闭环，剩余工作以正式验收、现场硬件与算法联调、外部系统对接为主。**代码侧缺口见上方「未完成功能清单（2026-11-17 审计，2026-11-28 复核）」A 类 18 项，均已补齐并部署；B 类外部依赖按 2026-11-28 复核口径执行，MQTT/EMQX、知识库问答和启发式预测预警不再列为未完成项**：

1. **已完成**：会话持久化与口令强散列（`007` 迁移 + `SessionRepository` + scrypt + `POST /auth/refresh`），旧 token 重启后仍有效，改密/删号即时回收会话。
2. **已完成**：部署编排（`Dockerfile` 双目标、compose `app`/`edge`、HTTPS 终止、`AUTH_GUARD_MODE=enforce`、连接池与内部凭证配置）；已在本机完成镜像构建与容器实跑复验（详见「本机容器化部署实录」）。环境侧约束：`docker.io` 直连不可用，需先把基础镜像经镜像源拉取并重打 tag。
3. **已完成**：业务增强（需求矩阵中 4 个部分完成项已补齐）
   - 苗情/虫情/灾情：`telemetry_rules` 阈值规则 + 四情汇总与「农情四情」页；
   - 视频 AI 联动：识别回调 → 虫情告警 → 消息中心（含免令牌回调白名单）；
   - 水肥配比与搅拌策略、变量灌溉曲线（`buildIrrigationPlan` + 预演页）；
   - 一张图的线路/管线图层（`infra_lines` + Leaflet 线图层）。
4. **已完成**：片区与导航独立模块（需求矩阵最后一项「部分完成」）
   - 片区台账：`plot_zones` + `/api/v1/zones`（建档/改名/删除、地块划入移出、按片区过滤、成员地块凸包现算）；
   - 田间导航：`POST /api/v1/operations/path-plan`（最近邻排站 + 2-opt、机耕道 Dijkstra 沿路里程、闭环返程、历史方案）；
   - 前端：地块管理 → 片区管理、农事管理 → 田间导航、一张图新增「片区范围」图层。
5. **已完成**：全页面演示数据（`010_demo_data.sql` + 内存服务种子 + `finance-service` SQL 接线），登录即可看到成体系的达川丘区数据。
6. **已完成**：气象服务完整实现与决策联动（`weather-service` 7 端点 + `012_weather_forecast.sql` + 前端气象页 + decision fetchRainProbability）。`pnpm smoke:weather` 13 项全 PASS。
7. **已完成**：和风天气（QWeather）可插拔接入与免费额度保护（`qweather.ts` v1 客户端 + `sync.ts` 定时同步器默认 **每日一次** + 启动周期内跳过 + 每日硬上限 + `/sync-status` 观测端点 + `dataSource` 字段），**前端接口全程只读本地数据库，页面刷新不消耗外部额度**；不配 Key 时保持本地仓储行为，配 Key 后外部预报与预警每日一次落库。v7 兼容口径见第 9 条。
8. **已完成**：管理员强制同步接口 `POST /api/v1/weather/sync-now`，需 `weather:sync` 权限（网关与服务双侧拦截）；bypass `dailyCallLimit`不走上限判定；前端 `views/weather/Index.vue` 顶部同步条仅管理员可见。单测新增 4 个端点用例 + 1 个 force bypass 用例 + 1 个网关路由用例（共 +6）。
9. **已完成**：和风 WebAPI v7→v1 接口迁移（`QWeatherMapper` 抽象、`createQWeatherClientV1`、经纬度参数、`X-QW-Api-Key`/JWT 认证、16 方位中文映射、severity/color 三向映射）；v1 无专属 Host 时自动不启动同步器，适配本地开发；旧接口可通过 `QWEATHER_API_VERSION=v7` 过渡。单测 +11（基线 216 → 227），冒烟 88 项全 PASS。
10. **未完成 / 外部依赖（需外部条件或用户确认，未擅自伪造）**：
   - 真实设备闭环：**平台侧已支持七种协议与真机模拟验证**——HTTP、Modbus TCP、MQTT、PLC Modbus TCP、Siemens S7、Mitsubishi MC、OPC UA 均已有驱动、现场网关模拟端和端到端冒烟；回执侧 `/control/device/dispatch` 领取、`/control/device/receipt` 回执、急停到位确认、超时收口与结单回流已闭环。仍缺的是**现场设备本体**：真泵阀/水肥机/PLC 的权威点位表、寄存器字序和计量倍率要与既有剖面对齐或新增剖面，农机 T-Box 与云台网关仍按 `dispatch`/`receipt` 契约自行回调；当前验证使用独立实现的模拟设备，真实硬件与协议规范逐项核验仍待现场条件；
   - ~~覆盖式路径规划~~：`#92/#93` 已实现牛耕式全地块布带（见 2026-11-12 一节）；**真实农机调度**仍需现场硬件与协议对接，方案目前只落到「可叠加地图的连续路径 + 里程/耗时」，不下发到车；
   - 决策侧内置图像识别模型、模型效果评审：识别仍由 `video-service` AI 事件承接，平台侧不内置/不评测模型；
   - 溯源下游环节（加工 / 物流 / 质检）：无外部系统可对接，`#77` 链条时间轴已如实标注为待接入，不编造节点；
   - 双人复核、正式备份/恢复演练、性能与现场验收：属交付流程/现场验收项，非代码缺口。
   - ~~地块合并 / 拆分~~：`#83` 已实现（凸包合并 + 操作人逐块画界拆分，见 2026-11-11 一节）；破坏性操作只经用户在前端真实触发，不代跑演示库。
   - ~~`PlotCreated` 下游消费~~：`#82` 已接入消息中心建档通知；`plot-service` 内存消费者仍只校验面积，属演示链路。
11. **待决（需用户点头，未擅自处理）**：
   - ~~超时未回执只做了「可见」，没有自动置 `FAILED` 或推事件~~：`#95` 已做（迁移 `033` 建 `control_outbox` + `ControlReceiptSweeper` 同事务收口推事件 + 消息中心告警，见 2026-11-12 收口一节）。「会覆盖现场迟到的真实回执」这一顾虑按**先到先得**处理：收口与回执抢同一个 `version`，谁先到终态另一边拿 409，不做覆盖式改写；~~演示库里 `010` 种子那几条陈旧在途指令会被首轮收口刷成 `FAILED` 并各推一条告警，当时给的口径是「不想动演示库就别启 `control-service` 的 HTTP 模式」~~（已做，迁移 `036` 按运行时同一口径预先收口演示行——`id LIKE 'cmd-demo-%'` + 仍在途双条件、`CASE status` 分写留言、不回填时间戳、不投递事件，见 2026-11-12「演示库陈旧在途指令收口」一节）；
   - ~~`EventTopic.ControlIrrigationFinished` 至今无生产者：`DONE` 回执已能落库，但把它转成事件回流感知/决策侧还没有消费闭环~~：`#96` 已做（灌溉指令 `DONE` 在同一事务写 `control_outbox`，`trace-service` 结档案、`message-service` 发通知，见 2026-11-12 结单回流一节）；~~**施肥作业的实际用量回流**没有对应载荷口径~~（已做，`control.fertilization.finished`，见 2026-11-12 施肥结单事件回流一节）；~~决策侧也尚未消费该事件做处方效果回流，仍待决~~（已做，见 2026-11-12「决策侧消费结单事件」一节：`decision_prescription_executions` 落库 + `GET /decision/executions`；`evaluateOutcome` 仍需人工在拿到复测墒情后触发，这不是缺口而是时机依赖外部读数）。
   - ~~`control_commands` 无 `tenant_id`（多租户下指令台账互通）~~：`#97` 已做（迁移 `032` + 仓储首参 + 可信头归属，见 2026-11-12 租户隔离一节）；~~**设备台账 `iot_devices` 仍是全局台账**，是否一并隔离待决~~（已做，迁移 `035` + `DeviceRepository` 首参 + `tenantOf` 归属，编号唯一改为租户内唯一，见 2026-11-12 设备台账租户隔离一节）；
   - ~~`.qoder/repowiki/**` 每次收尾都会被自动重生成（本轮 40+ 文件 M/D/??），与功能改动分开单独征询是否提交，目前仍未入库~~：本轮已按「单独一笔」入库（`62a3fea`，53 文件），此后每轮收尾仍会重生成，继续按「与功能改动分开、单独提交」处理；**注意重生成分支落后于当日功能**，事件类文档以 README / 本节为准；
   - ~~内存模式与 SQL 模式的行为差异（如 016 CHECK 要求 `CANCELLED` 必留 `cancelled_at`，而内存种子留空）要不要抹平~~：本轮已扫（见 2026-11-12「抹平双模行为差异」一节）——排序 / 关键字语义 / 建档默认列 / `ON CONFLICT` 保留原行 / 引用逃逸 / 边界校验 / 演示种子七条轴全部对齐，检索语义收敛到 `@agri/shared` 的 `likePattern` + `keywordHits` 两处权威。**刻意保留**：内存审计日志 500 条上限（RAM 护栏，SQL 侧才是可追溯台账）、内存演示任务的 `finishedAreaMu`（权威值在 `plot_records.area_mu`，内存模式没台账可读，宁缺勿造）；
   - ~~合并的凸包口径：选中互不相邻地块会框进中间空地，是否改为要求相邻校验或允许手工改边界~~：已改为服务端硬校验（`merge.geometry.ts` + `PLOT-409-003` + `PLOT_MERGE_ADJACENCY_M`，见 2026-11-12「地块合并要求相邻」一节）。~~连成一片但整体呈凹形的地块，凸包照样会吞中间空地，没有回显「凸包比源面积和多出多少」~~（已做，`#118`：`POST /plots/merge-preview` 与真实合并共用几何口径，弹窗回显源面积合计/凸包面积/差额并禁用会被拒的提交，见 2026-11-13 一节）。~~凹形地块的差额只是「看得见」，凸包仍会把中间空地计入新台账，要不要给手工改合并后边界的入口，等用户点头~~：**已做**，合并提交在预演显示凹形差额（`deltaMu > 0`）时改确认框，主按钮「编辑合并后边界」直接跳到新地块 `/plot/edit/:parcelCode`；合并语义与面积口径不变（面积仍只认几何现算，手工改边界只在合并完成后经通用编辑页进行），见 2026-11-13（续）「凹形合并的手工改边界入口」一节；
   - ~~演示库 `control_commands` 里还有 22 条 `036` 范围之外的陈旧 `QUEUED`~~：**已核实消解**，2026-11-13 收口任务上线后重查演示库，`control_commands` 状态分布已全为 `FAILED`、**已无 `QUEUED`/`SENT`/`ACKED`**，无需新写数据收口迁移，演示库数据未动（见 2026-11-13（续）「现场协议网关开关接入 compose 与演示库 QUEUED 收口核实」一节）。
   - ~~`operation_tasks` 无软删列，删除语义与地块/片区口径不一致（历史行硬删后无法辨别）~~：已抹平（迁移 `037` + `TaskRepository.remove` + `DELETE /api/v1/farm-tasks/:id` + `farm/Task.vue` 真实删除按钮，见 2026-11-12「农事任务软删除」一节）。归档只盖 `deleted_at`，不改 `status`/`version`、不校验状态；~~归档行只能直连库回查，前端也没有「已归档」筛选入口~~（已做，`#117`：列表三态 `archived=NONE|ONLY|ALL` + 详情 `includeArchived=true` + 前端筛选与归档时间列，跃迁与删除仍按在册口径，见 2026-11-13 一节）。~~任务侧没有地块那样的变更历史表，归档动作本身不留痕——谁在什么时候归的档只有 `deleted_at` 一个时间戳，没有操作人~~：已做，迁移 `039` 建 `operation_task_change_logs` 追加式留痕（建档/跃迁/归档，`actor` 取 `x-user-id`），任务变更与留痕同语句落库，`GET /farm-tasks/:id/history` + 详情页「操作历史」区块，见 2026-11-13（续）一节。
   - 现场网关的已知边界（`#114`，都是「宁缺不造」的结果，不是漏实现，见 2026-11-12「现场硬件协议」一节）：~~**① 处方自动指令不执行**——阈值/处方下发的指令参数是 `items`、没有分区，`executionPlanOf` 算不出 `plan`，网关就在领取之前判 `FAILED`~~（`#119` 已补：事件入队也走同一个 `executionPlanOf`，处方侧从地块台账取 `areaMu` 随事件带出，**单条灌溉明细**现在能推出现算包络并真实执行；施肥、多明细、面积缺测、定额越界与越限补灌仍写 `envelopeBlocked` 判 `FAILED`，网关把原因原样回给台账，见 2026-11-13 一节）。**①的剩余部分已于 2026-11-20 完成 D 类农艺口径确认并接入**：料液密度改为配置化回执换算；多明细处方按规则 A 的面积占比分摊；越限自动补灌按固定定额生成执行包络；施肥处方已可按水肥一体参数解阻，前端按设备类型采集参数。后续仍需现场设备实际参数核验；**② 施肥量回执**——`FERTILIZER_L` 剖面量出的是出液升数，千克数按配方千克/亩 × 面积现算，配置料液密度后可换算回执；**③ 网关开关**：`infra/docker-compose.yml` 已提供 `FIELD_GATEWAY_ENABLED: ${FIELD_GATEWAY_ENABLED:-}`，留空默认关，现场凭据就绪后置 1 启用，本机部署已启用（见 2026-11-13（续）与 2026-11-25 部署收口）。

## 验证记录

| 时间 | 命令 | 结果 |
| --- | --- | --- |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过 |
| 2026-11-03 | `Invoke-WebRequest http://127.0.0.1:3000/` | HTTP 200 |
| 2026-11-03 | `pnpm run build` | 通过 |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过 |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（分页契约适配后） |
| 2026-11-03 | `auth-service` 独立进程冒烟 | 未完成：终端策略拦截了启动测试命令，待复验 |
| 2026-11-03 | `pnpm run build` | 通过（platform-service 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（platform-service 接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（platform-service 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（gateway-service 与真实登录接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（gateway-service 与真实登录接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（真实登录接入后） |
| 2026-11-03 | `pnpm run build` | 通过（感知服务接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（感知服务接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（感知服务接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（dashboard 感知数据接入后） |
| 2026-11-03 | `pnpm run build` | 通过（dashboard 感知数据接入后） |
| 2026-11-03 | `pnpm run build` | 通过（message-service 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（message-service 接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（message-service 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（operation/control 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（operation/control 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（decision-service 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（decision-service 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（finance/trace 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（finance/trace 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（file/video 接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（file/video 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（控制安全链路接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（控制安全链路接入后） |
| 2026-11-03 | `pnpm test` | 8 个测试文件、47 个用例通过（控制安全链路接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（设备监控、设备列表、农事任务接口接入后） |
| 2026-11-03 | `pnpm run build` | 通过（设备监控、设备列表、农事任务接口接入后） |
| 2026-11-03 | `pnpm test` | 10 个测试文件、51 个用例通过（HTTP 自动化测试接入后） |
| 2026-11-03 | `pnpm run build` | 通过（HTTP 自动化测试与网关可注入路由接入后） |
| 2026-11-03 | `pnpm run smoke:gateway` | 通过（四进程真实网关链路：登录、地块查询、控制确认） |
| 2026-11-03 | `pnpm test` | 10 个测试文件、51 个用例通过（多进程脚本接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（多进程脚本接入后） |
| 2026-11-03 | `pnpm --filter web exec vue-tsc -b` | 通过（核算、溯源、视频页面接入后） |
| 2026-11-03 | `pnpm run build` | 通过（核算、溯源、视频页面接入后） |
| 2026-11-03 | `pnpm test` | 10 个测试文件、51 个用例通过（核算、溯源、视频页面接入后） |
| 2026-11-03 | `pnpm run build` | 通过（SqlPlotRepository 接入后） |
| 2026-11-03 | `pnpm test` | 11 个测试文件、53 个用例通过（SqlPlotRepository 接入后） |
| 2026-11-03 | `pnpm run build` | 通过（文件对象存储适配接入后） |
| 2026-11-03 | `pnpm test` | 12 个测试文件、54 个用例通过（文件对象存储适配接入后） |
| 2026-11-03 | `pnpm run build` | 通过（FinanceRepository 与 SQL 适配器接入后） |
| 2026-11-03 | `pnpm test` | 13 个测试文件、56 个用例通过（FinanceRepository 与 SQL 适配器接入后） |
| 2026-11-03 | `pnpm run build` | 通过（TraceRepository 与 SQL 适配器接入后） |
| 2026-11-03 | `pnpm test` | 14 个测试文件、58 个用例通过（TraceRepository 与 SQL 适配器接入后） |
| 2026-11-03 | `pnpm run build` | 通过（S3/MinIO 对象存储适配接入后） |
| 2026-11-03 | `pnpm test` | 15 个测试文件、60 个用例通过（S3/MinIO 对象存储适配接入后） |
| 2026-11-03 | `node --check scripts/service-registry.mjs; node --check scripts/start-services.mjs; node --check scripts/health-check.mjs` | 通过（统一启动与健康检查脚本） |
| 2026-11-03 | `pnpm run build` | 通过（统一启动与健康检查脚本接入后） |
| 2026-11-03 | `pnpm test` | 15 个测试文件、60 个用例通过（统一启动与健康检查脚本接入后） |
| 2026-11-04 | `pnpm run build` | 通过（PostgreSQL/PostGIS 迁移与 Compose 配置接入后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、60 个用例通过（PostgreSQL/PostGIS 迁移与 Compose 配置接入后） |
| 2026-11-04 | `docker compose -f infra/docker-compose.yml config` | 未执行：当前环境未安装 Docker CLI |
| 2026-11-04 | `pnpm run health:infra` | 未通过：当前环境 PostgreSQL `127.0.0.1:5432` 和 MinIO 均未启动（ECONNREFUSED/fetch failed） |
| 2026-11-04 | `pnpm run build` | 通过（MinIO bucket 初始化与基础设施健康检查脚本接入后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、60 个用例通过（MinIO bucket 初始化与基础设施健康检查脚本接入后） |
| 2026-11-04 | `node --check` + `getServices({ AGRI_AUTH_PORT: '3101', AGRI_GATEWAY_PORT: '8180' })` | 通过（启动/健康检查端口覆盖） |
| 2026-11-04 | `pnpm run build` | 通过（启动/健康检查端口覆盖接入后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、60 个用例通过（启动/健康检查端口覆盖接入后） |
| 2026-11-04 | `pnpm run smoke:services` | 通过：隔离端口启动并检查 15 个 HTTP 服务，全部健康后自动清理 |
| 2026-11-04 | `node --check scripts/smoke-services.mjs` | 通过 |
| 2026-11-04 | `pnpm run build` | 通过（全量服务冒烟脚本接入后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、60 个用例通过（全量服务冒烟脚本接入后） |
| 2026-11-04 | README/infra 文档同步 | 通过：补充 15 服务启动、健康检查、全量冒烟和 MinIO 初始化命令 |
| 2026-11-04 | `node --check scripts/migrate-postgres.mjs` | 通过 |
| 2026-11-04 | `pnpm run db:migrate` | 未执行迁移：当前环境未安装 `psql`，脚本已明确提示安装客户端或启动 Docker 数据库 |
| 2026-11-04 | `pnpm run build` | 通过（数据库迁移入口接入后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、60 个用例通过（数据库迁移入口接入后） |
| 2026-11-04 | `docker compose ... pull/up` | 未在 Codex 终端执行：当前终端 PATH 中未发现 Docker CLI；Compose 镜像标签已修正 |
| 2026-11-04 | Compose MinIO 镜像修正 | 已将无法匿名拉取的官方 MinIO 地址替换为公开的 `pgsty/minio:RELEASE.2026-08-04T00-00-00Z`；待用户 Docker 环境重新拉取验证 |
| 2026-11-04 | `docker compose -f infra/docker-compose.yml up -d` | 通过：PostgreSQL、MinIO 容器成功启动，端口映射已生效 |
| 2026-11-04 | `pnpm init:minio` | 通过：`agri` bucket 已就绪 |
| 2026-11-04 | `pnpm health:infra` | 通过：PostgreSQL TCP connected，MinIO HTTP 200 |
| 2026-11-04 | `pnpm start:services` + `pnpm health:services` | 通过：15 个 HTTP 服务全部返回健康状态，网关监听 `8080` |
| 2026-11-04 | `pnpm smoke:gateway` | 通过：登录 -> 地块查询 -> 控制二次确认真实多进程链路 |
| 2026-11-04 | `pnpm run build` | 通过（地块 CRUD 与前端契约修复后） |
| 2026-11-04 | `pnpm --filter web exec vue-tsc -b` | 通过（地块 API 字段与新增表单适配后） |
| 2026-11-04 | `pnpm test` | 15 个测试文件、61 个用例通过（地块更新与软删除测试接入后） |
| 2026-11-04 | `pnpm smoke:services` | 通过：隔离端口启动并检查 15 个服务，全部健康 |
| 2026-11-04 | `pnpm test -- apps/operation-service/test/http.spec.ts` | 通过：创建任务、关键词/状态筛选、状态流转 |
| 2026-11-04 | `pnpm smoke:services` | 通过：农事功能修改后 15 个服务全部健康 |
| 2026-11-04 | `pnpm run build` | 通过（设备与系统管理页面接口接入后） |
| 2026-11-04 | `pnpm --filter web exec vue-tsc -b` | 通过（设备详情、配置、角色和当前用户页面接入后） |
| 2026-11-04 | `pnpm test` | 16 个测试文件、62 个用例通过（设备与系统管理页面接入后） |
| 2026-11-04 | `pnpm smoke:services` | 通过：设备与系统页面修改后 15 个服务全部健康 |
| 2026-11-04 | `pnpm smoke:gateway` | 通过：登录、地块和控制网关链路仍正常 |
| 2026-11-04 | `$env:DB_URL=...; pnpm db:migrate` | 通过：001、002 迁移已应用；重复执行提示已最新；`--status` 正常 |
| 2026-11-04 | `node scripts/migrate-postgres.mjs --status` | 通过：已应用 001_initial_schema、002_decision_telemetry |
| 2026-11-04 | `pnpm run build` | 通过（决策/遥测持久化与前端地图、历史曲线接入后） |
| 2026-11-04 | `pnpm test` | 18 个测试文件、68 个用例通过，SQL 冒烟用例在无 DB_URL 时跳过 |
| 2026-11-04 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（新增 TelemetryHistoryPoint/TelemetryAlert 类型与 telemetryApi 历史接口后） |
| 2026-11-04 | `$env:DB_URL=...; pnpm smoke:decision-telemetry` | 通过：读数 3 点历史 + 阈值告警与处理 + 规则热更新(30→40) + 处方留痕，测试数据已自清理 |
| 2026-11-05 | `pnpm exec vitest run packages/mq/test` | 通过：事件日志发布/订阅、位点续读等 10 个用例 |
| 2026-11-05 | `npx tsc -b` | 通过（事件总线、消息消费、效果回流接入后） |
| 2026-11-05 | `pnpm test` | 通过：22 个测试文件、78 个用例，3 个 SQL 用例因无 `DB_URL` 跳过 |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（消息中心页面、路由与未读角标接入后） |
| 2026-11-05 | `pnpm --filter @agri/web build` | 失败于历史环境问题：esbuild 清理系统临时目录 `Access is denied` |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：2288 模块，built in 16.13s（TEMP 指到工作区后绕过临时目录权限问题） |
| 2026-11-05 | `node --check scripts/smoke-events.mjs` | 通过 |
| 2026-11-05 | `pnpm health:infra` | 通过：PostgreSQL TCP connected，MinIO HTTP 200，解除事件闭环实跑阻塞 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs --status` | 通过：001/002 已应用，003_event_bus_messages 待应用 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：003_event_bus_messages.sql 已应用 |
| 2026-11-05 | `$env:DB_URL=...; pnpm smoke:events` | 首次失败（等待消息超时），定位并修复时间字段映射后输出 `SMOKE PASS` |
| 2026-11-05 | `npx tsc -b` + `pnpm exec vitest run packages/shared/test` | 通过：`toIsoTimestamp` 用例 7 个通过 |
| 2026-11-05 | `$env:DB_URL=...; pnpm smoke:decision-telemetry` | 通过：读数/告警/规则热更新/处方留痕 |
| 2026-11-05 | `$env:DB_URL=...; pnpm smoke:services` | 通过：15 个服务 SQL 模式下全部健康 |
| 2026-11-05 | `$env:DB_URL=...; pnpm smoke:gateway` | 通过：登录、地块、控制二次确认多进程链路 |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：26 个测试文件、84 个用例，SQL 用例不再跳过 |
| 2026-11-05 | `npx tsc -b` + `pnpm run build` | 通过（用户/角色管理接口与页面接入后） |
| 2026-11-05 | `pnpm exec vitest run apps/auth-service/test apps/platform-service/test` | 通过：6 个用例（用户 CRUD 与角色权限） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（用户与角色页面重写后） |
| 2026-11-05 | `node scripts/smoke-gateway.mjs` | 通过：登录→地块→控制确认→角色/用户管理与停用拦截 |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：28 个测试文件、90 个用例 |
| 2026-11-05 | `node scripts/smoke-services.mjs` | 通过：15 个服务健康 |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：2289 模块，built in 14.10s |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：004_identity_accounts.sql 已应用（66 ms） |
| 2026-11-05 | `pnpm exec vitest run packages/db/test apps/auth-service/test apps/platform-service/test` | 通过：25 个用例（含事务 Tx 回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 首次失败（`tx.$executeRawUnsafe is not a function`），修复事务适配器后 `SMOKE PASS` |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：30 个测试文件、101 个用例 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务（auth/platform/message 均 SQL 模式） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-gateway.mjs` | 通过：登录→地块→控制→角色/用户管理（SQL 模式） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-events.mjs` | 通过：`SMOKE PASS`（事件闭环无回归） |
| 2026-11-05 | `npx tsc -b` | 通过（控制/追溯消费接入后） |
| 2026-11-05 | `pnpm exec vitest run apps/control-service apps/trace-service` | 通过：4 个测试文件、10 个用例 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：005_control_commands.sql 已应用（53 ms） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-consumers.mjs` | 通过：越限+处方生成自动指令、处方写入档案、重复轮询不重复下发（`SMOKE PASS`） |
| 2026-11-05 | `pnpm run build` | 通过（exit 0） |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：32 个测试文件、107 个用例 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务（control/trace 均为 SQL 模式） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-gateway.mjs` | 通过：登录→地块→控制→角色/用户管理 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-events.mjs` | 通过：`SMOKE PASS`（消息中心无回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 通过：账号角色落库无回归 |
| 2026-11-05 | `pnpm exec vitest run apps/message-service packages/contracts` | 通过：5 个测试文件、19 个用例（模板与偏好过滤） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：006_message_preferences.sql 已应用（16 ms） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（消息中心订阅偏好弹窗后） |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：built in 15.30s（订阅偏好弹窗后） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-message-preferences.mjs` | 通过：关闭订阅零消息、级别门槛、同小时去重（`SMOKE PASS`） |
| 2026-11-05 | `pnpm run build` | 通过（exit 0） |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：34 个测试文件、117 个用例 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-consumers.mjs` | 通过：`SMOKE PASS`（控制/追溯消费无回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-events.mjs` | 通过：`SMOKE PASS`（消息中心无回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-gateway.mjs` | 通过：登录→地块→控制→角色/用户管理 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务健康 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 通过：账号角色落库无回归 |
| 2026-11-05 | `pnpm install --prefer-offline` | 通过：`packages/shared` 新增 `@agri/contracts` 依赖后的软链建立 |
| 2026-11-05 | `npx tsc -b` | 通过（契约权限目录、shared 守卫、网关鉴权、12 个服务守卫后） |
| 2026-11-05 | `pnpm exec vitest run packages/contracts packages/shared apps/gateway-service apps/auth-service apps/platform-service` | 通过：11 个测试文件、65 个用例 |
| 2026-11-05 | `node scripts/smoke-authz.mjs` | 通过：网关 401/403 拦截、角色权限合并、服务侧守卫（`AUTH_GUARD_MODE=enforce`） |
| 2026-11-05 | `node scripts/smoke-gateway.mjs` | 通过：新增未登录 401、越权 403 与角色权限合并断言 |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（路由 meta.permission、403 页与菜单过滤后） |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：built in 27.58s |
| 2026-11-05 | `npx vitest run` | 通过：35 个测试文件、144 个用例（2 文件/3 用例按原配置跳过） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务健康（权限校验后） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 通过：账号角色落库无回归（权限校验后） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-events.mjs` | 通过：`SMOKE PASS`（事件闭环无回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-consumers.mjs` | 通过：`SMOKE PASS`（控制/追溯消费无回归） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-message-preferences.mjs` | 通过：偏好过滤/去重无回归 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-decision-telemetry.mjs` | 通过：规则热更新与处方留痕无回归 |
| 2026-11-05 | `npx tsc -b` | 通过（档案事件筛选与前端新增页面后） |
| 2026-11-05 | `npx vitest run apps/trace-service` | 通过：2 个测试文件、6 个用例 |
| 2026-11-05 | `npx vitest run` | 通过：35 个测试文件、146 个用例（2 文件/3 用例按原配置跳过） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（控制指令页与档案筛选后） |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：built in 28.05s（含 Commands 分包） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-consumers.mjs` | 通过：`SMOKE PASS`（含档案按事件筛选断言） |
| 2026-11-05 | `node scripts/health-infra.mjs` | 通过：Postgres TCP connected、MinIO HTTP 200 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs --status` | 通过：001~006 全部已应用 |
| 2026-11-05 | `pnpm run build` | 通过（最终交付复验） |
| 2026-11-05 | `$env:DB_URL=...; pnpm test` | 通过：37 个测试文件、149 个用例（SQL 用例全部执行） |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web build` | 通过：vue-tsc + vite build，built in 19.89s |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务健康 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-gateway.mjs` | 通过：登录→401/403 拦截→地块→控制确认→角色/用户管理 |
| 2026-11-05 | `node scripts/smoke-authz.mjs` | 通过：网关 401/403、角色权限合并、服务侧守卫 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-decision-telemetry.mjs` | 通过：规则热更新与处方留痕 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-events.mjs` | 通过：`SMOKE PASS`（阈值 30→35 写回） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 通过：重启后仍可登录 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-consumers.mjs` | 通过：`SMOKE PASS` |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-message-preferences.mjs` | 通过：`SMOKE PASS` |
| 2026-11-05 | `pnpm --filter @agri/web build` | 通过：地图中心 `30.982425, 107.421325` 与地图绘制多边形后（built in 17.74s） |
| 2026-11-05 | `npx tsc -b` | 通过（黑龙江相关改动已回退） |
| 2026-11-05 | `npx vitest run apps/auth-service` | 通过：4 个测试文件、23 个用例（口令/会话/账号） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：007_auth_sessions.sql 已应用（13 ms） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-identity.mjs` | 通过：重启后旧 token 仍可换会话、refresh 沿用原 token |
| 2026-11-05 | `npx tsc -b` | 通过（会话/口令加固与网关监听改造后） |
| 2026-11-05 | `$env:DB_URL=...; npx vitest run` | 通过：39 个测试文件、162 个用例 |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web build` | 通过：built in 11.08s |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-services.mjs` | 通过：15 个服务健康 |
| 2026-11-05 | `node scripts/smoke-authz.mjs` | 通过：网关 401/403 与服务侧守卫无回归 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/smoke-gateway.mjs` | 通过：登录→401/403→地块→控制确认→角色/用户管理 |
| 2026-11-05 | `docker compose -f infra/docker-compose.yml --profile app config` | 通过：app/edge/postgres/minio 四个服务解析正常 |
| 2026-11-05 | `docker compose ... build app edge` | 通过：`agri-platform:local`、`agri-platform-edge:local` 构建成功（基础镜像经 `docker.m.daocloud.io` 拉取后重打 tag） |
| 2026-11-05 | `docker compose ... up -d` | 通过：app/edge 两容器 healthy，postgres/minio 复用既有容器 |
| 2026-11-05 | `curl -k https://localhost/`、`/healthz` | 通过：SPA 200、健康检查 200、http 301 跳 https |
| 2026-11-05 | 经 edge 登录 + 22 个业务接口 | 通过：登录/userinfo/refresh/plots(stats,bounds,list)/devices/farm-tasks/platform/telemetry/weather/control/finance/trace/video/messages 全部 200 |
| 2026-11-05 | `POST /api/v1/plots` 经 edge | 通过：201，`plot_records` 落库 1 行（中文名称、多边形 geom） |
| 2026-11-05 | `docker compose ... restart app` | 通过：重启后旧 token 仍可 `userinfo`、地块数据仍在 |
| 2026-11-05 | `npx tsc -b` | 通过（四情/水肥/管线/视频 AI 接入后；修 `GeoLineString` 索引越界与 `EventTopicValue` 类型） |
| 2026-11-05 | `npx vitest run apps/telemetry-service apps/control-service apps/plot-service apps/message-service packages/contracts` | 通过：新增 agro-monitoring/command-spec/infra-line/pest-closure 与虫情模板用例 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：`008_agro_monitoring.sql` 已应用（45 ms），新增 `telemetry_rules`/`telemetry_pest_events`/`infra_lines` |
| 2026-11-05 | `$env:DB_URL=...; npx vitest run` | 通过：43 个测试文件、175 个用例（基线 39/162） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（四情页、水肥灌溉页与管线图层后） |
| 2026-11-05 | `$env:VITE_TIANDITU_KEY=...; docker compose ... --profile app build app` | 通过：`agri-platform:local` 重建完成（退出码 1 为 npm 警告，镜像已产出） |
| 2026-11-05 | `docker compose ... up -d` | 通过：`infra-app-1` healthy |
| 2026-11-05 | `node .runtime/verify-agro.mjs`（经 `https://localhost`） | 通过：15 项全 PASS——规则 7 条、虫情上报(免令牌 201)/待处置/处置、视频 AI 回调 201、灌溉预演 133.34 m³ / 400 min、非法水肥参数 400、合规指令 202、管线新增(length 205.98)/列表/删除/非法类型 400 |
| 2026-11-05 | 事件与消息复核（`event_log` + 消息中心） | 通过：`telemetry.pest.detected` 2 条；消息中心新增 2 条虫情消息（CRITICAL 严重 / WARNING 中等） |
| 2026-11-05 | `npx tsc -b` | 通过（片区仓储/几何/路由与导航算法接入后） |
| 2026-11-05 | `$env:DB_URL=...; npx vitest run apps/plot-service/test/zone.spec.ts apps/operation-service/test/navigation.spec.ts` | 通过：8 个用例（凸包/建档/划入/过滤/删除保护/直线与沿路两种口径/闭环/入参校验/HTTP） |
| 2026-11-05 | `$env:DB_URL=...; npx vitest run` | 通过：45 个测试文件、183 个用例（基线 43/175） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（片区管理页、田间导航页与一张图片区图层后） |
| 2026-11-05 | `$env:TEMP=...\.tmp; pnpm --filter @agri/web exec vite build` | 通过：built in 22.22s（含新增页面分包） |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：`009_plot_zones.sql` 已应用（48 ms）；`plot_zones` 3 行、`plot_records.zone_code` 已加列、`LINE-ROAD-001` 就绪 |
| 2026-11-05 | `docker compose ... --profile app build app edge` | 通过：两镜像重建完成（`agri-platform:local` 21s 前产出） |
| 2026-11-05 | `docker compose ... --profile app up -d` | 通过：`infra-app-1` healthy、`infra-edge-1` 已启动 |
| 2026-11-05 | `node scripts/smoke-zones-navigation.mjs`（经 `https://localhost`） | 通过：示例片区就绪、建档/重码 409、划入与凸包、按片区过滤、有地块时删片区 409、机耕道沿路导航（2345 米 / 18 分钟）与历史留痕、清理 |
| 2026-11-05 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 首次失败：`syntax error at or near "WITH"`（VALUES 不接受 `WITH ORDINALITY`）；改为显式序号列后通过：`010_demo_data.sql` 已应用（46 ms） |
| 2026-11-05 | `docker exec infra-postgres-1 psql -U agri -d agri` 行数核对 | 通过：`plot_records` 13、`plot_zones` 3、`infra_lines` 10、`telemetry_readings` 3024、`telemetry_alerts` 11、`telemetry_pest_events` 10、`decision_prescriptions` 4、`control_commands` 13、`ops_messages` 15、`finance_entries` 92、`trace_records` 22、`auth_users` 5、`platform_roles` 4 |
| 2026-11-05 | `docker cp .runtime/tmp/delta-010-rules.sql … && psql -f /tmp/delta.sql` | 通过：向已应用过的本地库补 010 后加的 4 条决策规则（`INSERT 0 4`），并把 `presc-demo-001` 的 `matched_rules_json.ruleId` 对齐到真实存在的 `rule-soil-dry`（`UPDATE 1`） |
| 2026-11-05 | `npx tsc -b` / `npx vitest run` | 通过：编译无错；43 个测试文件通过、2 个跳过，180 用例通过、3 跳过（与基线持平，无回归；已验证任务类型白名单与演示种子不冲既有断言） |
| 2026-11-05 | `pnpm --filter @agri/web exec vue-tsc -b --force` | 通过（任务类型码与下拉统一、地块详情改取真实农事任务后） |
| 2026-11-05 | `$env:VITE_TIANDITU_KEY=...; docker compose --profile app build app edge` + `up -d` | 通过：两镜像重建、`infra-app-1` healthy、`infra-edge-1` 启动（compose 新增 `FINANCE_REPOSITORY_MODE: sql`） |
| 2026-11-05 | `node scripts/smoke-demo-data.mjs`（经 `https://localhost`） | 通过：37 项逐页校验全 PASS——地块 13/片区 3/线路 10、设备 12、四情（27 最新读数、8 待处置告警、10 虫情、7 阈值规则）、墒情与风速曲线各 112 点、农事任务 8、指令 13、决策规则 5/处方 4、摄像头 4/录像 3、消息 13、核算 92 条（投入 107104.80 / 产出 283134.00 / 利润 176029.20）、溯源 22、用户 5/角色 4/权限分组 8；演示账号 agronomist·operator01·viewer01 登录成功，停用账号 temp01 被 403 拦截 |
| 2026-11-05 | `node scripts/smoke-zones-navigation.mjs` / `node scripts/smoke-gateway.mjs` | 通过：演示数据注入后无回归（沿路导航 1821 米 / 14 分钟；登录→401/403 拦截→地块→控制二次确认→角色/用户管理） |
| 2026-11-05 | 浏览器逐页目视核验 | 未执行：`edge` 为自签证书，浏览器停在 `ERR_CERT_AUTHORITY_INVALID` 且原生视图不可用；数据可用性已由 `pnpm smoke:demo` 逐接口覆盖，如需目视验收可临时启 `pnpm --filter @agri/web dev` |
| 2026-11-05 | `node scripts/migrate-postgres.mjs` | 通过：`011_plot_profile.sql` 已应用（13 ms）；`plot_records` 新增六列，12 块示范地块回填类型（FIELD×9含新建/GREENHOUSE/ORCHARD/AQUACULTURE）与状态（ACTIVE×9/DRAFT/FALLOW/ARCHIVED）、作物与负责人 |
| 2026-11-05 | 后端八服务查询参数改造（iot/operation/control/finance/trace/video/telemetry/message + plot 档案字段） | 完成：网关原样透传查询串无需改动；finance/trace 不改仓储签名在 http 层后置过滤保住既有断言；`npx vitest run` 43 文件/180 用例全绿（与基线持平）；10 包 `tsc --noEmit` 全过 |
| 2026-11-05 | 前端十页统一查询条（plot/List、plot/Edit、device/List、device/Commands、farm/Task、farm/Record、finance/Index、trace/Index、video/Index、agro/Index、message/Index） | 完成：筛选全部下沉服务端；投入产出页拆分查询区/登记区且汇总卡片与列表同条件联动；`pnpm --filter @agri/web exec vue-tsc --noEmit` 通过（含 `exactOptionalPropertyTypes` 修正） |
| 2026-11-05 | `docker compose ... --profile app build app edge` + `up -d` | 通过：两镜像重建（含地块非法枚举查询参数 400 拦截补丁）、`infra-app-1` healthy、`infra-edge-1` 启动 |
| 2026-11-05 | `node scripts/smoke-filters.mjs`（新《pnpm smoke:filters》，经 `https://localhost`） | 通过：38 项条件查询全 PASS——地块六类筛选+非法枚举 400、设备四条件+分页 5/12、任务/指令枚举+时间区间、核算筛选+`summary?kind=OUTPUT` 联动（产出 283134.00）、溯源、视频、四情（含 overview 联动）、消息级别与时间区间 |
| 2026-11-05 | `node scripts/smoke-demo-data.mjs` / `smoke-zones-navigation.mjs` / `smoke-gateway.mjs` | 通过：37 项演示数据、片区导航、网关链路均无回归 |
| 2026-11-06 | `npx tsc -b` | 通过（weather-service 重写 + decision-service fetchRainProbability 注入后） |
| 2026-11-06 | `npx vitest run` | 通过：44 个测试文件、190 个用例（基线 43/180，新增 weather.spec.ts 10 用例） |
| 2026-11-06 | `pnpm --filter @agri/web exec vue-tsc -b` | 通过（气象页面 + weatherApi 7 方法 + weather 路由后） |
| 2026-11-06 | `$env:TEMP=.tmp; pnpm run build` | 通过：全量 tsc -b + vue-tsc + vite build |
| 2026-11-06 | `$env:DB_URL=...; node scripts/migrate-postgres.mjs` | 通过：`012_weather_forecast.sql` 已应用；weather_forecasts 5 行、weather_forecast_hours 48 行、weather_alerts 4 行 |
| 2026-11-06 | `docker compose ... --profile app build app edge` + `up -d` | 通过：两镜像重建、`infra-app-1` healthy、`infra-edge-1` 启动 |
| 2026-11-06 | `node scripts/smoke-weather.mjs`（经 `https://localhost`） | 通过：13 项全 PASS——五日预报 5 天、作业提示+适宜性 3 项、逐小时 24 时次、days=2 预报、预警 ≥1 条、非法 level 400、实时气象站 ≥5 要素、农事建议、要素目录 8 项、历史曲线、非法 metric 400、决策处方 rainProbabilitySource=weather |
| 2026-11-06 | `node scripts/smoke-demo-data.mjs` / `smoke-filters.mjs` / `smoke-gateway.mjs` | 通过：37 + 38 项演示数据与条件查询、网关链路均无回归 |
| 2026-11-06 | `npx tsc -b apps/weather-service` | 通过（qweather.ts + sync.ts + 仓储 upsertDay/upsertHour/deleteHoursBefore 接入后） |
| 2026-11-06 | `npx vitest run apps/weather-service` | 通过：weather-service 26 用例（10 原有 + 16 和风接入新增） |
| 2026-11-06 | `npx vitest run` | 通过：45 个测试文件、206 个用例（基线 44/190） |
| 2026-11-06 | `$env:TEMP=.tmp; pnpm run build` | 通过：全量 tsc -b + vue-tsc + vite build（未配 QWEATHER_KEY 时行为与之前一致） |
| 2026-11-06 | `npx tsc -b apps/weather-service` | 通过（sync.ts 默认 1440 + 冷启动跳过 + 每日硬上限 + buildSyncerOptionsFromEnv + http.ts `/sync-status` 接入后） |
| 2026-11-06 | `npx vitest run apps/weather-service` | 通过：weather-service 31 用例（10 原有 + 21 和风，含 4 个额度保护新用例） |
| 2026-11-06 | `npx vitest run` | 通过：45 个测试文件、211 个用例（基线 44/190；+1 smoke 新增 5 个用例） |
| 2026-11-06 | `pnpm run build` | 通过：全量 tsc -b（新默认每日一次 + 硬上限 20 + `/sync-status` 无编译错） |
| 2026-11-06 | `Copy-Item .env.example .env` | 已创建本地 `.env`（.gitignore 已忽略），真实 Key 仅写入本文件 |
| 2026-11-06 | `npx tsc -b apps/weather-service; pnpm --filter web exec vue-tsc -b` | 通过（weather:sync + forceSync + sync-now + 前端同步条接入后） |
| 2026-11-06 | `npx vitest run` | 通过：45 文件、216 用例（基线 211；+1 weather http 4 端点 +1 sync forceSync +1 gateway authz） |
| 2026-11-06 | `docker compose --profile app build app edge` + `up -d --force-recreate` | 两镜像重建 healthy；环境变量透传 `QWEATHER_KEY=…` 到 `infra-app-1`
| 2026-11-06 | 容器实跑：admin `POST /api/v1/weather/sync-now` | HTTP 200，返回 `force` 结果；sync-status 可见 `forceSyncCount: 1`、`lastForceSyncAt` 刷新
| 2026-11-06 | 容器实跑：viewer01 `POST /api/v1/weather/sync-now` | HTTP 403，“无权限执行该操作（需要 weather:sync）”（网关拦截） |
| 2026-11-06 | 容器实跑：无 token `POST /api/v1/weather/sync-now` | HTTP 401（网关拦截） |
| 2026-11-06 | `node scripts/smoke-weather.mjs` / `smoke-demo-data.mjs` / `smoke-filters.mjs` | 13 + 37 + 38 全 PASS（无回归） |
| 2026-11-06 | `npx tsc -b` + `npx vitest run` | 通过：45 文件 216 用例（基线 216，本次无新增） |
| 2026-11-06 | `docker compose -f infra/docker-compose.yml build app` + `up -d --force-recreate app` | env_file `../.env` 自动加载，`docker exec infra-app-1 env \| grep QWEATHER_KEY` 可见真 Key，无需 `--env-file` |
| 2026-11-06 | 容器实跑：admin `POST /api/v1/weather/sync-now` | HTTP 200，`data.error` 完整透回 `QWeather /v7/weather/24h HTTP 403 (Invalid Host): An invalid or unauthorized API Host.` |
| 2026-11-06 | 容器启动日志 | `warn` 输出 `和风天气 Host 已旧，建议改为控制台专属 API Host`，hint 指向 `console.qweather.com/setting` |
| 2026-11-06 | `node scripts/smoke-weather.mjs` / `smoke-demo-data.mjs` / `smoke-filters.mjs` | 13 + 37 + 38 全 PASS（修复后无回归） |
| 2026-11-06 | `npx tsc -b apps/weather-service` | 通过（v1 拆分为 createQWeatherClientV1/V7 + QWeatherMapper 抽象 + v1 mapper 实现） |
| 2026-11-06 | `npx vitest run` | 通过：45 文件、**227 用例**（基线 216；v1 客户端 5 + v1 mapper 4 + buildQWeatherFromEnv v1/v7 3 + compassToZh 1） |
| 2026-11-06 | `pnpm run build` | 通过：全量 tsc -b（sync.ts + main.ts + qweather.ts 重写后） |
| 2026-11-06 | `docker compose -f infra/docker-compose.yml build app` + `up -d --force-recreate app` | 重建 healthy，日志仅输出 `weather-service HTTP 已启动（SQL 持久化）`，**本地无专属 Host 时不启动同步器** |
| 2026-11-06 | 容器实跑：admin `GET /api/v1/weather/sync-status` | `{enabled:false, dataSource:"sql"}`，零配置行为与接入前一致 |
| 2026-11-06 | 容器内直接 import `sync.js` 验证 v1 启用 | 传 `QWEATHER_HOST=https://ab12cd34.nx.qweatherapi.com` + `QWEATHER_KEY` 时 `apiVersion=v1 / lat / lng / mapper` 正确注入 |
| 2026-11-06 | `node scripts/smoke-weather.mjs` / `smoke-demo-data.mjs` / `smoke-filters.mjs` | 13 + 37 + 38 全 PASS（v1 迁移后无回归） |
| 2026-11-06 | 和风 v1 认证切换为 JWT（Ed25519 私钥签发） | `qweather.ts` 新增 `createEd25519JwtSigner`（Node 内置 `node:crypto`，零新依赖）；v1 客户端每次请求实时签发 `Authorization: Bearer`，优先级 jwtSigner > jwt > key |
| 2026-11-06 | JWT 环境变量与私钥挂载 | `sync.ts` `buildQWeatherFromEnv` 解析 `QWEATHER_KEY_ID/DEVELOPER_ID/PROJECT_ID/PRIVATE_KEY(_PATH)/JWT_TTL_SECONDS`；docker-compose 只读挂载 `ed25519-private.pem`→`/run/secrets/qweather-private.pem`；`.gitignore` 忽略 `*.pem` |
| 2026-11-06 | `npx tsc -b apps/weather-service` | 通过（createEd25519JwtSigner + jwtSigner 贯通 config/resolved/v1 client） |
| 2026-11-06 | `npx vitest run` | 通过：45 文件、**234 用例**（基线 227；新增 createEd25519JwtSigner 3 + v1 signer client 1 + buildQWeatherFromEnv JWT 3，weather.spec 40 passed） |
| 2026-11-06 | `pnpm run build` | 通过：全量 tsc -b exit 0 |
| 2026-11-06 | 真实 `ed25519-private.pem` 端到端签发 | header `{alg:EdDSA,kid}`、payload `{iss,sub,iat,exp}`、`exp-iat=900`、签名 86 字符（64B Ed25519） |
| 2026-11-06 | `docker compose --profile app up -d --build app` | 重建启动；容器内 `/run/secrets/qweather-private.pem` 可读；`buildQWeatherFromEnv` 传完整 JWT+Host → `enabled / auth=jwt-ed25519 / Bearer 三段`，无 Host → `undefined` |
| 2026-11-06 | 容器启动日志 | 仅 `weather-service HTTP 已启动（SQL 持久化）`，**本地零配置不启动同步器，行为与接入前一致** |
| 2026-11-06 | 用户提供真实凭据后端到端联调 | 首次 `QWEATHER_HOST` 缺 `https://` 前缀 → `resolveQWeatherConfig` 内 `new URL()` 抛 `TypeError: Invalid URL` → **weather 服务启动即崩溃 exited 1** |
| 2026-11-06 | 修复① Host 归一化 + 安全解析 | `qweather.ts` `resolveQWeatherConfig`：无协议前缀自动补 `https://`；新增 `safeHostname` 替代裸 `new URL().hostname`（非法返回空串不抛） |
| 2026-11-06 | 修复② 启动不因配置异常崩溃 | `sync.ts` `buildQWeatherFromEnv`：`createQWeatherClient` 包 try/catch，异常降级为 `undefined`（不启用同步器），绝不打挂服务启动 |
| 2026-11-06 | 修复③ 私钥支持“文件路径” | `buildJwtSignerFromEnv`：`QWEATHER_PRIVATE_KEY`/`_PATH` 均智能识别——值含 `-----BEGIN` 当 PEM 文本，否则按文件路径读取（本地 `./ed25519-private.pem` 直可用） |
| 2026-11-06 | 修复④ 真实拉数 HTTP 400 | v1 客户端 `call()` 对已含 `?days=3` 的 path 又拼 `?lang=zh` → **双问号**致参数非法；改为按 `path.includes("?")` 选 `&`/`?` |
| 2026-11-06 | 配置纠错 kid/sub | 实测对调返回 200：控制台 `CGPNHGDK3Q` 为凭据ID(Header.kid)、`28TNW6CCEQ` 为项目ID(Payload.sub)，`.env` 已更正 |
| 2026-11-06 | `npx vitest run apps/weather-service` + `pnpm run build` | 54 用例通过 / build exit 0 |
| 2026-11-06 | 容器实跑（真实凭据 + 真实 Host）| `和风天气同步已启用 auth=jwt-ed25519`；预警同步完成（total 0 无生效预警，**无 401/403**）；服务实际客户端 `fetchDaily3=3 / fetchHourly24=24 / fetchWarning=0` 全 **HTTP 200 真实取数**；读取接口返回 401 WEATHER-401（路由存在受平台鉴权守卫，符合设计）|
| 2026-11-07 | 首页按参考图重构为“一张图驾驶舱” | `apps/web/src/views/dashboard/Index.vue` 重写：全屏天地图影像 + 左侧功能菜单树（基本信息/四情监控/视频监控/控制设备，可项跳路由、图层项就地切换）+ 右上图层可视下拉与水线/电线/网线图例 + 右下真实天气卡片（weatherApi.getForecast 5 日）+ 设备按地块中心聚合打点 |
| 2026-11-07 | `vue-tsc -b` + `vite build` | 均 exit 0（类型/模板/打包无错） |
| 2026-11-07 | 重建 edge 镜像 + 容器内产物核对 | `agri-platform-edge:local` 重建，`/usr/share/nginx/html/assets` 命中改版标记 `func-menu/一张图/wx-strip`，新首页已部署至 http://localhost |
| 2026-11-07 | 首页改版收尾·天气卡 | 天气卡新增实时要素行（`getRealtime` 按 label/key 正则匹配温/湿/风）与活跃预警红点角标（`getAlerts.total>0` 显示红底闪烁），拉取失败静默不影响预报展示 |
| 2026-11-07 | 首页改版收尾·设备弹窗 | 设备点位 `bindPopup` 展开按地块聚合的设备清单（在线绿/离线橙状态点，超 10 台省略“共 N 台”），保留原悬浮 tooltip |
| 2026-11-07 | 首页改版收尾·响应式 | 新增 `min-width:1600px` 大屏放大（菜单宽/字号/温度）与 `max-width:640px` 窄屏适配（菜单上收、天气卡占满底行、隐藏状态条） |
| 2026-11-07 | “网线”图层落地 | 后端 `InfraLineType`/`INFRA_LINE_TYPES` 增 `TELECOM`；前端 `api/index.ts` union 同步、`categorize` 显式归网；新增迁移 `013_infra_telecom_line.sql`（DROP+ADD 重建 `line_type` CHECK 约束纳入 TELECOM + 两条示范通信线） |
| 2026-11-07 | 迁移落库（容器内 `psql -f` UTF8） | `INSERT 0 2`，`infra-line-net-1/2`（避开已被 010 占用的 `demo-9/10` id）中文落库正确；首次经 PowerShell 管道传 `Get-Content` 会损坏中文编码，须 `docker cp` + `psql -f` |
| 2026-11-07 | `npx tsc -b apps/plot-service` + `vitest infra-line.spec.ts` | 均通过（build exit 0 / 3 用例） |
| 2026-11-07 | `apps/web vue-tsc -b` + `vite build` | 均 exit 0（首遇 `devices:[]` 推断为 `never[]` 报错，加类型断言后修正） |
| 2026-11-07 | 重建 app + edge 镜像并 `up -d` | 两镜像重建、容器 Recreated，`infra-app-1` healthy |
| 2026-11-07 | 经网关实跑 `GET /api/v1/plots/infra-lines` | 线型分布 `{FERTILIZATION_PIPE:2,IRRIGATION_PIPE:2,TELECOM:2,ELECTRIC_LINE:2,ROAD:4}`，`telecom=示范区监控通信主干,东南片区物联网支线`（“网线”图层已有真实数据）；edge 产物命中新标记 `wx-alert/dev-pop/func-menu` |
| 2026-11-07 | 自动化浏览器验收 | 受阻：edge 强制 HTTPS + 镜像内自签证书 `ERR_CERT_AUTHORITY_INVALID`，且预览窗口隐藏致截图不可用（环境限制、非渲染缺陷）；需用户手动开 `https://localhost` 接受证书目视 |
| 2026-11-07 | 全局一张图：取消外围导航 | `MainLayout.vue` 删除 el-aside 侧边栏与 el-header 顶栏，改为全屏 `position:fixed` router-view；原顶栏的消息未读/用户名/退出下沉到首页右上控制簇；仅在“展开为完整页”（detach）时浮一个“返回一张图”入口（`route.path!=='/dashboard'`） |
| 2026-11-07 | 首页菜单改为地图内浮层面板 | `dashboard/Index.vue`：菜单项由 `router.push` 改为 `openPanel`，右侧多标签浮层面板用 `defineAsyncComponent` 就地内嵌目标页组件（`panelComps` 映射 17 个顶级路由），支持切换/关闭/最大化/展开为完整页；菜单扩为 7 组覆盖全部页面并按 `checkPermission` 过滤 |
| 2026-11-07 | `vue-tsc -b` + `vite build` | 均 exit 0（2314 模块，含内嵌页面异步 chunk） |
| 2026-11-07 | 重建 edge + 产物核对 | `agri-platform-edge:local` 重建并 Recreated；`Index-*.js/css` 命中 `map-panel/ctl-cluster/panel-tabs`，`MainLayout-*.js` 命中“返回一张图”，全局一张图已部署 |
| 2026-11-11 | `npx tsc -b` + `vue-tsc -b --force` + `vitest`（地块服务 34/34、拆分前端 6/6、详情 4/4） | 通过；全量 497 passed，5 个失败均为并行负载超时抖动（隔离复跑全绿），非回归 |
| 2026-11-11 | 一次性库 `agri_verify_tmp` 合并/拆分 SQL 往返（迁移 025–029） | 通过：凸包合并落库+双源软删+MERGE/SPLIT 留痕+超面积 400 零写入，库随即销毁；演示库 `agri` 未执行真实合并/拆分 |
| 2026-11-11 | 重建 `app`+`edge` 后经网关提交超限切法（92.25 亩地块，两块各 69.94 / 合计 139.88） | 400「子地块合计 139.88 亩超过原地块 92.25 亩」，演示库基线前后逐项相同（23 块 / 1271.07 亩、留痕 15、事件 26）→ 拒绝路径零写入；edge 产物含 `Split-CJcjH4nz.js` |
| 2026-11-11 | 迁移 `030` 一次性库全量应用 + 演示库应用 + 冒烟复跑 | 8 行 / 6 类型 / 4 状态，016 CHECK 零违规，重放 `INSERT 0 0` 幂等；`agri` 基线仅任务数 0→8（地块 23 / 1271.07 亩、消息 35、留痕 15、事件 26 未动）；`smoke:demo` 37/37、`smoke:filters` 38/38 全 PASS（此前「农事任务 ≥8」与任务筛选两项 FAIL 转绿） |
| 2026-11-12 | 覆盖式作业规划（`coverage.ts` + 两条 HTTP 路由 + 导航页双模式 + `coverage.spec.ts`） | **未跑验证**（按 2026-11-11 起的交付口径：不跑测试 / 不做 `tsc`、`build`，不重建镜像），仅静态核对字段口径与面积常数一致；风险点：新算法的条数/里程断言未经实际执行，前端未经浏览器操作确认 |
| 2026-11-12 | 控制指令回执状态机（迁移 `031` + `control.repository.ts` 跃迁/乐观锁 + `/control/device/dispatch\|receipt` + 网关两条回调路由 + `Commands.vue` 生命周期列与回执弹窗 + `receipt.spec.ts`） | 当时**未跑验证**（按 2026-11-11 起的交付口径），迁移也未应用。静态核对项：`SENT/ACKED/DONE`  CHECK 与 `PENDING_STATUSES`/`TRANSITIONS` 一致、`create` 的两处调用方（`http.ts`/`consumer.ts`）都补了必填 `version: 1`、`canTransition` 对未知状态返回 false、`callbackPaths` 用扁平 `/device` 不与 `/commands` 构成前缀关系、`smoke-consumers`/`smoke-gateway` 仍断言 `QUEUED` 未受影响、超时分钟数按 `COALESCE(acked,sent,created)` 手算复核（40/2/30 与终态四条 → overdue 命中 `cmd-old`+`cmd-sent`）。~~风险点：SQL 侧 `transition` 的 `CASE`/`COALESCE` 参数序未经真实库执行~~（本轮已按「2 验证」跑全量并落库复验，见下面两行） |
| 2026-11-12 | 本轮（现场硬件协议）批量验证：`pnpm run build` + `npx vitest run` 全量 + `vue-tsc -b --force` | **用户临时恢复验证**（长期口径仍是「不跑测试」，仅本批次有效）：`tsc -b` exit 0；全量 vitest **90 passed / 9 skipped 文件，651 passed / 18 skipped 用例，0 失败**（含 iot 网关 10 项、`http.spec.ts` 14 项、新增前端 `device-field-access.spec.ts` 6 项）；`vue-tsc -b --force` exit 0 |
| 2026-11-12 | `node scripts/smoke-device-protocol.mjs`（新 `pnpm smoke:protocol`）+ 复跑 `smoke-command-receipt` / `smoke-events` / `smoke-consumers` | 现场协议冒烟 **SMOKE PASS**（8.3 秒，独立假从站 + 真实 TCP + 真实演示库八段闭环）；三条既有冒烟同轮全 PASS，回执链路未因网关闭环回归。**演示库零残留**：`devices` 无 `DZ-SMOKE%` 行、`P-SMOKE-PROTOCOL` 指令与 `control_outbox` 均为 0，基线未动（地块 23 / 1271.07 亩、事件 46、指令 28、任务 8）。未做：镜像重建与部署（长期口径保持不变） |
| 2026-11-17 | 迁移 `044_reset_plots_lines.sql` + `045_smoke_residue_cleanup.sql` 应用（用户点名重置） | 已应用（118ms / 8ms）；旧地块域 27 行地块 / 16+ 管线 / 5 片区整体清除，重建 13 块小田 / 7 管线 / 2 片区 |
| 2026-11-17 | `node .runtime/verify-044.mjs` | **18 项全 PASS**：13 块无软删、面积 ≤3.85 亩、管线 ≤500.58m、类型/状态四样齐备、片区归属完整、八张业务表引用零悬空、11 台设备绑定保留 |
| 2026-11-17 | `node scripts/smoke-demo-data.mjs` + `node scripts/seed-test-plots.mjs` | 冒烟 **37 项通过**（33 PASS + 4 WARN：演示账号 11-12 页面改密/启用所致，与重置无关）；维护脚本幂等复跑「清理 0 块、3 块样例田就地更新、13 块重置数据完好」 |
| 2026-11-17 | `docker compose --profile app up -d --build` + `node .runtime/verify-edge-basemap.mjs` | 双目标镜像重建 135.7s、app Healthy；线上 bundle 只读核验 **5 项 PASS**（扫 40 个 chunk 含新切换条/片区包装容器标记，网关可达） |
| 2026-11-17 | `docker compose --profile app up -d --build` + `node .runtime/verify-edge-basemap.mjs`（续五部署，判别标记换本批新增物） | 双目标镜像重建 278.5s（vite 26.5s 重跑）、四容器 Healthy/Up；线上 bundle 只读核验 **5 项 PASS**（扫 39 个 chunk 含 `basemap-switch__slider`/`agri-basemap-custom`/谷歌瓦片 URL，网关 401 预期） |
| 2026-11-17 | `docker build --target edge` + `compose --profile app up -d edge` + `node .runtime/verify-edge-basemap.mjs`（续六仅前端部署） | compose `up --build edge` 连带重建 app 且其 PGDG curl 网络抖动 exit 18 中止 → 改单独 build edge 目标（0.6s 缓存）再 up；edge 换新 bundle、app 等三容器未重启保持 Healthy；只读核验 **5 项 PASS**（框选浮提示文案/Esc title/缩放条回归标记） |
| 2026-11-18 | 迁移 `046_history_clear_demo_restore.sql` 应用（用户点名清历史+恢复口令） | 已应用（23ms）；历史七表+七辅表清空，devices 12 台/绑定 11 保留，四演示账号回种子散列、temp01 回 DISABLED |
| 2026-11-18 | `node .runtime/verify-046.mjs` + `node scripts/smoke-demo-data.mjs` | 核验 **27 项全 PASS**（含网关实测 demo123 三账号 200 / temp01 403 / admin 200）；冒烟 **37 项全 PASS、0 WARN**（账号漂移消除，历史类改空列表可用口径） |
| 2026-11-18 | `docker build --target edge` + `compose --profile app up -d edge` + `node .runtime/verify-edge-basemap.mjs`（P1 仅前端部署） | edge 单目标重建（镜像内 vue-tsc + vite 顺带通过）、app 等三容器未重启；线上 bundle 只读核验 **9 项全 PASS**（扫 39 chunk 含一键巡田/工具行/measure-tip/导出提示/退出大屏与缩放条框选回归） |
| 2026-11-18 | P2 交付（A10/A12/A11 + A3/A4，迁移 047–049 编写） | **未跑验证**（按交付口径不跑测试/构建/冒烟，静态检查器不可用）；迁移未应用、镜像未重建；新后端 SQL 引用新列，部署前须先应用 047–049（待点名） |
| 2026-11-18 | `node scripts/migrate-postgres.mjs` + `docker compose --profile app up -d --build` + `node .runtime/verify-p2.mjs`（P2 部署，用户点名） | 迁移 047–049 应用成功（31/16/27ms）；首次构建暴露 plot http.ts 联合类型收窄 TS18048，改 `!== undefined` 判错后本地 tsc -b 与镜像内构建通过，双镜像重建 app Healthy/edge Started；只读核验 **14 项全 PASS**（新端点筛选/非法枚举 400/模板校验 + 扫 37 chunk 命中六个 P2 标记） |
| 2026-11-18 | P3 交付（A7/A8/A18 + A5/A6，迁移 050–052 编写） | **未跑验证**（按交付口径不跑测试/构建/冒烟，静态检查器不可用）；迁移未应用、镜像未重建；新后端 SQL 引用新列，部署前须先应用 050–052（待点名）；测试兼容性已静态核实（无精确枚举/量程/topics 断言冲突） |
| 2026-11-18 | `node scripts/migrate-postgres.mjs` + `docker compose --profile app up -d --build` + `node .runtime/verify-p3.mjs`（P3 部署，用户点名） | 迁移 050–052 应用成功（22/22/9ms）；首次构建暴露 message-template.ts 六码缺失 TS2740 与 Task.vue TS2379，修复后双预检通过重建成功；首轮核验 12/13 暴露 pH 下限种子被三元组唯一键吞掉 → 迁移 053 四元组修复 + 仓储/前端同步，第三次重建后复跑 **13 项全 PASS**（扫 37 chunk 命中七个 P3 标记） |
| 2026-11-18 | P4 交付（A14/A15，迁移 054–055 编写） | 本地 tsc -b（operation/telemetry）+ vue-tsc（web）类型预检全过；单测（variable-rate.spec 九用例已写）/冒烟/浏览器未跑；迁移未应用、镜像未重建（P4 部署未被点名）；A14 验收前需点名补遥测种子，否则热力/变量方案走空数据降级 |
| 2026-11-18 | `node scripts/migrate-postgres.mjs` + `docker compose --profile app up -d --build` + `node .runtime/verify-p4.mjs`（P4 部署 + 056 遥测种子，用户点名） | 迁移 054–056 应用成功（12/18/180ms，种子 7504 条读数/8 台演示采样节点）；双镜像重建 app Healthy；首轮核验 10/13 暴露铺带方向断言写反（实际自东向西）修正后 **12 项全 PASS**；页面默认自动选向与梯度平行致逐带几乎无差异 → Navigation 补调方向提示，vue-tsc 过后 edge 单目标重建换装，复跑仍 12/12；浏览器目视因 IDE 视图隐藏受阻，页面等价核验（真实编排+默认参数）已证热力 15 格可出图与逐带差异 |
| 2026-11-18 | P5 交付（A13 分屏+录像留档 + A17 移动端 H5，迁移 057 编写） | 本地 `tsc -b`（全部后端）+ `vue-tsc`（web + mobile）三项类型预检全过（exit 0）；单测（recording-archive.spec 六用例已写）/冒烟/浏览器未跑；迁移 057 未应用、镜像未重建（P5 部署未被点名）；新后端 SQL 引用新表，部署前须先应用 057（待点名）；pnpm-lock.yaml 已收录 @agri/mobile，Dockerfile/nginx /m/ 接线随下次部署生效 |
| 2026-11-18 | `node scripts/migrate-postgres.mjs` + `docker build --target app/edge` + `compose --profile app up -d` + `node .runtime/verify-p5.mjs`（P5 部署，用户点名「下一步」） | 迁移 057 应用成功（7ms）；双目标分别构建后不带 --build 换装（postgres/minio 未重启），app Healthy/edge Up；只读核验 **15 项全 PASS**（留档端点校验/补登落库/容器内内部回填 401·400·404·200/ONLINE===3 回归/桌面 38 chunk 三标记/移动端 /m/ 可达与 5 chunk 三标记）；副产物仅一条 MANUAL 演示档案回填 FAILED；单测仍未跑，浏览器目视待用户验收 |
| 2026-11-18 | 全量单测 `pnpm exec vitest run`（续十，用户点名「下一步」） | **726 用例全绿**（708 过 + 18 跳过 + 0 败 + 0 重试）；首跑 37 失败两类修复（31 例 harness 补桩 + 6 例断言口径随业务更新，只改测试未动业务码）；vitest.config 限 maxForks:4 + retry:1 治 Windows 满核并行环回抖动；tsc -b 过 |
| 2026-11-18 | 全量冒烟 14 脚本（续十一，用户点名「下一步」）：外部网关型 4 打已运行部署 + `pnpm run build` 后自拉起型 10 | **14 脚本全绿**（filters 32 / demo 37 / zones / weather 13 + 自拉起 10）；首跑 6 失败只改冒烟脚本修复：filters 五清史空域诚实返回空口径 + 枚举断言随数据态自适应、weather 种子预警自然过期改双向口径 + exitCode 避 libuv 崩溃、三脚本端口避本机 EACCES 拦截（3213/3606/3651→3215/3608/3655）、偏好目录改引 MESSAGE_TEMPLATE_TOPICS；冒烟副产物（处方 1/指令 6/溯源 2/消息 5/outbox 1）单事务清除恢复清史态，清理后 filters 复跑 32 项全 PASS |
| 2026-11-20 | F3 运维监控告警交付（迁移 062 + 契约两主题两模板 + system:monitor 权限码 + platform-service 巡检引擎/监控仓储/五个 HTTP 端点 + 消息中心两消费方 + 前端运维监控页与路由/驾驶舱注册） | **未跑验证**（按交付口径不跑测试/构建/冒烟/浏览器）；单测已写（monitor.spec.ts 七用例 + 消息模板新用例，主题清单断言同步扩到十项）；pnpm-lock.yaml 已收录 platform-service 新增 @agri/mq 依赖（--lockfile-only）；同日已部署：迁移 062 应用并核验三表与三条规则种子，app/edge 双镜像重建换装，容器内只读核验 17 目标全 UP、规则/告警端点正常、线上 bundle 含监控页；期间发现 MinIO 探活默认 127.0.0.1 在容器内指向 app 自身致误报 INFRA_DOWN，compose 补 MINIO_HEALTH_URL=http://minio:9000/... 修复（6b169ee），该误报恰好实测了告警触发→消息中心 CRITICAL 通知→恢复自动撤销→INFO 恢复通知全链路 |
| 2026-11-20 | C3 预测模型代码侧交付（用户点名「开始 C3」）：契约 `decision.prediction.alert` 主题与载荷 + 预测预警消息模板（主题清单扩到十一项）；迁移 063 决策预测台账（三指标 CHECK、预测时点唯一索引、同窗口幂等，**未应用待点名**）；decision-service 预测引擎（墒情线性外推+降雨概率抑制降幅、虫害风险分合成、产量基线折算，无依据记数据不足不编数）+ 预测仓储双实现 + 定时扫描器（默认 6 小时，单地块失败不中断）+ 查询/人工触发两个端点（decision:read/write）；前端预测预警页（三指标概览卡+台账表+执行预测，路由/驾驶舱注册）；口径为启发式统计外推，参数经 `DECISION_PREDICTION_*` 可调 | **未跑验证**（按交付口径不跑测试/构建/冒烟/浏览器）；单测已写（prediction.spec.ts 引擎五例+扫描器三例+HTTP 两例，消息模板预测用例）；同日已部署：迁移 063 应用、app/edge 双镜像换装，容器内只读核验扫描器首轮落库 39 行（13 地块×3 指标）、墒情外推与阈值判定正确、无数据地块与无基线产量诚实记数据不足、预警事件经消息中心落 ops_messages 可查、预测端点与前端 bundle 就位；部署期间修复：后端 tsc 两处（事务执行器类型、产量预测空值窄化）、预测落库列值对齐（created_at 交库默认值）、消息中心消费处理器补注册（decision.prediction.alert 主题漏登记）、扫描器启动宽限（回避首轮与兄弟服务端口绑定竞态） |
| 2026-11-20 | F2 等保代码侧安全加固（用户点名「开始 F2」）：迁移 064 登录尝试台账（auth_login_attempts，连续失败计数+锁定截止，**未应用待点名**）；auth-service 登录防暴破（阈值锁定 423、锁定期拒绝、成功清零，阈值/时长 `AUTH_LOGIN_MAX_FAILURES`/`AUTH_LOGIN_LOCK_MINUTES` 可配）、口令复杂度（新建/重置须 6~32 位含字母数字，缺省口令改 Aa123456）、登录成功/失败经平台内部审计端点落 platform_audit_logs（审计旁路失败不影响登录）；platform-service 新增内部审计端点（x-internal-token）；网关统一安全响应头（nosniff/XFO/X-XSS/Referrer-Policy，认证响应 no-store）与 502 通用文案（内部细节只记服务端日志）；auth 生产环境错误响应不泄露内部细节 | **未跑验证**（按交付口径不跑测试/构建/冒烟/浏览器）；单测已写（login-attempt.spec.ts 防暴破四例+口令两例、gateway security.spec.ts 三例、platform internal-audit.spec.ts 两例，auth http.spec 口令断言同步更新）；同日已部署：迁移 064 应用、app/edge 双镜像换装，容器内只读核验安全响应头四项生效、认证响应 no-store、防暴破 4 次 401 后第 5 次 423 锁定且锁定期内拒绝、管理员登录不受影响、auth_login_attempts 台账与 platform_audit_logs 登录留痕落库；部署期间修复：锁定时间参数显式 timestamptz 转换（CASE 分支类型推断为 text） |
| 2026-11-20 | B2 拖拉机作业链路代码侧交付（用户点名「尝试完成 B 类，RTK 拖拉机」）：契约新增 `tractor.safety.event` 主题与载荷、拖拉机安全事件消息模板（主题清单扩到十二项）、`tractor:read/write` 权限码；迁移 065 拖拉机作业台账（tractor_jobs/tractor_job_stages/tractor_safety_events + 演示拖拉机上线与地块内 RTK 种子，**未应用待点名**）；新服务 **tractor-service**（端口 3015）：作业计划算法（换具→作业→返航分步指令序列，面积/时长包络现算，缺参拒绝排程）、作业前安全预检五道门（设备在线/地块绑定/地块有效/在途互锁/RTK 质量，不过不排程留安全事件）、作业期安全监测（围栏越界首次暂停持续越界升级急停、RTK 质量劣化暂停、通信失联急停，全部留事件并发布）、RTK 轨迹消费与带余量围栏判定（射线法+距离余量，geom 为 jsonb 走 JS 判定）；指令复用控制服务生命周期（经控制服务下发、场网关 MQTT 送达、回执回流），消息中心注册安全事件消费处理器；前端拖拉机作业页（下发/分步详情/暂停/急停/恢复/安全事件，路由/驾驶舱注册）；服务注册表、网关路由、运维巡检目标同步接入 | **未跑验证**（按交付口径不跑测试/冒烟/浏览器；tsc -b 与前端构建已本地通过）；单测已写（tractor.spec.ts：预检五门、围栏判定、计划算法、执行器三例、监测三例、HTTP 三例、消息模板）；同日已部署：迁移 065 应用（首版种子地块编码误用，066 补丁修正为设备实际绑定地块并补插经纬度读数）、app/edge 双镜像换装，容器内只读核验——tractor 服务健康、巡检目标扩至 18 全 UP；作业下发全链路实测：预检五门通过后排程（分步换具→作业→返航落库），执行器向控制服务下发换具指令（控制侧 QUEUED，场网关关闭时不达设备）；安全验证实测：绑定门拒绝未绑定地块的作业（409+PRECHECK_FAIL 事件）、边界顶点 RTK 位置触发围栏越界两级处置（首次暂停 WARNING、持续越界升级急停 CRITICAL，作业 ESTOPPED）、过期 RTK 触发通信失联急停，安全事件均入消息中心（ops_messages 可查）、事件日志 3 条；前端 bundle 含拖拉机作业页；部署期间修复：环境变量数值解析空串误判（HDOP 门限被解析为 0）、作业更新仅时间列转 Date（空文本列被解析为无效时间）、作业标识提取未覆盖 stop/resume 子路径（恢复接口 404） |
| 2026-11-24 | MQTT 安全接入与全批回归修复：EMQX 仅开放 8883 TLS、内置数据库认证、按用户设备 ACL 且默认拒绝；新增证书初始化、provisioning 与真实 broker 冒烟；iot-service 增加持久化收发队列、延迟 PUBACK、重试退避与原子指令领取；修复遥测主题设备身份、时间戳序列化、拖拉机暂停/恢复与租户隔离、RTK 采样校验、安全状态误写、视频 HLS/录像生命周期、灌溉参数快照与多权限路由守卫。最终审查补充修复：MQTT 按 packet_id/dup 关联重传并允许标识复用，围栏查询失败不缓存不误停，手工轨迹校验整条线段，SQL 作业重启续跑，控制指令按 id 查询消除最新分页误超时。迁移 069/071/072/074/075/076/077 应用成功 | `npx tsc -b`、后端 build、web build 通过；Vitest **108 文件通过 / 9 跳过，843 用例通过 / 18 跳过，0 失败**；SQL MQTT 标识复用回归、`smoke:mqtt`、`smoke:protocol`、`smoke:receipt`、`smoke:events`、`smoke:consumers`、`smoke:decision-telemetry`、`smoke:authz` 全部 PASS；待本批 app/edge 镜像重建后复核部署态 MQTT 与关键页面 |
| 2026-11-24（最终收口） | 修复跨实例作业 fencing 与陈旧回执、MQTT 自动 provisioning/事务隔离/急停代次、PostgreSQL 作业锁连接亲和与业务池耗尽、EMQX ACL 重复预置 409；迁移 084/085 补充作业 revision 与运行 revision。MQTT 冒烟改用注册设备 ID 和不启动作业的 PAUSE，避免硬编码及被未确认急停的正确作业联锁误判为传输失败 | `npx tsc -b --pretty false`、`pnpm run build`、web build 通过；Vitest **972 passed / 18 skipped / 0 failed**；`smoke:protocol`、`smoke:receipt`、`smoke:mqtt` 全 PASS；app/edge 串行重建部署，Compose 以 `--env-file .env` 加载根目录配置，迁移 001–085 全应用；app 重启后 EMQX 认证与 ACL 再次预置成功，16 个内部服务健康；MQTT 队列均为 DONE、无 PENDING；HTTPS `/`、`/health`、`/m/` 均 200，未登录 `/api/v1/tractor/jobs` 为 401；浏览器验收因连接器未连接及自签证书拦截未完成 |
| 2026-11-24 | EMQX provisioning 支持 `MQTT_DEVICES_JSON` 多设备凭据清单：逐台创建或更新内置数据库账号、按 `deviceNo` 生成独立遥测/回执/指令 Topic ACL，重复执行幂等；未设置清单时继续兼容既有单设备变量，并拒绝空清单、重复设备号、非法 Topic 字符及服务账号冲突。`.env.example` 已补充配置示例 | `node --check`、`npx tsc -b --pretty false`、`pnpm run build` 通过；EMQX provisioning 目标测试 **8/8**；全量 Vitest **110 文件通过 / 10 跳过，951 用例通过 / 28 跳过，0 失败**。本次仅改代码与配置示例，未重建镜像或部署 |
| 2026-11-24 | 设备接入改为「设备 → 协议驱动 → 协议连接参数」：iot-service 提供 HTTP/MQTT/Modbus TCP 驱动目录与参数 schema，设备台账持久化 `driver_id`，MQTT 与 Modbus 参数分别保存 JSONB，API 新增通用 `connection` 并兼容旧 `binding/mqtt`；迁移 087 回填并约束协议/驱动配对。MQTT 建档默认只保存设备自有配置，密码 AES-256-GCM 加密且不回显、CA 按设备下载；EMQX 开户仅由 `IOT_MQTT_AUTO_PROVISION_TEST_ONLY` 显式测试开关启用，应用装配与 Docker 启动同步收敛。前端设备添加/配置按服务端 schema 动态渲染输入、必填条件与默认值，保留改密留空和证书下载。PLC 协议未擅自新增 | `npx tsc -b`、web `vue-tsc -b` 通过；设备 HTTP/SQL/中继/MQTT 定向 Vitest **62/62**；未执行全量回归、浏览器实操、迁移应用、镜像重建或部署 |
| 2026-11-25 | PLC 协议驱动扩展：新增 PLC 台账类型及 PLC over Modbus TCP、Siemens S7comm、Mitsubishi MC Protocol、OPC UA 四种独立协议/驱动；迁移 088 新增 `plc_config_json` 并约束协议、驱动、设备类型与连接容器。服务端目录统一定义 12 个点位剖面，前端按协议、设备类型和计量剖面动态渲染；PLC 配置不再写入 Modbus `binding_json`。运行时由现场网关复用控制指令状态机、作业联锁、电子围栏、执行包络、急停确认与计量增量：PLC Modbus 读写线圈/离散输入/双保持寄存器，S7 用 nodes7 读相邻 INT 双字或 REAL，三菱用 mcprotocol 的 A 兼容 1E 帧读相邻 D/R 双字或 DFLOAT/RFLOAT，OPC UA 用 node-opcua 数组读写并检查 StatusCode。OPC UA 密码复用 AES-256-GCM 加密且不回显；当前仅支持 None 安全模式，须部署在可信工业网络或安全网关后。启动或作业中故障反馈/计量读取失败均尝试关闭点位，故障与作业计量异常以 FAILED 收口 | `pnpm run build` 通过；全量 Vitest **112 文件通过 / 10 跳过，978 用例通过 / 28 跳过，0 失败**；迁移 088 待应用，镜像与部署未完成。三菱范围仅限当前驱动的 FX 系列 A 兼容 1E 帧；S7 需启用 GET/PUT 并使用非优化 DB 地址；真机点位与计量字序仍需现场核验 |
| 2026-11-25（部署收口） | PLC/协议驱动镜像重建与部署：本地启用 `FIELD_GATEWAY_ENABLED=1`，生成 32 字节 `MQTT_CONFIG_ENCRYPTION_KEY`，EMQX 自动开户保持关闭；提交并推送 `main`。干净 Docker 构建暴露前端协议参数模板类型错误，已修正；现场协议与回执冒烟增加端口环境变量覆盖，避开 Windows 安全软件拦截 | `agri-platform:local` 与 `agri-platform-edge:local` 构建成功，迁移 086–088 全部应用；app Healthy、edge Up，HTTPS `/`、`/m/`、`/healthz` 均 200，未登录设备 API 401；部署态目录返回 7 个协议与 12 个 PLC 剖面；全量 Vitest **978 passed / 28 skipped / 0 failed**；`smoke:protocol`、`smoke:receipt`、`smoke:mqtt` 全 PASS。默认自签证书需浏览器信任或使用 `-k`；未连接真实 PLC，现场点位与字序仍待真机核验 |
| 2026-11-30 | 事件持久死信：`@agri/mq` 新增统一 `DeadLetterStore`、`PgDeadLetterStore`/`InMemoryDeadLetterStore` 与消费者组本地重放；迁移 092 建 `event_dead_letters`，按 `(consumer_group, event_id)` 幂等，支持状态、租约、请求人与审计字段。四服务重试耗尽先落死信再提交位点；重放通过 `FOR UPDATE SKIP LOCKED` 租约领取，成功后标记 `REPLAYED`，失败回到 `PENDING`。平台新增查询与重放申请接口，网关及服务守卫统一要求 `system:monitor` | **未跑测试/类型检查/冒烟/浏览器**；已新增 MQ 死信与平台 HTTP 回归测试并同步网关权限断言。已按部署授权应用迁移 092，基于干净提交 `47d5f42` 重建并换装 `app`/`edge`/模拟器：容器健康，7 台模拟设备上线，死信查询接口 200、未授权 401、应用日志无错误。部署中同时修复控制服务超时收口 SQL 的 `make_interval(mins => numeric)` 类型错误 |
