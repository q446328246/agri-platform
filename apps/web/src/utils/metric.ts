/**
 * 遥测指标与遥测质量标记的展示词典：前端各页面统一取中文名，未登记键回退原码。
 * 与平台数据字典（迁移 058/102 的 platform_data_dictionary 种子）保持同名同义。
 */
export const TELEMETRY_METRIC_LABELS: Record<string, string> = {
  // 土壤与苗情
  soilTemperature: '土壤温度',
  soilMoisture: '土壤湿度',
  soilPh: '土壤 pH 值',
  soilEc: '土壤 EC',
  soilNitrogen: '氮含量',
  soilPhosphorus: '磷含量',
  soilPotassium: '钾含量',
  soilOrganicMatter: '有机质',
  plantHeight: '株高',
  leafColor: '叶色',
  canopyCoverage: '苗情覆盖度',
  uniformity: '均匀度',
  // 气象
  airTemperature: '空气温度',
  airHumidity: '空气湿度',
  windSpeed: '风速',
  windDirection: '风向',
  rainfall: '降雨量',
  lightIntensity: '光照强度',
  barometricPressure: '大气压',
  co2Concentration: 'CO₂ 浓度',
  // 虫情灾情
  pestCount: '虫口密度',
  diseaseIndex: '病情指数',
  insectLampStatus: '杀虫灯状态',
  // 水泵与现场设备
  water_meter: '累计用水量',
  flowRate: '瞬时流量',
  outletPressure: '出口压力',
  motorCurrent: '电机电流',
  voltage: '电压',
  motorTemperature: '电机温度',
  vibration: '振动',
  pumpSpeed: '泵速',
  // 设备工况
  batteryLevel: '电池电量',
  batteryPercent: '电池电量',
  signalStrength: '信号强度',
  // 拖拉机 RTK 定位
  rtkLongitude: 'RTK 经度',
  rtkLatitude: 'RTK 纬度',
  rtkHdop: 'RTK 精度因子',
  rtkFix: 'RTK 定位状态',
}

export function metricLabel(metric: string): string {
  return TELEMETRY_METRIC_LABELS[metric] ?? metric
}

/** 遥测质量标记（迁移 049 三类 + 未知标记回退原码） */
const TELEMETRY_QUALITY_FLAG_LABELS: Record<string, string> = {
  OUT_OF_RANGE: '超量程',
  STUCK_VALUE: '连续不变',
  TIMESTAMP_ANOMALY: '时间戳异常',
}

export function telemetryQualityFlagLabel(flag: string): string {
  return TELEMETRY_QUALITY_FLAG_LABELS[flag] ?? flag
}

/** 协议连接方式（设备详情「协议与连接参数」区块标签展示） */
const CONNECTION_KIND_LABELS: Record<string, string> = {
  DEVICE_CALLBACK: '设备主动回调',
  FIELD_GATEWAY: '现场网关接入',
  MQTT_BROKER: 'MQTT Broker 接入',
  PLC_DRIVER: 'PLC 驱动接入',
  NONE: '无主动连接',
}

export function connectionKindLabel(kind: string): string {
  return CONNECTION_KIND_LABELS[kind] ?? kind
}