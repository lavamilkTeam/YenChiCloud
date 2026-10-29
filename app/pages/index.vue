<script setup lang="ts">
import type { InventorySnapshot } from '../../shared/contracts/inventory'
import type { AccountDatabaseStatus } from '../../shared/contracts/accounts'

const route = useRoute()
const section = computed(() => ['sites', 'databases', 'users'].includes(String(route.query.view)) ? String(route.query.view) : 'home')
const title = computed(() => ({ home: '首页', sites: '网站', databases: '数据库', users: '用户' }[section.value]))
const { data: response, error, refresh } = await useFetch<InventorySnapshot>('/api/inventory', { server: false })
const { data: accountDatabase, error: accountError, refresh: refreshAccounts } = await useFetch<AccountDatabaseStatus>('/api/account-database', { server: false })
const data = shallowRef<InventorySnapshot | null>(null)
watch(response, value => { if (value) data.value = value }, { immediate: true })
const search = ref(''), source = ref('all'), page = ref(1), busy = ref(false), actionError = ref('')
const stateLabel = computed(() => ({ unconfigured: '未连接扫描源', scanning: '正在扫描', ready: '扫描完成', partial: '部分可用', error: '扫描失败' }[data.value?.state || 'scanning']))
const databases = computed(() => data.value?.databases || [])
const userSources = computed(() => databases.value.flatMap(db => (db.userTables || []).map(table => ({
  ...table, key: JSON.stringify([db.host, db.endpoint, db.location, db.name, table.name]), database: db.engine === 'SQLite' ? `${db.name} · ${db.location}` : db.name, host: db.host,
}))))
const users = computed(() => userSources.value.flatMap(table => table.records.map(record => ({ ...record, source: table.key, database: table.database, table: table.name, host: table.host }))))
const sourceOptions = computed(() => [{ label: '全部用户表', value: 'all' }, ...userSources.value.map(table => ({ label: `${table.database} / ${table.name} · ${table.host}`, value: table.key }))])
const match = (value: unknown) => JSON.stringify(value).toLowerCase().includes(search.value.toLowerCase())
const filteredSites = computed(() => (data.value?.sites || []).filter(match))
const filteredDatabases = computed(() => databases.value.filter(match))
const filteredUsers = computed(() => users.value.filter(user => (source.value === 'all' || user.source === source.value) && match(user)))
const count = computed(() => section.value === 'sites' ? filteredSites.value.length : section.value === 'users' ? filteredUsers.value.length : filteredDatabases.value.length)
const pages = computed(() => Math.max(1, Math.ceil(count.value / 15)))
const start = computed(() => (page.value - 1) * 15)
const selectedSources = computed(() => userSources.value.filter(table => source.value === 'all' || table.key === source.value))
watch([section, search, source], () => { page.value = 1 })
watch(section, () => { search.value = ''; source.value = 'all' })
watch(pages, value => { page.value = Math.min(page.value, value) })
const formatTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '尚未完成'
async function scan() {
  busy.value = true; actionError.value = ''
  try { data.value = await $fetch<InventorySnapshot>('/api/inventory/refresh', { method: 'POST' }); await Promise.all([refresh(), refreshAccounts()]) }
  catch { actionError.value = '扫描请求失败，请重试。' }
  finally { busy.value = false }
}
let poll: ReturnType<typeof setInterval> | undefined
let polling = false
onMounted(() => {
  poll = setInterval(async () => {
    if (document.hidden || polling) return
    polling = true
    try { await refresh() } finally { polling = false }
  }, 3000)
})
onUnmounted(() => { clearInterval(poll) })
</script>

