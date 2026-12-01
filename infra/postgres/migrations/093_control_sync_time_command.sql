-- 093 控制指令类型扩展：校时（SYNC_TIME）
--
-- 设备上线要时间基准，平台下发一次校时指令，现场网关处理时把当前时间写入设备
-- 的时间点位（若绑定里配置了 timePoint），未配置则直接确认 DONE，不阻塞主流程。
-- 本迁移只把 CHECK 约束扩一码，不动数据；055/090 等既有约束不受影响。

ALTER TABLE control_commands DROP CONSTRAINT IF EXISTS control_commands_type_check;
ALTER TABLE control_commands
  ADD CONSTRAINT control_commands_type_check
  CHECK (type IN ('SEEDING', 'IRRIGATION', 'WEEDING', 'FERTILIZATION', 'ESTOP',
                  'PAUSE', 'RESUME', 'RETURN_HOME', 'POWER_OFF', 'TOOL_SWITCH', 'TILLAGE', 'SYNC_TIME'));
