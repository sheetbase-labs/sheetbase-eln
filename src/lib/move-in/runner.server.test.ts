// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { runLabMoves } from './runner.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.FORMULA_DATABASE_URL = 'postgresql://localhost:5432/unused'
  process.env.BETTER_AUTH_SECRET = 'test-secret-test-secret-test-secret'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-test-jwt-secret-000'
})

function fakeConnection(
  batches: Array<{ done: number; remaining: number; status: string }>,
) {
  const calls: string[] = []

  const query = vi.fn(async (text: string, values?: unknown[]) => {
    calls.push(text.trim().split(/\s+/).slice(0, 2).join(' '))

    if (text.includes('FROM api.lab_moves'))
      return {
        rows: [{ id: 'm1', workspace_id: 'w1', created_by_user_id: 'u1' }],
      }

    if (text.includes('set_config'))
      expect(JSON.parse(String(values?.[0]))).toMatchObject({
        sub: 'u1',
        workspace_id: 'w1',
      })

    if (text.includes('run_lab_move_batch')) {
      const next = batches.shift()

      if (!next) throw new Error('no more batches')

      return { rows: [{ r: { failed: 0, ...next } }] }
    }

    return { rows: [] }
  })

  return { calls, connect: async () => ({ query, end: async () => {} }) }
}

/** A connection that answers each query with `answer`, noting the first two words. */
function scriptedConnection(
  answer: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>,
) {
  const calls: string[] = []

  const query = async (text: string, values?: unknown[]) => {
    calls.push(text.trim().split(/\s+/).slice(0, 2).join(' '))

    return await answer(text, values)
  }

  return { calls, connect: async () => ({ query, end: async () => {} }) }
}

// The importer is stubbed, so nothing reads or writes files.
const noStorage = {
  putStream: vi.fn(),
  getStream: vi.fn(),
  head: vi.fn(),
  delete: vi.fn(),
}

describe('the lab move runner', () => {
  it('saves batch after batch as the person who started the move, each in its own transaction', async () => {
    const conn = fakeConnection([
      { done: 500, remaining: 700, status: 'running' },
      { done: 500, remaining: 200, status: 'running' },
      { done: 200, remaining: 0, status: 'done' },
    ])

    expect(await runLabMoves(conn.connect)).toEqual({ batches: 3, saved: 1200 })
    expect(conn.calls.filter((c) => c === 'BEGIN')).toHaveLength(3)
    expect(conn.calls.filter((c) => c === 'COMMIT')).toHaveLength(3)
  })

  it('stops when the move is stopped', async () => {
    const conn = fakeConnection([
      { done: 0, remaining: 700, status: 'stopped' },
    ])

    expect(await runLabMoves(conn.connect)).toEqual({ batches: 1, saved: 0 })
  })

  it('rolls back and leaves the move for the next tick when a batch fails', async () => {
    const conn = fakeConnection([])

    expect(await runLabMoves(conn.connect)).toEqual({ batches: 0, saved: 0 })
    expect(conn.calls).toContain('ROLLBACK')
  })

  it('brings notebooks and data files in one at a time once everything else is saved', async () => {
    const jobs = [
      {
        id: 'i1',
        kind: 'notebooks',
        name: 'Bench.eln',
        fileRecordId: 'f1',
        importFileId: null,
        sha256: 'ab',
        projectId: 'p1',
        source: 'Old ELN',
      },
      {
        id: 'i2',
        kind: 'datafiles',
        name: 'Reads.csv',
        fileRecordId: null,
        importFileId: 'f2',
        sha256: 'cd',
        projectId: 'p1',
        source: 'Old ELN',
      },
    ]

    const finished: unknown[] = []

    const conn = scriptedConnection(async (text, values) => {
      if (text.includes('FROM api.lab_moves'))
        return {
          rows: [{ id: 'm1', workspace_id: 'w1', created_by_user_id: 'u1' }],
        }

      if (text.includes('run_lab_move_batch'))
        return {
          rows: [
            {
              r: {
                done: 3,
                failed: 0,
                remaining: 2,
                status: 'running',
                files: 2,
              },
            },
          ],
        }

      if (text.includes('lab_move_next_file'))
        return { rows: [{ j: jobs.shift() ?? null }] }

      if (text.includes('lab_move_old_ids'))
        return { rows: [{ r: { 'OLD-1': 'SMP-0001' } }] }

      if (text.includes('finish_lab_move_file'))
        finished.push([values?.[0], JSON.parse(String(values?.[1]))])

      return { rows: [] }
    })

    const importFile = vi.fn(
      async (
        job: { kind: string },
        deps: {
          oldIds: (ids: string[]) => Promise<Record<string, string>>
        },
      ) =>
        job.kind === 'notebooks'
          ? { recordIds: ['r1'], oldIds: ['NB-1'] }
          : {
              datasetId: 'd1',
              revision: Number(
                Object.keys(await deps.oldIds(['OLD-1'])).length,
              ),
            },
    )

    const result = await runLabMoves(conn.connect, 20_000, 0, {
      depsFor: async () => ({
        context: {
          userId: 'u1',
          workspaceId: 'w1',
          sessionId: 's',
          token: 't',
        },
        request: new Request('http://localhost'),
        storage: noStorage,
      }),
      importFile,
    })

    expect(result).toEqual({ batches: 1, saved: 5 })
    expect(finished).toEqual([
      ['i1', { recordIds: ['r1'], oldIds: ['NB-1'] }],
      ['i2', { datasetId: 'd1', revision: 1 }],
    ])
    // One transaction for the batch and one for each file, plus the last
    // look that found none waiting.
    expect(conn.calls.filter((c) => c === 'COMMIT')).toHaveLength(4)
  })

  it('records a file that throws as failed and carries on', async () => {
    let given = false

    const finished: unknown[] = []

    const conn = scriptedConnection(async (text, values) => {
      if (text.includes('FROM api.lab_moves'))
        return {
          rows: [{ id: 'm1', workspace_id: 'w1', created_by_user_id: 'u1' }],
        }

      if (text.includes('run_lab_move_batch'))
        return {
          rows: [
            {
              r: {
                done: 0,
                failed: 0,
                remaining: 1,
                status: 'running',
                files: 1,
              },
            },
          ],
        }

      if (text.includes('lab_move_next_file')) {
        const j = given
          ? null
          : {
              id: 'i1',
              kind: 'notebooks',
              name: 'Bench.eln',
              fileRecordId: 'f1',
              projectId: 'p1',
              source: 'Old ELN',
            }

        given = true

        return { rows: [{ j }] }
      }

      if (text.includes('finish_lab_move_file'))
        finished.push(JSON.parse(String(values?.[1])))

      return { rows: [] }
    })

    await runLabMoves(conn.connect, 20_000, 0, {
      depsFor: async () => ({
        context: {
          userId: 'u1',
          workspaceId: 'w1',
          sessionId: 's',
          token: 't',
        },
        request: new Request('http://localhost'),
        storage: noStorage,
      }),
      importFile: async () => {
        throw new Error('storage down')
      },
    })

    expect(finished).toEqual([
      { error: 'This file could not be brought in. Try again.' },
    ])
  })
})
