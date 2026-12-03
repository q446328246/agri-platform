-- 099：补齐 DZ-T-001 拖拉机 MQTT 连接配置
--
-- 074 只把 binding 置空，没填 mqtt_config_json；MQTT 协议设备的配置弹窗/编辑接口
-- 要求 username + brokerUrl，NULL 配置在表单校验报「MQTT 连接配置需为 JSON 对象」。
-- 该设备的 EMQX 账号已在 .env（MQTT_DEVICE_USERNAME=DZ-T-001）与 EMQX ACL 预置，
-- 这里补上连接配置；密码不入库（首次登录配置时经加密器写入）。

UPDATE devices
SET mqtt_config_json = '{"username":"DZ-T-001","brokerUrl":"mqtts://emqx:8883","caCertificate":""}'::jsonb,
    updated_at = now()
WHERE device_no = 'DZ-T-001'
  AND tenant_id = 'tenant-demo'
  AND (mqtt_config_json IS NULL OR mqtt_config_json = '{}'::jsonb);