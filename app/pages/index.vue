<script setup lang="ts">
import type { DataCategory, InventorySnapshot } from '../../shared/contracts/inventory'
import type { AccountDatabaseStatus } from '../../shared/contracts/accounts'

const { data: response, error, refresh } = await useFetch<InventorySnapshot>('/api/inventory', { server: false })
const { data: accountDatabase, error: accountError, refresh: refreshAccounts } = await useFetch<AccountDatabaseStatus>('/api/account-database', { server: false })
const data = shallowRef<InventorySnapshot | null>(null)
watch(response, value => { if (value) data.value = value }, { immediate: true })
const section = ref('数据库')
const search = ref('')
const page = ref(1)
const category = ref<DataCategory | ''>('')
const actionError = ref('')
const busy = ref(false)
const { data: administrator } = await useFetch<{ username: string; local: boolean }>('/api/auth/session', { server: false })
async function logout() {
  try { await $fetch('/api/auth/logout', { method: 'POST' }); await navigateTo('/login') }
  catch { actionError.value = '退出失败，请重试。' }
}
const sections = ['网站目录', '运行服务', '数据库', '文件类型', '数据分类']
const categories: DataCategory[] = ['账号', '文档', '文本', '其他']
const stateLabel = computed(() => ({ unconfigured: '未连接扫描源', scanning: '正在扫描', ready: '扫描完成', partial: '部分可用', error: '扫描失败' }[data.value?.state || 'scanning']))
const databaseTables = computed(() => (data.value?.databases || []).flatMap(db => db.tables.map(table => ({ ...table, database: db.name, host: db.host }))))
const totals = computed(() => [
  { label: '网站目录', value: data.value?.sites.length || 0 },
  { label: '运行服务', value: data.value?.services.length || 0 },
  { label: '数据库', value: data.value?.databases.length || 0 },
  { label: '文件类型', value: (data.value?.files || []).reduce((n, group) => n + group.count, 0) },
])
const filtered = computed(() => {
  const term = search.value.toLowerCase()
  const match = (value: unknown) => JSON.stringify(value).toLowerCase().includes(term)
  if (section.value === '网站目录') return (data.value?.sites || []).filter(match)
  if (section.value === '运行服务') return (data.value?.services || []).filter(match)
  if (section.value === '文件类型') return (data.value?.files || []).filter(match)
  if (section.value === '数据分类') return databaseTables.value.filter(t => (!category.value || t.categories.includes(category.value)) && match(t))
  return (data.value?.databases || []).filter(match)
})
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / 15)))
const visible = computed(() => new Set<(typeof filtered.value)[number]>(filtered.value.slice((page.value - 1) * 15, page.value * 15)))
watch([section, search, category], () => { page.value = 1 })
watch(pages, value => { page.value = Math.min(page.value, value) })
const formatTime = (value: string | null | undefined) => value ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '尚未完成'
const size = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MB' : (bytes / 1024).toFixed(1) + ' KB'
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
  <div class="min-h-screen bg-default lg:grid lg:grid-cols-[208px_1fr]">
    <aside class="border-b border-default bg-muted px-6 py-6 lg:min-h-screen lg:border-r lg:border-b-0">
      <NuxtLink to="/" class="text-xl font-semibold tracking-tight text-highlighted">Lavamilk</NuxtLink>
      <nav aria-label="管理导航" class="mt-6">
        <UButton to="/" color="primary" variant="soft" block class="justify-start">概览</UButton>
        <UButton to="/models" color="neutral" variant="ghost" block class="justify-start">模型 API</UButton>
      </nav>
      <UBadge class="mt-6" color="neutral" variant="subtle">{{ administrator?.username || '管理员' }}</UBadge>
      <UButton v-if="administrator && !administrator.local" class="mt-3" color="neutral" variant="ghost" @click="logout">退出登录</UButton>
    </aside>
    <main class="min-w-0 px-5 py-7 lg:px-10 lg:py-10">
      <header class="mb-7 flex flex-wrap items-center justify-between gap-4">
        <h1 class="text-2xl font-semibold tracking-tight">概览</h1>
        <div class="flex items-center gap-3">
          <UBadge color="neutral" variant="subtle">每 5 分钟自动扫描</UBadge>
          <UButton :loading="busy || data?.scanning" @click="scan">立即扫描</UButton>
        </div>
      </header>
      <div v-if="error" role="alert" class="mb-6 rounded-lg border border-error p-4 text-error">
        {{ error.statusCode === 403 ? '当前访问未获管理员授权。' : '无法读取扫描结果，请重试。' }}
      </div>
      <p v-if="actionError" role="alert" class="mb-4 text-error">{{ actionError }}</p>
      <div class="mb-5 flex flex-wrap items-center gap-3 text-sm" aria-label="统一账户库">
        <span>统一账户库</span>
        <UBadge :color="accountDatabase?.state === 'connected' ? 'success' : accountError || accountDatabase?.state === 'unavailable' ? 'error' : 'neutral'" variant="subtle">{{ accountError ? '状态读取失败' : accountDatabase?.state === 'connected' ? '已连接' : accountDatabase?.state === 'unavailable' ? '连接异常' : accountDatabase?.state === 'unconfigured' ? '未配置' : '检查中' }}</UBadge>
        <span v-if="accountDatabase?.database" class="font-mono">{{ accountDatabase.database }}</span>
      </div>
      <div role="status" aria-live="polite" class="mb-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <UBadge :color="data?.state === 'ready' ? 'success' : data?.state === 'error' ? 'error' : 'neutral'" variant="subtle">{{ stateLabel }}</UBadge>
        <span v-if="data?.host" class="font-mono">{{ data.host }}</span>
        <span>最近完成：{{ formatTime(data?.scannedAt) }}</span>
        <UBadge v-if="data?.stale" color="warning" variant="subtle">包含上次成功结果</UBadge>
      </div>
      <div class="mb-8 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <button v-for="item in totals" :key="item.label" class="rounded-lg border border-default px-5 py-5 text-left hover:bg-muted" @click="section = item.label">
          <span class="block text-sm">{{ item.label === '文件类型' ? '已扫描文件' : item.label === '运行服务' ? '发现服务' : item.label }}</span>
          <strong class="mt-2 block text-3xl font-semibold tabular-nums">{{ item.value.toLocaleString() }}</strong>
        </button>
      </div>
      <details v-if="data?.issues.length" class="mb-6 rounded-lg border border-warning px-4 py-3">
        <summary class="cursor-pointer font-medium">扫描范围与异常 · {{ data.issues.length }}</summary>
        <ul class="mt-3 space-y-2 break-words text-sm"><li v-for="issue in data.issues" :key="issue">{{ issue }}</li></ul>
      </details>
      <div class="mb-5 flex flex-wrap gap-2" role="group" aria-label="资源类型">
        <UButton v-for="item in sections" :key="item" :variant="section === item ? 'soft' : 'ghost'" :color="section === item ? 'primary' : 'neutral'" :aria-pressed="section === item" @click="section = item">{{ item }}</UButton>
      </div>
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-semibold">{{ section === '数据分类' ? '数据类型（按结构识别）' : section }}</h2>
        <UInput v-model="search" aria-label="筛选资源" placeholder="筛选名称、路径、字段" class="w-full sm:w-72" />
      </div>
      <div v-if="section === '数据分类'" class="mb-4 flex flex-wrap gap-2">
        <UButton :variant="category === '' ? 'soft' : 'ghost'" color="neutral" @click="category = ''">全部</UButton>
        <UButton v-for="item in categories" :key="item" :variant="category === item ? 'soft' : 'ghost'" color="neutral" @click="category = item">{{ item }} · {{ databaseTables.filter(t => t.categories.includes(item)).length }}</UButton>
      </div>
      <div class="overflow-x-auto rounded-lg border border-default">
        <table v-if="section === '网站目录'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>站点</th><th>文件位置</th><th>状态</th><th>来源</th></tr></thead>
          <tbody><tr v-for="site in (data?.sites || []).filter(x => visible.has(x))" :key="site.name + site.path"><td>{{ site.name }}</td><td class="font-mono">{{ site.path }}</td><td>{{ site.status }}</td><td>{{ site.source }}</td></tr></tbody>
        </table>
        <table v-else-if="section === '运行服务'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>服务</th><th>类型</th><th>状态</th><th>位置 / 挂载</th><th>端口</th></tr></thead>
          <tbody><tr v-for="service in (data?.services || []).filter(x => visible.has(x))" :key="service.kind + service.name"><td>{{ service.name }}</td><td>{{ service.kind }}</td><td>{{ service.status }}</td><td class="font-mono">{{ service.location }}</td><td class="font-mono">{{ service.ports || '—' }}</td></tr></tbody>
        </table>
        <table v-else-if="section === '文件类型'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>目录</th><th>类型</th><th>数量</th><th>大小</th><th>文件路径示例</th></tr></thead>
          <tbody><tr v-for="file in (data?.files || []).filter(x => visible.has(x))" :key="file.root + file.category"><td class="font-mono">{{ file.root }}</td><td>{{ file.category }}</td><td>{{ file.count }}</td><td>{{ size(file.bytes) }}</td><td class="font-mono"><div v-for="example in file.examples" :key="example">{{ example }}</div></td></tr></tbody>
        </table>
        <table v-else-if="section === '数据分类'" class="w-full text-left text-sm">
          <thead class="bg-muted"><tr><th>数据库 / 表</th><th>所在主机</th><th>识别类型</th><th>字段与存储类型</th></tr></thead>
          <tbody><tr v-for="table in databaseTables.filter(x => visible.has(x))" :key="table.host + table.database + table.name"><td>{{ table.database }}<div class="font-mono">{{ table.name }}</div></td><td>{{ table.host }}</td><td><div class="flex flex-wrap gap-1"><UBadge v-for="kind in table.categories" :key="kind" color="neutral" variant="subtle">{{ kind }}</UBadge></div></td><td><details><summary class="cursor-pointer">{{ table.columns.length }} 个字段</summary><div v-for="column in table.columns" :key="column.name" class="mt-1 font-mono">{{ column.name }} · {{ column.type }}</div></details></td></tr></tbody>
        </table>
        <div v-else class="divide-y divide-default">
          <article v-for="db in (data?.databases || []).filter(x => visible.has(x))" :key="db.host + db.location + db.name" class="p-5">
            <div class="mb-3 flex flex-wrap items-center gap-3"><h3 class="font-semibold">{{ db.name }}</h3><UBadge color="neutral" variant="subtle">{{ db.engine }}</UBadge><UBadge color="neutral" variant="outline">{{ db.status }}</UBadge></div>
            <dl class="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[90px_1fr]">
              <dt>所在主机</dt><dd class="break-all font-mono">{{ db.host }}</dd>
              <dt>连接位置</dt><dd class="break-all font-mono">{{ db.endpoint }}</dd>
              <dt>数据位置</dt><dd class="break-all font-mono">{{ db.location }}</dd>
              <dt>信息来源</dt><dd>{{ db.source }}</dd>
            </dl>
            <details v-if="db.tables.length" class="mt-4">
              <summary class="cursor-pointer text-sm font-medium">表结构 · {{ db.tables.length }}</summary>
              <div class="mt-3 flex flex-wrap gap-2"><UBadge v-for="table in db.tables" :key="table.name" color="neutral" variant="subtle">{{ table.name }}</UBadge></div>
            </details>
          </article>
        </div>
        <p v-if="!filtered.length" class="p-6 text-center">{{ data?.scanning ? '正在扫描' : '暂无匹配资源' }}</p>
      </div>
      <div class="mt-4 flex items-center justify-between gap-3 text-sm">
        <span>{{ filtered.length }} 项 · 第 {{ page }} / {{ pages }} 页</span>
        <div class="flex gap-2"><UButton color="neutral" variant="outline" :disabled="page === 1" @click="page--">上一页</UButton><UButton color="neutral" variant="outline" :disabled="page === pages" @click="page++">下一页</UButton></div>
      </div>
    </main>
  </div>
</template>

<style scoped>
th, td { padding: 14px 18px; vertical-align: top; min-width: 100px; }
td { border-top: 1px solid var(--ui-border); overflow-wrap: anywhere; max-width: 420px; }
th { white-space: nowrap; font-weight: 600; }
</style>
