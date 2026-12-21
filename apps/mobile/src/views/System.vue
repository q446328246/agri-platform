<template>
  <div class="m-page">
    <div v-if="!tabs.length" class="m-card">
      <div class="m-empty">当前账号无系统管理权限</div>
    </div>

    <template v-else>
      <div class="m-chips">
        <button v-for="tab in tabs" :key="tab.value" class="m-chip" :class="{ active: activeTab === tab.value }" @click="activeTab = tab.value">
          {{ tab.label }}
        </button>
      </div>

      <!-- 用户 -->
      <template v-if="activeTab === 'user'">
        <div class="m-card">
          <div class="m-card__title">
            用户（{{ users.length }}）
            <button class="m-link" @click="createVisible = !createVisible">{{ createVisible ? '收起' : '新建用户' }}</button>
          </div>
          <div style="display: flex; gap: 8px">
            <input v-model.trim="userKeyword" class="m-input" placeholder="搜索用户名/姓名" @keyup.enter="loadUsers" />
            <button class="m-btn m-btn--ghost m-btn--small" :disabled="userLoading" @click="loadUsers">{{ userLoading ? '查询中…' : '查询' }}</button>
          </div>

          <div v-if="createVisible" class="m-detail-block" style="margin-top: 10px">
            <div style="display: flex; gap: 8px">
              <div class="m-field" style="flex: 1">
                <label class="m-field__label">用户名</label>
                <input v-model.trim="createForm.username" class="m-input" />
              </div>
              <div class="m-field" style="flex: 1">
                <label class="m-field__label">姓名</label>
                <input v-model.trim="createForm.name" class="m-input" />
              </div>
            </div>
            <div class="m-field">
              <label class="m-field__label">手机号（选填）</label>
              <input v-model.trim="createForm.phone" class="m-input" type="tel" />
            </div>
            <div class="m-field">
              <label class="m-field__label">初始密码（留空自动生成）</label>
              <input v-model="createForm.password" class="m-input" type="password" placeholder="6~32 位，含字母与数字" />
            </div>
            <div class="m-field">
              <label class="m-field__label">角色</label>
              <div v-if="rolesCatalog.length" class="m-role-list">
                <button v-for="role in rolesCatalog" :key="role.code" class="m-role-chip" :class="{ active: createRoles.includes(role.code) }" @click="toggleRole(createRoles, role.code)">
                  {{ role.name }}
                </button>
              </div>
              <input v-else v-model.trim="createRoleText" class="m-input" placeholder="角色编码，逗号分隔" />
            </div>
            <div class="m-field">
              <label class="m-field__label">状态</label>
              <select v-model="createForm.status" class="m-select">
                <option value="ACTIVE">启用</option>
                <option value="DISABLED">停用</option>
              </select>
            </div>
            <button class="m-btn m-btn--block" :disabled="creatingUser" @click="createUser">{{ creatingUser ? '创建中…' : '创建用户' }}</button>
          </div>

          <div v-if="userLoading && !users.length" class="m-loading">加载中…</div>
          <div v-else-if="!users.length" class="m-empty">暂无用户</div>
          <div v-for="user in users" :key="user.id" class="m-item m-item--tap" @click="openUser(user)">
            <div class="m-item__head">
              <span class="m-item__title">{{ user.name }}（{{ user.username }}）</span>
              <span class="m-tag" :class="user.status === 'ACTIVE' ? 'm-tag--green' : 'm-tag--gray'">{{ user.status === 'ACTIVE' ? '启用' : '停用' }}</span>
            </div>
            <div class="m-item__meta">{{ user.roles.join('、') || '未分配角色' }}{{ user.phone ? ` · ${user.phone}` : '' }}</div>
          </div>
        </div>

        <div v-if="editingUser" class="m-sheet-mask" @click.self="editingUser = null">
          <div class="m-sheet">
            <div class="m-sheet__title">
              {{ editingUser.username }}
              <button class="m-sheet__close" @click="editingUser = null">✕</button>
            </div>
            <div class="m-detail-block">
              <div class="m-field">
                <label class="m-field__label">姓名</label>
                <input v-model.trim="editUserForm.name" class="m-input" />
              </div>
              <div class="m-field">
                <label class="m-field__label">手机号</label>
                <input v-model.trim="editUserForm.phone" class="m-input" type="tel" />
              </div>
              <div class="m-field">
                <label class="m-field__label">角色</label>
                <div v-if="rolesCatalog.length" class="m-role-list">
                  <button v-for="role in rolesCatalog" :key="role.code" class="m-role-chip" :class="{ active: editRoles.includes(role.code) }" @click="toggleRole(editRoles, role.code)">
                    {{ role.name }}
                  </button>
                </div>
                <input v-else v-model.trim="editRoleText" class="m-input" placeholder="角色编码，逗号分隔" />
              </div>
              <div class="m-field">
                <label class="m-field__label">状态</label>
                <select v-model="editUserForm.status" class="m-select">
                  <option value="ACTIVE">启用</option>
                  <option value="DISABLED">停用</option>
                </select>
              </div>
            </div>
            <div class="m-actions">
              <button class="m-btn" :disabled="savingUser" @click="saveUser">{{ savingUser ? '保存中…' : '保存' }}</button>
              <button class="m-btn m-btn--ghost" @click="resetPassword">重置密码</button>
            </div>
            <button v-if="canDeleteUser" class="m-btn m-btn--danger m-btn--block" style="margin-top: 8px" :disabled="deletingUser" @click="deleteUser">{{ deletingUser ? '删除中…' : '删除用户' }}</button>
          </div>
        </div>
      </template>

      <!-- 角色 -->
      <template v-else-if="activeTab === 'role'">
        <div class="m-card">
          <div class="m-card__title">
            角色（{{ roles.length }}）
            <button class="m-link" :disabled="roleLoading" @click="loadRoles">{{ roleLoading ? '刷新中…' : '刷新' }}</button>
          </div>
          <div v-if="roleLoading && !roles.length" class="m-loading">加载中…</div>
          <div v-else-if="!roles.length" class="m-empty">暂无角色</div>
          <div v-for="role in roles" :key="role.code" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ role.name }}</span>
              <span class="m-tag" :class="role.status === 'ACTIVE' ? 'm-tag--green' : 'm-tag--gray'">{{ role.status === 'ACTIVE' ? '启用' : '停用' }}</span>
            </div>
            <div class="m-item__meta">{{ role.code }} · {{ role.permissions.length }} 项权限</div>
            <div v-if="role.description" class="m-item__detail">{{ role.description }}</div>
            <div class="m-item__detail" style="word-break: break-all">{{ role.permissions.join('、') }}</div>
          </div>
          <p class="m-muted" style="margin-top: 8px">移动端仅支持查看角色；角色权限调整请在桌面端完成。</p>
        </div>
      </template>

      <!-- 备份 -->
      <template v-else-if="activeTab === 'backup'">
        <div class="m-card">
          <div class="m-card__title">运行备份</div>
          <label class="m-check"><input v-model="backupOptions.dbOnly" type="checkbox" :disabled="backupOptions.codeOnly" />仅数据库</label>
          <label class="m-check"><input v-model="backupOptions.codeOnly" type="checkbox" :disabled="backupOptions.dbOnly" />仅代码</label>
          <label class="m-check"><input v-model="backupOptions.includeSecrets" type="checkbox" />包含密钥文件</label>
          <div class="m-field">
            <label class="m-field__label">保留份数</label>
            <input v-model.number="backupOptions.keep" class="m-input" type="number" min="1" max="100" />
          </div>
          <button class="m-btn m-btn--block" :disabled="backingUp" @click="runBackup">{{ backingUp ? '执行中…' : '立即备份' }}</button>
          <div v-if="lastBackup" class="m-detail-block" style="margin-top: 10px">
            退出码 {{ lastBackup.exitCode }}
            <pre v-if="lastBackup.stdout" class="m-pre">{{ lastBackup.stdout }}</pre>
            <pre v-if="lastBackup.stderr" class="m-pre" style="color: #b91c1c">{{ lastBackup.stderr }}</pre>
          </div>
        </div>

        <div class="m-card">
          <div class="m-card__title">
            备份记录（{{ backups.length }}）
            <button class="m-link" :disabled="backupLoading" @click="loadBackups">{{ backupLoading ? '刷新中…' : '刷新' }}</button>
          </div>
          <div v-if="backupLoading && !backups.length" class="m-loading">加载中…</div>
          <div v-else-if="!backups.length" class="m-empty">暂无备份记录</div>
          <div v-for="backup in backups" :key="backup.id" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ backup.tag || backup.id }}</span>
              <span v-if="backup.dirty" class="m-tag m-tag--amber">脏工作区</span>
            </div>
            <div class="m-item__meta">
              {{ shortTime(backup.createdAt) }} · {{ backup.host }} · {{ backup.branch }}@{{ backup.commit }}
            </div>
            <div class="m-item__meta">
              {{ backup.codeMode }} · {{ backup.parts.length }} 个分片
              <template v-if="backup.database"> · 库 {{ backup.database.name }}{{ backup.database.sizeBytes ? `（${formatBytes(backup.database.sizeBytes)}）` : '' }}</template>
            </div>
            <div class="m-actions">
              <button v-if="backup.database" class="m-btn m-btn--ghost m-btn--small" @click="restoreBackup(backup, 'db')">恢复数据库</button>
              <button class="m-btn m-btn--ghost m-btn--small" @click="restoreBackup(backup, 'code')">恢复代码</button>
              <button class="m-btn m-btn--danger m-btn--small" @click="deleteBackup(backup)">删除</button>
            </div>
          </div>
        </div>
      </template>

      <!-- 数据目录 -->
      <template v-else-if="activeTab === 'data'">
        <div class="m-card">
          <div class="m-card__title">
            {{ selectedAsset ? `数据字典 · ${selectedAsset.name}` : '数据资产目录' }}
            <button v-if="selectedAsset" class="m-link" @click="selectedAsset = null; dictionary = []">返回资产</button>
          </div>
          <template v-if="!selectedAsset">
            <div style="display: flex; gap: 8px">
              <input v-model.trim="assetKeyword" class="m-input" placeholder="搜索资产名称/编码" @keyup.enter="loadAssets" />
              <button class="m-btn m-btn--ghost m-btn--small" :disabled="assetLoading" @click="loadAssets">{{ assetLoading ? '查询中…' : '查询' }}</button>
            </div>
            <div class="m-chips">
              <button v-for="option in ASSET_CATEGORY_OPTIONS" :key="option.value" class="m-chip" :class="{ active: assetCategory === option.value }" @click="assetCategory = option.value; loadAssets()">
                {{ option.label }}
              </button>
            </div>
            <div v-if="assetLoading && !assets.length" class="m-loading">加载中…</div>
            <div v-else-if="!assets.length" class="m-empty">暂无数据资产</div>
            <div v-for="asset in assets" :key="asset.code" class="m-item m-item--tap" @click="openDictionary(asset)">
              <div class="m-item__head">
                <span class="m-item__title">{{ asset.name }}</span>
                <span class="m-tag m-tag--blue">{{ dataAssetCategoryLabel(asset.category) }}</span>
              </div>
              <div class="m-item__meta">{{ asset.code }}{{ asset.sourceService ? ` · ${asset.sourceService}` : '' }}{{ asset.updateFrequency ? ` · ${asset.updateFrequency}` : '' }}</div>
              <div v-if="asset.description" class="m-item__detail">{{ asset.description }}</div>
            </div>
          </template>
          <template v-else>
            <div style="display: flex; gap: 8px">
              <input v-model.trim="dictionaryKeyword" class="m-input" placeholder="搜索指标/标签" @keyup.enter="loadDictionary" />
              <button class="m-btn m-btn--ghost m-btn--small" :disabled="dictionaryLoading" @click="loadDictionary">{{ dictionaryLoading ? '查询中…' : '查询' }}</button>
            </div>
            <div v-if="dictionaryLoading && !dictionary.length" class="m-loading">加载中…</div>
            <div v-else-if="!dictionary.length" class="m-empty">暂无字典条目</div>
            <div v-for="entry in dictionary" :key="entry.id" class="m-item">
              <div class="m-item__head">
                <span class="m-item__title">{{ entry.label }}</span>
                <span v-if="entry.unit" class="m-tag m-tag--gray">{{ entry.unit }}</span>
              </div>
              <div class="m-item__meta">{{ entry.metricKey }}{{ entry.dataType ? ` · ${entry.dataType}` : '' }}{{ entry.source ? ` · ${entry.source}` : '' }}</div>
              <div v-if="entry.definition" class="m-item__detail">{{ entry.definition }}</div>
            </div>
          </template>
        </div>
      </template>

      <!-- 运维监控 -->
      <template v-else-if="activeTab === 'monitor'">
        <div class="m-card">
          <div class="m-card__title">
            服务状态（{{ statuses.length }}）
            <button class="m-link" :disabled="monitorLoading" @click="runMonitorCheck">{{ monitorLoading ? '检测中…' : '立即检测' }}</button>
          </div>
          <div v-if="monitorLoading && !statuses.length" class="m-loading">加载中…</div>
          <div v-else-if="!statuses.length" class="m-empty">暂无监控数据</div>
          <div v-for="status in statuses" :key="status.target" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ status.label }}</span>
              <span class="m-tag" :class="status.status === 'UP' ? 'm-tag--green' : status.status === 'DOWN' ? 'm-tag--red' : 'm-tag--gray'">{{ monitorStatusLabel(status.status) }}</span>
            </div>
            <div class="m-item__meta">
              {{ status.target }} · {{ status.kind === 'SERVICE' ? '服务' : '基础设施' }}
              <template v-if="typeof status.latencyMs === 'number'"> · {{ status.latencyMs }} ms</template>
              <template v-if="status.consecutiveFailures > 0"> · 连续失败 {{ status.consecutiveFailures }} 次</template>
            </div>
            <div v-if="status.lastError" class="m-item__detail" style="color: #b91c1c">{{ status.lastError }}</div>
          </div>
        </div>

        <div class="m-card">
          <div class="m-card__title">监控规则</div>
          <div v-if="!rules.length" class="m-empty">暂无规则</div>
          <div v-for="rule in rules" :key="rule.id" class="m-detail-block">
            <div class="m-item__head">
              <span class="m-item__title">{{ rule.kind }}</span>
              <label class="m-check" style="min-height: auto">
                <input v-model="rule.enabled" type="checkbox" @change="toggleRule(rule)" />
                启用
              </label>
            </div>
            <div style="display: flex; gap: 8px; margin-top: 6px">
              <div class="m-field" style="flex: 1; margin-bottom: 0">
                <label class="m-field__label">超时阈值（ms）</label>
                <input v-model.number="rule.thresholdMs" class="m-input" type="number" min="100" step="100" />
              </div>
              <div class="m-field" style="flex: 1; margin-bottom: 0">
                <label class="m-field__label">连续次数</label>
                <input v-model.number="rule.consecutive" class="m-input" type="number" min="1" max="10" />
              </div>
            </div>
            <button class="m-btn m-btn--ghost m-btn--small" style="margin-top: 6px" @click="saveRule(rule)">保存规则</button>
          </div>
        </div>

        <div class="m-card">
          <div class="m-card__title">
            告警（{{ alerts.length }}）
            <button class="m-link" @click="alertStatus = alertStatus === 'FIRING' ? 'RESOLVED' : 'FIRING'; loadAlerts()">
              {{ alertStatus === 'FIRING' ? '查看已恢复' : '查看告警中' }}
            </button>
          </div>
          <div v-if="!alerts.length" class="m-empty">暂无告警</div>
          <div v-for="alert in alerts" :key="alert.id" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ alert.target }}</span>
              <span class="m-tag" :class="alert.status === 'FIRING' ? 'm-tag--red' : 'm-tag--green'">{{ alert.status === 'FIRING' ? '告警中' : '已恢复' }}</span>
            </div>
            <div class="m-item__meta">{{ alert.level }} · {{ alert.kind }} · {{ shortTime(alert.firedAt) }}</div>
            <div class="m-item__detail">{{ alert.message }}</div>
          </div>
        </div>

        <div class="m-card">
          <div class="m-card__title">
            事件死信（{{ deadLetters.length }}）
            <button class="m-link" @click="deadLetterStatus = deadLetterStatus === 'PENDING' ? 'REPLAYED' : 'PENDING'; loadDeadLetters()">
              {{ deadLetterStatus === 'PENDING' ? '查看已重放' : '查看待处理' }}
            </button>
          </div>
          <div v-if="!deadLetters.length" class="m-empty">暂无死信</div>
          <div v-for="letter in deadLetters" :key="letter.id" class="m-item">
            <div class="m-item__head">
              <span class="m-item__title">{{ letter.event.topic }}</span>
              <span class="m-tag m-tag--amber">{{ deadLetterStatusLabel(letter.status) }}</span>
            </div>
            <div class="m-item__meta">{{ letter.consumerGroup }} · 重试 {{ letter.attempts }} 次 · {{ shortTime(letter.createdAt) }}</div>
            <div class="m-item__detail" style="color: #b91c1c">{{ letter.errorMessage }}</div>
            <button class="m-btn m-btn--ghost m-btn--small" style="margin-top: 6px" :disabled="letter.status === 'REPLAY_REQUESTED'" @click="replayDeadLetter(letter.id)">请求重放</button>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { api, shortTime, showToast } from '../api'
