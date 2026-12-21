<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">灌溉参数</div>
      <div class="m-field">
        <label class="m-field__label">地块编码（选填）</label>
        <select v-model="plotCode" class="m-select">
          <option value="">不关联地块</option>
          <option v-for="plot in plots" :key="plot.parcelCode" :value="plot.parcelCode">{{ plot.parcelName }}（{{ plot.parcelCode }}）</option>
        </select>
      </div>
      <div class="m-field">
        <label class="m-field__label">供水流量（m³/h）</label>
        <input v-model.number="flowM3h" class="m-input" type="number" min="1" max="500" step="1" />
      </div>
      <div class="m-field">
        <label class="m-field__label">执行设备</label>
        <select v-model="deviceId" class="m-select">
          <option value="">请选择{{ withRecipe ? '施肥' : '灌溉' }}设备</option>
          <option v-for="device in eligibleDevices" :key="device.id" :value="device.id">
            {{ device.name || device.deviceNo || device.id }}{{ device.plotCode ? `（${device.plotCode}）` : '' }}
          </option>
        </select>
        <p v-if="!eligibleDevices.length" class="m-muted" style="margin-top: 4px">当前地块下没有{{ withRecipe ? '施肥阀' : '灌溉泵/阀' }}设备</p>
      </div>

      <div class="m-card__title" style="margin: 14px 0 8px">
        分区（{{ zones.length }}）
        <button class="m-link" @click="addZone">增加分区</button>
      </div>
      <div v-for="(zone, index) in zones" :key="index" class="m-detail-block">
        <div style="display: flex; gap: 8px; align-items: flex-end">
          <div class="m-field" style="flex: 1; margin-bottom: 0">
            <label class="m-field__label">分区编号</label>
            <input v-model.trim="zone.zoneCode" class="m-input" placeholder="自动编号" />
          </div>
          <button class="m-btn m-btn--danger m-btn--small" style="margin-bottom: 1px" @click="removeZone(index)">删除</button>
        </div>
        <div style="display: flex; gap: 8px; margin-top: 8px">
          <div class="m-field" style="flex: 1; margin-bottom: 0">
            <label class="m-field__label">面积（亩）</label>
            <input v-model.number="zone.areaMu" class="m-input" type="number" min="0.1" max="10000" step="0.5" />
          </div>
          <div class="m-field" style="flex: 1; margin-bottom: 0">
            <label class="m-field__label">定额（毫米）</label>
            <input v-model.number="zone.targetMm" class="m-input" type="number" min="1" max="100" step="1" />
          </div>
        </div>
      </div>

      <div class="m-card__title" style="margin: 14px 0 8px">
        水肥配比
        <button class="m-link" @click="withRecipe = !withRecipe">{{ withRecipe ? '关闭施肥' : '按配比施肥' }}</button>
      </div>
      <template v-if="withRecipe">
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">氮（kg/亩）</label>
            <input v-model.number="recipe.nitrogen" class="m-input" type="number" min="0" max="100" step="0.5" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">磷（kg/亩）</label>
            <input v-model.number="recipe.phosphorus" class="m-input" type="number" min="0" max="100" step="0.5" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">钾（kg/亩）</label>
            <input v-model.number="recipe.potassium" class="m-input" type="number" min="0" max="100" step="0.5" />
          </div>
        </div>
        <div style="display: flex; gap: 8px">
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">搅拌时长（分钟）</label>
            <input v-model.number="stir.durationMin" class="m-input" type="number" min="1" max="120" step="1" />
          </div>
          <div class="m-field" style="flex: 1">
            <label class="m-field__label">搅拌转速（转/分）</label>
            <input v-model.number="stir.rpm" class="m-input" type="number" min="0" max="300" step="10" />
          </div>
        </div>
      </template>

      <button class="m-btn m-btn--block" :disabled="calculating || !canControl" @click="calculate">
        {{ calculating ? '生成中…' : canControl ? '生成方案' : '无设备控制权限' }}
      </button>
    </div>

    <div class="m-card">
      <div class="m-card__title">方案预演</div>
      <div v-if="!plan" class="m-empty">填写分区面积与灌水定额后生成方案</div>
      <template v-else>
        <div class="m-detail-grid">
          <div class="m-detail-grid__item">总面积<strong>{{ plan.totalAreaMu }} 亩</strong></div>
          <div class="m-detail-grid__item">总用水<strong>{{ plan.totalWaterVolume }} m³</strong></div>
          <div class="m-detail-grid__item">总时长<strong>{{ plan.totalDurationMin }} 分钟</strong></div>
          <div class="m-detail-grid__item">施肥总量<strong>{{ plan.recipe ? `${plan.recipe.totalKg} kg` : '—' }}</strong></div>
        </div>
        <div v-for="warning in plan.warnings" :key="warning" class="m-detail-block" style="color: #b45309">{{ warning }}</div>
        <div class="m-card__title" style="margin: 12px 0 4px">分区时序</div>
        <div v-for="zone in plan.zones" :key="zone.zoneCode" class="m-item">
          <div class="m-item__head">
            <span class="m-item__title">{{ zone.zoneCode }}</span>
            <span class="m-tag m-tag--blue">{{ zone.waterVolume }} m³</span>
          </div>
          <div class="m-item__meta">
            {{ zone.areaMu }} 亩 · 定额 {{ zone.targetMm }}mm · 第 {{ zone.startMin }}~{{ zone.endMin }} 分钟（{{ zone.durationMin }} 分钟）
          </div>
        </div>
        <div v-if="plan.recipe" class="m-detail-block">
          配比 氮 {{ plan.recipe.nitrogen }} : 磷 {{ plan.recipe.phosphorus }} : 钾 {{ plan.recipe.potassium }} kg/亩
          <template v-if="plan.stir">，搅拌 {{ plan.stir.durationMin }} 分钟 @ {{ plan.stir.rpm }} 转/分</template>
        </div>
        <div class="m-actions">
          <button class="m-btn" :disabled="dispatching || !deviceId" @click="dispatch">
            {{ dispatching ? '下发中…' : '确认下发灌溉指令' }}
          </button>
        </div>
        <p class="m-muted" style="margin-top: 8px">下发前会再次核对方案参数；方案生成后修改任何参数需重新生成。</p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { api, showToast } from '../api'
