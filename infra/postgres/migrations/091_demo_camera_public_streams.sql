-- 091：演示摄像机接入公开视频源
-- 仅替换迁移 070 留下的占位地址，并给未改名的演示摄像机补“演示画面”标识；
-- 已配置真实流地址或已改名的记录不覆盖。

UPDATE video_cameras
SET name = CASE
      WHEN id = 'camera-001' AND name = '东区一号田摄像头' THEN '演示画面 · 东区一号田'
      WHEN id = 'camera-002' AND name = '西区一号田摄像头' THEN '演示画面 · 西区一号田'
      WHEN id = 'camera-003' AND name = '联片一号田摄像头' THEN '演示画面 · 联片一号田'
      WHEN id = 'camera-004' AND name = '场部入口枪机' THEN '演示画面 · 场部入口'
      ELSE name
    END,
    stream_url = CASE id
      WHEN 'camera-001' THEN 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8'
      WHEN 'camera-002' THEN 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8'
      WHEN 'camera-003' THEN 'https://test-streams.mux.dev/tos_ismc/main.m3u8'
      WHEN 'camera-004' THEN 'https://media.w3.org/2010/05/bunny/trailer.mp4'
      ELSE stream_url
    END,
    updated_at = now()
WHERE tenant_id = 'tenant-demo'
  AND id IN ('camera-001', 'camera-002', 'camera-003', 'camera-004')
  AND stream_url LIKE 'https://example.invalid/live/camera-%';
