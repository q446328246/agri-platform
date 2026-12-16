<template>
  <div class="cockpit" :class="{ drawing: !!activeShape, bigscreen: bigScreen }">
    <!-- 全屏卫星底图 -->
    <div id="tianditu-map"></div>

    <!-- 左侧功能菜单树：可跳转项走路由，图层项就地切换；大屏投放时隐藏 -->
    <aside v-show="!bigScreen" class="func-menu" :class="{ collapsed: menuCollapsed }">
      <div class="func-menu__head">
        <span class="brand-dot"></span>
        <span v-if="!menuCollapsed" class="brand-title">智耘蜀芯 · 一张图</span>
        <button class="collapse-btn" type="button" :title="menuCollapsed ? '展开' : '收起'" @click="menuCollapsed = !menuCollapsed">
          {{ menuCollapsed ? '›' : '‹' }}
        </button>
      </div>

      <div v-show="!menuCollapsed" class="func-menu__body">
        <section v-for="group in menuGroups" :key="group.title" class="menu-group">
          <button class="group-head" type="button" @click="toggleGroup(group.title)">
            <span class="group-icon" v-html="group.icon"></span>
            <span class="group-title">{{ group.title }}</span>
            <span class="group-caret" :class="{ open: openGroups[group.title] }">⌄</span>
          </button>
          <div v-show="openGroups[group.title]" class="group-items">
            <div v-for="item in group.items.filter((i) => allowed(i.perm))" :key="item.label" class="menu-row">
              <button
                class="menu-item"
                :class="{ 'menu-item--layer': item.layer, active: (item.layer && lineState[item.layer]) || (item.panel && activePanel === item.panel) }"
                type="button"
                @click="handleMenu(item)"
              >
                <span v-if="item.layer" class="swatch" :style="{ background: item.layer === 'ROAD' ? roadColor : catColor(item.layer) }"></span>
                <span v-else class="item-dot"></span>
                <span class="item-label">{{ item.label }}</span>
              </button>
              <button
                v-if="item.draw && allowed('plot:write')"
                class="menu-add"
                :class="{ active: isDrawing(item) }"
                type="button"
                :title="`在地图上绘制${item.label}`"
                @click="startDraw(item)"
              >＋</button>
            </div>
          </div>
        </section>
      </div>
    </aside>

    <!-- 右上：控制簇（快捷入口 / 消息 / 大屏 / 用户） -->
    <div v-show="!bigScreen" class="ctl-cluster">
      <button class="ctl-btn" type="button" title="大屏投放：隐藏菜单面板并放大字号，Esc 或右上角退出" @click="enterBigScreen">
        <span class="ctl-ico">⛶</span>
      </button>
      <button v-if="allowed('message:read')" class="ctl-btn" type="button" title="消息中心" @click="handleCommand('message')">
        <span class="ctl-ico">✉</span>
        <span v-if="unread > 0" class="ctl-badge">{{ unread > 99 ? '99+' : unread }}</span>
      </button>
      <div class="ctl-user" @click="userMenu = !userMenu">
        <span class="ctl-avatar">{{ userName.slice(0, 1) }}</span>
        <span class="ctl-name">{{ userName }}</span>
        <span class="ctl-caret">▾</span>
        <div v-if="userMenu" class="ctl-menu">
          <button type="button" @click.stop="handleCommand('message')">消息中心</button>
          <button type="button" class="danger" @click.stop="handleCommand('logout')">退出登录</button>
        </div>
      </div>
    </div>

    <!-- 快捷入口簇（A2）：高频业务一键直达，复用既有浮层面板；权限过滤与左侧菜单同口径 -->
    <div v-show="!bigScreen" class="quick-cluster">
      <button
        v-for="entry in quickEntries.filter((q) => allowed(q.perm))"
        :key="entry.label"
        class="quick-btn"
        :class="{ active: activePanel === entry.panel }"
        type="button"
        :title="entry.hint"
        @click="openPanel(entry.panel, entry.label)"
      >
        <span class="quick-ico" v-html="entry.icon"></span>
        <span>{{ entry.label }}</span>
      </button>
    </div>

    <!-- 右上：图层可视 + 管线图例（面板打开时隐藏） -->
    <div v-if="!panelOpen && !bigScreen" class="layer-panel">
      <button class="layer-toggle" type="button" @click="layerOpen = !layerOpen">
        <span v-html="layersIcon"></span><span>图层可视</span><span class="group-caret" :class="{ open: layerOpen }">⌄</span>
      </button>
      <div v-show="layerOpen" class="layer-pop">
        <label v-for="opt in baseLayerOptions" :key="opt.key" class="layer-opt">
          <input type="checkbox" :checked="visibleLayers[opt.key]" @change="toggleLayer(opt.key)" />
          <span>{{ opt.label }}</span>
        </label>
      </div>
      <div class="legend">
        <button
          v-for="cat in lineCategories"
          :key="cat.key"
          class="legend-chip"
          :class="{ off: !lineState[cat.key] }"
          type="button"
          @click="toggleLine(cat.key)"
        >
          <i :style="{ background: catColor(cat.key) }"></i>{{ cat.label }}
        </button>
        <button
          class="legend-chip"
          :class="{ off: !lineState.ROAD }"
          type="button"
          title="机耕道图层"
          @click="toggleLine('ROAD')"
        >
          <i :style="{ background: roadColor }"></i>机耕道
        </button>
      </div>
    </div>

    <!-- 底部居中：底图切换 + 精确缩放条 + 地图工具（测距/测面/导出/清除），选择持久化 -->
    <BaseMapSwitch
      v-if="!panelOpen && !bigScreen"
      :model-value="baseMapKey"
      :map="mapHandle"
      :measuring="measureMode"
      tools
      @update:model-value="switchBaseMap"
      @custom-updated="onCustomUpdated"
      @measure="onMeasure"
      @export-png="onExportPng"
      @clear-measure="measureTool?.clear()"
    />

    <!-- 移动设备碰撞告警：两拖拉机距离 < 30m 黄色预警、< 10m 红色危险 -->
    <div v-if="collisionAlert && !bigScreen" class="collision-alert" :class="collisionAlert.level">
      <span class="collision-ico">⚠</span>
      <span class="collision-text">{{ collisionAlert.level === 'danger' ? '碰撞危险：' : '接近预警：' }}{{ collisionAlert.name }} 距离过近（{{ collisionAlert.level === 'danger' ? '<10m' : '<30m' }}）</span>
      <button v-if="collisionAlert.level === 'danger' && canControl" class="collision-estop" type="button" @click="estopBoth">急停全部</button>
    </div>

    <!-- 测距/测面：临时层 + 实时 tooltip，不入库；底图重建时随 map 句柄自动复位 -->
    <MapMeasure ref="measureTool" :map="mapHandle" @active-change="measureMode = $event" />

    <!-- 地图绘制/改边界卡片：管线、地块、片区共用，单击地图落点，拖动顶点微调 -->
    <MapShapeEditor
      ref="shapeEditor"
      :zones="zoneOptions"
      :plots="plotOptions"
      :suggest-name="suggestName"
      @active-change="activeShape = $event"
      @saved="handleShapeSaved"
    />

    <!-- 右下：天气卡片（面板打开时隐藏） -->
    <div v-if="!panelOpen && !bigScreen" class="weather-card">
      <div v-if="weather.alertTotal > 0" class="wx-alert" :title="`活跃预警 ${weather.alertTotal} 条`">
        <span class="wx-alert-dot"></span>预警 {{ weather.alertTotal }}
      </div>
      <div v-if="weather.today" class="wx-main">
        <div class="wx-date">{{ weather.today.date.slice(5) }}<span class="wx-week">{{ weather.today.week }}</span></div>
        <div class="wx-temp">{{ weather.today.tempMax }}<small>°C</small></div>
        <div class="wx-cond">
          <span class="wx-icon" v-html="weatherIcon(weather.today.weather)"></span>
          <span>{{ weather.today.weather }}</span>
        </div>
        <div class="wx-wind">{{ weather.today.windDirection }}风 {{ weather.today.windLevel }}级</div>
        <div v-if="weather.realtime" class="wx-realtime">实时 {{ weather.realtime }}</div>
      </div>
      <div v-else class="wx-empty">{{ weather.message }}</div>
      <div v-if="weather.upcoming.length" class="wx-strip">
        <div v-for="d in weather.upcoming" :key="d.date" class="wx-day">
          <span class="wx-day-label">{{ d.week }}</span>
          <span class="wx-day-date">{{ d.date.slice(5) }}</span>
          <span class="wx-icon sm" v-html="weatherIcon(d.weather)"></span>
          <span class="wx-day-temp">{{ d.tempMax }}°</span>
        </div>
      </div>
    </div>

    <!-- 地图内浮层面板：多标签，内嵌目标页组件 -->
    <div v-if="panelOpen" class="map-panel" :class="{ max: panelMax }">
      <div class="panel-tabs">
        <button
          v-for="p in openPanels"
          :key="p.key"
          class="panel-tab"
          :class="{ active: p.key === activePanel }"
          type="button"
          @click="activePanel = p.key"
        >
          <span class="tab-label">{{ p.title }}</span>
          <span class="tab-x" title="关闭" @click.stop="closePanel(p.key)">×</span>
        </button>
        <div class="panel-actions">
          <button v-if="isRoutePanel" class="panel-act" type="button" title="在新页展开" @click="router.push(activePanel)">↗ 展开</button>
          <button class="panel-act" type="button" @click="panelMax = !panelMax">{{ panelMax ? '还原' : '最大化' }}</button>
          <button class="panel-act close" type="button" title="关闭当前" @click="closePanel(activePanel)">✕</button>
        </div>
      </div>
      <div class="panel-body">
        <KeepAlive>
          <component :is="panelComps[activePanel]" :key="activePanel" />
        </KeepAlive>
      </div>
    </div>

    <!-- 大屏投放退出钮：隐菜单后唯一常驻控件，Esc 同样可退 -->
    <button v-if="bigScreen" class="bigscreen-exit" type="button" title="退出大屏投放（Esc）" @click="exitBigScreen">⛶ 退出大屏</button>

    <!-- 左下状态条 -->
    <div class="map-status"><span class="status-dot"></span><span>{{ baseMapLabel }}</span><i></i><span>{{ mapMessage }}</span></div>

    <!-- 地块详情：地图弹窗就地打开，退出仅关弹窗不离开驾驶舱 -->
    <el-dialog v-model="plotDetailVisible" title="地块详情" width="1000px" top="3vh" destroy-on-close append-to-body>
      <PlotDetail v-if="plotDetailVisible" :plot-id="plotDetailId" embedded @close="plotDetailVisible = false" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, markRaw, onMounted, onUnmounted, provide, reactive, ref, shallowRef } from 'vue'
