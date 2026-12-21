## 1. 总体方案

仓库错误处理沿用三层统一模型，并随两条新链路的合并而扩展了**内部跨服务鉴权异常**与**设备活动标记失败**的错误语义：

1. **领域异常层** `packages/shared/src/errors.ts`：`BizError`、`ValidationError` / `NotFoundError` / `ConflictError`，均携带 `code: string`（来自 `@agri/contracts`）和 `httpStatus: number`。
2. **HTTP 转换层** 每个服务 `src/http.ts` 暴露 `class HttpError extends Error { httpStatus }`；顶层 try/catch 按 `instanceof HttpError` 取 `status = error.httpStatus, message = error.message`，原生 `Error` 透出 message，非 Error 对象用固定 fallback；最终统一 JSON 响应。
3. **网关错误码层** `packages/contracts/src/errors/error-code.ts` 集中定义域级 ErrorCode，`httpStatusFromErrorCode` 取第二段数字作为 HTTP 状态分类。
4. **新增：内部令牌鉴权异常** — iot-service `/api/v1/internal/devices/activity` 由 `authorizeRequest(callbackPaths, publicPaths)` 放行身份校验，但额外用 `x-internal-token`（默认值 `"agri-internal"`）做进程间白名单；失败返回裸 401 `{message:"内部令牌无效"}`。该接口仅用于 telemetry-service → iot-service 的回调场景。

LoRaWAN 上行与 field-gateway 成功路径中通过 `devices.markActive(...)` 更新设备在线时标，错误仍走原有 `HttpError` 三角体系，不引入新异常类型。

## 2. 关键文件与包

- `packages/shared/src/errors.ts`：`BizError`、校验/不存在/冲突三类异常、`toHttpError`。
- `packages/contracts/src/errors/error-code.ts`：ErrorCode 常量表 + `httpStatusFromErrorCode`。
- `apps/iot-service/src/http.ts`：`HttpError` 子类；**新增** `/api/v1/internal/devices/activity`（POST，需要 `x-internal-token` 匹配 `INTERNAL_TOKEN` 环境变量，缺省 `agri-internal`）；Lora-uplink 在数据帧转发成功后调用 `markActive`；心跳接口仍限定 `device-demo-sim-*` 前缀。
- `apps/iot-service/src/main.ts`：MQTT/LORA 连接事件及 `onDeviceActivity` 回调调用 `markActive`。
- `apps/iot-service/src/field-gateway.ts`：执行成功后 `await devices.markActive(...).catch(() => undefined)`，记录活跃时间失败不阻塞命令结果。
- `apps/telemetry-service/src/main.ts`：新增内部回调，`fetch(iotUrl + "/api/v1/internal/devices/activity", { headers:{ "x-internal-token": INTERNAL_TOKEN ?? "agri-internal", "x-tenant-id": tenantId }, body })`，使用 `void` 丢弃响应以便异步上报，避免异常回传中断报警流程。
- `apps/control-service/src/main.ts`、`apps/control-service/src/consumer.ts`：处方面积 fetcher 2s 超时 + 宁缺勿造，`envelopeBlocked` 表示业务拦截。
- `apps/web/src/views/dashboard/Index.vue`、`MapShapeEditor.vue`、`infraLine.ts`、`types/index.ts`：前端「机耕道 ROAD」绘制能力——菜单新增且常显不关闭，`lineTypeOfCat` / `catColor` / `startLine(cat: LineCat | 'ROAD')` 均已支持。

## 3. 架构约定

### 3.1 业务异常三件套
字段非法 → `ValidationError(details?, code="SYS-400-001")`；资源缺失 → `NotFoundError(code="SYS-404-001")`；态冲突 → `ConflictError(code="SYS-409-001")`；其余领域错误复用基类 + ErrorCode。

### 3.2 HTTP 层收敛规则
各服务入口 try/catch 全部捕获异常：`instanceof HttpError` → 透 status+message；原生 `Error` → 同样透 message；非 Error 对象用固定 fallback；不向客户端泄露堆栈。

### 3.3 内部令牌鉴权约束
- `callbackPaths` 明确包含 `/api/v1/device/heartbeat`、`/api/v1/telemetry/lora-uplink`；`publicPaths` 明确包含 `/api/v1/internal/devices/activity`，跳过用户身份校验。
- 进入 `POST /internal/devices/activity` 后，若 `req.headers["x-internal-token"]?.toString()` 不等于 `process.env.INTERNAL_TOKEN ?? "agri-internal"`，直接 send 401，**不继续到业务分支**。这是 iot-service 对外部 caller（telemetry-service、第三方脚本）的身份验证契约。
- telemetry-service 侧同步配置同一个缺省值，并通过环境变量注入实际 token。

