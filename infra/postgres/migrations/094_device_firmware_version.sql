-- 094 设备固件版本（OTA）
--
-- 远程升级需要先记录「设备当前固件版本」与「升级目标版本」。平台侧先落地版本字段与
-- 升级登记端点；真正的固件下发/刷写属设备与厂商 OTA 通道（B 类），此处不臆造刷写逻辑。
-- 存量设备版本未知，留 NULL，不臆造版本号。

ALTER TABLE devices ADD COLUMN IF NOT EXISTS firmware_version TEXT;
