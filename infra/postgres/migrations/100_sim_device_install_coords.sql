-- 100：仿真设备补安装坐标（点位型设备）
--
-- 迁移 097 建的仿真设备均无 install_lng/install_lat，驾驶舱设备打点全部回退地块中心聚合，
-- 看不到点位型设备（墒情/气象/杀虫灯等）在田间的真实分布。按演示场地（智耘蜀芯农情中心一带，
-- 中心 107.421325, 30.982425）给各点位设备一个相邻错开的坐标，仅仿真设备，农机/移动设备不给
-- （拖拉机由实时 RTK 位置驱动）。

UPDATE devices SET install_lng = 107.421800, install_lat = 30.983100, updated_at = now() WHERE device_no = 'SIM-SOIL-01';
UPDATE devices SET install_lng = 107.424500, install_lat = 30.980200, updated_at = now() WHERE device_no = 'SIM-WEATHER-01';
UPDATE devices SET install_lng = 107.419800, install_lat = 30.985600, updated_at = now() WHERE device_no = 'SIM-INSECT-01';
UPDATE devices SET install_lng = 107.426300, install_lat = 30.984400, updated_at = now() WHERE device_no = 'SIM-INTEGRATED-01';
UPDATE devices SET install_lng = 107.418200, install_lat = 30.978900, updated_at = now() WHERE device_no = 'SIM-REMOTE-01';
UPDATE devices SET install_lng = 107.430100, install_lat = 30.982800, updated_at = now() WHERE device_no = 'SIM-DRONE-01';
-- 控制类设备在地头/泵房，按地块就近，不逐台给点位（回退地块聚合）
UPDATE devices SET install_lng = 107.422600, install_lat = 30.983600, updated_at = now() WHERE device_no = 'SIM-PUMP-01';
UPDATE devices SET install_lng = 107.423400, install_lat = 30.983200, updated_at = now() WHERE device_no = 'SIM-VALVE-01';
UPDATE devices SET install_lng = 107.427700, install_lat = 30.984100, updated_at = now() WHERE device_no = 'SIM-FERT-01';
UPDATE devices SET install_lng = 107.425900, install_lat = 30.980800, updated_at = now() WHERE device_no = 'SIM-PLC-01';