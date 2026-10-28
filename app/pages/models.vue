<script setup lang="ts">
import type { ModelEndpoint, ModelUsageReport } from '../../shared/contracts/models'
const { data: models, error, refresh } = await useFetch<ModelEndpoint[]>('/api/models', { server: false })
const today = new Date().toISOString().slice(0, 10)
const from = ref(today), to = ref(today)
const report = ref<ModelUsageReport | null>(null)
const message = ref(''), busy = ref(false), usageBusy = ref(false), editing = ref(false), clearKey = ref(false)
const empty = () => ({ id: '', name: '', baseUrl: '', upstreamModel: '', enabled: false, apiKey: '' })
const form = reactive(empty())
function select(model?: ModelEndpoint) {
  Object.assign(form, model ? { id: model.id, name: model.name, baseUrl: model.baseUrl, upstreamModel: model.upstreamModel, enabled: model.enabled, apiKey: '' } : empty())
  editing.value = !!model; clearKey.value = false; message.value = ''
}
async function save() {
  busy.value = true; message.value = ''
  try {
    const { apiKey, ...fields } = form
    await $fetch('/api/models', { method: 'PUT', body: { ...fields, ...(clearKey.value ? { apiKey: '' } : apiKey ? { apiKey } : {}) } })
    form.apiKey = ''; await refresh(); editing.value = true
  } catch { message.value = '保存失败，请检查字段和模型数据库配置' }
  finally { busy.value = false }
}
async function loadUsage() {
  usageBusy.value = true; message.value = ''
  try {
    const start = new Date(from.value + 'T00:00:00Z'), end = new Date(to.value + 'T00:00:00Z')
    end.setUTCDate(end.getUTCDate() + 1)
    report.value = await $fetch<ModelUsageReport>('/api/models/usage', { query: { from: start.toISOString(), to: end.toISOString() } })
  } catch { message.value = '用量查询失败，请选择不超过 366 天的有效日期范围'; report.value = null }
  finally { usageBusy.value = false }
}
onMounted(loadUsage)
</script>
<template>
  <div class="min-h-screen bg-default lg:grid lg:grid-cols-[208px_1fr]">
    <aside class="border-b border-default bg-muted px-6 py-6 lg:min-h-screen lg:border-r lg:border-b-0">
      <NuxtLink to="/" class="text-xl font-semibold tracking-tight text-highlighted">Lavamilk</NuxtLink>
      <nav aria-label="管理导航" class="mt-6">
        <UButton to="/" color="neutral" variant="ghost" block class="justify-start">概览</UButton>
        <UButton to="/models" color="primary" variant="soft" block class="justify-start">模型 API</UButton>
      </nav>
    </aside>
    <main class="min-w-0 space-y-7 px-5 py-7 lg:px-10 lg:py-10">
      <h1 class="text-2xl font-semibold">模型 API</h1>
      <p v-if="error" role="alert" class="text-error">无法读取模型列表，请检查授权、数据库迁移和服务配置</p>
      <p v-if="message" role="alert" class="text-error">{{ message }}</p>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-sm">
          <thead><tr><th>模型 ID</th><th>名称</th><th>上游模型</th><th>状态</th><th>密钥</th><th>操作</th></tr></thead>
          <tbody><tr v-for="model in models || []" :key="model.id"><td>{{ model.id }}</td><td>{{ model.name }}</td><td>{{ model.upstreamModel }}</td><td>{{ model.enabled ? '启用' : '停用' }}</td><td>{{ model.hasKey ? '已配置' : '无' }}</td><td><UButton variant="ghost" @click="select(model)">编辑 {{ model.id }}</UButton></td></tr></tbody>
        </table>
      </div>
      <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="save">
        <div class="flex items-center justify-between sm:col-span-2"><h2 class="text-lg font-semibold">{{ editing ? '编辑模型' : '新增模型' }}</h2><UButton variant="ghost" @click="select()">新增</UButton></div>
        <UFormField label="模型 ID" required><UInput v-model="form.id" :disabled="editing" required pattern="[A-Za-z0-9_-]{1,80}" class="w-full" aria-label="模型 ID" /></UFormField>
        <UFormField label="名称" required><UInput v-model="form.name" required maxlength="120" class="w-full" aria-label="名称" /></UFormField>
        <UFormField label="Base URL" required><UInput v-model="form.baseUrl" type="url" required class="w-full" aria-label="Base URL" /></UFormField>
        <UFormField label="上游模型" required><UInput v-model="form.upstreamModel" required maxlength="200" class="w-full" aria-label="上游模型" /></UFormField>
        <UFormField :label="editing ? '新 API Key（留空保留）' : 'API Key'"><UInput v-model="form.apiKey" type="password" autocomplete="new-password" class="w-full" aria-label="API Key" :disabled="clearKey" /></UFormField>
        <div class="flex flex-wrap items-center gap-4"><UCheckbox v-model="form.enabled" label="启用" /><UCheckbox v-model="clearKey" label="清除密钥" /></div>
        <div class="sm:col-span-2"><UButton type="submit" :loading="busy">保存模型</UButton></div>
      </form>
      <section class="space-y-4" aria-label="Token 用量">
        <h2 class="text-lg font-semibold">Token 用量</h2>
        <form class="flex flex-wrap items-end gap-3" @submit.prevent="loadUsage">
          <UFormField label="开始日期（UTC）"><UInput v-model="from" type="date" aria-label="开始日期" required /></UFormField>
          <UFormField label="结束日期（UTC）"><UInput v-model="to" type="date" aria-label="结束日期" required /></UFormField>
          <UButton type="submit" :loading="usageBusy">查询用量</UButton>
        </form>
        <div class="overflow-x-auto"><table class="w-full text-left text-sm">
          <thead><tr><th>模型</th><th>调用方</th><th>请求</th><th>成功</th><th>失败</th><th>待结算</th><th>未报告用量</th><th>输入 token</th><th>输出 token</th><th>总 token</th></tr></thead>
          <tbody><tr v-for="row in report?.rows || []" :key="row.model + row.client"><td>{{ row.model }}</td><td>{{ row.client }}</td><td>{{ row.requests }}</td><td>{{ row.completed }}</td><td>{{ row.failed }}</td><td>{{ row.pending }}</td><td>{{ row.unreported }}</td><td>{{ row.input }}</td><td>{{ row.output }}</td><td>{{ row.total }}</td></tr></tbody>
        </table></div>
      </section>
    </main>
  </div>
</template>
