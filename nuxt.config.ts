import { fileURLToPath } from 'node:url'

export default defineNuxtConfig({
  compatibilityDate: '2026-10-27',
  modules: ['@nuxt/ui', '@nuxt/eslint'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },
  ui: { fonts: false },
  colorMode: { preference: 'light' },
  nitro: { preset: 'node-server', serverAssets: [{ baseName: 'inventory', dir: fileURLToPath(new URL('./packages/inventory-server/lib/collector', import.meta.url)) }] },
  runtimeConfig: {
    localAdmin: false,
    adminOrigin: 'http://127.0.0.1:3100',
    adminUsername: 'admin',
    adminPasswordHash: '',
    databaseUrl: '',
    accountDatabaseUrl: '',
    models: { encryptionKey: '', gatewayToken: '' },
    inventory: { host: '', user: 'root', port: 22, postgresUrl: '' },
  },
  typescript: { strict: true },
  app: {
    head: {
      title: '网站管理 · Lavamilk',
      htmlAttrs: { lang: 'zh-CN' },
      meta: [{ name: 'robots', content: 'noindex, nofollow' }],
    },
  },
})
