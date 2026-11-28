/**
 * 控制指令参数规范。
 *
 * 控制指令的 parameters 是自由 JSONB，历史上前端传什么就存什么，既无法校验也难复盘。
 * 这里为水肥场景定义最小可校验结构：
 * - 变量灌溉：按分区给出目标灌水定额，换算用水量与阀门时序，并生成累计供水曲线；
 * - 水肥配比：氮磷钾配比（kg/亩）与搅拌参数（时长、转速）。
 * 非水肥类指令保持原有自由参数，不在这里收口，避免影响播种/除草既有调用方。
 *
 * 参数口径按设备类型推断：设备能执行什么动作，指令就需要什么参数，包络只由
 * 已确认的口径现算，不猜。设备类型 → 指令类型：
 * - IRRIGATION_PUMP / IRRIGATION_VALVE → IRRIGATION：分区面积 + 灌水定额 + 流量 → 水量与阀门时长
 * - FERTILIZER_VALVE → FERTILIZATION：配比 + 水肥一体灌水定额 + 面积 + 流量 → 投肥量、水量与时长
 * - AUTO_TRACTOR → SEEDING / TILLAGE / WEEDING：作业面积 + 作业时长 → 作业时长包络
 * - AGRICULTURAL_DRONE → SEEDING / WEEDING：作业面积 + 作业时长 → 作业时长包络
 * - INSECT_LAMP：开关型设备，平台暂无专属指令码，按作业时长控制
 * 暂停/恢复/急停/断电/返航/换具等联动指令对所有设备通用，不在此列。
 */

/** 设备类型 → 作业类指令类型（水肥与作业动作；联动类指令对所有设备通用） */
export const OPERATION_COMMAND_TYPES_BY_DEVICE: Record<string, readonly string[]> = {
  IRRIGATION_PUMP: ["IRRIGATION"],
  IRRIGATION_VALVE: ["IRRIGATION"],
  FERTILIZER_VALVE: ["FERTILIZATION"],
  AUTO_TRACTOR: ["SEEDING", "TILLAGE", "WEEDING"],
  AGRICULTURAL_DRONE: ["SEEDING", "WEEDING"],
};

/** 作业类指令（播种/整地/除草）：农机与无人机执行，包络只有作业时长 */
const OPERATION_COMMAND_TYPES = ["SEEDING", "TILLAGE", "WEEDING"] as const;

/** 分区灌溉参数 */
export interface IrrigationZone {
  /** 分区编码，缺省按顺序编号 */
  zoneCode?: string;
  /** 分区面积，单位：亩 */
  areaMu: number;
  /** 目标灌水定额，单位：毫米 */
  targetMm: number;
}

/** 搅拌参数 */
export interface StirSpec {
  /** 搅拌时长，单位：分钟 */
  durationMin: number;
  /** 搅拌转速，单位：转/分 */
  rpm: number;
}

/** 水肥配比，单位：千克/亩 */
export interface FertilizerRecipe {
  nitrogen: number;
  phosphorus: number;
  potassium: number;
}

/** 变量灌溉曲线入参 */
export interface IrrigationPlanInput {
  plotCode?: string;
  zones: IrrigationZone[];
  /** 单区供水流量，单位：立方米/小时，缺省 20 */
  flowM3h?: number;
  recipe?: FertilizerRecipe;
  stir?: StirSpec;
}

/** 曲线采样点：第几分钟、瞬时流量、累计用水量 */
export interface IrrigationCurvePoint {
  minute: number;
  flowM3h: number;
  cumulativeM3: number;
}

/** 分区调度结果 */
export interface IrrigationZonePlan extends Required<IrrigationZone> {
  waterVolume: number;
  durationMin: number;
  startMin: number;
  endMin: number;
}

