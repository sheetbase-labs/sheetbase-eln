import { describe, expect, it } from 'vitest'

import {
  evaluateMigrationCompatibility,
  livenessResponse,
  readinessResponse,
  runReadinessWithWake,
} from './health'
import type { ReadinessReport } from './health'
import { REQUEST_ID_HEADER } from './request-id'
import {
  CONTENT_SECURITY_POLICY,
  X_CONTENT_TYPE_OPTIONS,
} from './security-headers'

describe('livenessResponse', () => {
  it('returns 200 with status live and stamps the request id', async () => {
    const request = new Request('http://localhost/api/health/live', {
      headers: { [REQUEST_ID_HEADER]: 'probe-live-1' },
    })

    const response = livenessResponse(request)
    expect(response.status).toBe(200)
    expect(response.headers.get(REQUEST_ID_HEADER)).toBe('probe-live-1')
    expect(response.headers.get(X_CONTENT_TYPE_OPTIONS)).toBe('nosniff')
    expect(response.headers.get(CONTENT_SECURITY_POLICY)).toMatch(
      /default-src 'self'/,
    )
    expect(await response.json()).toEqual({ status: 'live' })
  })
})

describe('readinessResponse', () => {
  it('returns 200 when the report is ready', async () => {
    const request = new Request('http://localhost/api/health/ready')

    const response = readinessResponse(request, {
      status: 'ready',
      artifact: { version: 'local', digest: 'untracked' },
      database: { ok: true, latencyMs: 1 },
      postgrest: { ok: true, latencyMs: 2 },
    })

    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.status).toBe('ready')
    expect(body.database.ok).toBe(true)
    expect(body.postgrest.ok).toBe(true)
    // Error detail is stripped from the public body.
    expect(body.database.error).toBeUndefined()
  })

  it('returns 503 when either dependency is not ready', async () => {
    const request = new Request('http://localhost/api/health/ready')

    const response = readinessResponse(request, {
      status: 'not_ready',
      artifact: { version: 'local', digest: 'untracked' },
      database: { ok: true, latencyMs: 1 },
      postgrest: { ok: false, latencyMs: 2 },
    })

    expect(response.status).toBe(503)
    expect((await response.json()).postgrest.ok).toBe(false)
  })

  it('stamps a generated request id when none is provided', () => {
    const request = new Request('http://localhost/api/health/ready')

    const response = readinessResponse(request, {
      status: 'ready',
      artifact: { version: 'local', digest: 'untracked' },
      database: { ok: true, latencyMs: 1 },
      postgrest: { ok: true, latencyMs: 2 },
    })

    expect(response.headers.get(REQUEST_ID_HEADER)).toMatch(/^[a-f0-9]{32}$/)
  })
})

describe('evaluateMigrationCompatibility', () => {
  it('accepts only the exact migration baked into a deployed artifact', () => {
    expect(
      evaluateMigrationCompatibility('1784920000000', '1784920000000'),
    ).toEqual({
      status: 'compatible',
      expected: '1784920000000',
      applied: '1784920000000',
    })
    expect(
      evaluateMigrationCompatibility('1784920000000', '1784910000000'),
    ).toEqual({
      status: 'incompatible',
      expected: '1784920000000',
      applied: '1784910000000',
    })
  })

  it('reports local development as not checked when no artifact contract exists', () => {
    expect(evaluateMigrationCompatibility('untracked', null)).toEqual({
      status: 'not_checked',
      expected: 'untracked',
      applied: null,
    })
  })
})

describe('runReadinessWithWake', () => {
  const report = (
    ok: boolean,
    migration?: 'incompatible',
  ): ReadinessReport => ({
    status: ok ? 'ready' : 'not_ready',
    artifact: { version: 'v', digest: 'd' },
    database: {
      ok: !migration,
      latencyMs: 1,
      migration: migration
        ? { status: migration, expected: 'a', applied: 'b' }
        : undefined,
    },
    postgrest: { ok, latencyMs: 1 },
  })

  /** A clock that moves only when the code sleeps. */
  function clock() {
    let time = 0

    return {
      now: () => time,
      sleep: async (ms: number) => {
        time += ms
      },
    }
  }

  it('waits for a dependency that is still waking and answers ready', async () => {
    const answers = [false, false, true].map((ok) => report(ok))
    let calls = 0

    const result = await runReadinessWithWake(
      async () => answers[calls++] ?? report(true),
      { ...clock(), budgetMs: 10_000, pauseMs: 500 },
    )

    expect(result.status).toBe('ready')
    expect(calls).toBe(3)
  })

  it('answers not ready once the budget is spent, with the last report', async () => {
    let calls = 0

    const result = await runReadinessWithWake(
      async () => {
        calls += 1

        return report(false)
      },
      { ...clock(), budgetMs: 2_000, pauseMs: 500 },
    )

    expect(result.status).toBe('not_ready')
    expect(calls).toBeGreaterThan(1)
    expect(calls).toBeLessThan(6)
  })

  it('does not wait on a migration the artifact cannot use', async () => {
    let calls = 0

    const result = await runReadinessWithWake(
      async () => {
        calls += 1

        return report(false, 'incompatible')
      },
      { ...clock(), budgetMs: 10_000, pauseMs: 500 },
    )

    expect(result.status).toBe('not_ready')
    expect(calls).toBe(1)
  })
})
