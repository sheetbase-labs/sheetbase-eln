// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createBackgroundSweep } from './background-sweep.server'

let sweep = createBackgroundSweep('background-sweep-test')

beforeEach(() => {
  // A fresh instance per test: the in-flight guard must not leak across cases.
  sweep = createBackgroundSweep('background-sweep-test')
})

afterEach(() => {
  sweep.stop()
})

describe('background sweep', () => {
  it('stays off under a test runner unless it is switched on', () => {
    vi.stubEnv('SHEETBASE_SCHEDULER_ENABLED', '')
    vi.useFakeTimers()

    const tick = vi.fn(() => Promise.resolve())
    sweep.start(tick, 1_000)
    vi.advanceTimersByTime(10_000)

    expect(tick).not.toHaveBeenCalled()
  })

  it('runs shortly after boot and then on the interval, once per process', async () => {
    vi.stubEnv('SHEETBASE_SCHEDULER_ENABLED', 'true')
    vi.useFakeTimers()

    const tick = vi.fn(() => Promise.resolve())
    sweep.start(tick, 60_000)
    sweep.start(tick, 60_000)
    vi.advanceTimersByTime(5_000)

    expect(tick).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(60_000)

    expect(tick).toHaveBeenCalledTimes(2)
  })

  it('can start again once stopped', () => {
    vi.stubEnv('SHEETBASE_SCHEDULER_ENABLED', 'true')
    vi.useFakeTimers()

    const tick = vi.fn(() => Promise.resolve())
    sweep.start(tick, 60_000)
    sweep.stop()
    sweep.start(tick, 60_000)
    vi.advanceTimersByTime(5_000)

    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('skips overlapping ticks until the in-flight one settles, even after a rejection', async () => {
    vi.stubEnv('SHEETBASE_SCHEDULER_ENABLED', 'true')
    vi.useFakeTimers()

    let settle: (failed: boolean) => void = () => {}

    const tick = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          settle = (failed) => {
            if (failed) reject(new Error('boom'))
            else resolve()
          }
        }),
    )

    sweep.start(tick, 1_000)
    vi.advanceTimersByTime(5_000)

    expect(tick).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(10_000)

    expect(tick).toHaveBeenCalledTimes(1)

    settle(true)
    await vi.advanceTimersByTimeAsync(1_000)

    expect(tick).toHaveBeenCalledTimes(2)

    settle(false)
    await vi.advanceTimersByTimeAsync(1_000)

    expect(tick).toHaveBeenCalledTimes(3)
  })

  it('never runs when switched off, even outside tests', () => {
    vi.stubEnv('SHEETBASE_SCHEDULER_ENABLED', 'false')
    vi.useFakeTimers()

    const tick = vi.fn(() => Promise.resolve())
    sweep.start(tick, 1_000)
    vi.advanceTimersByTime(10_000)

    expect(tick).not.toHaveBeenCalled()
  })
})
