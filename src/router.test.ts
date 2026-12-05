// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'

import { ROOT_CONTEXT_QUERY_KEY } from './lib/root-context-cache'
import { getRouter } from './router'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

describe('getRouter', () => {
  it('drops the cached root context whenever the router is invalidated', async () => {
    const router = getRouter()
    const { queryClient } = router.options.context
    queryClient.setQueryData(ROOT_CONTEXT_QUERY_KEY, { cached: true })
    await router.invalidate().catch(() => undefined)
    expect(queryClient.getQueryData(ROOT_CONTEXT_QUERY_KEY)).toBeUndefined()
  })

  it('keeps other cached queries', async () => {
    const router = getRouter()
    const { queryClient } = router.options.context
    queryClient.setQueryData(['experiments'], ['EXP-1'])
    await router.invalidate().catch(() => undefined)
    expect(queryClient.getQueryData(['experiments'])).toEqual(['EXP-1'])
  })
})
