-- 101：拖拉机名称补协议后缀，与其他设备命名格式统一
--
-- 台账里仿真设备名都带接入协议（如"园区气象站（4G）"），拖拉机名"无人驾驶拖拉机 T01"
-- 没带，读起来不像同一批台账数据。按其 MQTT 协议补后缀。

UPDATE devices SET name = '无人驾驶拖拉机 T01（MQTT）', updated_at = now()
WHERE device_no = 'DZ-T-001' AND name = '无人驾驶拖拉机 T01';