### 3.4 设备上线（activity）错误处理策略
- LoRaWAN 上行链路：先按 `binding.devEui` 小写比对定位设备，找不到即抛 `HttpError("LoRa 设备未在台账登记该 devEui", 404)`；解析并转发成功后调用 `markActive`，无论 `joined` 事件或数据帧转发成功都会点亮。`markActive` 本身失败被上层 try/catch → 转为 500，但不会使原 Lora uplink 请求失败丢帧。
- field-gateway 执行成功后的 `markActive` 采用 `.catch(() => undefined)` 静默吞错，因为“点亮在线”是副作用辅助操作，不是核心指令交付语义的一部分。
- heartbeat 非模拟设备直接 `throw new HttpError("心跳接口仅用于协议模拟设备", 403)`，阻止任意设备伪报在线。

### 3.5 跨服务面积获取错误：宁缺勿造
control/decision service 对 plot-area 查询异常返回 `undefined`，消费方设置 `envelopeBlocked` 字符串原因，**不虚构面积**。

### 3.6 DB 完整性辅助
`096_device_lorawan.sql` CHECK 约束强制 LORAWAN ↔ driver_id=`LORAWAN_UPLINK` ↔ 必须带 binding_json，禁止绕过 JS 校验直接落库。

## 4. 约定与约束

- **所有跨进程业务拒绝经 HttpError/BizError 表达，不使用裸 Error 溢出边界。**
- **字段级验证错误须附 `ErrorDetail[]`；默认 ErrorCode `SYS-400-001`。**
- **错误码格式严格为 `DOMAIN-4XX-N`，域名首段大写，中间段即预期 HTTP 状态区间。**
- **SyntaxError/URIError 被 `toHttpError` 强制归类为 400，避免 URL 拼接 bug 伪装 500。**
- **plot-area 查询异常不能导致处方流水线崩溃**：catch 块吞掉一切异常返回 `undefined`，测试覆盖“查询异常按缺测不崩”。
- **2 秒硬超时**：外部 plot-service 不可用时立即释放。
- **`envelopeBlocked` 不是异常**：无包络时指令停留在 QUEUED/FAILED，等数据补齐或人工确认。
- **回调来源白名单 + authorizeRequest**：`callbackPaths` 精确包含两个端点；`publicPaths` 仅开放 internal activity。
- **内部令牌 `x-internal-token` 为必选项**，与 platform-service 共用同一个 `INTERNAL_TOKEN` 环境变量缺省值；未提供或值不对一律 401，不走租户授权。
- **LoRa 上行 EUI 大小写归一化比较**，未知 Cayenne 类型信道 continue 下一条，保证单帧弱容错。
- **field-gateway 点亮失败不阻塞**：`.catch(() => undefined)` 仅记日志，不影响 `send(res, 200)`。
- **telemetry-service 的内部回调使用 `void fetch(...)` 丢弃响应**，异常冒泡不会被 await 捕获，避免一次失败的 activity 通知阻断后续报警发送。

## 5. 变更说明（对照本次 diff）

- `apps/iot-service/src/http.ts`：新增 `publicPaths:["/api/v1/internal/devices/activity"]`；在 authorizeRequest 之前增加 `POST /internal/devices/activity` 的 `x-internal-token` 校验（401），并在通过后实现 POST handler：读取 body.deviceId、校验非空、查台账并 `markActive`，返回 `{ deviceId, status:"ONLINE" }`。同时 LoRa-uplink 在数据帧成功转发后也调 `markActive`。
- `apps/telemetry-service/src/main.ts`：在收到外部 callback 触发上报后追加 `fetch(iotUrl + "/api/v1/internal/devices/activity", { x-internal-token, x-tenant-id })`，不 await，确保即使 iot 抖动也不影响下游告警流转。
- `apps/iot-service/src/field-gateway.ts`：执行成功后加 `await devices.markActive(...).catch(() => undefined)`；LORAWAN 协议在 `runCommand` 中 throw `HttpError("LoRa 上行设备不经现场网关，请走 lora-uplink 上行链路")`，阻止从错误通道下发。
- 前端 `dashboard/Index.vue`：菜单栏新增 `'机耕道' (layer:'ROAD', draw:'line')`，且 `toggleLine('ROAD')` 早返不做开关切换；`lineLayers['ROAD']` 始终加载、渲染时 ROAD 线宽 2 虚线。
- `MapShapeEditor.startLine` 参数改为 `cat: LineCat | 'ROAD'`，road 分支不带 cat；`lineTypeOfCat/catLabel/catColor` 新增 ROAD 映射。
- `web/src/types/index.ts`：`InfraLineType` 新增 `'ROAD'`，`cat?: 'WATER'|'ELECTRIC'|'NET'|'ROAD'`。
- `web/src/utils/infraLine.ts`：新增 `defaultTypeOfCat['ROAD'] = 'ROAD'`、`categorize` 返回 'ROAD'、`catColor` 区分 roadColor、`LineFilter` 加入 'ROAD'。