import { describe, expect, it, vi } from 'vitest'

import { runLabMoves } from './runner.server'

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
})
