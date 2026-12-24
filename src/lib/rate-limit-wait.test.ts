import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  rateLimitWaitUntil,
  retryDelayMs,
  waitOutRateLimit,
} from './rate-limit-wait'

afterEach(() => {
  vi.useRealTimers()
})

describe('retryDelayMs', () => {
  it('waits the retry-after plus up to two seconds, so panes do not return together', () => {
    expect(retryDelayMs('3', () => 0)).toBe(3_000)
    expect(retryDelayMs('3', () => 0.5)).toBe(4_000)
    expect(retryDelayMs('3', () => 0.999)).toBeLessThan(5_000)
  })

  it('caps a long retry-after and tolerates a missing one', () => {
    expect(retryDelayMs('600', () => 0)).toBe(60_000)
    expect(retryDelayMs(null, () => 0)).toBe(1_000)
    expect(retryDelayMs('soon', () => 0)).toBe(1_000)
  })
})

describe('waitOutRateLimit', () => {
  it('reports the wait while it lasts and clears it after', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)

    const waiting = waitOutRateLimit('4')

    expect(rateLimitWaitUntil()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(3_999)
    expect(rateLimitWaitUntil()).not.toBeNull()
    await vi.advanceTimersByTimeAsync(2)
    await waiting
    expect(rateLimitWaitUntil()).toBeNull()
  })
})