/** 变量灌溉方案 */
export interface IrrigationPlan {
  plotCode: string;
  flowM3h: number;
  totalAreaMu: number;
  totalWaterVolume: number;
  totalDurationMin: number;
  zones: IrrigationZonePlan[];
  curve: IrrigationCurvePoint[];
  recipe?: FertilizerRecipe & { totalKg: number };
  stir?: StirSpec;
  warnings: string[];
}

/** 亩转平方米：1 亩 ≈ 666.67 平方米，1 毫米水深 = 1 升/平方米 */
const SQUARE_METERS_PER_MU = 666.67;
const DEFAULT_FLOW_M3H = 20;

/** 单条指令的参数与曲线上限：避免极端面积、分区数或作业时长拖垮计算与消息体 */
export const MAX_AREA_MU = 10_000;
export const MAX_OPERATION_DURATION_MIN = 7 * 24 * 60;
export const MAX_IRRIGATION_ZONES = 200;
export const MAX_FERTILIZER_KG_PER_MU = 1_000;
export const MAX_IRRIGATION_CURVE_POINTS = 721;

/** 亩面积下的用水量，单位立方米 */
export function waterVolumeOf(areaMu: number, targetMm: number): number {
  return Number(((areaMu * SQUARE_METERS_PER_MU * targetMm) / 1000).toFixed(2));
}

/** 现场执行包络：网关只需要「开多久、开到多少」这两个数 */
export interface ExecutionPlan {
  totalDurationMin: number;
  /** 用水量（立方米）：水肥类指令按分区现算；作业/开关类指令无此量纲时缺省 */
  totalWaterVolume?: number;
}

/**
 * 从指令参数现算现场执行包络，供入队时写进 `parameters.plan`。
 *
 * 「阀门该开多久」在平台里只由分区面积与灌水定额推出（见 `buildIrrigationPlan`），
 * 现场网关不重算一遍，否则亩转平方米、默认流量这两个常数就有两份口径。
 * 作业类指令（播种/整地/除草）的包络只有作业时长，按入参取，不臆造作业速度；
 * 非水肥、非作业指令，以及处方自动指令（参数里没有分区）算不出包络，返回 undefined 让调用方不写这个字段。
 */
export function executionPlanOf(type: string, parameters: Record<string, unknown>): ExecutionPlan | undefined {
  if (type === "IRRIGATION" || type === "FERTILIZATION") {
    const zones = parameters.zones;
    if (!Array.isArray(zones) || zones.length === 0) return undefined;
    const flowM3h = Number(parameters.flowM3h);
    try {
      const plan = buildIrrigationPlan({
        zones: zones as IrrigationPlanInput["zones"],
        ...(Number.isFinite(flowM3h) && flowM3h > 0 ? { flowM3h } : {}),
      });
      return { totalDurationMin: plan.totalDurationMin, totalWaterVolume: plan.totalWaterVolume };
    } catch {
      return undefined;
    }
  }
  if ((OPERATION_COMMAND_TYPES as readonly string[]).includes(type)) {
    const durationMin = Number(parameters.durationMin);
    return Number.isFinite(durationMin) && durationMin > 0 ? { totalDurationMin: durationMin } : undefined;
  }
  return undefined;
}