import type { Component } from 'vue'
import { useRouter } from 'vue-router'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { ElMessage, ElMessageBox } from 'element-plus'
import { controlApi, iotApi, messageApi, plotApi, telemetryApi, weatherApi, zoneApi } from '@/api'
import type { InfraLine, InfraLineType, ZoneSummary } from '@/api'
import type { MapShapeActive, MapShapeKind, MapShapeSaved, Plot } from '@/types'
import { getPlotTypeText } from '@/utils'
import { baseMapCrs, baseMapLabelOf, baseMapMaxZoom, createBaseLayer, createBaseLayers, isGcjBaseMap, readStoredBaseMap, storeBaseMap, type BaseMapKey } from '@/utils/basemap'
import { parsePlotBoundaries, polygonAreaMu, type PlotBoundary, type PlotBoundarySource } from '@/utils/geo'
import { exportMapPng } from '@/utils/mapExport'
import { LINE_PANEL_BRIDGE, catColor, categorize, lineCategories, lineColorOf, lineTypeLabel, machineTypeLabel, roadColor } from '@/utils/infraLine'
import type { LineCat, LinePanelBridge } from '@/utils/infraLine'
import MapShapeEditor from '@/components/MapShapeEditor.vue'
import BaseMapSwitch from '@/components/BaseMapSwitch.vue'
import MapMeasure from '@/components/MapMeasure.vue'
import PlotDetail from '@/views/plot/Detail.vue'
import type { MeasureMode } from '@/utils/measure'
import { useUserStore } from '@/stores'
import { checkPermission } from '@/utils/permission'

const router = useRouter()
const userStore = useUserStore()

// ---------- 图层与底图状态 ----------
type LayerKey = 'devices' | 'fields' | 'zones'
const visibleLayers = reactive<Record<LayerKey, boolean>>({ devices: true, fields: true, zones: true })
// 机耕道与水/电/网线同口径可开关；绘制入口常驻，默认显示
const lineState = reactive<Record<LineCat | 'ROAD', boolean>>({ WATER: true, ELECTRIC: true, NET: true, ROAD: true })
const layerOpen = ref(false)
const plotDetailId = ref('')
const plotDetailVisible = ref(false)
function openPlotDetail(id: string) {
  plotDetailId.value = id
  plotDetailVisible.value = true
}
const menuCollapsed = ref(false)

const baseLayerOptions: Array<{ key: LayerKey; label: string }> = [
  { key: 'devices', label: '设备点位' },
  { key: 'fields', label: '地块边界' },
  { key: 'zones', label: '片区范围' },
]

// ---------- 底图切换：天地图影像 / Esri 高清影像 / 谷歌影像 / 高德影像 / 天地图矢量 / 自定义 ----------
// 选项、瓦片源、GCJ-02 显示投影与持久化统一在 utils/basemap，与弹出页面地图共用同一选择。
const baseMapKey = ref<BaseMapKey>(readStoredBaseMap())
const baseMapLabel = computed(() => baseMapLabelOf(baseMapKey.value))

// ---------- 左侧功能菜单（地图内浮层面板） ----------
interface MenuItem { label: string; panel?: string; layer?: LineCat | 'ROAD'; draw?: MapShapeKind; perm?: string | string[] }
interface MenuGroup { title: string; icon: string; items: MenuItem[] }
const icon = (path: string): string => `<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="${path}"/></svg>`

// 路由路径 → 页面组件：就地异步内嵌到地图浮层面板（全局一张图，不再整页跳转）
const panelComps: Record<string, Component> = {
  '/plot/list': markRaw(defineAsyncComponent(() => import('@/views/plot/List.vue'))),
  '/plot/zone': markRaw(defineAsyncComponent(() => import('@/views/zone/Index.vue'))),
  '/plot/season': markRaw(defineAsyncComponent(() => import('@/views/plot/Season.vue'))),
  '/farm/task': markRaw(defineAsyncComponent(() => import('@/views/farm/Task.vue'))),
  '/farm/record': markRaw(defineAsyncComponent(() => import('@/views/farm/Record.vue'))),
  '/farm/navigation': markRaw(defineAsyncComponent(() => import('@/views/farm/Navigation.vue'))),
  '/device/list': markRaw(defineAsyncComponent(() => import('@/views/device/List.vue'))),
  '/device/monitor': markRaw(defineAsyncComponent(() => import('@/views/device/Monitor.vue'))),
  '/device/commands': markRaw(defineAsyncComponent(() => import('@/views/device/Commands.vue'))),
  '/device/tractor': markRaw(defineAsyncComponent(() => import('@/views/device/Tractor.vue'))),
  '/device/irrigation': markRaw(defineAsyncComponent(() => import('@/views/irrigation/Index.vue'))),
  '/agro': markRaw(defineAsyncComponent(() => import('@/views/agro/Index.vue'))),
  '/decision/ask': markRaw(defineAsyncComponent(() => import('@/views/decision/Ask.vue'))),
  '/decision/knowledge': markRaw(defineAsyncComponent(() => import('@/views/decision/Knowledge.vue'))),
  '/decision/prediction': markRaw(defineAsyncComponent(() => import('@/views/decision/Prediction.vue'))),
  '/decision/prescriptions': markRaw(defineAsyncComponent(() => import('@/views/decision/Prescriptions.vue'))),
  '/weather': markRaw(defineAsyncComponent(() => import('@/views/weather/Index.vue'))),
  '/finance': markRaw(defineAsyncComponent(() => import('@/views/finance/Index.vue'))),
  '/trace': markRaw(defineAsyncComponent(() => import('@/views/trace/Index.vue'))),
  '/video': markRaw(defineAsyncComponent(() => import('@/views/video/Index.vue'))),
  '/message': markRaw(defineAsyncComponent(() => import('@/views/message/Index.vue'))),
  '/system/user': markRaw(defineAsyncComponent(() => import('@/views/system/User.vue'))),
  '/system/role': markRaw(defineAsyncComponent(() => import('@/views/system/Role.vue'))),
  '/system/backup': markRaw(defineAsyncComponent(() => import('@/views/system/Backup.vue'))),
  '/system/data-catalog': markRaw(defineAsyncComponent(() => import('@/views/system/DataCatalog.vue'))),
  '/system/monitor': markRaw(defineAsyncComponent(() => import('@/views/system/Monitor.vue'))),
  // 无路由前缀 = 只活在这张图里的面板，查询管线并回到地图操作
  'infra-lines': markRaw(defineAsyncComponent(() => import('@/components/InfraLinePanel.vue'))),
}

const menuGroups: MenuGroup[] = [
  {
    title: '基本信息',
    icon: icon('M12 2 3 6v6c0 5 4 8 9 10 5-2 9-5 9-10V6l-9-4Z'),
    items: [
      { label: '地块台账', panel: '/plot/list', draw: 'plot', perm: 'plot:read' },
      { label: '片区信息', panel: '/plot/zone', draw: 'zone', perm: 'plot:read' },
      { label: '种植季档案', panel: '/plot/season', perm: 'plot:read' },
      { label: '管线列表', panel: 'infra-lines', perm: 'plot:read' },
      { label: '导航路线', panel: '/farm/navigation', perm: 'operation:read' },
      { label: '水线', layer: 'WATER', draw: 'line' },
      { label: '电线', layer: 'ELECTRIC', draw: 'line' },
      { label: '网线', layer: 'NET', draw: 'line' },
      { label: '机耕道', layer: 'ROAD', draw: 'line' },
    ],
  },
  {
    title: '四情监控',
    icon: icon('M3 13h4v8H3v-8Zm7-9h4v17h-4V4Zm7 5h4v12h-4V9Z'),
    items: [
      { label: '墒情', panel: '/agro', perm: 'telemetry:read' },
      { label: '苗情', panel: '/agro', perm: 'telemetry:read' },
      { label: '虫情', panel: '/agro', perm: 'telemetry:read' },
      { label: '灾情', panel: '/agro', perm: 'telemetry:read' },
      { label: '气象服务', panel: '/weather', perm: 'weather:read' },
    ],
  },
  {
    title: '智能决策',
    icon: icon('M21 6h-2v9H6v2a1 1 0 0 0 1 1h11l4 4V7a1 1 0 0 0-1-1Zm-4 6V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v14l4-4h10a1 1 0 0 0 1-1Z'),
    items: [
      { label: '智能问答', panel: '/decision/ask', perm: 'decision:read' },
      { label: '农艺知识库', panel: '/decision/knowledge', perm: 'decision:read' },
      { label: '预测预警', panel: '/decision/prediction', perm: 'decision:read' },
      { label: '处方台账', panel: '/decision/prescriptions', perm: 'decision:read' },
    ],
  },
  {
    title: '视频监控',
    icon: icon('M4 5h11a2 2 0 0 1 2 2v3l4-3v11l-4-3v3a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z'),
    items: [
      { label: '地图查看', panel: '/video', perm: 'device:read' },
      { label: '九宫格查看', panel: '/video', perm: 'device:read' },
    ],
  },
  {
    title: '控制设备',
    icon: icon('M20 8h-3V6a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v2H4a2 2 0 0 0-2 2v9h20v-9a2 2 0 0 0-2-2ZM9 6h6v2H9V6Z'),
    items: [
      { label: '设备台账', panel: '/device/list', perm: 'device:read' },
      { label: '实时监控', panel: '/device/monitor', perm: 'device:read' },
      { label: '控制指令', panel: '/device/commands', perm: 'device:read' },
      { label: '拖拉机作业', panel: '/device/tractor', perm: 'tractor:read' },
      { label: '智能灌溉', panel: '/device/irrigation', perm: ['device:read', 'device:control'] },
      { label: '水肥一体化', panel: '/device/irrigation', perm: ['device:read', 'device:control'] },
    ],
  },
  {
    title: '农事管理',
    icon: icon('M7 2v2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7Zm12 8H5V6h14v4Z'),
    items: [
      { label: '农事任务', panel: '/farm/task', perm: 'operation:read' },
      { label: '农事记录', panel: '/farm/record', perm: 'operation:read' },
      { label: '田间导航', panel: '/farm/navigation', perm: 'operation:read' },
    ],
  },
  {
    title: '生产经营',
    icon: icon('M4 4h16v4H4V4Zm0 6h6v10H4V10Zm8 0h8v4h-8v-4Zm0 6h8v4h-8v-4Z'),
    items: [
      { label: '投入产出', panel: '/finance', perm: 'finance:read' },
      { label: '生产溯源', panel: '/trace', perm: 'trace:read' },
      { label: '消息中心', panel: '/message', perm: 'message:read' },
    ],
  },
  {
    title: '系统管理',
    icon: icon('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8 4-.01 1.5 1.4 1.06-1.4 2.42-1.66-.66L17 17.5V19h-2.8l-.67 1.66-2.42-1.4L9.83 19H8v-1.5L6.6 17.34l-2.42 1.4L2 16.01l1.4-1.66H1.5V11h1.9L4.6 9.34 2 7.99 3.59 5.5l1.66.66V4H8l1.17-1.66 2.42 1.4 1.24-1.4H15l.67 1.66H19v1.9l1.66.67L22 10l-1.4 1.66Z'),
    items: [
      { label: '用户管理', panel: '/system/user', perm: 'system:user' },
      { label: '角色管理', panel: '/system/role', perm: 'system:role' },
      { label: '系统备份', panel: '/system/backup', perm: 'system:backup' },
      { label: '数据目录', panel: '/system/data-catalog', perm: 'system:data' },
      { label: '运维监控', panel: '/system/monitor', perm: 'system:monitor' },
    ],
  },
]
const openGroups = reactive<Record<string, boolean>>(Object.fromEntries(menuGroups.map((g) => [g.title, g.title === '基本信息'])))
function toggleGroup(title: string) {
  openGroups[title] = !openGroups[title]
}
// 权限过滤：数组表示必须全部具备，与路由 permissions 守卫同口径。
function allowed(perm?: string | string[]): boolean {
  const required = Array.isArray(perm) ? perm : [perm]
  return required.every((code) => !code || checkPermission(userStore.permissions, code))
}

