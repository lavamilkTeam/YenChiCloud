<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PublicSiteFooter from '@/components/public/PublicSiteFooter.vue'
import PublicSiteHeader from '@/components/public/PublicSiteHeader.vue'

const route = useRoute()

const authRouteNames = new Set(['login', 'register', 'forgot-password'])

const isHomePage = computed(() => route.name === 'portal')
const isAuthPage = computed(() => authRouteNames.has(String(route.name || '')))
</script>

<template>
  <div
    :class="{ 'portal-shell': isHomePage }"
    class="kawaii-public-shell flex min-h-screen flex-col selection:bg-sky-200/50 dark:selection:bg-sky-400/25"
  >
    <div v-if="isHomePage" class="portal-backdrop" aria-hidden="true"></div>
    <div
      v-else
      class="kawaii-public-glow pointer-events-none absolute inset-x-0 top-0 h-[34rem]"
    ></div>

    <PublicSiteHeader />

    <main class="relative flex flex-1 flex-col">
      <div
        v-if="isAuthPage"
        class="mx-auto flex w-full max-w-7xl flex-1 items-center justify-center px-4 py-10 sm:px-6 sm:py-14 lg:px-8"
      >
        <slot />
      </div>
      <slot v-else />
    </main>

    <PublicSiteFooter v-if="!isAuthPage" />
  </div>
</template>

<style scoped>
.portal-shell {
  isolation: isolate;
}
.portal-backdrop {
  --backdrop-base: #e8eaed;
  --station-opacity: 0.85;
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  background: var(--backdrop-base);
}
.dark .portal-backdrop {
  --backdrop-base: #121316;
  --station-opacity: 0.44;
}
.portal-backdrop::before {
  content: '';
  position: absolute;
  left: 51%;
  top: 56%;
  width: max(85vw, 87vh);
  aspect-ratio: 1095 / 1436;
  background: url('../../assets/orbital-station.webp') center / contain no-repeat;
  opacity: var(--station-opacity);
  transform: translate(-50%, -50%) rotate(-54deg);
}
.portal-backdrop::after {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at 50% 43%, color-mix(in srgb, var(--backdrop-base) 83%, transparent), transparent 64%);
}
@media (max-width: 640px) {
  .portal-backdrop::before {
    width: max(160vw, 74vh);
    left: 47%;
    top: 50%;
    transform: translate(-50%, -50%) rotate(-36deg);
  }
}
</style>
