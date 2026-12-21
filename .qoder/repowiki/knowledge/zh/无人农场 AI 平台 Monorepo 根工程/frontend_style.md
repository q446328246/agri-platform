## 1. 现状：两个独立的 Vue3 前端子工程各自维护一套样式系统

仓库中仅有 `apps/web`（桌面管理端）和 `apps/mobile`（移动端 H5）包含用户界面代码；其余 `apps/auth-service` … `apps/video-service`、`apps/tractor-service` 等均为 NestJS 后端服务，不涉及前端样式。两个子工程互相独立、不存在共享主题包或 CSS-in-JS 运行时。

| 应用 | 技术栈 | 样式体系 | 组件库 |
|------|--------|----------|--------|
| `apps/web`（桌面管理端） | Vue3 + Vite + TypeScript + SCSS (`sass ^1.83`) | CSS 自定义属性 `:root` + Element Plus 全局注入 + `<style scoped>` 局部覆盖 | element-plus ^2.9.1 + @element-plus/icons-vue ^2.3.1 |
| `apps/mobile`（移动端 H5） | Vue3 + Vite + TypeScript | 纯 `.css`（无前预处理），BEM 命名 | 无第三方 UI 组件库，自建轻量 UI 组件类 |

### 1.1 `apps/web`（桌面管理端）
- 入口模板 `index.html` 声明 `<html lang="zh-CN">`，通过 `/src/main.ts` 启动应用。
- 全局样式入口 `apps/web/src/assets/styles/main.scss`：
  - 通过 `@use "element-plus/dist/index.css"` 加载 Element Plus 基础样式。
  - 品牌色与语义色：`--primary-color: #2d8cf0`、`--success-color: #52c41a`、`--warning-color: #faad14`、`--danger-color: #f5222d`、`--info-color: #909399`
  - 文本/边框/背景：`--text-primary/-regular/-secondary`、`--border-color`、`--bg-color`
  - 侧边栏：`--sidebar-bg: #001529`、`--sidebar-text`、`--sidebar-active-bg: #1890ff`（收缩态 64px / 展开态 220px）+ `--header-height: 60px` + `--sidebar-width`、`--sidebar-collapsed-width`
- 布局容器约定统一：`.layout-container` → `.sidebar` + `.main-container`，标签页 `.tags-view`，主内容区 `.main-content`。业务页面强制使用统一的 `.page-container` 和 `.card-container`（圆角 8px、白底、阴影）。还提供 `.page-card`、`.mt-20`、`.mb-20`、`.mb-16`、`.text-center`、`.flex-center`、`.flex-between` 等工具类。
- 对 Element Plus 的覆盖集中在 `.el-menu`（去除右边框与透明背景）、`.el-menu-item.is-active` 的激活背景用 `!important` 重写。
- 设计令牌和业务样式全部放在 `main.scss` 单一文件；未拆 `_variables.scss` 等模块。
- **一张图（cockpit）**：在 `apps/web/src/views/dashboard/Index.vue` 中使用内联 `<style>` 构建 `.cockpit`、`.func-menu` / `.func-menu__body`、`.quick-cluster` / `.quick-btn`、`.layer-panel` / `.legend-chip`、`.map-panel` / `.panel-tab` / `.panel-body`、`.weather-card`、`.ctl-cluster` / `.ctl-btn`、`.bigscreen-exit`、`.map-status` 等自绘样式族，并配合 Leaflet 地图绘制管线、地块、片区图层。
- 管线分类由 `apps/web/src/utils/infraLine.ts` 集中定义：三类参考图 `WATER`(`#00d4ff`)/`ELECTRIC`(`#f3c969`)/`NET`(`#7fe7ff`)，另设 `roadColor = '#b0bec5'` 作为机耕道的独立灰阶颜色。`defaultTypeOfCat`、`categorize`、`lineColorOf`、`catLabel`、`lineFilterOptions` 均以 `'ROAD'` 联合类型存在，使机耕道归为「单独常显」的分类。
- `apps/web/src/types/index.ts` 中 `InfraLineType` 已扩展为 `'IRRIGATION_PIPE' | 'FERTILIZATION_PIPE' | 'ELECTRIC_LINE' | 'ROAD' | 'TELECOM'`，表单字段 `cat?: 'WATER' | 'ELECTRIC' | 'NET' | 'ROAD'`。