/** 可下发控制指令（急停按钮显隐） */
const canControl = computed(() => allowed('device:control'))

/** 碰撞危险一键急停：对告警涉及的拖拉机逐台下急停指令（平台侧确认，人工兜底） */
async function estopBoth() {
  const alert = collisionAlert.value
  if (!alert) return
  const ids = alert.id.split('|')
  try {
    await Promise.all(ids.map((id) => controlApi.sendCommand({
      deviceId: id,
      type: 'ESTOP',
      reason: '平台检测到移动设备碰撞危险，人工确认急停',
      idempotencyKey: `estop-${id}-${Date.now()}`,
    })))
    ElMessage.success('急停指令已下发')
    collisionAlert.value = null
  } catch (error) {
    ElMessage.error(`急停下发失败：${error instanceof Error ? error.message : '未知错误'}`)
  }
}

// ---------- 快捷入口簇（A2）：高频业务一键直达 ----------
// 目标面板均已在 panelComps 登记（/farm/record、/device/irrigation、/farm/task、/device/list、/finance），
// 新增入口时须同步登记；权限码与路由 meta.permission/permissions 一致，经 checkPermission 过滤。
// 报表中心（监管统计报表）已随 P2/A4 落在投入产出核算页内，入口直达该页。
interface QuickEntry { label: string; panel: string; perm: string | string[]; hint: string; icon: string }
const quickEntries: QuickEntry[] = [
  { label: '一键巡田', panel: '/farm/record', perm: 'operation:read', hint: '巡田登记：打开农事记录，巡查事件随手记', icon: icon('M12 2C8 2 5 5 5 9c0 5 7 13 7 13s7-8 7-13c0-4-3-7-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z') },
  { label: '快捷灌溉', panel: '/device/irrigation', perm: ['device:read', 'device:control'], hint: '水肥灌溉：智能灌溉策略与一键启停', icon: icon('M12 2s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z') },
  { label: '作业计划', panel: '/farm/task', perm: 'operation:read', hint: '农事任务：作业计划排期与派发', icon: icon('M7 2v2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7Zm12 8H5V6h14v4Z') },
  { label: '设备列表', panel: '/device/list', perm: 'device:read', hint: '设备台账：全部设备与在线状态', icon: icon('M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 14h8v2H8v-2Z') },
  { label: '报表中心', panel: '/finance', perm: 'finance:read', hint: '投入产出核算与监管统计报表，支持 CSV 导出', icon: icon('M4 20h16v2H4v-2Zm2-8h3v7H6v-7Zm5-6h3v13h-3V6Zm5 3h3v10h-3V9Z') },
]

// ---------- 地图内浮层面板 ----------
interface OpenPanel { key: string; title: string }
const openPanels = ref<OpenPanel[]>([])
const activePanel = ref('')
const panelMax = ref(false)
const panelOpen = computed(() => openPanels.value.length > 0)
/** 管线列表这类就地面板没有对应路由，展开按钮只能给真实页面 */
const isRoutePanel = computed(() => activePanel.value.startsWith('/'))
function openPanel(key: string, title: string) {
  if (!panelComps[key]) return
  // 面板打开后底图工具条隐藏，测量态若残留会看不到退出钮：先收草稿
  measureTool.value?.cancel()
  if (!openPanels.value.some((p) => p.key === key)) openPanels.value.push({ key, title })
  activePanel.value = key
  panelMax.value = false
}
function closePanel(key: string) {
  const i = openPanels.value.findIndex((p) => p.key === key)
  if (i < 0) return
  openPanels.value.splice(i, 1)
  if (activePanel.value === key) activePanel.value = openPanels.value[openPanels.value.length - 1]?.key ?? ''
}
function handleMenu(item: MenuItem) {
  if (item.layer) toggleLine(item.layer)
  else if (item.panel) openPanel(item.panel, item.label)
}

// ---------- 天气卡片 ----------
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const weather = reactive<{ today: WxDay | null; days: WxDay[]; upcoming: WxDay[]; message: string; realtime: string; alertTotal: number }>({ today: null, days: [], upcoming: [], message: '气象数据加载中', realtime: '', alertTotal: 0 })
interface WxDay { date: string; week: string; weather: string; tempMin: number; tempMax: number; windDirection: string; windLevel: number }
/** 按日历日算星期，锚到 UTC 避免观看者时区把星期挪一天 */
function weekOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(d.getTime()) ? WEEK[d.getUTCDay()] ?? date.slice(5) : date.slice(5)
}
function weatherIcon(text: string): string {
  const t = text || ''
  if (t.includes('雷')) return icon('M13 2 4 14h6l-1 8 9-12h-6l1-8Z')
  if (t.includes('雪') || t.includes('冰')) return icon('M12 2v20M2 12h20M5 5l14 14M19 5 5 19')
  if (t.includes('雨')) return icon('M6 14a5 5 0 0 1 1-9 6 6 0 0 1 11 2 4 4 0 0 1-1 8M9 18l-1 3M13 18l-1 3M17 18l-1 3')
  if (t.includes('阴') || t.includes('云')) return icon('M6 18a4 4 0 0 1 1-8 6 6 0 0 1 11 2 3 3 0 0 1-1 6Z')
  return icon('M12 4V2M12 22v-2M4 12H2M22 12h-2M6 6 4.5 4.5M19.5 19.5 18 18M6 18l-1.5 1.5M19.5 4.5 18 6M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z')
}
async function loadWeather() {
  try {
    const res = await weatherApi.getForecast({ days: 7 })
    const list: any[] = res?.forecast ?? []
    if (!list.length) {
      weather.message = '暂无气象预报数据'
      return
    }
    // 今天由后端按农场时区给出，不能拿数组第一条当今天
    const todayStr = String(res?.today ?? '')
    const map = (d: any): WxDay => {
      const date = String(d.date ?? '')
      return {
        date,
        week: date === todayStr ? '今天' : weekOf(date),
        weather: d.weather ?? '—',
        tempMin: Number(d.tempMin ?? 0),
        tempMax: Number(d.tempMax ?? 0),
        windDirection: d.windDirection ?? '',
        windLevel: Number(d.windLevel ?? 0),
      }
    }
    weather.days = list.map(map)
    weather.today = weather.days.find((d) => d.date === todayStr) ?? null
    weather.upcoming = weather.days.filter((d) => d.date !== todayStr).slice(0, 6)
    weather.message = weather.today ? '' : '今日预报尚未同步'
  } catch {
    weather.message = '气象数据暂不可用'
  }
  // 实时要素（温湿度/风）与活跃预警条数，失败静默不影响预报展示
  try {
    const rt = await weatherApi.getRealtime()
    const els: any[] = rt?.elements ?? []
    const pick = (re: RegExp) => els.find((e) => e.value !== null && e.value !== undefined && (re.test(String(e.label ?? '')) || re.test(String(e.key ?? ''))))
    const t = pick(/温度|temperature/i)
    const h = pick(/湿度|humid/i)
    // 风向（windDirection，单位 °）排在风速前面且常缺测，宽松的 /wind/ 会先命中它，把「风 null°」印上卡片
    const w = pick(/风速|windSpeed/i)
    const parts: string[] = []
    if (t) parts.push(`${t.value}${t.unit ?? '°C'}`)
    if (h) parts.push(`湿度 ${h.value}${h.unit ?? '%'}`)
    if (w) parts.push(`风 ${w.value}${w.unit ?? ''}`)
    if (rt?.dataSource !== 'unavailable') weather.realtime = parts.join(' · ')
  } catch {
    // 实时不可达时留空
  }
  try {
    const alerts = await weatherApi.getAlerts({ page: 1, size: 1 })
    weather.alertTotal = Number(alerts?.total ?? 0)
  } catch {
    weather.alertTotal = 0
  }
}

// ---------- 地图 ----------
const mapMessage = ref('地块边界加载中')
let map: any = null
// 缩放条/框选放大需要响应式 map 句柄（map 本体为普通变量，重建时同步刷新句柄）
const mapHandle = shallowRef<any>(null)
let baseLayers: Record<BaseMapKey, any> | null = null
let deviceLayer: any = null
let fieldLayer: any = null
let zoneLayer: any = null
const lineLayers: Record<LineCat | 'ROAD', any> = { WATER: null, ELECTRIC: null, NET: null, ROAD: null }
const parcelCenter = new Map<string, [number, number]>()

function initMap() {
  map = L.map('tianditu-map', { center: [30.982425, 107.421325], zoom: 15, maxZoom: baseMapMaxZoom(baseMapKey.value), zoomControl: true, attributionControl: false, crs: baseMapCrs(baseMapKey.value) })
  baseLayers = createBaseLayers()
  baseLayers[baseMapKey.value].addTo(map)
  // 片区放在地块下方：片区淡填充可点开编辑，又不会盖住地块的点击
  map.createPane('zonePane')
  map.getPane('zonePane').style.zIndex = '380'
  deviceLayer = L.layerGroup().addTo(map)
  fieldLayer = L.layerGroup().addTo(map)
  zoneLayer = L.layerGroup().addTo(map)
  for (const key of ['WATER', 'ELECTRIC', 'NET', 'ROAD'] as const) lineLayers[key] = L.layerGroup().addTo(map)
  shapeEditor.value?.attach(map)
  mapHandle.value = map
}