import { hasPerm, session } from '../auth'
import { dataAssetCategoryLabel, deadLetterStatusLabel, monitorStatusLabel } from '../labels'
import type {
  BackupRecord,
  BackupRunResult,
  DataAsset,
  DataDictionaryEntry,
  DeadLetterRecord,
  DeadLetterStatus,
  MonitorAlert,
  MonitorRule,
  MonitorServiceStatus,
  PlatformRole,
  SystemUser
} from '../types'

interface TabDef { value: string; label: string; perm: string }

const ALL_TABS: TabDef[] = [
  { value: 'user', label: '用户', perm: 'system:user' },
  { value: 'role', label: '角色', perm: 'system:role' },
  { value: 'backup', label: '备份', perm: 'system:backup' },
  { value: 'data', label: '数据目录', perm: 'system:data' },
  { value: 'monitor', label: '运维监控', perm: 'system:monitor' }
]

const tabs = computed(() => ALL_TABS.filter((tab) => hasPerm(tab.perm)))
const route = useRoute()
const queryTab = String(route.query.tab ?? '')
const activeTab = ref(tabs.value.some((tab) => tab.value === queryTab) ? queryTab : tabs.value[0]?.value ?? '')

// 同一路由只变 query 时组件不会重建，需跟随 ?tab= 切换
watch(() => route.query.tab, (value) => {
  const next = String(value ?? '')
  if (tabs.value.some((tab) => tab.value === next)) activeTab.value = next
})

