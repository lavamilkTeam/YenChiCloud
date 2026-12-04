import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getUnsafeProductionAdminPasswordReason } from '../src/lib/production-admin-password.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const repoRoot = resolve(__dirname, '../..')

function readRepoFile(path: string): string {
  return readFileSync(resolve(repoRoot, path), 'utf8')
}

const initSource = readRepoFile('server/src/db/init-prisma.ts')
const appSource = readRepoFile('server/src/app.ts')
const envExample = readRepoFile('.env.example')
const installPanel = readRepoFile('scripts/install-panel.sh')
const serverPackage = readRepoFile('server/package.json')
const resetAdminPasswordSource = readRepoFile('server/src/scripts/reset-admin-password.ts')
const resetAdminPasswordEntry = readRepoFile('server/scripts/reset-admin-password.ts')

const guardIndex = initSource.indexOf('function assertDatabaseResetAllowed(')
const resetIndex = initSource.indexOf('await resetDatabaseFast()')
const guardCallIndex = initSource.indexOf('assertDatabaseResetAllowed(shouldReset)')

assert.notEqual(guardIndex, -1, 'database initialization must define a production reset safety guard')
assert.notEqual(guardCallIndex, -1, 'database initialization must call the reset safety guard')
assert.notEqual(resetIndex, -1, 'database initialization must keep resetDatabaseFast explicit')
assert.ok(
  guardIndex < guardCallIndex && guardCallIndex < resetIndex,
  'production reset guard must run before resetDatabaseFast()'
)
assert.ok(
  initSource.includes("process.env.NODE_ENV !== 'production'") &&
    initSource.includes('ALLOW_PRODUCTION_DATABASE_RESET') &&
    initSource.includes("const productionResetConfirmation = 'RESET_PRODUCTION_DATABASE'") &&
    initSource.includes('RESET_DATABASE is disabled in production'),
  'production database reset must require an explicit second confirmation phrase'
)
assert.ok(
  appSource.includes("resetDatabase: process.env.RESET_DATABASE === 'true' || process.env.RESET_DATABASE === '1'"),
  'app startup must pass RESET_DATABASE intent through initPrismaDatabase for guarded handling'
)
assert.ok(
  !envExample.match(/^ALLOW_PRODUCTION_DATABASE_RESET=/m) &&
    !installPanel.match(/^ALLOW_PRODUCTION_DATABASE_RESET=/m),
  'production database reset confirmation must not be enabled by default in env templates or installer output'
)

assert.equal(getUnsafeProductionAdminPasswordReason('aB4!xQ7'), 'shorter than 8 characters')
assert.equal(getUnsafeProductionAdminPasswordReason('aB4!xQ7z'), null)
assert.equal(getUnsafeProductionAdminPasswordReason('aB4!xQ7zR'), null)
assert.equal(getUnsafeProductionAdminPasswordReason(undefined), 'missing')
for (const placeholder of ['password', 'change_me_admin_password', 'replace-secret', 'generate-secret', 'placeholder']) {
  assert.equal(getUnsafeProductionAdminPasswordReason(placeholder), 'default or placeholder value')
}
assert.ok(
  initSource.includes('getUnsafeProductionAdminPasswordReason(configuredPassword)') &&
    initSource.includes('ADMIN_PASSWORD must be configured to a strong non-placeholder value in production') &&
    envExample.includes('ADMIN_PASSWORD=change_me_admin_password'),
  'production initialization must validate the configured password, including the example placeholder'
)
assert.ok(
  envExample.includes('ADMIN_EMAIL=admin@payincus.local') &&
    initSource.includes("process.env.ADMIN_EMAIL || process.env.ADMIN_INITIAL_EMAIL || 'admin@payincus.local'") &&
    !initSource.includes("email: 'admin@isvoro.com'"),
  'initial admin email must be configurable through ADMIN_EMAIL instead of being hardcoded'
)

assert.ok(
  serverPackage.includes('"reset:admin-password": "node --import tsx scripts/reset-admin-password.ts"') &&
    resetAdminPasswordEntry.includes("import '../src/scripts/reset-admin-password.js'") &&
    resetAdminPasswordSource.includes('getUnsafeProductionAdminPasswordReason(password)') &&
    resetAdminPasswordSource.includes('RESET_ADMIN_PASSWORD') &&
    resetAdminPasswordSource.includes('ADMIN_PASSWORD') &&
    resetAdminPasswordSource.includes("const unsafeProductionConfirmation = 'I_UNDERSTAND'") &&
    resetAdminPasswordSource.includes('ALLOW_UNSAFE_ADMIN_PASSWORD') &&
    resetAdminPasswordSource.includes('RESET_ADMIN_DISABLE_2FA') &&
    resetAdminPasswordSource.includes('twoFactorEnabled: false') &&
    resetAdminPasswordSource.includes('revokeAllUserRefreshTokens(userId)') &&
    resetAdminPasswordSource.includes('invalidateUserAccessTokens(userId)') &&
    !resetAdminPasswordSource.includes('console.log(password)'),
  'admin password reset script must be available, production guarded, and must not print plaintext passwords'
)

console.log('startup database safety checks passed')
