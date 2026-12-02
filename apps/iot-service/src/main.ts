import 'reflect-metadata';

import { PgClientAdapter, resolveDatabaseUrl } from '@agri/db';

import { createIotHttpServer } from './http.js';
import { createMqttBroker } from './mqtt-broker.js';
import { createPullAdapter, parsePullSources } from './pull-adapter.js';
import { createMqttCommandRelay } from './command-relay.js';
import { FieldGateway } from './field-gateway.js';
import { DEFAULT_TENANT, InMemoryDeviceRepository, SqlDeviceRepository, demoDevices, DEFAULT_OFFLINE_THRESHOLDS_MS, BATTERY_POWERED_TYPES } from './device.repository.js';
import { InMemoryMqttDeliveryRepository, SqlMqttDeliveryRepository } from './mqtt-delivery.repository.js';
import { createMqttConfigCipher } from './mqtt-config.js';
import { mqttProvisionerFromEnv } from './emqx-device-provisioner.js';
import type { DeviceRepository, DeviceType } from './device.repository.js';

/**
 * 设备台账服务启动。
 *
 * 有数据库时台账落 devices 表（演示设备见迁移 014，租户归属见迁移 035），页面新增的设备重启后仍在；
 * 没有数据库时退回内存实现并装载同一批演示设备，保证本地无库调试可用。
 * 内存模式的演示设备跟着 `TENANT_ID` 落位，否则单现场部署配了租户后列表会是空的。
 *
 * 现场协议网关默认不启（`FIELD_GATEWAY_ENABLED=1` 才启）：没配现场凭证就常驻轮询，
 * 只会让 control-service 的日志里刷满未授权的下发失败。
 */

