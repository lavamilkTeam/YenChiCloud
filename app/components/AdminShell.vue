<script setup lang="ts">
const route = useRoute()
const links = [
  { label: '首页', to: '/', view: 'home' },
  { label: '网站', to: '/?view=sites', view: 'sites' },
  { label: '数据库', to: '/?view=databases', view: 'databases' },
  { label: '用户', to: '/?view=users', view: 'users' },
]
const active = computed(() => route.path === '/' ? route.query.view || 'home' : '')
const { data: administrator } = await useFetch<{ username: string; local: boolean }>('/api/auth/session', { server: false })
const error = ref('')
async function logout() {
  try { await $fetch('/api/auth/logout', { method: 'POST' }); await navigateTo('/login') }
  catch { error.value = '退出失败，请重试。' }
}
</script>

<template>
  <div class="min-h-screen bg-default lg:grid lg:grid-cols-[208px_1fr]">
    <aside class="border-b border-default bg-muted px-6 py-6 lg:min-h-screen lg:border-r lg:border-b-0">
      <NuxtLink to="/" class="text-xl font-semibold tracking-tight text-highlighted">Lavamilk</NuxtLink>
      <nav aria-label="管理导航" class="mt-6 flex gap-1 lg:flex-col">
        <UButton v-for="item in links" :key="item.view" :to="item.to" :color="active === item.view ? 'primary' : 'neutral'" :variant="active === item.view ? 'soft' : 'ghost'" :aria-current="active === item.view ? 'page' : undefined" class="justify-start lg:w-full">{{ item.label }}</UButton>
      </nav>
      <UBadge class="mt-6" color="neutral" variant="subtle">{{ administrator?.username || '管理员' }}</UBadge>
      <UButton v-if="administrator && !administrator.local" class="mt-3" color="neutral" variant="ghost" @click="logout">退出登录</UButton>
      <p v-if="error" role="alert" class="mt-3 text-error">{{ error }}</p>
    </aside>
    <main class="min-w-0 px-5 py-7 lg:px-10 lg:py-10"><slot /></main>
  </div>
</template>
