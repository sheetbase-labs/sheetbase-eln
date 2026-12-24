// @vitest-environment node

import { describe, expect, it } from 'vitest'

import type { JobClient, JobContext } from '#/lib/jobs/define'

import { backgroundTaskJob } from './jobs.server'

const TASK = '00000000-0000-4000-8000-000000000001'

function contextWith(
  replies: Array<{ state: string; remaining: number }>,
  signal = new AbortController().signal,
) {
  const calls: unknown[][] = []

  const context = {
    jobId: 'job',
    retryCount: 0,
    signal,
    actor: { userId: 'u', workspaceId: 'w' },
    asActor: async <T>(work: (client: JobClient) => Promise<T>) =>
      work({
        query: async (_text: string, values?: unknown[]) => {
          calls.push(values ?? [])
          const reply = replies.shift() ?? { state: 'done', remaining: 0 }

          // SAFETY: the stub returns only the shape the job reads.
          return { rows: [{ r: reply }] } as never
        },
      }),
    asSystem: () => Promise.reject(new Error('not used')),
  } satisfies JobContext

  return { context, calls }
}

describe('the background task job', () => {
  it('runs batches as the person until nothing is left', async () => {
    const { context, calls } = contextWith([
      { state: 'running', remaining: 50 },
      { state: 'running', remaining: 25 },
      { state: 'done', remaining: 0 },
    ])

    await backgroundTaskJob.run({ taskId: TASK }, context)

    expect(calls).toEqual([
      [TASK, 25],
      [TASK, 25],
      [TASK, 25],
    ])
  })

  it('stops when the task was stopped', async () => {
    const { context, calls } = contextWith([
      { state: 'running', remaining: 50 },
      { state: 'stopped', remaining: 40 },
    ])

    await backgroundTaskJob.run({ taskId: TASK }, context)

    expect(calls).toHaveLength(2)
  })

  it('stops between batches when the worker is stopping', async () => {
    const abort = new AbortController()

    const { context, calls } = contextWith(
      [{ state: 'running', remaining: 50 }],
      abort.signal,
    )

    const done = backgroundTaskJob.run({ taskId: TASK }, context)

    abort.abort()
    await done

    expect(calls).toHaveLength(1)
  })

  it('is a job for a person, one at a time per task', () => {
    expect(backgroundTaskJob.kind).toBe('person')
    expect(backgroundTaskJob.policy).toBe('singleton')
  })
})
