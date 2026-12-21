## 1. 使用的系统/方案

仓库采用 **pnpm workspace**（`pnpm-workspace.yaml`）作为 monorepo 依赖解析与安装机制，配合 **Turbo v2**（`turbo.json`）做跨包的增量构建缓存与任务编排。根 `package.json` 声明 `workspaces: ["packages/*", "apps/*"]`，所有 NestJS 微服务、Vue 应用（`apps/web`、`apps/mobile`）与共享 TypeScript 包（`packages/*`）通过 `workspace:*` 协议互相引用。

- 包管理器：pnpm（根 `pnpm-lock.yaml` 锁定全仓依赖）
- 构建编排：Turbo v2（`turbo run build`、`turbo run typecheck`）
- 类型检查：TypeScript project references（`tsc -b` / `tsc -b --dry`）
- 测试：Vitest（根 `vitest.config.ts`）
- 私有 npm registry：未配置 `.npmrc` 中的 `registry` 或 scope registry，第三方包从公共 npm 源拉取
- 性能压测脚本：`scripts/perf-load.mjs` 以 `node` 直接启动，仅通过子进程 spawn `dist` 产物与内置 `pg` client 访问数据库，不引入额外运行时依赖。

## 2. 关键文件

- `package.json` — 根工作区入口，Node 引擎要求 `>=24.0.0`，顶层运行依赖仅 `pg(^8.23.1)`；开发依赖包含 turbo(^2.11.10)、typescript(^5.9.3)、vitest(^3.2.7)、@nestjs/common(^11.2.8)、reflect-metadata、rxjs、zod。提供 `perf:devices` / `perf:users` 两个 npm 入口，内部调用 `pnpm run build && node scripts/perf-load.mjs --scenario=<devices|users>`。
- `pnpm-workspace.yaml` — 定义 workspace 成员 `packages/*`、`apps/*`，并通过 `allowBuilds` 白名单放行 esbuild、vue-demi、@vue/devtools-api、element-plus、@parcel/watcher 以及 **@serialport/bindings-cpp** 的原生构建脚本。
- `.npmrc` — 仅设置 `strict-dep-builds=false`，让未被白名单命中的依赖构建失败不会导致整个安装失败。
- `turbo.json` — 定义 `build` 与 `typecheck` 两个 task，`dependsOn: ["^build"]` 确保依赖包先构建；输出产物为 `dist/**` 与 `*.tsbuildinfo`。
- `pnpm-lock.yaml` — 全仓依赖锁定文件，已锁入 `serialport@12.0.0(supports-color@8.1.1)` 及 `@serialport/bindings-cpp@12.0.1`、`@serialport/parser-byte-length@12.0.0`、`@serialport/parser-delimiter@12.0.0`、`@serialport/parser-inter-byte-timeout@12.0.0` 等依赖。
- `apps/iot-service/package.json` — 新增 `serialport: ^12.0.0` 运行依赖，并由 `@serialport/bindings-cpp` 提供底层 C++ 绑定；其余业务包仍统一通过 `workspace:*` 引用内部包。
- `scripts/perf-load.mjs` — 自拉起型压力测试脚本，spawn auth-service、gateway-service、iot-service、telemetry-service 的 dist 产出，隔离端口为 telemetry:3410、auth:3411、gateway:3412、iot:3413、platform:3414；支持 `--scenario`、`--concurrency`、`--duration`、`--devices`、`--users`、`--out` CLI 参数；数据前缀 `P-PERF-%` 与用户名前缀 `perf-user-*` 用于统计隔离并清理。

## 3. 架构与约定

- **Monorepo 分层**：`packages/*` 为纯库（均为 `private: true`），`apps/*` 为可独立启动的微服务或前端应用。库之间通过 `workspace:*` 零拷贝链接。
- **ESM 优先**：根与各包均声明 `"type": "module"`。
- **依赖版本策略**：外部依赖普遍使用 `^` 语义化版本，由 pnpm 在 lockfile 中固定精确版本；内部包统一使用 `workspace:*` 引用，禁止硬编码版本号。
- **原生模块处理**：pnpm 默认拦截依赖的构建脚本，仓库通过 `allowBuilds` 白名单显式允许特定包的原生构建，并在 `.npmrc` 中关闭严格模式以容忍非白名单构建失败。
- **构建契约**：新增包若要参与增量构建，需遵循 `build` 产出 `dist/**` 与 `*.tsbuildinfo` 的约定（来源：`turbo.json` 的 outputs 配置）。

## 4. 约定与约束

- **Workspace 成员范围**：只有 `packages/*` 与 `apps/*` 下的目录会被 pnpm 识别为 workspace 成员（来源：`pnpm-workspace.yaml` 的 `packages` 列表）。
- **Node 版本下限**：根 `engines.node` 要求 `>=24.0.0`（来源：根 `package.json`）。
- **内部包引用必须走 `workspace:*`**：所有 `@agri/*` 之间的依赖均以 `workspace:*` 声明，禁止硬编码版本号（适用于全部 24 个包）。
- **构建脚本白名单**：只有 esbuild、vue-demi、@vue/devtools-api、element-plus、@parcel/watcher 以及 **`@serialport/bindings-cpp`** 被允许执行安装时的构建脚本（来源：`pnpm-workspace.yaml` 的 `allowBuilds`）；其余依赖若带构建脚本，安装时会被忽略且不会阻断安装（来源：`.npmrc` 的 `strict-dep-builds=false`）。
- **Turbo 任务契约**：新增包若要参与增量构建，需遵循 `build` 产出 `dist/**` 与 `*.tsbuildinfo` 的约定（来源：`turbo.json` 的 outputs 配置）。
- **无私有 registry 配置**：`.npmrc` 未设置 `registry` 或 `@scope:registry`，所有第三方包从公共 npm 源拉取（来源：`.npmrc` 仅含一行 `strict-dep-builds=false`）。
- **外部依赖更新需同步锁定**：所有新增运行/开发依赖须写入各自 `package.json` 并由根 `pnpm-lock.yaml` 锁定（例如 apps/iot-service 新增的 `serialport: ^12.0.0`，已锁入 `serialport@12.0.0` 与 `@serialport/bindings-cpp@12.0.1`）。
- **压测入口契约**：新增或修改 `perf:devices` / `perf:users` npm 脚本时需保持 `pnpm run build && node scripts/perf-load.mjs --scenario=...` 形式（来源：根 `package.json` 的 scripts 字段）。
- **压测数据隔离**：设备数据使用 `P-PERF-%` plot_code 前缀，用户数据使用 `perf-user-*` 用户名前缀；每次运行后按该前缀 DELETE 清洗（来源：`scripts/perf-load.mjs` 的 `cleanupDb` 与场景实现）。
- **压测子进程生命周期**：脚本统一管理 `children` 数组追踪 spawn 出的服务进程，并以 finally 块结束 db client，保证资源回收（来源：`scripts/perf-load.mjs`）。
- **压测端口分配**：telemetry:3410、auth:3411、gateway:3412、iot:3413、platform:3414 硬编码在 `PORTS` 常量内，新加服务不可复用这些端口（来源：`scripts/perf-load.mjs`）。