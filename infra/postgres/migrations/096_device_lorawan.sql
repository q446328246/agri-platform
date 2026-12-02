-- 096：LoRaWAN 传感器上行台账协议
--
-- LoRa 墒情/气象等低功耗传感器由网络服务器（NS）以集成方式把上行帧 POST 到平台，
-- 平台按设备画像（binding_json：devEui + Cayenne LPP/RAW 解码口径）解码后落遥测。
-- 与 Modbus（平台主动轮询）方向相反：LoRa 是平台被动接收上行。
-- 同 MODBUS_RTU：profile=RAW/LORAWAN 共用 binding_json 存连接参数，driver_id 分流运行驱动。

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_protocol_check;
ALTER TABLE devices ADD CONSTRAINT devices_protocol_check CHECK (
  protocol IN ('HTTP', 'MODBUS_TCP', 'MQTT', 'MODBUS_RTU', 'LORAWAN', 'PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA')
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_protocol_driver_check;
ALTER TABLE devices ADD CONSTRAINT devices_protocol_driver_check CHECK (
  (protocol = 'HTTP' AND driver_id = 'HTTP_CALLBACK')
  OR (protocol = 'MODBUS_TCP' AND driver_id = 'MODBUS_TCP_GATEWAY')
  OR (protocol = 'MQTT' AND driver_id = 'MQTT_DIRECT')
  OR (protocol = 'MODBUS_RTU' AND driver_id = 'MODBUS_RTU_GATEWAY')
  OR (protocol = 'LORAWAN' AND driver_id = 'LORAWAN_UPLINK')
  OR (protocol = 'PLC_MODBUS_TCP' AND driver_id = 'PLC_MODBUS_TCP_GATEWAY')
  OR (protocol = 'SIEMENS_S7' AND driver_id = 'SIEMENS_S7_DRIVER')
  OR (protocol = 'MITSUBISHI_MC' AND driver_id = 'MITSUBISHI_MC_DRIVER')
  OR (protocol = 'OPC_UA' AND driver_id = 'OPC_UA_CLIENT')
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_binding_check;
ALTER TABLE devices ADD CONSTRAINT devices_binding_check CHECK (
  (protocol IN ('HTTP', 'MQTT', 'PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA') AND binding_json IS NULL)
  OR (protocol IN ('MODBUS_TCP', 'MODBUS_RTU', 'LORAWAN') AND binding_json IS NOT NULL)
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_plc_config_check;
ALTER TABLE devices ADD CONSTRAINT devices_plc_config_check CHECK (
  (protocol IN ('PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA')
    AND plc_config_json IS NOT NULL AND jsonb_typeof(plc_config_json) = 'object')
  OR (protocol IN ('HTTP', 'MODBUS_TCP', 'MQTT', 'MODBUS_RTU', 'LORAWAN') AND plc_config_json IS NULL)
);