import { hasPerm } from '../auth'
import type { DeviceItem, IrrigationPlan, IrrigationPlanInput, PlotItem } from '../types'

const canControl = hasPerm('device:control')
const plots = ref<PlotItem[]>([])
const devices = ref<DeviceItem[]>([])
const plotCode = ref('')
const flowM3h = ref(20)
const deviceId = ref('')
const zones = ref<Array<{ zoneCode: string; areaMu: number; targetMm: number }>>([
  { zoneCode: 'A', areaMu: 10, targetMm: 10 },
  { zoneCode: 'B', areaMu: 5, targetMm: 20 }
])
const withRecipe = ref(false)
const recipe = reactive({ nitrogen: 2, phosphorus: 1, potassium: 1 })
const stir = reactive({ durationMin: 15, rpm: 60 })

const plan = ref<IrrigationPlan | null>(null)
/** 方案与生成时的输入快照绑定：任何输入变化都作废旧方案与幂等键 */
const planSnapshot = ref('')
const calculating = ref(false)
const dispatching = ref(false)
let idempotencyKey = ''

function captureInput(): IrrigationPlanInput {
  return {
    ...(plotCode.value ? { plotCode: plotCode.value } : {}),
    flowM3h: flowM3h.value,
    zones: zones.value.map((zone) => ({ ...zone }))
  }
}

function inputSignature(): string {
  return JSON.stringify({
    ...captureInput(),
    withRecipe: withRecipe.value,
    ...(withRecipe.value ? { recipe: { ...recipe }, stir: { ...stir } } : {})
  })
}

watch(inputSignature, () => {
  plan.value = null
  planSnapshot.value = ''
  idempotencyKey = ''
})

const eligibleDevices = computed(() => devices.value
  .filter((device) => {
    if (withRecipe.value) return device.type === 'FERTILIZER_VALVE'
    return device.type === 'IRRIGATION_PUMP' || device.type === 'IRRIGATION_VALVE'
  })
  .filter((device) => !plotCode.value || device.plotCode === plotCode.value))

watch(eligibleDevices, (list) => {
  if (deviceId.value && !list.some((device) => device.id === deviceId.value)) deviceId.value = ''
})

function addZone(): void {
  zones.value.push({ zoneCode: `ZONE-${zones.value.length + 1}`, areaMu: 5, targetMm: 10 })
}

function removeZone(index: number): void {
  zones.value.splice(index, 1)
}

async function loadBase(): Promise<void> {
  try {
    const [plotResult, deviceResult] = await Promise.all([api.plots(), api.devices()])
    plots.value = plotResult.items
    devices.value = deviceResult.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '基础数据加载失败', 'err')
  }
}

async function calculate(): Promise<void> {
  if (!zones.value.length) {
    showToast('至少需要一个灌溉分区', 'err')
    return
  }
  const signature = inputSignature()
  calculating.value = true
  try {
    const result = await api.buildIrrigationPlan(captureInput())
    // 请求期间改过输入时丢弃旧响应，禁止把旧方案挂回页面
    if (signature !== inputSignature()) return
    plan.value = result
    planSnapshot.value = signature
    idempotencyKey = crypto.randomUUID()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '方案生成失败', 'err')
  } finally {
    calculating.value = false
  }
}

async function dispatch(): Promise<void> {
  const current = plan.value
  if (!current) {
    showToast('请先生成灌溉方案', 'err')
    return
  }
  if (planSnapshot.value !== inputSignature()) {
    plan.value = null
    planSnapshot.value = ''
    showToast('方案参数已变更，请重新生成后再下发', 'err')
    return
  }
  if (!deviceId.value) {
    showToast('请选择执行设备', 'err')
    return
  }
  dispatching.value = true
  try {
    await api.sendCommand({
      deviceId: deviceId.value,
      idempotencyKey,
      ...(plotCode.value ? { plotCode: plotCode.value } : {}),
      type: withRecipe.value ? 'FERTILIZATION' : 'IRRIGATION',
      parameters: {
        zones: current.zones.map((zone) => ({ zoneCode: zone.zoneCode, areaMu: zone.areaMu, targetMm: zone.targetMm })),
        flowM3h: current.flowM3h,
        ...(current.recipe ? { recipe: { nitrogen: current.recipe.nitrogen, phosphorus: current.recipe.phosphorus, potassium: current.recipe.potassium } } : {}),
        ...(current.stir ? { stir: current.stir } : {})
      }
    })
    showToast('灌溉指令已进入执行队列', 'ok')
    plan.value = null
    planSnapshot.value = ''
    idempotencyKey = ''
  } catch (error) {
    // 失败保留幂等键，重试复用同一条指令
    showToast(error instanceof Error ? error.message : '指令下发失败', 'err')
  } finally {
    dispatching.value = false
  }
}

onMounted(() => {
  void loadBase()
})
</script>
