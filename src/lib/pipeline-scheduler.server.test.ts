// @vitest-environment node

import { afterAll, describe, expect, it, vi } from 'vitest'

import {
  createPipelineSchedulerTick,
  sweepPipelines,
} from './pipeline-scheduler.server'
import type { SchedulerConnection } from './pipeline-scheduler.server'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/test')
  vi.stubEnv(
    'FORMULA_DATABASE_URL',
    'postgresql://test:test@localhost:5432/test',
  )
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

afterAll(() => vi.unstubAllEnvs())

const FUTURE = '2999-01-01T00:00:00.000Z'

function schedule(id: string) {
  return {
    id,
    workspace_id: 'ws-1',
    definition_id: 'def-1',
    kind: 'interval',
    spec: {},
    enabled: true,
    last_run_at: null,
    next_run_at: FUTURE,
    last_evaluated_at: null,
    last_evaluated_sequence: null,
    input_watermarks: null,
    created_by_user_id: null,
  }
}

function connection(
  events: string[],
  name: string,
  rows: unknown[],
): SchedulerConnection {
  return {
    // SAFETY: the stub answers every query with the fixed rows the case supplies.
    query: vi.fn(async () => ({ rows })) as SchedulerConnection['query'],
    begin: async () => void events.push(`${name}:begin`),
    commit: async () => void events.push(`${name}:commit`),
    rollback: async () => void events.push(`${name}:rollback`),
    end: async () => void events.push(`${name}:end`),
  }
}

describe('sweepPipelines', () => {
  it('releases the listing connection before visiting any schedule', async () => {
    const events: string[] = []
    let opened = 0

    const connect = vi.fn(async () => {
      opened += 1

      return opened === 1
        ? connection(events, 'listing', [schedule('s1')])
        : connection(events, `item${opened}`, [])
    })

    await sweepPipelines({ connect, run: vi.fn() })

    expect(events.indexOf('listing:end')).toBeGreaterThanOrEqual(0)
    expect(events.indexOf('listing:end')).toBeLessThan(
      events.findIndex((event) => event.startsWith('item2:')),
    )
  })

  it('keeps visiting later schedules when one schedule fails', async () => {
    const events: string[] = []
    let opened = 0

    const connect = vi.fn(async () => {
      opened += 1

      if (opened === 1) {
        return connection(events, 'listing', [schedule('s1'), schedule('s2')])
      }

      if (opened === 2) throw new Error('connection refused')

      return connection(events, `item${opened}`, [])
    })

    await expect(sweepPipelines({ connect, run: vi.fn() })).resolves.toBe(0)

    // listing + failed first schedule + second schedule
    expect(connect).toHaveBeenCalledTimes(3)
    expect(events).toContain('item3:end')
  })
})

describe('createPipelineSchedulerTick', () => {
  it('runs every phase even when an earlier one throws', async () => {
    const order: string[] = []

    const tick = createPipelineSchedulerTick([
      {
        name: 'one',
        run: async () => {
          order.push('one')
          throw new Error('boom')
        },
      },
      { name: 'two', run: async () => void order.push('two') },
      { name: 'three', run: async () => void order.push('three') },
    ])

    await tick()

    expect(order).toEqual(['one', 'two', 'three'])
  })

  it('ignores an overlapping tick until the first settles', async () => {
    let release: () => void = () => {}
    const run = vi.fn(() => new Promise<void>((resolve) => (release = resolve)))
    const tick = createPipelineSchedulerTick([{ name: 'slow', run }])

    const first = tick()
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1))
    await tick()

    expect(run).toHaveBeenCalledTimes(1)

    release()
    await first

    const second = tick()
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2))
    release()
    await second

    expect(run).toHaveBeenCalledTimes(2)
  })
})