// 用户
const users = ref<SystemUser[]>([])
const userKeyword = ref('')
const userLoading = ref(false)
const createVisible = ref(false)
const creatingUser = ref(false)
const createForm = reactive({ username: '', name: '', phone: '', password: '', status: 'ACTIVE' as 'ACTIVE' | 'DISABLED' })
const createRoles = ref<string[]>([])
const createRoleText = ref('')
const rolesCatalog = ref<PlatformRole[]>([])
const editingUser = ref<SystemUser | null>(null)
const editUserForm = reactive({ name: '', phone: '', status: 'ACTIVE' as 'ACTIVE' | 'DISABLED' })
const editRoles = ref<string[]>([])
const editRoleText = ref('')
const savingUser = ref(false)
const deletingUser = ref(false)
const canDeleteUser = computed(() => {
  const user = editingUser.value
  if (!user) return false
  return user.username !== 'admin' && user.id !== session.user?.id
})

// 角色
const roles = ref<PlatformRole[]>([])
const roleLoading = ref(false)

// 备份
const backups = ref<BackupRecord[]>([])
const backupLoading = ref(false)
const backingUp = ref(false)
const lastBackup = ref<BackupRunResult | null>(null)
const backupOptions = reactive({ dbOnly: false, codeOnly: false, includeSecrets: false, keep: 5 })