/** 校验水肥相关参数，返回错误明细；空数组表示通过 */
export function validateIrrigationParameters(parameters: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (parameters.zones !== undefined) {
    if (!Array.isArray(parameters.zones)) {
      errors.push("zones 必须是数组");
    } else if (parameters.zones.length === 0) {
      errors.push("zones 不能为空");
    } else if (parameters.zones.length > MAX_IRRIGATION_ZONES) {
      errors.push(`zones 不能超过 ${MAX_IRRIGATION_ZONES} 个分区`);
    } else {
      parameters.zones.forEach((zone, index) => {
        if (!zone || typeof zone !== "object" || Array.isArray(zone)) {
          errors.push(`第 ${index + 1} 个分区必须是对象`);
          return;
        }
        const item = zone as Record<string, unknown>;
        const areaMu = Number(item.areaMu);
        const targetMm = Number(item.targetMm);
        if (!Number.isFinite(areaMu) || !(areaMu > 0)) errors.push(`第 ${index + 1} 个分区 areaMu 必须大于 0 且为有限数字`);
        else if (areaMu > MAX_AREA_MU) errors.push(`第 ${index + 1} 个分区 areaMu 不能超过 ${MAX_AREA_MU}`);
        if (!Number.isFinite(targetMm) || !(targetMm > 0 && targetMm <= 100)) errors.push(`第 ${index + 1} 个分区 targetMm 需在 0 到 100 之间且为有限数字`);
      });
    }
  }
  const flow = parameters.flowM3h;
  if (flow !== undefined) {
    const value = Number(flow);
    if (!Number.isFinite(value) || !(value > 0 && value <= 500)) errors.push("flowM3h 需在 0 到 500 之间且为有限数字");
  }
  const recipe = parameters.recipe as Record<string, unknown> | undefined;
  if (recipe !== undefined) {
    if (typeof recipe !== "object" || recipe === null || Array.isArray(recipe)) {
      errors.push("recipe 必须是对象");
    } else {
      const values = ["nitrogen", "phosphorus", "potassium"].map((key) => Number(recipe[key]));
      if (values.some((value) => !Number.isFinite(value) || value < 0)) errors.push("配比氮磷钾必须是非负有限数字");
      else if (values.some((value) => value > MAX_FERTILIZER_KG_PER_MU)) errors.push(`配比氮磷钾单项不能超过 ${MAX_FERTILIZER_KG_PER_MU} 千克/亩`);
      else if (values.reduce((sum, value) => sum + value, 0) <= 0) errors.push("配比氮磷钾不能全为 0");
    }
  }
  const stir = parameters.stir as Record<string, unknown> | undefined;
  if (stir !== undefined) {
    if (typeof stir !== "object" || stir === null || Array.isArray(stir)) {
      errors.push("stir 必须是对象");
    } else {
      const durationMin = Number(stir.durationMin);
      const rpm = Number(stir.rpm);
      if (!Number.isFinite(durationMin) || !(durationMin >= 1 && durationMin <= 120)) errors.push("搅拌时长需在 1 到 120 分钟之间且为有限数字");
      if (!Number.isFinite(rpm) || !(rpm >= 0 && rpm <= 300)) errors.push("搅拌转速需在 0 到 300 转/分之间且为有限数字");
    }
  }
  return errors;
}

/** 校验作业类指令参数：作业面积与作业时长必填，其余作业量参数按自由结构放行 */
export function validateOperationParameters(parameters: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const areaMu = Number(parameters.areaMu);
  if (!Number.isFinite(areaMu) || !(areaMu > 0)) errors.push("areaMu 必须大于 0 且为有限数字");
  else if (areaMu > MAX_AREA_MU) errors.push(`areaMu 不能超过 ${MAX_AREA_MU}`);
  const durationMin = Number(parameters.durationMin);
  if (!Number.isFinite(durationMin) || !(durationMin > 0)) errors.push("durationMin 必须大于 0 且为有限数字");
  else if (durationMin > MAX_OPERATION_DURATION_MIN) errors.push(`durationMin 不能超过 ${MAX_OPERATION_DURATION_MIN} 分钟`);
  return errors;
}

/** 校验指令参数：水肥类与作业类指令进入细分校验，其余保持自由参数 */
export function validateCommandParameters(type: string, parameters: Record<string, unknown>): string[] {
  // 执行包络只能由服务端现算，客户端不得通过 parameters.plan 拉长超时阈值或伪造现场执行量。
  if (Object.prototype.hasOwnProperty.call(parameters, "plan")) return ["parameters.plan 由服务端计算，不允许客户端传入"];
  if (type === "IRRIGATION" || type === "FERTILIZATION") return validateIrrigationParameters(parameters);
  if ((OPERATION_COMMAND_TYPES as readonly string[]).includes(type)) return validateOperationParameters(parameters);
  return [];
}

