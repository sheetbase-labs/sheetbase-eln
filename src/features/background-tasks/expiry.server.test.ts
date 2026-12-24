// @vitest-environment node

import { describe, expect, it } from 'vitest'

import type { JobClient } from '#/lib/jobs/define'

import { deleteExpiredExports } from './expiry.server'

const TASK = '00000000-0000-4000-8000-000000000001'

function contextWith(
  lists: Array<Array<{ task_id: string; storage_key: string }>>,
) {
  const marked: unknown[][] = []

  return {
    marked,
    context: {
      signal: new AbortController().signal,
      asSystem: async <T>(work: (client: JobClient) => Promise<T>) =>
        work({
          query: async (text: string, values?: unknown[]) => {
            if (text.includes('expired_background_export_files'))
              // SAFETY: the stub returns only the rows the job reads.
              return { rows: lists.shift() ?? [] } as never

            marked.push(values ?? [])

            // SAFETY: the stub returns only the rows the job reads.
            return { rows: [{ marked: true }] } as never
          },
        }),
    },
  }
}

describe('expired export files', () => {
  it('deletes only the files the database names and marks each task', async () => {
    const deleted: string[] = []

    const { context, marked } = contextWith([
      [{ task_id: TASK, storage_key: 'ws/obj/abc' }],
    ])

    const removed = await deleteExpiredExports(context, {
      delete: async (key) => {
        deleted.push(key)
      },
    })

    expect(removed).toBe(1)
    expect(deleted).toEqual(['ws/obj/abc'])
    expect(marked).toEqual([[TASK, 'ws/obj/abc']])
  })

  it('touches nothing when nothing has expired', async () => {
    const deleted: string[] = []
    const { context, marked } = contextWith([])

    expect(
      await deleteExpiredExports(context, {
        delete: async (key) => {
          deleted.push(key)
        },
      }),
    ).toBe(0)
    expect(deleted).toEqual([])
    expect(marked).toEqual([])
  })
})