// 数据目录
const ASSET_CATEGORY_OPTIONS: Array<{ value: '' | DataAsset['category']; label: string }> = [
  { value: '', label: '全部' },
  { value: 'SPATIAL', label: '空间数据' },
  { value: 'DEVICE', label: '设备数据' },
  { value: 'TELEMETRY', label: '遥测数据' },
  { value: 'BUSINESS', label: '业务数据' },
  { value: 'STATS', label: '统计数据' }
]
const assets = ref<DataAsset[]>([])
const assetKeyword = ref('')
const assetCategory = ref<'' | DataAsset['category']>('')
const assetLoading = ref(false)
const selectedAsset = ref<DataAsset | null>(null)
const dictionary = ref<DataDictionaryEntry[]>([])
const dictionaryKeyword = ref('')
const dictionaryLoading = ref(false)

// 运维监控
const statuses = ref<MonitorServiceStatus[]>([])
const rules = ref<MonitorRule[]>([])
const alerts = ref<MonitorAlert[]>([])
const deadLetters = ref<DeadLetterRecord[]>([])
const monitorLoading = ref(false)
const alertStatus = ref<'FIRING' | 'RESOLVED'>('FIRING')
const deadLetterStatus = ref<DeadLetterStatus>('PENDING')

function splitRoles(text: string): string[] {
  return text.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean)
}