async function bootstrap(): Promise<void> {
  if (process.env.SERVICE_MODE !== 'http') {
    console.log('iot-service service started (demo mode)');
    return;
  }

  const port = Number(process.env.PORT ?? 3003);
  const mode = process.env.IOT_REPOSITORY_MODE === 'memory' || !process.env.DB_URL ? 'memory' : 'sql';

  let client: PgClientAdapter | undefined;
  let devices: DeviceRepository;
  if (mode === 'sql') {
    client = PgClientAdapter.fromUrl(resolveDatabaseUrl(process.env.DB_URL));
    await client.$connect();
    devices = new SqlDeviceRepository(client);
  } else {
    devices = new InMemoryDeviceRepository(demoDevices(process.env.TENANT_ID?.trim() || DEFAULT_TENANT));
  }

  const mqttConfigCipher = process.env.MQTT_CONFIG_ENCRYPTION_KEY?.trim()
    ? createMqttConfigCipher(process.env.MQTT_CONFIG_ENCRYPTION_KEY.trim())
    : undefined;
  const mqttProvisioner = mqttProvisionerFromEnv();
  const server = createIotHttpServer({
    devices,
    ...(mqttConfigCipher ? { mqttConfigCipher } : {}),
    ...(mqttProvisioner ? { mqttProvisioner } : {}),
    ...(process.env.MQTT_CA_PATH ? { mqttCaPath: process.env.MQTT_CA_PATH } : {}),
  });
  server.listen(port, '127.0.0.1', () => console.log(`iot-service HTTP started on ${port} (${mode})`));

  // MQTT 接入（A2）：订阅设备遥测/回执 topic 并转发，同时提供指令下发通道；缺省关闭，保留 HTTP 回调链路
  const mqttEnabled = ['1', 'true'].includes((process.env.IOT_MQTT_ENABLED ?? '').toLowerCase());
  const mqttDeliveries = mode === 'sql' && client ? new SqlMqttDeliveryRepository(client) : new InMemoryMqttDeliveryRepository();
  const mqttBroker = mqttEnabled
    ? createMqttBroker({
        // 与指令中继同一个租户口径：不显式传就会各用一份缺省值，topic 两侧静默错开
        tenantId: process.env.TENANT_ID?.trim() || DEFAULT_TENANT,
        telemetryUrl: process.env.TELEMETRY_SERVICE_URL,
        controlUrl: process.env.CONTROL_SERVICE_URL,
        deviceToken: process.env.DEVICE_CALLBACK_TOKEN,
        username: process.env.MQTT_USERNAME,
        password: process.env.MQTT_PASSWORD,
        clientId: process.env.MQTT_CLIENT_ID,
        caPath: process.env.MQTT_CA_PATH,
        rejectUnauthorized: process.env.MQTT_REJECT_UNAUTHORIZED === undefined ? undefined : process.env.MQTT_REJECT_UNAUTHORIZED !== 'false',
        deliveries: mqttDeliveries,
        resolveDeviceId: async (deviceNo) => (await devices.findByDeviceNo(process.env.TENANT_ID?.trim() || DEFAULT_TENANT, deviceNo))?.id ?? null,
        // 上报即在线：MQTT 遥测/回执入站点亮设备，presence 遗嘱/上线消息切换上下线
        onDeviceActivity: async (deviceNo) => {
          const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
          const device = await devices.findByDeviceNo(tenantId, deviceNo);
          if (device) await devices.markActive(tenantId, device.id, new Date().toISOString());
        },
        onDevicePresence: async (deviceNo, status) => {
          const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
          const device = await devices.findByDeviceNo(tenantId, deviceNo);
          if (!device) return;
          if (status === "ONLINE") await devices.markActive(tenantId, device.id, new Date().toISOString());
          else await devices.recordHeartbeat(tenantId, device.id, "OFFLINE", new Date().toISOString());
        },
      })
    : undefined;
  if (mqttBroker) {
    mqttBroker.start();
    console.log(`iot-service MQTT 接入已启动 -> ${process.env.MQTT_URL ?? 'mqtt://127.0.0.1:1883'}，上报 ${process.env.TELEMETRY_SERVICE_URL ?? 'http://127.0.0.1:3004'}`);
  }

  // MQTT 指令中继（B2）：MQTT 直连设备不经场网关，由本中继按设备轮询控制服务待领取指令并发布，
  // 否则指令停在 QUEUED 无人领取（缺陷 1+2 的下发侧）。只处理 QUEUED：领取后即 SENT，不会重复发布。
  const relayIntervalMs = Number(process.env.IOT_MQTT_RELAY_INTERVAL_MS) || 2000;
  const relay = mqttBroker
    ? createMqttCommandRelay({
        devices,
        deliveries: mqttDeliveries,
        controlUrl: process.env.CONTROL_SERVICE_URL,
        tenantId: process.env.TENANT_ID?.trim() || DEFAULT_TENANT,
        deviceToken: process.env.DEVICE_CALLBACK_TOKEN,
        publishCommand: mqttBroker.publishCommand,
        intervalMs: relayIntervalMs,
      })
    : undefined;
  if (relay) {
    relay.start();
    console.log(`iot-service MQTT 指令中继已启动 -> ${process.env.CONTROL_SERVICE_URL ?? 'http://127.0.0.1:3008'}，轮询间隔 ${relayIntervalMs} 毫秒`);
  }

  const gatewayEnabled = ['1', 'true'].includes((process.env.FIELD_GATEWAY_ENABLED ?? '').toLowerCase());
  const gateway = gatewayEnabled ? new FieldGateway({ devices, publishCommand: mqttBroker?.publishCommand, ...(mqttConfigCipher ? { configCipher: mqttConfigCipher } : {}) }) : undefined;
  if (gateway) {
    gateway.start();
    console.log(`iot-service 现场协议网关已启动 -> ${process.env.CONTROL_SERVICE_URL ?? 'http://127.0.0.1:3008'}`);
  }

  // 离线扫描：周期性把超过各自离线阈值仍为 ONLINE 的设备置 OFFLINE，兜住遗嘱丢失与弱网误判。
  // 阈值按设备类型分档（电池类放宽），可用 DEVICE_OFFLINE_DEFAULT_MS / DEVICE_OFFLINE_BATTERY_MS 覆盖，
  // 扫描周期由 DEVICE_OFFLINE_SWEEP_INTERVAL_MS 控制；设为 0 可关闭。
  const sweepIntervalMs = Number(process.env.DEVICE_OFFLINE_SWEEP_INTERVAL_MS ?? 60_000) || 0;
  const offlineDefaultMs = Number(process.env.DEVICE_OFFLINE_DEFAULT_MS) || 0;
  const offlineBatteryMs = Number(process.env.DEVICE_OFFLINE_BATTERY_MS) || 0;
  const thresholdOf = (type: DeviceType): number => {
    const base = DEFAULT_OFFLINE_THRESHOLDS_MS[type];
    if (BATTERY_POWERED_TYPES.includes(type)) return offlineBatteryMs || base;
    return offlineDefaultMs || base;
  };
  let offlineTimer: ReturnType<typeof setInterval> | undefined;
  if (sweepIntervalMs > 0) {
    const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
    offlineTimer = setInterval(() => {
      void devices.markOfflineStale(tenantId, thresholdOf, Date.now())
        .then((count) => { if (count > 0) console.log(`iot-service 离线扫描：${count} 台设备置为 OFFLINE`); })
        .catch((error) => console.warn('iot-service 离线扫描失败', error instanceof Error ? error.message : error));
    }, sweepIntervalMs);
    offlineTimer.unref();
    console.log(`iot-service 离线扫描已启动，周期 ${sweepIntervalMs} 毫秒`);
  }

  // 第三方平台 HTTP 定时拉取（含厂商云）：IOT_PULL_ENABLED=1 启动，配置来自 IOT_PULL_SOURCES(JSON 数组)。
  // 拉到数据归一后走与 MQTT 直连同一条遥测 report 契约，并点亮设备在线。
  const pullEnabled = ['1', 'true'].includes((process.env.IOT_PULL_ENABLED ?? '').toLowerCase());
  const pullSources = pullEnabled ? parsePullSources(process.env.IOT_PULL_SOURCES) : [];
  let pullAdapter: ReturnType<typeof createPullAdapter> | undefined;
  if (pullEnabled && pullSources.length === 0) {
    console.warn('iot-service 拉取接入已开启但 IOT_PULL_SOURCES 为空或非法，未启动任何拉取源');
  }
  if (pullSources.length > 0) {
    const tenantId = process.env.TENANT_ID?.trim() || DEFAULT_TENANT;
    const configuredSpoolCapacity = Number(process.env.IOT_PULL_SPOOL_CAPACITY ?? 5000);
    pullAdapter = createPullAdapter({
      sources: pullSources,
      telemetryUrl: process.env.TELEMETRY_SERVICE_URL ?? 'http://127.0.0.1:3004',
      tenantId,
      ...(process.env.DEVICE_CALLBACK_TOKEN ? { deviceToken: process.env.DEVICE_CALLBACK_TOKEN } : {}),
      resolveDeviceId: async (deviceNo) => (await devices.findByDeviceNo(tenantId, deviceNo))?.id ?? null,
      onDeviceActivity: async (deviceId) => { await devices.markActive(tenantId, deviceId, new Date().toISOString()); },
      // 磁盘持久缓存：Compose 将 /app/data 挂到独立 named volume，容器换装后仍可恢复
      spool: {
        capacity: Number.isInteger(configuredSpoolCapacity) && configuredSpoolCapacity >= 0 ? configuredSpoolCapacity : 5000,
        filePath: process.env.IOT_PULL_SPOOL_PATH ?? '/app/data/iot-pull-spool.json',
      },
    });
    pullAdapter.start();
    console.log(`iot-service 拉取接入已启动：${pullSources.length} 个源`);
  }

  const shutdown = async (): Promise<void> => {
    if (offlineTimer) clearInterval(offlineTimer);
    await pullAdapter?.stop();
    server.close();
    await gateway?.stop();
    relay?.stop();
    await mqttBroker?.stop();
    await client?.$disconnect();
  };
  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

await bootstrap();