本次变更新增了「机耕道」可视化能力：
- `apps/web/src/views/dashboard/Index.vue` 菜单列表增加 `{ label: '机耕道', layer: 'ROAD', draw: 'line' }`，并在 `lineState` 中以 `ROAD: true` 默认开启；`toggleLine` 中对 `cat === 'ROAD'` 直接返回，表示**机耕道常显不可关闭**；渲染时在 `L.polyline` 上以 `weight: 2` + `dashArray: '6 6'`（虚线）区分于其他管线的实线。
- `apps/web/src/components/MapShapeEditor.vue` 的 `startLine` 接受 `LineCat | 'ROAD'`，当 `cat === 'ROAD'` 时不传 `cat` 给 begin（避免污染管线分类逻辑）。
- `apps/web/src/types/index.ts` 的 `createPayload()` 中把 `line.cat` 从 `'ROAD'` 映射为对应的 `InfraLineType`（即 `'ROAD'`），完成前端的「机耕道」建模。
- 新增的业务页面遵循该模式：复用 `.page-container`/`.card-container`，组合 `el-descriptions`/`el-table`/`el-alert`/`el-tag` 展示四块区域，并通过 `<style scoped>` 局部定义数字等宽 (`tabular-nums`)、脱敏文本 `.secret-state` 与指令时间线 `.timeline-text`，不改动全局 `:root`。

依赖清单 `apps/web/package.json` 确认引入 `element-plus`、`echarts`、`leaflet`、`vue-echarts`、`pinia`、`dayjs`、`hls.js`、`lodash-es`，构建脚本 `build` 会先执行 `vue-tsc -b` 再 `vite build`。

### 1.2 `apps/mobile`（移动端 H5）
- 工程名 `@agri/mobile`，Vite base 为 `/m/`，路由 hash 模式，代理 `/api` → `localhost:8080`。
- HTML 额外配置 viewport 禁止缩放并设置 `theme-color: #14532d` 适配 iOS safe-area。
- `apps/mobile/src/style.css` 是唯一的样式源，采用 **纯 CSS + CSS 变量**，无任何 SCSS 编译步骤。
- 颜色令牌围绕深绿家族：`--green-900: #14532d`、`--green-700: #15803d`、`--green-100: #dcfce7`，搭配墨蓝族 `--ink-900/-600/-400` 与中性灰、状态红/琥珀、圆角 `--radius: 10px`。
- 类名统一使用 **BEM** 前缀 `m-`：
  - 布局：`.m-header`（吸顶，背景深绿）、`.m-tabbar`（底部固定，内置 `env(safe-area-inset-bottom)`）、`.m-page`（max-width 640px，底部 72px 留空给 tabbar，附带 `.m-page--plain` 变体）
  - 表单：`.m-field` / `.m-field__label` + `.m-input/.m-select/.m-textarea`
  - 按钮：`.m-btn`（含 `--block/--ghost/--danger/--small` 修饰符）
  - 卡片统计：`.m-card` / `.m-stats` / `.m-stat__value`
  - 弹层：`.m-sheet-mask` + `.m-sheet`（底部弹出，顶部大圆角，安全区 padding）
  - 反馈：`.m-toast`（成功/错误双色）、`.m-empty`、`.m-loading`、`.m-muted`、`.m-link`
  - 列表：`.m-item`、`.m-chips`/`.m-chip`、`.m-tag`（绿/红/琥珀/灰/蓝五态）
  - 登录：`.m-login`（渐变背景 + 白色卡片）
- `package.json` 仅保留 `vue ^3.5.13`、`vue-router ^4.5.0`，以及对应的 Vite/Vue-TS 开发依赖；无 UI 框架、SCSS、CSS-in-JS。

### 1.3 本次变更不触碰 apps/mobile 的任何样式
根级 `scripts/perf-load.mjs` 及根 `package.json` 中的 `perf:devices` / `perf:users` npm 脚本负责拉起 `auth/gateway/iot/platform/telemetry` 子服务并发打端，统计吞吐与 p50/p95/p99/max 并输出 JSON 报告；该脚本作用于后端服务链路，不触碰 `apps/web` 与 `apps/mobile` 的任何样式或依赖。

本次控制子模块变更（`apps/control-service/src/main.ts` 新增 `createPlotAreaFetcher`、`consumer.ts` 在 prescriptionExecution/补灌缺场景下兜底向 plot-service `GET /api/v1/plots/:plotCode` 取地块面积 `areaMu`、`command-spec.ts` 校验规则与测试增加 4 用例）完全位于 NestJS 后端逻辑层；而本轮针对前端的前端变更（dashboard Index 新增 ROAD 菜单项、MapShapeEditor.startLine 接受 'ROAD'、infraLine 与 types 同步枚举）仅修改了前端 TypeScript 逻辑与业务语义映射，**并未新增任何 `.scss`/`.css` 文件**，`apps/web/src/assets/styles/main.scss` 亦保持原样——「机耕道」以 `'#b0bec5'` 灰线 + 虚线样式表达，沿用既有 dashboard 内联 `<style>` 机制而非新建样式表。