function toggleRole(list: string[], code: string): void {
  const index = list.indexOf(code)
  if (index >= 0) list.splice(index, 1)
  else list.push(code)
}

async function ensureRolesCatalog(): Promise<void> {
  if (!hasPerm('system:role') || rolesCatalog.value.length) return
  try {
    const result = await api.roles({ size: 100 })
    rolesCatalog.value = result.items
  } catch {
    rolesCatalog.value = []
  }
}

async function loadUsers(): Promise<void> {
  userLoading.value = true
  try {
    const result = await api.users({
      ...(userKeyword.value ? { keyword: userKeyword.value } : {}),
      size: 50
    })
    users.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '用户加载失败', 'err')
  } finally {
    userLoading.value = false
  }
}

async function createUser(): Promise<void> {
  const roleCodes = rolesCatalog.value.length ? createRoles.value : splitRoles(createRoleText.value)
  if (!createForm.username || !createForm.name) {
    showToast('用户名和姓名为必填项', 'err')
    return
  }
  if (createForm.password && (createForm.password.length < 6 || createForm.password.length > 32)) {
    showToast('密码需为 6~32 位', 'err')
    return
  }
  creatingUser.value = true
  try {
    await api.createUser({
      username: createForm.username,
      name: createForm.name,
      ...(createForm.phone ? { phone: createForm.phone } : {}),
      ...(createForm.password ? { password: createForm.password } : {}),
      roles: roleCodes,
      status: createForm.status
    })
    showToast('用户已创建', 'ok')
    createForm.username = ''
    createForm.name = ''
    createForm.phone = ''
    createForm.password = ''
    createRoles.value = []
    createRoleText.value = ''
    createVisible.value = false
    await loadUsers()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '创建失败', 'err')
  } finally {
    creatingUser.value = false
  }
}

