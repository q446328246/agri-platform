-- 097：仿真设备清单重构——只留仿真器，协议按现场最现实口径
--
-- 背景：台账里演示种子设备（DZ-C/D/G/L/P/R/S/V/W 系列历史演示数据）与
-- 七协议仿真泵（DZ-SIM-*，同一台泵测七种协议）混杂，不贴近现场。重构为：
-- 每种设备类型一台仿真器、协议选最现实的一种：
--   墒情站 → LoRaWAN（Cayenne LPP，分散点位免布线）
--   气象站/综合站/遥感/虫情灯/无人机 → HTTP 4G 直传（农业传感器主流形态）
--   灌溉泵/灌溉阀/水肥阀/PLC 柜 → Modbus TCP（现场网关轮询控制）
--   拖拉机 → MQTT（随内部平台农机链路）
-- 演示种子设备全部清除，只保留农机（内部平台真实接入）与仿真设备。
-- 摄像机台账不动，流地址换成公开测试流（见下）。

DELETE FROM telemetry_readings WHERE device_id IN (
  SELECT id FROM devices WHERE device_no LIKE 'DZ-%' AND device_no NOT LIKE 'DZ-T-001'
);
DELETE FROM control_commands WHERE device_id IN (
  SELECT id FROM devices WHERE device_no LIKE 'DZ-%' AND device_no NOT LIKE 'DZ-T-001'
);
DELETE FROM devices WHERE device_no LIKE 'DZ-%' AND device_no NOT LIKE 'DZ-T-001';
DELETE FROM devices WHERE device_no LIKE 'DZ-SIM-%' OR device_no LIKE 'SIM-%';

-- 墒情站：LoRaWAN + Cayenne LPP（信道1 温度 / 信道3 墒情，脚本按此画像解码）
INSERT INTO devices (id, device_no, name, type, status, plot_code, protocol, driver_id, binding_json, created_at, updated_at) VALUES
  ('sim-soil-001', 'SIM-SOIL-01', '东区墒情站（LoRa）', 'SOIL_SENSOR', 'OFFLINE', '511723-000001-01-00001-0000-5', 'LORAWAN', 'LORAWAN_UPLINK',
   '{"devEui":"00112233","profile":"CAYENNE_LPP","channelMap":{"1":{"metric":"soilTemperature","scale":0.1,"unit":"°C"},"3":{"metric":"soilMoisture","scale":0.1,"unit":"%"}}}'::jsonb, now(), now()),
  ('sim-weather-001', 'SIM-WEATHER-01', '园区气象站（4G）', 'WEATHER_STATION', 'OFFLINE', '511723-000001-04-00011-0000-Y', 'HTTP', 'HTTP_CALLBACK',
   NULL, now(), now()),
  ('sim-insect-001', 'SIM-INSECT-01', '虫情测报灯（4G）', 'INSECT_LAMP', 'OFFLINE', '511723-000001-03-00008-0000-P', 'HTTP', 'HTTP_CALLBACK',
   NULL, now(), now()),
  ('sim-integrated-001', 'SIM-INTEGRATED-01', '综合监测站（4G）', 'INTEGRATED_STATION', 'OFFLINE', '511723-000001-02-00005-0000-C', 'HTTP', 'HTTP_CALLBACK',
   NULL, now(), now()),
  ('sim-remote-001', 'SIM-REMOTE-01', '遥感节点（4G）', 'REMOTE_SENSE', 'OFFLINE', '511723-000001-05-00015-0000-Q', 'HTTP', 'HTTP_CALLBACK',
   NULL, now(), now()),
  ('sim-drone-001', 'SIM-DRONE-01', '植保无人机（4G）', 'AGRICULTURAL_DRONE', 'OFFLINE', '', 'HTTP', 'HTTP_CALLBACK',
   NULL, now(), now()),
  ('sim-pump-001', 'SIM-PUMP-01', '东区灌溉泵（Modbus）', 'IRRIGATION_PUMP', 'OFFLINE', '511723-000001-01-00001-0000-5', 'MODBUS_TCP', 'MODBUS_TCP_GATEWAY',
   '{"host":"127.0.0.1","port":15020,"unitId":1,"profile":"WATER_M3","timeoutMs":2000}'::jsonb, now(), now()),
  ('sim-valve-001', 'SIM-VALVE-01', '东区灌溉阀（Modbus）', 'IRRIGATION_VALVE', 'OFFLINE', '511723-000001-01-00001-0000-5', 'MODBUS_TCP', 'MODBUS_TCP_GATEWAY',
   '{"host":"127.0.0.1","port":15021,"unitId":2,"profile":"WATER_M3","timeoutMs":2000}'::jsonb, now(), now()),
  ('sim-fert-001', 'SIM-FERT-01', '水肥一体机阀（Modbus）', 'FERTILIZER_VALVE', 'OFFLINE', '511723-000001-02-00005-0000-C', 'MODBUS_TCP', 'MODBUS_TCP_GATEWAY',
   '{"host":"127.0.0.1","port":15022,"unitId":3,"profile":"FERTILIZER_L","timeoutMs":2000}'::jsonb, now(), now()),
  ('sim-plc-001', 'SIM-PLC-01', '泵站 PLC 柜（Modbus）', 'PLC', 'OFFLINE', '511723-000001-04-00011-0000-Y', 'MODBUS_TCP', 'MODBUS_TCP_GATEWAY',
   '{"host":"127.0.0.1","port":15023,"unitId":4,"profile":"WATER_M3","timeoutMs":2000}'::jsonb, now(), now())
ON CONFLICT (id) DO NOTHING;

-- 农机（内部平台真实接入）状态归位
UPDATE devices SET status = 'OFFLINE' WHERE device_no = 'DZ-T-001';

-- 摄像机：流地址换成公开测试流（091 的口径再刷新一遍，保留 camera-004 离线演示）
UPDATE video_cameras SET stream_url = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' WHERE id = 'camera-001' AND stream_url = 'https://example.invalid/live/camera-001.m3u8';
UPDATE video_cameras SET stream_url = 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8' WHERE id = 'camera-002' AND stream_url = 'https://example.invalid/live/camera-002.m3u8';
UPDATE video_cameras SET stream_url = 'https://test-streams.mux.dev/tos_ismc/main.m3u8' WHERE id = 'camera-003' AND stream_url = 'https://example.invalid/live/camera-003.m3u8';
UPDATE video_cameras SET stream_url = 'https://test-streams.mux.dev/pts_shift/master.m3u8' WHERE id = 'camera-004' AND stream_url = 'https://example.invalid/live/camera-004.m3u8';