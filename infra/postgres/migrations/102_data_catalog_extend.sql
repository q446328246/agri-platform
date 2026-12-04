-- 102 数据目录补录：摄像机场账资产、泵站/RTK 等新增遥测指标口径
--
-- 058 登记目录时泵类计量与拖拉机 RTK 遥测尚未接入，字典条目按现状补齐：
--   资产目录：补登 video_cameras（摄像机场账，迁移 070 建表，video-service 独立管理，不进设备台账）；
--     更新 devices 资产说明，补安装坐标与「固定点位 / 仅地块 / 移动 RTK」三形态口径。
--   数据字典：为台账实际产出的指标逐条登记（迁移 058 的 telemetry_readings 资产下），
--     键名与前端 utils/metric.ts 展示词典保持同名同义；ON CONFLICT DO NOTHING 保证可重复执行。

UPDATE platform_data_assets
SET description = '设备类型、型号厂商、安装位置（install_lng/install_lat，固定设备登记点位）、通信方式与在线状态；点位三形态：固定坐标 / 仅地块聚合 / 移动设备取 RTK 实时定位',
    updated_at = now()
WHERE tenant_id = 'tenant-demo' AND code = 'devices';

INSERT INTO platform_data_assets (id, tenant_id, code, name, category, description, source_service, storage, update_frequency, plot_linked) VALUES
  ('asset-demo-027', 'tenant-demo', 'video_cameras', '摄像机场账', 'DEVICE', '摄像机台账与云台指令，video-service 独立管理，不进设备台账', 'video-service', 'PostgreSQL', '低频（建档/维护时）', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO platform_data_dictionary (id, tenant_id, asset_code, metric_key, label, definition, unit, data_type, source, update_frequency) VALUES
  ('dict-demo-027', 'tenant-demo', 'telemetry_readings', 'windDirection', '风向', '田间气象站风向读数（角度制）', '°', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-028', 'tenant-demo', 'telemetry_readings', 'lightIntensity', '光照强度', '田间气象站光照强度读数', 'lux', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-029', 'tenant-demo', 'telemetry_readings', 'barometricPressure', '大气压', 'LoRa 田间传感器气压读数，scale 0.1 hPa', 'hPa', 'number', 'LoRa 上行解码 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-030', 'tenant-demo', 'telemetry_readings', 'co2Concentration', 'CO₂浓度', '田间二氧化碳浓度读数', 'ppm', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-031', 'tenant-demo', 'telemetry_readings', 'insectLampStatus', '杀虫灯状态', '杀虫灯开关状态（1 开启 / 0 关闭）', '', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-032', 'tenant-demo', 'telemetry_readings', 'batteryLevel', '电池电量', '田间低功耗设备电池电量', '%', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-033', 'tenant-demo', 'telemetry_readings', 'batteryPercent', '电池电量', '移动设备（无人机）电池剩余电量', '%', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-034', 'tenant-demo', 'telemetry_readings', 'signalStrength', '信号强度', '田间低功耗设备无线信号强度', 'dBm', 'number', '田间设备上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-035', 'tenant-demo', 'telemetry_readings', 'water_meter', '累计用水量', '泵累计量读（保持寄存器）按前后读数之差上报，用水台账与处方执行核对依据', 'm³', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-036', 'tenant-demo', 'telemetry_readings', 'flowRate', '瞬时流量', '泵瞬时流量读数', 'm³/h', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-037', 'tenant-demo', 'telemetry_readings', 'outletPressure', '出口压力', '泵出口压力读数', 'MPa', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-038', 'tenant-demo', 'telemetry_readings', 'motorCurrent', '电机电流', '泵电机电流读数', 'A', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-039', 'tenant-demo', 'telemetry_readings', 'voltage', '电压', '泵供电电压读数', 'V', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-040', 'tenant-demo', 'telemetry_readings', 'motorTemperature', '电机温度', '泵电机温度读数', '°C', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-041', 'tenant-demo', 'telemetry_readings', 'vibration', '振动', '泵振动读数', 'mm/s', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-042', 'tenant-demo', 'telemetry_readings', 'pumpSpeed', '泵速', '泵转速读数', 'rpm', 'number', '现场网关计量剖面上报 → telemetry-service', '实时（按设备上报周期）'),
  ('dict-demo-043', 'tenant-demo', 'telemetry_readings', 'rtkLongitude', 'RTK经度', '无人驾驶拖拉机 RTK 实时经度（WGS84），驾驶舱移动打点依据', '°', 'number', '拖拉机 MQTT 遥测 → telemetry-service', '实时（10 秒级）'),
  ('dict-demo-044', 'tenant-demo', 'telemetry_readings', 'rtkLatitude', 'RTK纬度', '无人驾驶拖拉机 RTK 实时纬度（WGS84），驾驶舱移动打点依据', '°', 'number', '拖拉机 MQTT 遥测 → telemetry-service', '实时（10 秒级）'),
  ('dict-demo-045', 'tenant-demo', 'telemetry_readings', 'rtkHdop', 'RTK精度因子', 'RTK 水平精度因子，<2 视为固定解可用', '', 'number', '拖拉机 MQTT 遥测 → telemetry-service', '实时（10 秒级）'),
  ('dict-demo-046', 'tenant-demo', 'telemetry_readings', 'rtkFix', 'RTK定位状态', 'RTK 定位状态（1 固定解 / 0 未固定）', '', 'number', '拖拉机 MQTT 遥测 → telemetry-service', '实时（10 秒级）')
ON CONFLICT DO NOTHING;