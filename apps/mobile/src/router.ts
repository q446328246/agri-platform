import { createRouter, createWebHashHistory } from 'vue-router'
import { session } from './auth'

/** hash 路由：/m/ 子路径部署刷新不依赖服务端回落 */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/cockpit' },
    { path: '/login', component: () => import('./views/Login.vue') },
    { path: '/cockpit', component: () => import('./views/Cockpit.vue'), meta: { title: '驾驶舱' } },
    { path: '/patrol', component: () => import('./views/Patrol.vue'), meta: { title: '巡田' } },
    { path: '/tasks', component: () => import('./views/Tasks.vue'), meta: { title: '任务回执' } },
    { path: '/devices', component: () => import('./views/Devices.vue'), meta: { title: '设备' } },
    { path: '/more', component: () => import('./views/More.vue'), meta: { title: '更多' } },
    { path: '/plots', component: () => import('./views/Plots.vue'), meta: { title: '地块档案' } },
    { path: '/plots/:code', component: () => import('./views/PlotDetail.vue'), meta: { title: '地块详情' } },
    { path: '/messages', component: () => import('./views/Messages.vue'), meta: { title: '消息中心' } },
    { path: '/weather', component: () => import('./views/Weather.vue'), meta: { title: '气象服务' } },
    { path: '/commands', component: () => import('./views/Commands.vue'), meta: { title: '控制指令' } },
    { path: '/tractor', component: () => import('./views/Tractor.vue'), meta: { title: '拖拉机作业' } },
    { path: '/ask', component: () => import('./views/Ask.vue'), meta: { title: '智能问答' } },
    { path: '/knowledge', component: () => import('./views/Knowledge.vue'), meta: { title: '农艺知识库' } },
    { path: '/predictions', component: () => import('./views/Prediction.vue'), meta: { title: '预测预警' } },
    { path: '/prescriptions', component: () => import('./views/Prescriptions.vue'), meta: { title: '处方台账' } },
    { path: '/finance', component: () => import('./views/Finance.vue'), meta: { title: '投入产出' } },
    { path: '/agro', component: () => import('./views/Agro.vue'), meta: { title: '四情监控' } },
    { path: '/device-monitor', component: () => import('./views/Monitor.vue'), meta: { title: '实时监控' } },
    { path: '/irrigation', component: () => import('./views/Irrigation.vue'), meta: { title: '水肥灌溉' } },
    { path: '/video', component: () => import('./views/Video.vue'), meta: { title: '视频监控' } },
    { path: '/zones', component: () => import('./views/Zone.vue'), meta: { title: '片区管理' } },
    { path: '/seasons', component: () => import('./views/Season.vue'), meta: { title: '种植季档案' } },
    { path: '/navigation', component: () => import('./views/Navigation.vue'), meta: { title: '田间导航' } },
    { path: '/trace', component: () => import('./views/Trace.vue'), meta: { title: '生产溯源' } },
    { path: '/system', component: () => import('./views/System.vue'), meta: { title: '系统管理' } },
    { path: '/:pathMatch(.*)*', redirect: '/cockpit' }
  ]
})

router.beforeEach((to) => {
  if (!session.user && to.path !== '/login') return '/login'
  if (session.user && to.path === '/login') return '/cockpit'
  return true
})

export default router