function openUser(user: SystemUser): void {
  editingUser.value = user
  editUserForm.name = user.name
  editUserForm.phone = user.phone ?? ''
  editUserForm.status = user.status
  editRoles.value = [...user.roles]
  editRoleText.value = user.roles.join(',')
}

async function saveUser(): Promise<void> {
  const user = editingUser.value
  if (!user) return
  if (!editUserForm.name) {
    showToast('姓名不能为空', 'err')
    return
  }
  const roleCodes = rolesCatalog.value.length ? editRoles.value : splitRoles(editRoleText.value)
  savingUser.value = true
  try {
    await api.updateUser(user.id, {
      name: editUserForm.name,
      ...(editUserForm.phone ? { phone: editUserForm.phone } : {}),
      roles: roleCodes,
      status: editUserForm.status
    })
    showToast('用户已更新', 'ok')
    editingUser.value = null
    await loadUsers()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '保存失败', 'err')
  } finally {
    savingUser.value = false
  }
}

async function resetPassword(): Promise<void> {
  const user = editingUser.value
  if (!user) return
  const password = window.prompt(`为 ${user.username} 设置新密码（6~32 位，含字母与数字）`)
  if (!password) return
  try {
    await api.resetUserPassword(user.id, password)
    showToast('密码已重置', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '重置失败', 'err')
  }
}