<template>
  <AdminShell>
    <header class="mb-7 flex flex-wrap items-center justify-between gap-4">
      <h1 class="text-2xl font-semibold tracking-tight">{{ title }}</h1>
      <div class="flex flex-wrap items-center gap-3">
        <UBadge color="neutral" variant="subtle">每 5 分钟自动扫描</UBadge>
        <UButton :loading="busy || data?.scanning" @click="scan">立即扫描</UButton>
      </div>
    </header>
    <p v-if="error" role="alert" class="mb-4 text-error">{{ error.statusCode === 403 ? '当前访问未获管理员授权。' : '无法读取扫描结果，请重试。' }}</p>
    <p v-if="actionError" role="alert" class="mb-4 text-error">{{ actionError }}</p>
    <div role="status" aria-live="polite" class="mb-6 flex flex-wrap items-center gap-3 text-sm">
      <UBadge :color="data?.state === 'ready' ? 'success' : data?.state === 'error' ? 'error' : 'neutral'" variant="subtle">{{ stateLabel }}</UBadge>
      <span>最近完成：{{ formatTime(data?.scannedAt) }}</span>
      <UBadge v-if="data?.stale" color="warning" variant="subtle">包含上次成功结果</UBadge>
    </div>
    <template v-if="section === 'home'">
      <div class="mb-7 grid gap-4 sm:grid-cols-3">
        <NuxtLink v-for="item in [{ label: '网站', view: 'sites', value: data?.sites.length || 0 }, { label: '数据库', view: 'databases', value: databases.length }, { label: '已读取用户记录', view: 'users', value: users.length }]" :key="item.view" :to="'/?view=' + item.view" class="rounded-lg border border-default p-5 hover:bg-muted">
          <span>{{ item.label }}</span><strong class="mt-3 block text-3xl font-semibold tabular-nums">{{ item.value }}</strong>
        </NuxtLink>
      </div>
      <div class="mb-7 flex flex-wrap items-center gap-3 text-sm" aria-label="统一账户库">
        <span>统一账户库</span>
        <UBadge :color="accountDatabase?.state === 'connected' ? 'success' : 'neutral'" variant="subtle">{{ accountError ? '状态读取失败' : accountDatabase?.state === 'connected' ? '已连接' : accountDatabase?.state === 'unavailable' ? '连接异常' : accountDatabase?.state === 'unconfigured' ? '未配置' : '检查中' }}</UBadge>
        <span v-if="accountDatabase?.database">{{ accountDatabase.database }}</span>
      </div>
      <UButton to="/models" color="neutral" variant="outline">模型 API</UButton>
    </template>
    <template v-else>
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <USelect v-if="section === 'users'" v-model="source" :items="sourceOptions" aria-label="用户来源" class="w-full sm:w-96" />
        <UInput v-model="search" aria-label="筛选列表" placeholder="搜索" class="w-full sm:w-72" />
      </div>
      <template v-if="section === 'users'">
        <p v-if="databases.some(db => !db.usersScanned)" role="status" class="mb-4 text-warning">部分数据库尚未完成用户扫描，请查看扫描范围与异常。</p>
        <p v-for="table in selectedSources.filter(t => t.status === 'error' || t.truncated)" :key="table.key" role="status" class="mb-4 text-warning">{{ table.database }} / {{ table.name }}：{{ table.status === 'error' ? '用户记录读取受限' : '仅展示前 200 条用户记录' }}</p>
      </template>
      <div class="overflow-x-auto rounded-lg border border-default">
        <table v-if="section === 'sites'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>名称</th><th>所在位置</th><th>状态</th><th>发现来源</th></tr></thead>
          <tbody><tr v-for="(site, index) in filteredSites.slice(start, start + 15)" :key="index"><td class="font-medium">{{ site.name }}</td><td>{{ site.path || '—' }}</td><td>{{ site.status }}</td><td>{{ site.source }}</td></tr></tbody>
        </table>
        <table v-else-if="section === 'databases'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>名称</th><th>数据库类型</th><th>所在位置</th></tr></thead>
          <tbody><tr v-for="(db, index) in filteredDatabases.slice(start, start + 15)" :key="index"><td class="font-medium">{{ db.name }}</td><td>{{ db.engine }}</td><td><div>{{ db.host }} · {{ db.endpoint }}</div><div class="mt-1 font-mono">{{ db.location }}</div></td></tr></tbody>
        </table>
        <table v-else class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>用户 ID</th><th>名称</th><th>邮箱</th><th>状态</th><th>创建时间</th><th>来源数据库 / 表</th></tr></thead>
          <tbody><tr v-for="(user, index) in filteredUsers.slice(start, start + 15)" :key="index"><td class="font-mono">{{ user.id }}</td><td>{{ user.name || '—' }}</td><td>{{ user.email || '—' }}</td><td>{{ user.status || '—' }}</td><td>{{ user.createdAt || '—' }}</td><td><div>{{ user.database }} / {{ user.table }}</div><div class="mt-1">{{ user.host }}</div></td></tr></tbody>
        </table>
        <p v-if="!count" class="p-6 text-center">{{ data?.scanning ? '正在扫描' : section === 'users' && !userSources.length ? '尚未发现可读取的用户表' : '暂无匹配记录' }}</p>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
        <span>{{ count }} 条 · 第 {{ page }} / {{ pages }} 页</span>
        <div class="flex gap-2"><UButton color="neutral" variant="outline" :disabled="page === 1" @click="page--">上一页</UButton><UButton color="neutral" variant="outline" :disabled="page === pages" @click="page++">下一页</UButton></div>
      </div>
    </template>
    <details v-if="data?.issues.length" class="mt-7 rounded-lg border border-warning px-4 py-3">
      <summary class="cursor-pointer font-medium">扫描范围与异常 · {{ data.issues.length }}</summary>
      <ul class="mt-3 space-y-2 break-words text-sm"><li v-for="issue in data.issues" :key="issue">{{ issue }}</li></ul>
    </details>
  </AdminShell>
</template>

<style scoped>
th, td { padding: 14px 18px; vertical-align: top; min-width: 100px; }
td { border-top: 1px solid var(--ui-border); overflow-wrap: anywhere; max-width: 420px; }
th { white-space: nowrap; font-weight: 600; }
</style>
