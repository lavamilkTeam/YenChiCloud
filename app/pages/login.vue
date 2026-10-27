<script setup lang="ts">
const username = ref('admin')
const password = ref('')
const pending = ref(false)
const message = ref('')
async function login() {
  pending.value = true; message.value = ''
  try {
    await $fetch('/api/auth/login', { method: 'POST', body: { username: username.value, password: password.value } })
    password.value = ''
    await navigateTo('/')
  } catch (error: unknown) {
    const status = (error as { statusCode?: number }).statusCode
    message.value = status === 429 ? '尝试次数过多，请 15 分钟后重试。' : status === 401 ? '账户或密码错误。' : '登录暂不可用，请稍后重试。'
  } finally { pending.value = false }
}
</script>

<template>
  <main class="flex min-h-screen items-center justify-center bg-muted px-5">
    <form class="w-full max-w-sm space-y-6 rounded-xl border border-default bg-default p-8" @submit.prevent="login">
      <h1 class="text-2xl font-semibold">Lavamilk 管理登录</h1>
      <UFormField label="账户" name="username"><UInput v-model="username" name="username" autocomplete="username" required class="w-full" /></UFormField>
      <UFormField label="密码" name="password"><UInput v-model="password" name="password" type="password" autocomplete="current-password" required class="w-full" /></UFormField>
      <p v-if="message" role="alert" class="text-sm text-error">{{ message }}</p>
      <UButton type="submit" block :loading="pending">登录</UButton>
    </form>
  </main>
</template>