function toggleLayer(key: LayerKey) {
  visibleLayers[key] = !visibleLayers[key]
  if (!map) return
  if (key === 'devices' && deviceLayer) visibleLayers.devices ? deviceLayer.addTo(map) : map.removeLayer(deviceLayer)
  if (key === 'fields' && fieldLayer) visibleLayers.fields ? fieldLayer.addTo(map) : map.removeLayer(fieldLayer)
  if (key === 'zones' && zoneLayer) visibleLayers.zones ? zoneLayer.addTo(map) : map.removeLayer(zoneLayer)
}

/** 底图热切换：同坐标系只换底图组，业务图层与当前视野不动；选择持久化供刷新后恢复。
 *  高德（GCJ-02）与天地图/Esri/谷歌（WGS84）投影不同而 Leaflet CRS 不能热改，跨系切换时
 *  重建地图并按原视野重绘业务图层；先取消绘制草稿，避免草稿层留在已销毁的旧地图上。
 *  force 用于自定义源配置变更：同系也重建，确保新瓦片参数生效。 */
function switchBaseMap(key: BaseMapKey, force = false) {
  const prev = baseMapKey.value
  if (key === prev && !force) return
  baseMapKey.value = key
  storeBaseMap(key)
  if (!map || !baseLayers) return
  map.setMaxZoom(baseMapMaxZoom(key))
  if (!force && isGcjBaseMap(prev) === isGcjBaseMap(key)) {
    const next = baseLayers[key] ?? (baseLayers[key] = createBaseLayer(key))
    if (!next) return
    map.removeLayer(baseLayers[prev])
    next.addTo(map)
    return
  }
  const center = map.getCenter()
  const zoom = map.getZoom()
  shapeEditor.value?.cancel()
  map.remove()
  map = null
  mapHandle.value = null
  initMap()
  map.setView(center, zoom)
  void loadPlots(false).then(() => loadDevices())
  void loadZones()
  void loadLines()
}

function onCustomUpdated() {
  switchBaseMap('custom', true)
}

function toggleLine(cat: LineCat | 'ROAD') {
  lineState[cat] = !lineState[cat]
  if (!map || !lineLayers[cat]) return
  lineState[cat] ? lineLayers[cat].addTo(map) : map.removeLayer(lineLayers[cat])
}

// ---------- 地图绘制：管线 / 地块 / 片区共用编辑器 ----------
const shapeEditor = ref<InstanceType<typeof MapShapeEditor> | null>(null)
const activeShape = ref<MapShapeActive | null>(null)
const infraLines = ref<InfraLine[]>([])
const lineRevision = ref(0)
const plotList = ref<Plot[]>([])
const zoneList = ref<ZoneSummary[]>([])
const plotByCode = computed(() => new Map(plotList.value.map((plot) => [plot.parcelCode, plot])))
const zoneOptions = computed(() => zoneList.value.map((zone) => ({ zoneCode: zone.zoneCode, zoneName: zone.zoneName })))
const plotOptions = computed(() => plotList.value.map((plot) => ({ parcelCode: plot.parcelCode, parcelName: plot.name })))

function isDrawing(item: MenuItem): boolean {
  const shape = activeShape.value
  if (!shape || shape.kind !== item.draw) return false
  return item.draw !== 'line' || shape.cat === item.layer
}

/** 默认名称按同类已有条数递增，用户可改；避免每次绘制都要先起名 */
function suggestName(kind: MapShapeKind, lineType?: InfraLineType): string {
  if (kind === 'line' && lineType) {
    const label = lineTypeLabel(lineType).replace(/（.*/, '')
    return `${label}${infraLines.value.filter((line) => line.lineType === lineType).length + 1}`
  }
  if (kind === 'plot') return `地块${plotList.value.length + 1}`
  return `片区${zoneList.value.length + 1}`
}

function startDraw(item: MenuItem) {
  const editor = shapeEditor.value
  if (!editor || !item.draw || !map) return
  // 测量与绘制互斥：先收测量草稿，避免两套加点监听同时吃点击
  measureTool.value?.cancel()
  if (item.draw === 'line') {
    if (!item.layer) return
    // 绘制时打开同类图层，方便沿着已有管线接续
    if (!lineState[item.layer]) toggleLine(item.layer)
    editor.startLine(item.layer)
    return
  }
  const key: LayerKey = item.draw === 'plot' ? 'fields' : 'zones'
  if (!visibleLayers[key]) toggleLayer(key)
  if (item.draw === 'plot') editor.startPlot()
  else editor.startZone()
}

/** 保存后刷新相关图层；不重新 fitBounds，避免把用户正在看的视野拉走 */
async function handleShapeSaved(saved: MapShapeSaved) {
  if (saved.kind === 'line') {
    await loadLines()
    const line = infraLines.value.find((item) => item.lineCode === saved.code)
    const cat = line ? categorize(line.lineType) : 'ROAD'
    if (!lineState[cat]) toggleLine(cat)
    return
  }
  if (saved.kind === 'plot') {
    // 地块变动会改片区汇总范围与面积，设备点位也依赖地块中心
    await loadPlots(false)
    await Promise.all([loadZones(), loadDevices()])
    return
  }
  await loadZones()
}

async function confirmDelete(message: string, title: string): Promise<boolean> {
  try {
    await ElMessageBox.confirm(message, title, { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' })
    return true
  } catch {
    return false
  }
}

async function removeInfraLine(line: InfraLine) {
  if (!await confirmDelete(`确认删除「${line.lineName}」？删除后一张图不再展示该管线。`, '删除管线')) return
  try {
    await plotApi.deleteInfraLine(line.lineCode)
    ElMessage.success('管线已删除')
    map?.closePopup()
    await loadLines()
  } catch {
    // 失败原因由请求拦截器提示
  }
}

async function removePlot(plot: Plot) {
  if (!await confirmDelete(`确认删除地块「${plot.name}」？删除后一张图与台账都不再展示该地块。`, '删除地块')) return
  try {
    await plotApi.delete(plot.parcelCode)
    ElMessage.success('地块已删除')
    map?.closePopup()
    await loadPlots(false)
    await Promise.all([loadZones(), loadDevices()])
  } catch {
    // 失败原因由请求拦截器提示
  }
}

async function removeZone(zone: ZoneSummary) {
  if (!await confirmDelete(`确认删除片区「${zone.zoneName}」？删除后其手绘范围不再展示。`, '删除片区')) return
  try {
    await zoneApi.remove(zone.zoneCode)
    ElMessage.success('片区已删除')
    map?.closePopup()
    await loadZones()
  } catch {
    // 失败原因由请求拦截器提示
  }
}

interface PopupAction { label: string; danger?: boolean; onClick: () => void }

/** 名称、备注等字段来自用户输入，一律用文本节点，避免被当成 HTML 注入 */
function shapePopup(title: string, rows: string[], actions: PopupAction[] = []): HTMLElement {
  const box = document.createElement('div')
  box.className = 'shape-pop'
  const head = document.createElement('div')
  head.className = 'shape-pop-h'
  head.textContent = title
  box.appendChild(head)
  for (const row of rows.filter((text) => text !== '')) {
    const meta = document.createElement('div')
    meta.className = 'shape-pop-m'
    meta.textContent = row
    box.appendChild(meta)
  }
  if (actions.length > 0) {
    const bar = document.createElement('div')
    bar.className = 'shape-pop-actions'
    for (const action of actions) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = action.danger ? 'shape-pop-btn danger' : 'shape-pop-btn'
      button.textContent = action.label
      button.addEventListener('click', action.onClick)
      bar.appendChild(button)
    }
    box.appendChild(bar)
  }
  return box
}

function nameTooltip(name: string, detail: string): HTMLElement {
  const box = document.createElement('div')
  const strong = document.createElement('strong')
  strong.textContent = name
  box.appendChild(strong)
  if (detail !== '') {
    box.appendChild(document.createElement('br'))
    box.appendChild(document.createTextNode(detail))
  }
  return box
}

/** 绘制/改边界/测量期间让点击穿透到地图落点，不弹信息卡 */
function showPopup(event: any, content: HTMLElement) {
  if (activeShape.value || measureMode.value || !map) return
  L.popup({ maxWidth: 300 }).setLatLng(event.latlng).setContent(content).openOn(map)
}

/** Leaflet 环（[纬度, 经度]，可能闭合）→ 编辑器草稿点（[经度, 纬度]，开环） */
function toDraftPoints(ring: [number, number][]): [number, number][] {
  const points = ring.map(([lat, lng]) => [lng, lat] as [number, number])
  const first = points[0]
  const last = points[points.length - 1]
  if (points.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]) points.pop()
  return points
}

/** 管线几何是 [经度, 纬度]，与编辑器草稿同序，只需剔掉非法点 */
function lineDraftPoints(line: InfraLine): [number, number][] {
  return (line.geom?.coordinates ?? [])
    .map((p) => [Number(p[0]), Number(p[1])] as [number, number])
    .filter(([lng, lat]) => Number.isFinite(lng) && Number.isFinite(lat))
}

/** 进入管线改走向：先保证同类图层可见，否则改完看不到效果 */
function editLineOnMap(line: InfraLine) {
  const cat = categorize(line.lineType)
  if (!lineState[cat]) toggleLine(cat)
  map?.closePopup()
  // 列表浮层压住右半屏，不收起来的话线和拖拽手柄都落在面板底下点不到
  openPanels.value = []
  activePanel.value = ''
  shapeEditor.value?.editLine({
    code: line.lineCode, name: line.lineName, lineType: line.lineType, points: lineDraftPoints(line),
    plotCode: line.plotCode,
    widthM: line.widthM, speedLimitKmh: line.speedLimitKmh, applicableMachines: line.applicableMachines,
    enabled: line.enabled, isTemplate: line.isTemplate,
  })
}

/** 列表面板定位：把线拉到视野内并弹出信息卡 */
function locateLine(line: InfraLine) {
  if (!map) return
  const cat = categorize(line.lineType)
  if (!lineState[cat]) toggleLine(cat)
  const points = lineDraftPoints(line).map(([lng, lat]) => [lat, lng] as [number, number])
  if (points.length < 2) return
  const bounds = L.latLngBounds(points)
  if (bounds.isValid()) {
    map.fitBounds(bounds, fitPadding())
    if (!activeShape.value) L.popup({ maxWidth: 300 }).setLatLng(bounds.getCenter()).setContent(linePopup(line)).openOn(map)
  }
}

/** 浮层面板会压住右半屏，缩放时按面板实际宽度留白 */
function fitPadding(): { paddingTopLeft: [number, number]; paddingBottomRight: [number, number] } {
  if (!panelOpen.value) return { paddingTopLeft: [180, 60], paddingBottomRight: [60, 60] }
  if (panelMax.value) return { paddingTopLeft: [280, 60], paddingBottomRight: [60, 60] }
  const width = Math.min(920, Math.round(window.innerWidth * 0.62)) + 32
  return { paddingTopLeft: [180, 60], paddingBottomRight: [width, 60] }
}