async function deleteUser(): Promise<void> {
  const user = editingUser.value
  if (!user) return
  if (!window.confirm(`确认删除用户 ${user.username}？删除后不可恢复。`)) return
  deletingUser.value = true
  try {
    await api.deleteUser(user.id)
    showToast('用户已删除', 'ok')
    editingUser.value = null
    await loadUsers()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  } finally {
    deletingUser.value = false
  }
}

async function loadRoles(): Promise<void> {
  roleLoading.value = true
  try {
    const result = await api.roles({ size: 100 })
    roles.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '角色加载失败', 'err')
  } finally {
    roleLoading.value = false
  }
}

async function loadBackups(): Promise<void> {
  backupLoading.value = true
  try {
    backups.value = await api.backups()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '备份记录加载失败', 'err')
  } finally {
    backupLoading.value = false
  }
}

async function runBackup(): Promise<void> {
  backingUp.value = true
  try {
    lastBackup.value = await api.runBackup({
      dbOnly: backupOptions.dbOnly,
      codeOnly: backupOptions.codeOnly,
      includeSecrets: backupOptions.includeSecrets,
      keep: backupOptions.keep
    })
    showToast(lastBackup.value.exitCode === 0 ? '备份完成' : '备份异常结束，请查看输出', lastBackup.value.exitCode === 0 ? 'ok' : 'err')
    await loadBackups()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '备份执行失败', 'err')
  } finally {
    backingUp.value = false
  }
}

async function restoreBackup(backup: BackupRecord, only: 'code' | 'db'): Promise<void> {
  const label = only === 'db' ? '数据库' : '代码'
  const answer = window.prompt(`恢复${label}将覆盖当前数据且不可撤销。\n输入 RESTORE 确认：`)
  if (answer !== 'RESTORE') {
    if (answer !== null) showToast('确认文字不匹配，已取消', 'err')
    return
  }
  try {
    const result = await api.restoreBackup(backup.id, { only })
    showToast(result.exitCode === 0 ? '恢复完成' : '恢复异常结束，请查看输出', result.exitCode === 0 ? 'ok' : 'err')
    lastBackup.value = result
  } catch (error) {
    showToast(error instanceof Error ? error.message : '恢复失败', 'err')
  }
}

async function deleteBackup(backup: BackupRecord): Promise<void> {
  if (!window.confirm(`确认删除备份 ${backup.tag || backup.id}？`)) return
  try {
    await api.deleteBackup(backup.id)
    showToast('备份已删除', 'ok')
    await loadBackups()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '删除失败', 'err')
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

async function loadAssets(): Promise<void> {
  assetLoading.value = true
  try {
    const result = await api.dataAssets({
      ...(assetKeyword.value ? { keyword: assetKeyword.value } : {}),
      ...(assetCategory.value ? { category: assetCategory.value } : {}),
      size: 50
    })
    assets.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '资产目录加载失败', 'err')
  } finally {
    assetLoading.value = false
  }
}

async function openDictionary(asset: DataAsset): Promise<void> {
  selectedAsset.value = asset
  dictionaryKeyword.value = ''
  await loadDictionary()
}

