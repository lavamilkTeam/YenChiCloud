import { defineEventHandler, setResponseHeader } from 'h3'
import type { HealthResponse } from '../../shared/contracts/health'

export default defineEventHandler((event): HealthResponse => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { status: 'ok', service: 'lavamilk-manage' }
})