function linePopup(line: InfraLine): HTMLElement {
  const owner = line.plotCode ? plotByCode.value.get(line.plotCode) : undefined
  const rows = [
    `${lineTypeLabel(line.lineType)} · ${line.lengthM.toFixed(0)} 米`,
    line.lineCode,
    line.plotCode ? `归属地块：${owner?.name ?? line.plotCode}` : '未绑定地块',
  ]
  // 台账属性（迁移 047）：未登记不占行，启用/模板状态常驻一行
  if (line.widthM != null) rows.push(`宽度：${line.widthM} 米`)
  if (line.speedLimitKmh != null) rows.push(`限速：${line.speedLimitKmh} 公里/小时`)
  if ((line.applicableMachines ?? []).length > 0) rows.push(`适用机型：${(line.applicableMachines ?? []).map(machineTypeLabel).join('、')}`)
  rows.push(`状态：${(line.enabled ?? true) ? '启用' : '停用'}${line.isTemplate ? ' · 模板线' : ''}`)
  const actions: PopupAction[] = []
  if (line.plotCode && allowed('plot:read')) {
    actions.push({ label: '地块详情', onClick: () => { map?.closePopup(); openPlotDetail(line.plotCode!) } })
  }
  if (allowed('plot:write')) {
    actions.push({ label: '编辑线路', onClick: () => editLineOnMap(line) })
    actions.push({ label: '删除该管线', danger: true, onClick: () => void removeInfraLine(line) })
  }
  return shapePopup(line.lineName, rows, actions)
}

/** 管线列表面板只负责查询，定位与改删都通过这里回到地图；面板改台账属性后调 refresh 重查重绘 */
provide<LinePanelBridge>(LINE_PANEL_BRIDGE, { revision: lineRevision, locate: locateLine, edit: editLineOnMap, remove: removeInfraLine, refresh: loadLines })

function renderLines(list: InfraLine[]) {
  if (!map) return
  const buckets: Record<LineCat | 'ROAD', any[]> = { WATER: [], ELECTRIC: [], NET: [], ROAD: [] }
  for (const line of list) {
    if (!Array.isArray(line.geom?.coordinates) || line.geom.coordinates.length < 2) continue
    const points = line.geom.coordinates.map((p) => [Number(p[1]), Number(p[0])] as [number, number])
    const cat = categorize(line.lineType)
    // 停用线降透明度保留走向，与启用线区分
    const opacity = (line.enabled ?? true) ? 0.9 : 0.4
    buckets[cat].push(
      L.polyline(points, { color: lineColorOf(line.lineType), weight: cat === 'ROAD' ? 2 : 3, opacity, dashArray: cat === 'ROAD' ? '6 6' : undefined })
        .bindTooltip(nameTooltip(line.lineName, ''))
        .on('click', (event: any) => showPopup(event, linePopup(line))),
    )
  }
  for (const key of ['WATER', 'ELECTRIC', 'NET', 'ROAD'] as const) {
    if (lineLayers[key]) map.removeLayer(lineLayers[key])
    lineLayers[key] = L.layerGroup(buckets[key])
    if (lineState[key]) lineLayers[key].addTo(map)
  }
}

async function loadLines() {
  try {
    infraLines.value = await plotApi.getInfraLines()
  } catch {
    infraLines.value = []
  }
  lineRevision.value += 1
  renderLines(infraLines.value)
}

function zonePopup(zone: ZoneSummary, ring: [number, number][]): HTMLElement {
  const handDrawn = !!zone.geom?.coordinates?.[0]
  const rows = [`${zone.zoneCode} · ${zone.plotCount} 块地块 · ${zone.areaMu.toFixed(2)} 亩`]
  if (!handDrawn) rows.push('范围由成员地块自动汇总，编辑将以当前范围为起点')
  const actions: PopupAction[] = []
  if (allowed('plot:write')) {
    actions.push({
      label: handDrawn ? '编辑边界' : '绘制边界',
      onClick: () => {
        map?.closePopup()
        shapeEditor.value?.editZone({ code: zone.zoneCode, name: zone.zoneName, color: zone.color, points: toDraftPoints(ring) })
      },
    })
    // 有成员地块时后端会拒绝删除，这里直接不给入口并说明原因
    if (zone.plotCount === 0) actions.push({ label: '删除片区', danger: true, onClick: () => void removeZone(zone) })
    else rows.push(`片区下仍有 ${zone.plotCount} 块地块，移出后才能删除`)
  }
  return shapePopup(zone.zoneName, rows, actions)
}

function renderZones(list: ZoneSummary[]) {
  zoneList.value = list
  if (!map) return
  if (zoneLayer) map.removeLayer(zoneLayer)
  const shapes = list
    .map((zone) => {
      // 手绘边界优先于成员地块汇总出的凸包，否则刚画的片区会被旧凸包盖掉
      const ring = zone.geom?.coordinates?.[0] ?? zone.hull?.coordinates?.[0]
      if (!ring || ring.length < 4) return null
      const points = ring.map((p) => [Number(p[1]), Number(p[0])] as [number, number])
      const color = zone.color || '#00d4ff'
      return L.polygon(points, { pane: 'zonePane', color, weight: 2, dashArray: '8 6', fillColor: color, fillOpacity: 0.05 })
        .bindTooltip(nameTooltip(zone.zoneName, `${zone.zoneCode} · ${zone.plotCount} 块 · ${zone.areaMu.toFixed(2)} 亩`))
        .on('click', (event: any) => showPopup(event, zonePopup(zone, points)))
    })
    .filter((s): s is any => !!s)
  zoneLayer = L.layerGroup(shapes)
  if (visibleLayers.zones) zoneLayer.addTo(map)
}

async function loadZones() {
  try {
    renderZones(await zoneApi.getMap())
  } catch {
    renderZones([])
  }
}

function centroidOf(ring: [number, number][] | undefined): [number, number] | null {
  if (!ring || ring.length === 0) return null
  let lat = 0
  let lng = 0
  for (const p of ring) {
    lat += p[0]
    lng += p[1]
  }
  return [lat / ring.length, lng / ring.length]
}

function plotPopup(boundary: PlotBoundary, record: Plot, ring: [number, number][]): HTMLElement {
  const zoneName = zoneList.value.find((zone) => zone.zoneCode === record.zoneCode)?.zoneName
  const rows = [
    `${boundary.areaMu.toFixed(2)} 亩 · ${getPlotTypeText(record.type)}`,
    boundary.parcelCode,
    zoneName ? `所属片区：${zoneName}` : '未划入片区',
  ]
  const actions: PopupAction[] = []
  if (allowed('plot:read')) {
    actions.push({ label: '查看详情', onClick: () => { map?.closePopup(); openPlotDetail(record.parcelCode) } })
  }
  if (allowed('plot:write')) {
    actions.push({
      label: '编辑边界',
      onClick: () => {
        map?.closePopup()
        shapeEditor.value?.editPlot({
          code: record.parcelCode, name: record.name, points: toDraftPoints(ring),
          plotType: record.type, zoneCode: record.zoneCode ?? null,
        })
      },
    })
    actions.push({ label: '删除地块', danger: true, onClick: () => void removePlot(record) })
  }
  return shapePopup(boundary.name, rows, actions)
}

function renderFields(list: PlotBoundary[], fit = true) {
  if (!fieldLayer || !map) return
  map.removeLayer(fieldLayer)
  parcelCenter.clear()
  const shapes = list.map((b, index) => {
    const ring = b.rings[0]
    if (!ring) return null
    const c = centroidOf(ring)
    if (c && b.parcelCode) parcelCenter.set(b.parcelCode, c)
    const color = cropColor(b.crop ?? b.name, index)
    const shape = L.polygon(ring, { color, weight: 1.5, fillColor: color, fillOpacity: 0.14 })
      .bindTooltip(nameTooltip(b.name, `${b.areaMu.toFixed(2)} 亩${b.crop ? ` · ${b.crop}` : ''}`))
    // 示范边界没有对应台账记录，不给编辑/删除入口
    const record = plotByCode.value.get(b.parcelCode)
    if (record) shape.on('click', (event: any) => showPopup(event, plotPopup(b, record, ring)))
    return shape
  }).filter((s): s is any => !!s)
  fieldLayer = L.layerGroup(shapes)
  if (visibleLayers.fields) fieldLayer.addTo(map)
  if (fit && list.length) {
    const bounds = L.latLngBounds(list.flatMap((b) => b.rings[0] ?? []))
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [60, 60] })
  }
}

function demoBoundaries(): PlotBoundary[] {
  // 示范边界只在没有服务端地块数据时兜底展示，面积一律由坐标环现算，
  // 不能写死：写死的数字和平台「面积 = 边界」的口径（utils/geo.ts + 迁移 015）对不上。
  const rect = (name: string, parcelCode: string, crop: string, coords: [number, number][]): PlotBoundary => ({
    name, parcelCode, rings: [coords], center: [0, 0],
    areaMu: Number(polygonAreaMu(coords.map(([lat, lng]) => [lng, lat] as [number, number])).toFixed(2)),
    crop,
  })
  return [
    rect('西北片区 · 大豆区', 'demo-soybean', '大豆', [[30.9780, 107.4140], [30.9825, 107.4128], [30.9862, 107.4185], [30.9840, 107.4255], [30.9790, 107.4240], [30.9780, 107.4140]]),
    rect('东南片区 · 玉米区', 'demo-corn', '玉米', [[30.9868, 107.4268], [30.9910, 107.4252], [30.9932, 107.4305], [30.9898, 107.4352], [30.9860, 107.4318], [30.9868, 107.4268]]),
  ]
}

async function loadPlots(fit = true) {
  try {
    const list = await plotApi.getList({ page: 1, pageSize: 200 })
    plotList.value = list.items
    const parsed = parsePlotBoundaries(list.items as PlotBoundarySource[])
    if (parsed.length) {
      renderFields(parsed, fit)
      mapMessage.value = `已加载 ${parsed.length} 个地块边界`
      return
    }
    mapMessage.value = '服务端暂无地块边界，展示示范边界'
    renderFields(demoBoundaries(), fit)
  } catch {
    plotList.value = []
    mapMessage.value = '地块边界加载失败，展示示范边界'
    renderFields(demoBoundaries(), fit)
  }
}

