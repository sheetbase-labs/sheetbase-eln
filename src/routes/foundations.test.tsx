import { afterEach, describe, expect, it, vi } from 'vitest'

import { Route } from './foundations'

afterEach(() => {
  vi.unstubAllEnvs()
})

function runGate() {
  // SAFETY: `beforeLoad` takes no parameters and reads only the build flag;

  Route.options.beforeLoad?.({} as never)
}

describe('/foundations route gate (UI-008)', () => {
  it('does not redirect in dev/test', () => {
    expect(() => runGate()).not.toThrow()
  })

  it('redirects to / in production builds', () => {
    vi.stubEnv('PROD', true)

    try {
      runGate()
      throw new Error('expected beforeLoad to throw a redirect')
    } catch (err) {
      expect(err).toBeInstanceOf(Response)
      // SAFETY: The instanceof check above establishes a Response; TanStack

      const res = err as Response & { options?: { to?: string } }
      expect(res.status).toBe(307)
      expect(res.options?.to).toBe('/')
    }
  })
})
