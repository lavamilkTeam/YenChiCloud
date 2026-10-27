export default defineNuxtRouteMiddleware(async to => {
  if (import.meta.server || to.path === '/login') return
  try {
    const session = await $fetch<{ authenticated: boolean }>('/api/auth/session')
    if (!session.authenticated) return navigateTo('/login')
  } catch { return navigateTo('/login') }
})
