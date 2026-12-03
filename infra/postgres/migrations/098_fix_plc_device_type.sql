-- 098：修正 SIM-PLC-01 设备类型与剖面不匹配
--
-- 097 里给 PLC 柜配了 WATER_M3 剖面，但该剖面适用于 IRRIGATION_PUMP/IRRIGATION_VALVE，
-- parseModbusBinding 按设备类型校验剖面，PLC 类型不匹配，编辑台账报「剖面与设备类型不匹配」。
-- 该柜实际是灌溉泵控制柜（Modbus 读泵计量），类型改为 IRRIGATION_PUMP，剖面保持 WATER_M3。

UPDATE devices SET type = 'IRRIGATION_PUMP', name = '泵站 Modbus 控制柜（泵）'
WHERE device_no = 'SIM-PLC-01' AND type = 'PLC';