/**
 * 生成变量灌溉方案。
 *
 * 分区按顺序轮流开启：单区用水量 = 面积 × 定额，时长 = 用水量 / 流量，
 * 曲线按 5 分钟采样，用于前端画「累计供水」折线并核对总量。
 */
export function buildIrrigationPlan(input: IrrigationPlanInput): IrrigationPlan {
  const errors = validateIrrigationParameters({ zones: input.zones, ...(input.flowM3h !== undefined ? { flowM3h: input.flowM3h } : {}), ...(input.recipe ? { recipe: input.recipe } : {}), ...(input.stir ? { stir: input.stir } : {}) });
  if (errors.length > 0) throw new Error(errors.join("；"));

  const requestedFlow = Number(input.flowM3h);
  const flowM3h = Number.isFinite(requestedFlow) && requestedFlow > 0 ? requestedFlow : DEFAULT_FLOW_M3H;
  const warnings: string[] = [];
  let cursorMin = 0;
  const zones: IrrigationZonePlan[] = input.zones.map((zone, index) => {
    const areaMu = Number(zone.areaMu);
    const targetMm = Number(zone.targetMm);
    const waterVolume = waterVolumeOf(areaMu, targetMm);
    const durationMin = Number(((waterVolume / flowM3h) * 60).toPrecision(3));
    const plan: IrrigationZonePlan = {
      zoneCode: zone.zoneCode?.trim() || `ZONE-${String(index + 1).padStart(2, "0")}`,
      areaMu,
      targetMm,
      waterVolume,
      durationMin,
      startMin: Number(cursorMin.toPrecision(3)),
      endMin: Number((cursorMin + durationMin).toPrecision(3)),
    };
    cursorMin += durationMin;
    return plan;
  });

  const totalWaterVolume = Number(zones.reduce((sum, zone) => sum + zone.waterVolume, 0).toFixed(2));
  const totalDurationMin = Number(cursorMin.toPrecision(3));
  if (totalDurationMin > 240) warnings.push("总时长超过 4 小时，建议分次灌溉以避免深层渗漏");

  // 常规方案仍按 5 分钟采样；超长方案自动放大步长，曲线点数（含末尾）严格不超过上限。
  const sampleStepMin = Math.max(5, Math.ceil(totalDurationMin / (MAX_IRRIGATION_CURVE_POINTS - 1) / 5) * 5);
  const curve: IrrigationCurvePoint[] = [];
  for (let minute = 0; minute < totalDurationMin; minute += sampleStepMin) {
    const active = zones.find((zone) => minute >= zone.startMin && minute < zone.endMin);
    const cumulative = Number(Math.min(totalWaterVolume, (flowM3h * minute) / 60).toFixed(2));
    curve.push({ minute, flowM3h: active ? flowM3h : 0, cumulativeM3: cumulative });
  }
  if (curve.at(-1)?.minute !== totalDurationMin) {
    curve.push({ minute: totalDurationMin, flowM3h: 0, cumulativeM3: totalWaterVolume });
  }

  const plan: IrrigationPlan = { plotCode: input.plotCode ?? "", flowM3h, totalAreaMu: Number(zones.reduce((sum, zone) => sum + zone.areaMu, 0).toFixed(2)), totalWaterVolume, totalDurationMin, zones, curve, warnings };
  if (input.recipe) {
    const totalAreaMu = plan.totalAreaMu;
    const recipe = {
      nitrogen: Number(input.recipe.nitrogen),
      phosphorus: Number(input.recipe.phosphorus),
      potassium: Number(input.recipe.potassium),
    };
    plan.recipe = {
      ...recipe,
      totalKg: Number(((recipe.nitrogen + recipe.phosphorus + recipe.potassium) * totalAreaMu).toFixed(2)),
    };
  }
  if (input.stir) plan.stir = { durationMin: Number(input.stir.durationMin), rpm: Number(input.stir.rpm) };
  return plan;
}
