import { describe, expect, it } from 'vitest'

import {
  createRateLimiter,
  defaultRateLimitOptions,
  sessionRateLimitOptions,
} from './rate-limit'

describe('fixed-window rate limiter', () => {
  it('allows up to the cap inside one window', () => {
    const limiter = createRateLimiter({ maxRequests: 3, windowSeconds: 60 })
    const t = 1_000_000
    expect(limiter.hit('k', t).allowed).toBe(true)
    expect(limiter.hit('k', t).allowed).toBe(true)
    expect(limiter.hit('k', t).allowed).toBe(true)
    const blocked = limiter.hit('k', t)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0)
  })

  it('resets on the next window', () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowSeconds: 60 })
    const t = 1_000_000
    expect(limiter.hit('k', t).allowed).toBe(true)
    expect(limiter.hit('k', t).allowed).toBe(false)

    expect(limiter.hit('k', t + 61_000).allowed).toBe(true)
  })

  it('keys principals independently', () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowSeconds: 60 })
    const t = 1_000_000
    expect(limiter.hit('a', t).allowed).toBe(true)
    expect(limiter.hit('a', t).allowed).toBe(false)
    expect(limiter.hit('b', t).allowed).toBe(true)
  })
})

describe('defaultRateLimitOptions', () => {
  it('falls back to safe defaults for missing or invalid values', () => {
    expect(defaultRateLimitOptions({})).toEqual({
      maxRequests: 600,
      windowSeconds: 60,
    })
    expect(
      defaultRateLimitOptions({
        SHEETBASE_RATE_LIMIT_MAX: 0,
        SHEETBASE_RATE_LIMIT_WINDOW_SECONDS: -5,
      }),
    ).toEqual({ maxRequests: 0, windowSeconds: -5 })
  })
})

describe('rate limiter memory bound', () => {
  it('keeps counting correctly across the stale-entry sweep', () => {
    const limiter = createRateLimiter({ maxRequests: 1, windowSeconds: 60 })
    const first = 0
    const second = 61_000

    for (let i = 0; i <= 10_001; i += 1) limiter.hit(`old-${i}`, first)
    expect(limiter.hit('old-0', first).allowed).toBe(false)

    expect(limiter.hit('new-0', second).allowed).toBe(true)
    expect(limiter.hit('new-0', second).allowed).toBe(false)

    expect(limiter.hit('old-0', second).allowed).toBe(true)
    expect(limiter.hit('old-0', second).allowed).toBe(false)

    for (let i = 1; i <= 10_001; i += 1) limiter.hit(`new-${i}`, second)
    expect(limiter.hit('new-10001', second).allowed).toBe(false)
    expect(limiter.hit('new-0', second).allowed).toBe(false)
  })
})

describe('sessionRateLimitOptions', () => {
  it('lets a browser session make five times what a token may', () => {
    expect(sessionRateLimitOptions({})).toEqual({
      maxRequests: 3_000,
      windowSeconds: 60,
    })
    expect(defaultRateLimitOptions({}).maxRequests).toBe(600)
  })

  it('follows a general cap that was raised above it', () => {
    expect(
      sessionRateLimitOptions({ SHEETBASE_RATE_LIMIT_MAX: 100_000 })
        .maxRequests,
    ).toBe(100_000)
    expect(
      sessionRateLimitOptions({ SHEETBASE_RATE_LIMIT_MAX: 600 }).maxRequests,
    ).toBe(3_000)
  })

  it('takes its own setting and shares the window', () => {
    expect(
      sessionRateLimitOptions({
        SHEETBASE_RATE_LIMIT_SESSION_MAX: 50,
        SHEETBASE_RATE_LIMIT_WINDOW_SECONDS: 30,
      }),
    ).toEqual({ maxRequests: 50, windowSeconds: 30 })
  })
})
