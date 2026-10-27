import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAccountDatabase } from '../index.ts'

test('account database is optional, configured failures block readiness and hide connection errors', async () => {
  const empty = createAccountDatabase('')
  await empty.ready()
  assert.deepEqual(await empty.status(), { state: 'unconfigured', database: null })
  let failure = false, closed = false
  const bound = createAccountDatabase('configured', { store: {
    verify: async () => { if (failure) throw new Error('private connection details'); return 'lavamilk_account' },
    close: async () => { closed = true },
  } })
  assert.deepEqual(await bound.status(), { state: 'connected', database: 'lavamilk_account' })
  failure = true
  await assert.rejects(bound.ready())
  assert.deepEqual(await bound.status(), { state: 'unavailable', database: null })
  await bound.close()
  assert(closed)
})
