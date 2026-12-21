<template>
  <div class="m-page">
    <div class="m-card">
      <div class="m-card__title">更多功能</div>
      <div v-if="!modules.length" class="m-empty">当前账号暂无可用的更多模块</div>
      <div v-else class="m-modules">
        <button v-for="item in modules" :key="item.path" class="m-module" @click="router.push(item.path)">
          <span v-if="item.badge > 0" class="m-module__badge">{{ item.badge > 99 ? '99+' : item.badge }}</span>
          <span class="m-module__icon">{{ item.icon }}</span>
          {{ item.label }}
        </button>
      </div>
    </div>

    <div class="m-card">
      <div class="m-card__title">当前账号</div>
      <div class="m-detail-grid">
        <div class="m-detail-grid__item">姓名<strong>{{ session.user?.name || session.user?.username || '—' }}</strong></div>
        <div class="m-detail-grid__item">角色<strong>{{ roleText }}</strong></div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { hasPerm, session } from '../auth'

const router = useRouter()
const unread = ref(0)

interface ModuleEntry {
  path: string
  label: string
  icon: string
  perm?: string
  perms?: string[]
}

const MODULES: ModuleEntry[] = [
  { path: '/plots', label: '地块档案', icon: '🗺️', perm: 'plot:read' },
  { path: '/agro', label: '四情监控', icon: '🐛', perm: 'telemetry:read' },
  { path: '/device-monitor', label: '实时监控', icon: '📈', perm: 'device:read' },
  { path: '/irrigation', label: '水肥灌溉', icon: '💧', perms: ['device:read', 'device:control'] },
  { path: '/video', label: '视频监控', icon: '📹', perm: 'device:read' },
  { path: '/zones', label: '片区管理', icon: '🧩', perm: 'plot:read' },
  { path: '/seasons', label: '种植季档案', icon: '🌱', perm: 'plot:read' },
  { path: '/navigation', label: '田间导航', icon: '🧭', perm: 'operation:read' },
  { path: '/messages', label: '消息中心', icon: '✉️', perm: 'message:read' },
  { path: '/weather', label: '气象服务', icon: '⛅', perm: 'weather:read' },
  { path: '/commands', label: '控制指令', icon: '🎛️', perm: 'device:read' },
  { path: '/tractor', label: '拖拉机作业', icon: '🚜', perm: 'tractor:read' },
  { path: '/ask', label: '智能问答', icon: '💬', perm: 'decision:read' },
  { path: '/knowledge', label: '农艺知识库', icon: '📚', perm: 'decision:read' },
  { path: '/predictions', label: '预测预警', icon: '📈', perm: 'decision:read' },
  { path: '/prescriptions', label: '处方台账', icon: '🧾', perm: 'decision:read' },
  { path: '/finance', label: '投入产出', icon: '💰', perm: 'finance:read' },
  { path: '/trace', label: '生产溯源', icon: '🏷️', perm: 'trace:read' },
  { path: '/system?tab=user', label: '用户管理', icon: '👤', perm: 'system:user' },
  { path: '/system?tab=role', label: '角色管理', icon: '🛡️', perm: 'system:role' },
  { path: '/system?tab=backup', label: '系统备份', icon: '💾', perm: 'system:backup' },
  { path: '/system?tab=data', label: '数据目录', icon: '🗂️', perm: 'system:data' },
  { path: '/system?tab=monitor', label: '运维监控', icon: '🩺', perm: 'system:monitor' }
]

const modules = computed(() => MODULES
  .filter((item) => (item.perms ? item.perms.every((perm) => hasPerm(perm)) : Boolean(item.perm && hasPerm(item.perm))))
  .map((item) => ({ ...item, badge: item.path === '/messages' ? unread.value : 0 })))
const roleText = computed(() => session.user?.roles.join('、') || '—')

onMounted(async () => {
  if (!hasPerm('message:read')) return
  try {
    const result = await api.messageUnread()
    unread.value = result.unread
  } catch {
    // 角标失败不影响模块入口
  }
})
</script>