/** 设备按地块聚合成一个点位，弹窗用文本节点渲染名称避免注入，并挂业务跳转 */
function devicePopup(code: string, g: { name: string; total: number; online: number; devices: { name: string; status: string }[] }): HTMLElement {
  const box = document.createElement('div')
  box.className = 'dev-pop'
  const head = document.createElement('div')
  head.className = 'dev-pop-h'
  head.textContent = `${g.name} · 在线 ${g.online}/${g.total}`
  box.appendChild(head)
  for (const x of g.devices.slice(0, 10)) {
    const row = document.createElement('div')
    row.className = 'dev-row'
    const dot = document.createElement('span')
    dot.className = `dev-st ${x.status === 'ONLINE' ? 'on' : 'off'}`
    row.appendChild(dot)
    row.appendChild(document.createTextNode(x.name))
    box.appendChild(row)
  }
  if (g.devices.length > 10) {
    const more = document.createElement('div')
    more.className = 'dev-more'
    more.textContent = `…共 ${g.devices.length} 台`
    box.appendChild(more)
  }
  const bar = document.createElement('div')
  bar.className = 'shape-pop-actions'
  const jump = (label: string, path: string) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'shape-pop-btn'
    button.textContent = label
    button.addEventListener('click', () => { map?.closePopup(); void router.push(path) })
    bar.appendChild(button)
  }
  jump('设备台账', `/device/list?plotCode=${encodeURIComponent(code)}`)
  if (allowed('plot:read')) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'shape-pop-btn'
    button.textContent = '地块详情'
    button.addEventListener('click', () => { map?.closePopup(); openPlotDetail(code) })
    bar.appendChild(button)
  }
  box.appendChild(bar)
  return box
}

/** 单台设备弹窗（点位型设备打点用） */
function deviceSinglePopup(d: any): HTMLElement {
  const box = document.createElement('div')
  box.className = 'dev-pop'
  const head = document.createElement('div')
  head.className = 'dev-pop-h'
  head.textContent = `${d.name ?? d.deviceNo}｜${d.status === 'ONLINE' ? '在线' : '离线'}`
  box.appendChild(head)
  const row = document.createElement('div')
  row.className = 'dev-row'
  const dot = document.createElement('span')
  dot.className = `dev-st ${d.status === 'ONLINE' ? 'on' : 'off'}`
  row.appendChild(dot)
  row.appendChild(document.createTextNode(String(d.type ?? '')))
  box.appendChild(row)
  return box
}

/** 设备打点：有安装坐标的单台打点（点位型设备）；无坐标按所属地块中心聚合；
 *  可移动设备（拖拉机）用最新 RTK 遥测实时位置；缺地块位置的设备归入"未定位"不参与绘制。 */
async function loadDevices() {
  if (!map || !deviceLayer) return
  try {
    const res = await iotApi.getDevices({ page: 1, size: 500 })
    const items: any[] = res?.items ?? []
    const byParcel = new Map<string, { total: number; online: number; name: string; devices: { name: string; status: string }[] }>()
    const markers: any[] = []
    for (const d of items) {
      // 可移动设备（拖拉机）由 loadMovingDevices 的 RTK 层打点，这里只打固定坐标设备
      if (d.type === 'AUTO_TRACTOR') continue
      const code = d.parcelCode ?? d.plotCode
      const coords = d.installCoords
      if (coords && Number.isFinite(coords.lng) && Number.isFinite(coords.lat)) {
        const color = d.status === 'ONLINE' ? '#00e676' : '#ff8a65'
        const icon = L.divIcon({ className: 'dev-ico', html: `<span class="dev-pin" style="background:${color}">●</span>`, iconSize: [22, 22], iconAnchor: [11, 11] })
        markers.push(L.marker([coords.lat, coords.lng], { icon }).bindTooltip(`${d.name ?? d.deviceNo}｜${d.status === 'ONLINE' ? '在线' : '离线'}`).bindPopup(deviceSinglePopup(d)))
        continue
      }
      if (!code || !parcelCenter.has(code)) continue
      const g = byParcel.get(code) ?? { total: 0, online: 0, name: d.parcelName ?? code, devices: [] as { name: string; status: string }[] }
      g.total += 1
      if (d.status === 'ONLINE') g.online += 1
      g.devices.push({ name: String(d.name ?? d.deviceNo ?? '设备'), status: String(d.status ?? '') })
      byParcel.set(code, g)
    }
    const plotMarkers = [...byParcel.entries()].map(([code, g]) => {
      const latlng = parcelCenter.get(code)!
      const color = g.online === g.total ? '#00e676' : g.online > 0 ? '#f3c969' : '#ff8a65'
      const html = `<span class="dev-pin" style="background:${color}">${g.total}</span>`
      const tip = document.createElement('div')
      tip.textContent = `${g.name}｜设备 ${g.total} 台 · 在线 ${g.online}`
      return L.marker(latlng, { icon: L.divIcon({ className: 'dev-ico', html, iconSize: [22, 22], iconAnchor: [11, 11] }) })
        .bindTooltip(tip)
        .bindPopup(devicePopup(code, g))
    })
    if (deviceLayer) map.removeLayer(deviceLayer)
    deviceLayer = L.layerGroup([...markers, ...plotMarkers])
    if (visibleLayers.devices) deviceLayer.addTo(map)
  } catch {
    // 设备拉取失败不影响一张图主体
  }
}

/** 移动设备（拖拉机）实时打点层：最新 RTK 位置 + 碰撞告警。
 *  位置 10 秒刷新；两两距离 < 30m 黄色预警、< 10m 红色危险并推送消息。 */
const movingLayer = ref<any>(null)
const collisionAlert = ref<{ id: string; name: string; deviceId: string; plotCode: string; level: 'warning' | 'danger' } | null>(null)
let movingTimer: ReturnType<typeof setInterval> | undefined

/** Haversine 距离（米） */
function distanceMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b[0] - a[0])
  const dLng = rad(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

async function loadMovingDevices() {
  if (!map) return
  try {
    const res = await iotApi.getDevices({ page: 1, size: 500, type: 'AUTO_TRACTOR' })
    const tractors: any[] = res?.items ?? []
    const positions = new Map<string, [number, number]>()
    await Promise.all(tractors.map(async (t) => {
      try {
        const [lngRow, latRow] = await Promise.all([
          telemetryApi.getLatest({ deviceId: t.id, metric: 'rtkLongitude' }),
          telemetryApi.getLatest({ deviceId: t.id, metric: 'rtkLatitude' }),
        ])
        const lng = Number(lngRow?.[0]?.value)
        const lat = Number(latRow?.[0]?.value)
        if (Number.isFinite(lng) && Number.isFinite(lat)) positions.set(t.id, [lat, lng])
      } catch { /* RTK 未上报的拖拉机不打点 */ }
    }))
    // 碰撞检测：两两距离
    const arr = [...positions.entries()]
    let alertLevel: 'warning' | 'danger' | null = null
    let alertPair: [string, string] | null = null
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const dist = distanceMeters(arr[i]![1], arr[j]![1])
        if (dist < 10) {
          alertLevel = 'danger'
          alertPair = [arr[i]![0], arr[j]![0]]
          break
        }
        if (dist < 30 && alertLevel === null) {
          alertLevel = 'warning'
          alertPair = [arr[i]![0], arr[j]![0]]
        }
      }
      if (alertLevel === 'danger') break
    }
    const tractorById = new Map(tractors.map((t) => [t.id, t]))
    if (alertLevel && alertPair) {
      const [aId, bId] = alertPair
      const a = tractorById.get(aId)
      collisionAlert.value = {
        id: `${aId}|${bId}`,
        name: `「${a?.name ?? aId}」与「${tractorById.get(bId)?.name ?? bId}」`,
        deviceId: aId,
        plotCode: a?.plotCode ?? '',
        level: alertLevel,
      }
    } else if (alertLevel === null) {
      collisionAlert.value = null
    }
    // 打点：危险红色、预警黄色、正常绿色
    const markers = arr.map(([id, latlng]) => {
      const t = tractorById.get(id)
      const near = collisionAlert.value?.id.startsWith(id)
      const color = near ? (collisionAlert.value?.level === 'danger' ? '#ff1744' : '#ffd600') : '#00e676'
      const icon = L.divIcon({ className: 'dev-ico', html: `<span class="dev-pin" style="background:${color}">🚜</span>`, iconSize: [24, 24], iconAnchor: [12, 12] })
      return L.marker(latlng, { icon })
        .bindTooltip(`${t?.name ?? id}｜移动作业中`)
        .bindPopup(deviceSinglePopup(t))
    })
    if (movingLayer.value) map.removeLayer(movingLayer.value)
    movingLayer.value = L.layerGroup(markers)
    if (visibleLayers.devices) movingLayer.value.addTo(map)
  } catch {
    // 移动层拉取失败不影响一张图主体
  }
}

function startMovingRefresh() {
  if (movingTimer) return
  movingTimer = setInterval(() => void loadMovingDevices(), 10_000)
}

function stopMovingRefresh() {
  if (movingTimer) clearInterval(movingTimer)
  movingTimer = undefined
}

const cropPalette = ['#00d4ff', '#f3c969', '#00e676', '#ff8a65', '#b388ff', '#69f0ae']
function cropColor(name: string | undefined, index: number): string {
  const table: Record<string, string> = { 大豆: '#00d4ff', 玉米: '#f3c969', 水稻: '#00e676', 小麦: '#ffd54f', 油菜: '#ff8a65', 蔬菜: '#69f0ae', 果树: '#b388ff', other: '#b388ff' }
  return table[name ?? 'other'] ?? (cropPalette[index % cropPalette.length] as string)
}

const layersIcon = icon('M12 2 2 8l10 6 10-6-10-6ZM2 14l10 6 10-6')

// ---------- 右上控制簇（消息 / 用户）——取代原外围顶栏 ----------
const unread = ref(0)
const userMenu = ref(false)
const userName = computed(() => userStore.userInfo?.name || userStore.userInfo?.username || '管理员')
let unreadTimer: ReturnType<typeof setInterval> | undefined
function refreshUnread() {
  if (!allowed('message:read')) return
  messageApi.getUnreadCount().then((r) => { unread.value = r.unread }).catch(() => { /* 服务不可用时保持上次计数 */ })
}
function handleCommand(cmd: string) {
  userMenu.value = false
  if (cmd === 'logout') { userStore.logout(); void router.push('/login') }
  else if (cmd === 'message') openPanel('/message', '消息中心')
}

// ---------- 地图工具（A1）：测距/测面 / 图幅导出 / 大屏投放 ----------
const measureTool = ref<InstanceType<typeof MapMeasure> | null>(null)
const measureMode = ref<MeasureMode | null>(null)
function onMeasure(mode: MeasureMode) {
  shapeEditor.value?.cancel()
  measureTool.value?.toggle(mode)
}

