-- 090：MQTT 出站发布租约
-- PUBACK 后、删除出站记录前崩溃会留下“已发布但未确认”的窗口。
-- 重启后先持有带期限的发布租约，避免扫描/人工重试立即重复发布；设备侧仍按 commandId 去重。

ALTER TABLE mqtt_deliveries
    ADD COLUMN IF NOT EXISTS publish_lease_owner text,
    ADD COLUMN IF NOT EXISTS publish_lease_until timestamptz,
    ADD COLUMN IF NOT EXISTS publish_attempts integer NOT NULL DEFAULT 0 CHECK (publish_attempts >= 0);

CREATE INDEX IF NOT EXISTS idx_mqtt_deliveries_outbound_due
    ON mqtt_deliveries (next_attempt_at, created_at, id)
    WHERE direction = 'OUTBOUND' AND status = 'PENDING';