async function loadDictionary(): Promise<void> {
  const asset = selectedAsset.value
  if (!asset) return
  dictionaryLoading.value = true
  try {
    const result = await api.dataDictionary({
      assetCode: asset.code,
      ...(dictionaryKeyword.value ? { keyword: dictionaryKeyword.value } : {}),
      size: 100
    })
    dictionary.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '数据字典加载失败', 'err')
  } finally {
    dictionaryLoading.value = false
  }
}

async function loadMonitor(): Promise<void> {
  monitorLoading.value = true
  try {
    const [statusResult, ruleResult, alertResult, letterResult] = await Promise.all([
      api.monitorStatus(),
      api.monitorRules(),
      api.monitorAlerts({ status: alertStatus.value, size: 20 }),
      api.deadLetters({ status: deadLetterStatus.value, size: 20 })
    ])
    statuses.value = statusResult
    rules.value = ruleResult
    alerts.value = alertResult.items
    deadLetters.value = letterResult.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '运维监控加载失败', 'err')
  } finally {
    monitorLoading.value = false
  }
}

async function loadAlerts(): Promise<void> {
  try {
    const result = await api.monitorAlerts({ status: alertStatus.value, size: 20 })
    alerts.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '告警加载失败', 'err')
  }
}

async function loadDeadLetters(): Promise<void> {
  try {
    const result = await api.deadLetters({ status: deadLetterStatus.value, size: 20 })
    deadLetters.value = result.items
  } catch (error) {
    showToast(error instanceof Error ? error.message : '死信加载失败', 'err')
  }
}

async function runMonitorCheck(): Promise<void> {
  monitorLoading.value = true
  try {
    statuses.value = await api.runMonitorCheck()
    showToast('检测已完成', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '检测失败', 'err')
  } finally {
    monitorLoading.value = false
  }
}

async function toggleRule(rule: MonitorRule): Promise<void> {
  try {
    await api.updateMonitorRule(rule.id, { enabled: rule.enabled })
    showToast(rule.enabled ? '规则已启用' : '规则已停用', 'ok')
  } catch (error) {
    rule.enabled = !rule.enabled
    showToast(error instanceof Error ? error.message : '规则更新失败', 'err')
  }
}

async function saveRule(rule: MonitorRule): Promise<void> {
  try {
    await api.updateMonitorRule(rule.id, { thresholdMs: rule.thresholdMs, consecutive: rule.consecutive })
    showToast('规则已保存', 'ok')
  } catch (error) {
    showToast(error instanceof Error ? error.message : '规则保存失败', 'err')
  }
}

async function replayDeadLetter(id: string): Promise<void> {
  if (!window.confirm('确认请求重放该死信？')) return
  try {
    await api.replayDeadLetter(id)
    showToast('已请求重放', 'ok')
    await loadDeadLetters()
  } catch (error) {
    showToast(error instanceof Error ? error.message : '重放请求失败', 'err')
  }
}

function loadActiveTab(tab: string): void {
  if (tab === 'user') {
    void ensureRolesCatalog()
    void loadUsers()
  } else if (tab === 'role') {
    void loadRoles()
  } else if (tab === 'backup') {
    void loadBackups()
  } else if (tab === 'data') {
    void loadAssets()
  } else if (tab === 'monitor') {
    void loadMonitor()
  }
}

watch(activeTab, (tab) => loadActiveTab(tab))

onMounted(() => {
  if (activeTab.value) loadActiveTab(activeTab.value)
})
</script>

<style scoped>
.m-role-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.m-role-chip {
  border: 1px solid #cbd5e1;
  background: #fff;
  color: #334155;
  border-radius: 999px;
  padding: 6px 12px;
  font-size: 13px;
}
.m-role-chip.active {
  border-color: #15803d;
  background: #ecfdf5;
  color: #15803d;
}
.m-check {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 36px;
  font-size: 14px;
  color: #334155;
}
.m-pre {
  white-space: pre-wrap;
  word-break: break-all;
  font-size: 12px;
  background: #f8fafc;
  border-radius: 6px;
  padding: 6px;
  margin: 6px 0 0;
  max-height: 160px;
  overflow: auto;
}
</style>