const exporting = ref(false)
async function onExportPng() {
  if (!map || exporting.value) return
  exporting.value = true
  const pending = ElMessage({ message: '正在合成当前视野图幅…', duration: 0 })
  try {
    const { withBasemap } = await exportMapPng(map, baseMapLabel.value)
    pending.close()
    if (withBasemap) ElMessage.success('图幅已导出 PNG（含底图影像与地块边界）')
    else ElMessage.warning('当前底图源不允许跨域读取，已导出矢量图幅（含边界/管线/设备）；换高清影像或天地图可含底图')
  } catch {
    pending.close()
    ElMessage.error('图幅导出失败，请重试')
  } finally {
    exporting.value = false
  }
}

// 大屏投放：隐菜单/面板/卡片，字号放大供投影；尽量连带浏览器全屏（被拒也不影响模式本身）
const bigScreen = ref(false)
function onBigScreenKey(e: KeyboardEvent) {
  if (e.key === 'Escape') exitBigScreen()
}
function enterBigScreen() {
  bigScreen.value = true
  openPanels.value = []
  activePanel.value = ''
  measureTool.value?.cancel()
  shapeEditor.value?.cancel()
  window.addEventListener('keydown', onBigScreenKey)
  document.documentElement.requestFullscreen?.().catch(() => { /* 全屏被拒时仅隐菜单放大字号 */ })
}
function exitBigScreen() {
  if (!bigScreen.value) return
  bigScreen.value = false
  window.removeEventListener('keydown', onBigScreenKey)
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => { /* 已不在全屏则忽略 */ })
}

onMounted(initMap)
onMounted(() => void loadPlots().then(() => loadDevices()))
onMounted(() => void loadZones())
onMounted(() => void loadLines())
onMounted(() => void loadWeather())
onMounted(() => { refreshUnread(); unreadTimer = setInterval(refreshUnread, 30000) })
onMounted(() => { void loadMovingDevices(); startMovingRefresh() })
onUnmounted(() => {
  window.removeEventListener('keydown', onBigScreenKey)
  mapHandle.value = null
  map?.remove()
  map = null
  if (unreadTimer) clearInterval(unreadTimer)
  stopMovingRefresh()
})
</script>

<style scoped lang="scss">
.cockpit { position: relative; width: 100%; height: 100%; overflow: hidden; background: #061026; color: #e8f5ff; font-family: "Microsoft YaHei", sans-serif; }
#tianditu-map { position: absolute; inset: 0; width: 100%; height: 100%; z-index: 1; }

/* 移动设备碰撞告警：底部条上方居中浮层；危险红色脉冲、预警黄色 */
.collision-alert {
  position: absolute;
  left: 50%;
  bottom: 120px;
  transform: translateX(-50%);
  z-index: 600;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-radius: 6px;
  font-size: 13px;
  white-space: nowrap;
  backdrop-filter: blur(8px);
}
.collision-alert.warning { background: rgba(255, 214, 0, .18); border: 1px solid #ffd600; color: #ffd600; }
.collision-alert.danger { background: rgba(255, 23, 68, .25); border: 1px solid #ff1744; color: #ff8a80; animation: collision-pulse 1s infinite; }
.collision-ico { font-size: 16px; }
.collision-estop {
  padding: 4px 12px;
  border: 1px solid #ff1744;
  border-radius: 4px;
  background: rgba(255, 23, 68, .35);
  color: #fff;
  font-size: 13px;
  cursor: pointer;
}
.collision-estop:hover { background: rgba(255, 23, 68, .55); }
@keyframes collision-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 23, 68, .5); }
  50% { box-shadow: 0 0 0 8px rgba(255, 23, 68, 0); }
}

