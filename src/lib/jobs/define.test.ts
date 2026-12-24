// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { catalogued, defineJob } from './define'
import type { JobContext } from './define'
import { backgroundRunsHere, processRole } from './process-role.server'

// SAFETY: the jobs under test never touch their context; they only receive it.
const context = {} as JobContext

describe('defining jobs', () => {
  it('wants a plain hyphenated name', () => {
    expect(() =>
      defineJob({
        name: 'Big Import',
        kind: 'system',
        payload: z.object({}),
        run: async () => {},
      }),
    ).toThrow(/lowercase words joined by hyphens/)
  })

  it('keeps schedules for system jobs, never a person’s', () => {
    expect(() =>
      defineJob({
        name: 'nightly-thing',
        kind: 'person',
        payload: z.object({}),
        schedule: { cron: '0 2 * * *' },
        run: async () => {},
      }),
    ).toThrow(/only system jobs/)
  })

  it('checks a stored payload against the job’s own schema before running it', async () => {
    const run = vi.fn(async () => {})

    const job = catalogued(
      defineJob({
        name: 'count-rows',
        kind: 'system',
        payload: z.object({ rows: z.number() }),
        run,
      }),
    )

    await job.runStored({ rows: 3 }, context)
    expect(run).toHaveBeenCalledWith({ rows: 3 }, context)

    await expect(job.runStored({ rows: 'three' }, context)).rejects.toThrow()
    expect(run).toHaveBeenCalledTimes(1)
  })
})

describe('process role', () => {
  it('runs background work everywhere except a web process', () => {
    expect(processRole({})).toBe('all')
    expect(processRole({ SHEETBASE_PROCESS_ROLE: 'worker' })).toBe('worker')
    expect(backgroundRunsHere({ SHEETBASE_PROCESS_ROLE: 'web' })).toBe(false)
    expect(backgroundRunsHere({ SHEETBASE_PROCESS_ROLE: 'worker' })).toBe(true)
    expect(backgroundRunsHere({})).toBe(true)
  })
})
