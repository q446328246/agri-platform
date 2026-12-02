-- 095：Modbus RTU（RS-485 串口）台账协议
--
-- HTTP 拉取之外再补一条现场总线：气象站、水肥机、闸门控制器常以 RS-485 + Modbus RTU 出厂，
-- 经串口直连平台侧网关。与 MODBUS_TCP 共用同一套寄存器剖面与现场网关状态机，
-- 连接参数（串口路径/波特率/数据位/校验位/停止位）存在 binding_json，与 TCP 的 host/port 互斥。
-- 存量设备不受影响：新协议只对显式建档为 MODBUS_RTU 的行生效。

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_protocol_check;
ALTER TABLE devices ADD CONSTRAINT devices_protocol_check CHECK (
  protocol IN ('HTTP', 'MODBUS_TCP', 'MQTT', 'MODBUS_RTU', 'PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA')
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_protocol_driver_check;
ALTER TABLE devices ADD CONSTRAINT devices_protocol_driver_check CHECK (
  (protocol = 'HTTP' AND driver_id = 'HTTP_CALLBACK')
  OR (protocol = 'MODBUS_TCP' AND driver_id = 'MODBUS_TCP_GATEWAY')
  OR (protocol = 'MQTT' AND driver_id = 'MQTT_DIRECT')
  OR (protocol = 'MODBUS_RTU' AND driver_id = 'MODBUS_RTU_GATEWAY')
  OR (protocol = 'PLC_MODBUS_TCP' AND driver_id = 'PLC_MODBUS_TCP_GATEWAY')
  OR (protocol = 'SIEMENS_S7' AND driver_id = 'SIEMENS_S7_DRIVER')
  OR (protocol = 'MITSUBISHI_MC' AND driver_id = 'MITSUBISHI_MC_DRIVER')
  OR (protocol = 'OPC_UA' AND driver_id = 'OPC_UA_CLIENT')
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_binding_check;
ALTER TABLE devices ADD CONSTRAINT devices_binding_check CHECK (
  (protocol IN ('HTTP', 'MQTT', 'PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA') AND binding_json IS NULL)
  OR (protocol IN ('MODBUS_TCP', 'MODBUS_RTU') AND binding_json IS NOT NULL)
);

ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_plc_config_check;
ALTER TABLE devices ADD CONSTRAINT devices_plc_config_check CHECK (
  (protocol IN ('PLC_MODBUS_TCP', 'SIEMENS_S7', 'MITSUBISHI_MC', 'OPC_UA')
    AND plc_config_json IS NOT NULL AND jsonb_typeof(plc_config_json) = 'object')
  OR (protocol IN ('HTTP', 'MODBUS_TCP', 'MQTT', 'MODBUS_RTU') AND plc_config_json IS NULL)
);