/* 左侧功能菜单 */
.func-menu { position: absolute; top: 16px; left: 16px; bottom: 16px; z-index: 500; width: 216px; display: flex; flex-direction: column; background: rgba(6, 22, 42, .82); border: 1px solid rgba(0, 212, 255, .28); border-radius: 4px; backdrop-filter: blur(10px); transition: width .2s; }
.func-menu.collapsed { width: 46px; }
.func-menu__head { display: flex; align-items: center; gap: 8px; padding: 12px; border-bottom: 1px solid rgba(0, 212, 255, .2); }
.brand-dot { width: 12px; height: 12px; border-radius: 50%; background: #00d4ff; box-shadow: 0 0 10px #00d4ff; flex: none; }
.brand-title { font-size: 14px; font-weight: 600; color: #d6f4ff; white-space: nowrap; }
.collapse-btn { margin-left: auto; width: 20px; height: 20px; border: 1px solid rgba(0,212,255,.3); border-radius: 3px; background: rgba(0,98,133,.4); color: #bfe9ff; cursor: pointer; line-height: 1; }
.func-menu__body { flex: 1; overflow-y: auto; padding: 6px 0; }
.menu-group { padding: 4px 8px; }
.group-head { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 6px; border: 0; background: none; color: #00d4ff; cursor: pointer; font-size: 13px; font-weight: 600; }
.group-icon { display: inline-flex; }
.group-title { flex: 1; text-align: left; }
.group-caret { transition: transform .2s; font-size: 12px; color: #6ea7bd; }
.group-caret.open { transform: rotate(180deg); }
.group-items { padding: 2px 0 6px 10px; }
.menu-item { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px; border: 0; border-radius: 3px; background: none; color: #b6d2de; cursor: pointer; font-size: 12px; text-align: left; }
.menu-item:hover { background: rgba(0, 98, 133, .4); color: #fff; }
.menu-item.active { background: rgba(0, 98, 133, .55); color: #fff; }
.item-dot { width: 6px; height: 6px; border-radius: 50%; background: #4d7f92; flex: none; }
.swatch { width: 14px; height: 3px; border-radius: 2px; flex: none; }
.item-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.menu-row { display: flex; align-items: center; gap: 2px; }
.menu-row .menu-item { flex: 1; width: auto; min-width: 0; }
.menu-add { flex: none; width: 20px; height: 20px; padding: 0; border: 1px solid rgba(0,212,255,.3); border-radius: 3px; background: rgba(0,98,133,.35); color: #bfe9ff; cursor: pointer; font-size: 13px; line-height: 1; }
.menu-add:hover { background: rgba(0,150,199,.6); color: #fff; }
.menu-add.active { background: #00d4ff; border-color: #00d4ff; color: #04121f; }

/* 右上图层与图例：下移到控制簇与快捷入口簇之下，避免叠压 */
.layer-panel { position: absolute; top: 104px; right: 16px; z-index: 500; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.layer-toggle { display: flex; align-items: center; gap: 6px; padding: 7px 12px; border: 1px solid rgba(0,212,255,.34); border-radius: 3px; background: rgba(7,25,48,.86); color: #cdeeff; cursor: pointer; font-size: 12px; backdrop-filter: blur(8px); }
.layer-pop { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; background: rgba(6,22,42,.92); border: 1px solid rgba(0,212,255,.28); border-radius: 4px; }
.layer-opt { display: flex; align-items: center; gap: 8px; color: #b6d2de; font-size: 12px; cursor: pointer; }
.layer-opt input { accent-color: #00d4ff; }
.legend { display: flex; gap: 8px; }
.legend-chip { display: flex; align-items: center; gap: 5px; padding: 5px 9px; border: 1px solid rgba(0,212,255,.24); border-radius: 3px; background: rgba(7,25,48,.82); color: #cdeeff; cursor: pointer; font-size: 11px; }
.legend-chip i { width: 14px; height: 3px; border-radius: 2px; }
.legend-chip.off { opacity: .4; }

/* 底部居中底图切换 + 精确缩放条：共享组件暗色驾驶舱覆盖 */
:deep(.basemap-switch) { top: auto; right: auto; left: 50%; bottom: 16px; transform: translateX(-50%); background: rgba(7,25,48,.82); border-color: rgba(0,212,255,.24); backdrop-filter: blur(10px); }
:deep(.basemap-switch__chip) { color: #9fc3d3; }
:deep(.basemap-switch__chip:hover) { color: #cdeeff; }
:deep(.basemap-switch__chip--active) { background: rgba(0,212,255,.16); border: 1px solid rgba(0,212,255,.5); color: #7fe7ff; font-weight: 600; }
:deep(.basemap-switch__gear) { color: #9fc3d3; }
:deep(.basemap-switch__gear:hover) { background: rgba(0,212,255,.12); color: #7fe7ff; }
:deep(.basemap-switch__zoom) { border-top-color: rgba(0,212,255,.18); }
:deep(.basemap-switch__step) { background: transparent; border-color: rgba(0,212,255,.3); color: #9fc3d3; }
:deep(.basemap-switch__step:hover) { border-color: rgba(0,212,255,.6); color: #7fe7ff; }
:deep(.basemap-switch__slider) { background: linear-gradient(90deg, #00d4ff, #0077aa); }
:deep(.basemap-switch__slider::-webkit-slider-thumb) { background: #00d4ff; border-color: #071930; }
:deep(.basemap-switch__slider::-moz-range-thumb) { background: #00d4ff; border-color: #071930; }
:deep(.basemap-switch__level) { background: rgba(0,212,255,.14); color: #7fe7ff; }
:deep(.basemap-switch__level--over) { background: rgba(230,162,60,.18); color: #e6a23c; }
:deep(.basemap-switch__box) { background: transparent; border-color: rgba(0,212,255,.3); color: #9fc3d3; }
:deep(.basemap-switch__box--on) { background: rgba(0,212,255,.2); border-color: rgba(0,212,255,.6); color: #7fe7ff; }

/* 右下天气卡片 */
.weather-card { position: absolute; right: 16px; bottom: 16px; z-index: 500; display: flex; align-items: center; gap: 16px; padding: 14px 18px; background: rgba(6,22,42,.86); border: 1px solid rgba(0,212,255,.28); border-radius: 4px; backdrop-filter: blur(10px); }
.wx-main { text-align: center; min-width: 96px; }
.wx-date { color: #9fc3d3; font-size: 13px; }
.wx-week { margin-left: 6px; color: #00d4ff; }
.wx-temp { color: #fff; font-size: 30px; font-weight: 700; line-height: 1.2; font-variant-numeric: tabular-nums; }
.wx-temp small { font-size: 14px; color: #9fc3d3; }
.wx-cond { display: flex; align-items: center; justify-content: center; gap: 6px; color: #cdeeff; font-size: 13px; }
.wx-wind { color: #7c98a9; font-size: 11px; margin-top: 2px; }
.wx-empty { color: #9fc3d3; font-size: 13px; padding: 8px 4px; }
.wx-icon { display: inline-flex; color: #ffd54f; }
.wx-icon.sm { color: #ffd54f; }
.wx-strip { display: flex; gap: 14px; padding-left: 16px; border-left: 1px solid rgba(0,212,255,.2); }
.wx-day { display: flex; flex-direction: column; align-items: center; gap: 4px; color: #b6d2de; font-size: 12px; }
.wx-day-date { color: #7fa3b3; font-size: 11px; }
.wx-day-temp { color: #e9f4f6; }
.wx-realtime { color: #7fe7ff; font-size: 11px; margin-top: 4px; }
.wx-alert { position: absolute; top: -1px; right: -1px; display: flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 0 4px 0 6px; background: rgba(255, 71, 87, .92); color: #fff; font-size: 11px; font-weight: 600; }
.wx-alert-dot { width: 6px; height: 6px; border-radius: 50%; background: #fff; animation: wx-blink 1.1s infinite; }
@keyframes wx-blink { 0%, 100% { opacity: 1; } 50% { opacity: .3; } }

/* 左下状态条 */
.map-status { position: absolute; left: 248px; bottom: 16px; z-index: 500; display: flex; align-items: center; gap: 8px; padding: 6px 10px; color: #b6d2de; background: rgba(7,25,48,.8); border: 1px solid rgba(0,212,255,.24); font-size: 11px; }
.map-status i { width: 1px; height: 12px; background: rgba(255,255,255,.22); }
.status-dot { width: 7px; height: 7px; border-radius: 50%; background: #00e676; box-shadow: 0 0 8px #00e676; }

/* 右上控制簇（消息 / 用户） */
.ctl-cluster { position: absolute; top: 14px; right: 16px; z-index: 1000; display: flex; align-items: center; gap: 10px; }
.ctl-btn { position: relative; width: 34px; height: 34px; border: 1px solid rgba(0,212,255,.34); border-radius: 4px; background: rgba(7,25,48,.86); color: #cdeeff; cursor: pointer; font-size: 16px; display: flex; align-items: center; justify-content: center; }
.ctl-badge { position: absolute; top: -7px; right: -7px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: #ff4757; color: #fff; font-size: 10px; line-height: 16px; }
.ctl-user { position: relative; display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 10px; border: 1px solid rgba(0,212,255,.34); border-radius: 4px; background: rgba(7,25,48,.86); color: #cdeeff; cursor: pointer; font-size: 12px; }
.ctl-avatar { width: 22px; height: 22px; border-radius: 50%; background: #00d4ff; color: #04121f; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.ctl-caret { color: #6ea7bd; }
.ctl-menu { position: absolute; top: 38px; right: 0; display: flex; flex-direction: column; min-width: 110px; padding: 4px; background: rgba(6,22,42,.96); border: 1px solid rgba(0,212,255,.28); border-radius: 4px; }
.ctl-menu button { text-align: left; padding: 7px 10px; border: 0; background: none; color: #cdeeff; cursor: pointer; font-size: 12px; border-radius: 3px; }
.ctl-menu button:hover { background: rgba(0,98,133,.5); }
.ctl-menu button.danger { color: #ff8a65; }

/* 快捷入口簇（A2）：控制簇下方一行，高频业务一键直达 */
.quick-cluster { position: absolute; top: 58px; right: 16px; z-index: 950; display: flex; align-items: center; gap: 8px; }
.quick-btn { display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border: 1px solid rgba(0,212,255,.34); border-radius: 4px; background: rgba(7,25,48,.86); color: #cdeeff; cursor: pointer; font-size: 12px; backdrop-filter: blur(8px); white-space: nowrap; }
.quick-btn:hover { border-color: rgba(0,212,255,.7); background: rgba(0,98,133,.55); color: #fff; }
.quick-btn.active { border-color: #00d4ff; background: rgba(0,212,255,.2); color: #7fe7ff; font-weight: 600; }
.quick-ico { display: inline-flex; color: #00d4ff; }

/* 大屏投放（A1）：菜单/面板/卡片已隐，字号放大供投影；退出钮常驻右上 */
.bigscreen-exit { position: absolute; top: 14px; right: 16px; z-index: 1100; padding: 7px 14px; border: 1px solid rgba(0,212,255,.4); border-radius: 4px; background: rgba(7,25,48,.7); color: #cdeeff; cursor: pointer; font-size: 13px; opacity: .55; }
.bigscreen-exit:hover { opacity: 1; background: rgba(0,98,133,.6); }
.cockpit.bigscreen .map-status { left: 16px; font-size: 14px; padding: 8px 14px; }
.cockpit.bigscreen :deep(.leaflet-tooltip) { font-size: 14px; }
.cockpit.bigscreen :deep(.leaflet-popup-content) { font-size: 14px; }
.cockpit.bigscreen :deep(.shape-pop-h), .cockpit.bigscreen :deep(.dev-pop-h) { font-size: 16px; }
.cockpit.bigscreen :deep(.shape-pop-m) { font-size: 13px; }
.cockpit.bigscreen :deep(.shape-pop-btn) { font-size: 13px; padding: 6px 12px; }
.cockpit.bigscreen :deep(.dev-pin) { width: 28px; height: 28px; font-size: 14px; }
.cockpit.bigscreen :deep(.dev-row) { font-size: 14px; }
.cockpit.bigscreen :deep(.measure-tip) { font-size: 15px; }

/* 地图内浮层面板 */
.map-panel { position: absolute; top: 56px; right: 16px; bottom: 16px; z-index: 900; width: min(920px, 62vw); display: flex; flex-direction: column; background: rgba(6,22,42,.96); border: 1px solid rgba(0,212,255,.3); border-radius: 6px; box-shadow: 0 12px 40px rgba(0,0,0,.45); overflow: hidden; }
.map-panel.max { left: 248px; width: auto; }
.panel-tabs { display: flex; align-items: stretch; gap: 2px; padding: 6px 6px 0; background: rgba(4,16,31,.9); border-bottom: 1px solid rgba(0,212,255,.24); overflow-x: auto; }
.panel-tab { display: flex; align-items: center; gap: 6px; padding: 7px 12px; border: 0; border-radius: 4px 4px 0 0; background: rgba(255,255,255,.05); color: #9fc3d3; cursor: pointer; font-size: 12px; white-space: nowrap; }
.panel-tab.active { background: #f0f2f5; color: #1f2d3d; }
.tab-x { color: inherit; opacity: .6; font-size: 14px; }
.tab-x:hover { opacity: 1; }
.panel-actions { margin-left: auto; display: flex; align-items: center; gap: 6px; padding: 0 4px; }
.panel-act { padding: 5px 8px; border: 1px solid rgba(0,212,255,.28); border-radius: 3px; background: rgba(0,98,133,.35); color: #cdeeff; cursor: pointer; font-size: 11px; white-space: nowrap; }
.panel-act.close { color: #ff8a65; }
.panel-body { flex: 1; overflow: auto; background: #f0f2f5; color: #1f2d3d; }
.panel-body > * { min-height: 100%; }

:deep(.dev-ico) { background: none; border: 0; }
:deep(.shape-pop) { min-width: 180px; }
:deep(.shape-pop-h) { color: #00d4ff; font-size: 13px; font-weight: 600; }
:deep(.shape-pop-m) { margin-top: 4px; color: #9fc3d3; font-size: 11px; }
:deep(.shape-pop-actions) { display: flex; gap: 6px; margin-top: 10px; }
:deep(.shape-pop-btn) { padding: 4px 10px; border: 1px solid rgba(0,212,255,.4); border-radius: 3px; background: rgba(0,98,133,.4); color: #cdeeff; cursor: pointer; font-size: 11px; }
:deep(.shape-pop-btn:hover) { background: rgba(0,150,199,.6); color: #fff; }
:deep(.shape-pop-btn.danger) { border-color: rgba(255,138,101,.5); background: rgba(255,71,87,.16); color: #ff8a65; }
:deep(.shape-pop-btn.danger:hover) { background: rgba(255,71,87,.32); color: #fff; }
:deep(.dev-pin) { display: flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; color: #04121f; font-size: 12px; font-weight: 700; box-shadow: 0 0 8px rgba(0,0,0,.5); border: 2px solid rgba(255,255,255,.7); }
:deep(.leaflet-control-zoom) { margin: 16px 16px 0 0; border: 0; }
:deep(.leaflet-control-zoom a) { color: #b9e6ef; background: rgba(7,25,48,.85); border-color: rgba(0,212,255,.25); }
:deep(.leaflet-popup-content-wrapper), :deep(.leaflet-popup-tip) { color: #dff4f8; background: #0b2943; }
:deep(.leaflet-popup-content) { margin: 10px 13px; font-size: 12px; line-height: 1.7; }
:deep(.leaflet-popup-content strong) { color: #00d4ff; }
:deep(.dev-pop) { min-width: 150px; max-height: 220px; overflow: auto; }
:deep(.dev-pop-h) { color: #00d4ff; font-weight: 600; font-size: 13px; margin-bottom: 8px; }
:deep(.dev-row) { display: flex; align-items: center; gap: 7px; padding: 3px 0; font-size: 12px; color: #cfe6f0; }
:deep(.dev-st) { width: 7px; height: 7px; border-radius: 50%; flex: none; }
:deep(.dev-st.on) { background: #00e676; box-shadow: 0 0 6px #00e676; }
:deep(.dev-st.off) { background: #ff8a65; }
:deep(.dev-more) { padding-top: 5px; color: #7c98a9; font-size: 11px; }

@media (min-width: 1600px) {
  .func-menu { width: 244px; }
  .group-head { font-size: 14px; }
  .menu-item { font-size: 13px; padding: 9px 8px; }
  .wx-temp { font-size: 34px; }
  .map-status { left: 276px; }
  .map-panel { width: min(1100px, 66vw); }
  .map-panel.max { left: 276px; }
}
@media (max-width: 900px) {
  .func-menu { width: 180px; }
  .map-status { left: 200px; }
  .basemap-switch { bottom: 52px; }
  .wx-strip { display: none; }
  .map-panel { width: auto; left: 210px; }
  .map-panel.max { left: 200px; }
  .ctl-name { display: none; }
  .quick-btn { padding: 0 8px; }
  .quick-btn span:last-child { display: none; }
}
@media (max-width: 640px) {
  .func-menu { top: 10px; left: 10px; bottom: auto; max-height: 46%; width: 158px; }
  .func-menu.collapsed { width: 42px; }
  .layer-panel { top: 96px; right: 10px; }
  .quick-cluster { top: 52px; right: 10px; gap: 6px; }
  .weather-card { right: 10px; bottom: 10px; left: 10px; justify-content: space-between; }
  .basemap-switch { bottom: 122px; }
  .map-status { display: none; }
  .cockpit.drawing .weather-card { display: none; }
  .map-panel { top: 48px; left: 172px; right: 8px; bottom: 8px; width: auto; }
  .map-panel.max { left: 12px; }
  .ctl-name { display: none; }
}
</style>