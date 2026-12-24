// @vitest-environment node

import { describe, expect, it, vi } from 'vitest'

import type { DataClient } from '../data-client'
import type { RecordHook, RecordHookDeps } from './record-hooks.server'
import type { ReindexOptions } from './reindex.server'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
  process.env.POSTGREST_URL = 'http://postgrest.test'
})

const { REINDEX_STOP_AFTER, reindexPlugin, reindexStopMessage } =
  await import('./reindex.server')

const unused = async (): Promise<never> => {
  throw new Error('not used by a reindex')
}

function recordsClient(count: number): DataClient {
  const records = Array.from({ length: count }, (_, index) => ({
    id: `r${index}`,
    identifier: `REC-${index}`,
    kind: 'sample',
    title: `Record ${index}`,
  }))

  return {
    list: async <T>(_resource: string, query = '') => {
      const offset = Number(/offset=(\d+)/.exec(query)?.[1] ?? 0)
      const limit = Number(/limit=(\d+)/.exec(query)?.[1] ?? 200)

      // SAFETY: a reindex only lists `records`, so the rows are records whatever T is.
      return records.slice(offset, offset + limit) as T[]
    },
    count: unused,
    rpc: unused,
    insert: unused,
    patch: unused,
    remove: unused,
  }
}

// SAFETY: a reindex reads only these fields of a hook.
const hook = {
  id: 'index-structures',
  extensionId: 'e1',
  extensionKey: 'chem',
  extensionName: 'Chemistry',
  declaration: { timing: 'after' },
} as RecordHook

function deps(): RecordHookDeps & { saved: string[] } {
  const saved: string[] = []

  return {
    saved,
    hooksFor: async () => [hook],
    loadRecord: unused,
    // SAFETY: a reindex only stores index entries.
    store: {
      storeIndex: async (entry: { recordId: string }) => {
        saved.push(entry.recordId)
      },
    } as never,
  }
}

const caller = { workspaceId: 'w1', actorUserId: 'u1' }

describe('reindexing a plugin', () => {
  it('stops early, with one error for an admin, when every record fails the same way', async () => {
    const runHook = vi.fn<NonNullable<ReindexOptions['runHook']>>(async () => {
      throw new Error('ModuleNotFoundError: rdkit')
    })

    const recordStop = vi.fn<NonNullable<ReindexOptions['recordStop']>>(
      async () => {},
    )

    const result = await reindexPlugin(
      recordsClient(1_000),
      caller,
      'chem',
      deps(),
      { runHook, recordStop },
    )

    // Four records run at a time, so a few past the limit may already be in flight.
    expect(runHook.mock.calls.length).toBeLessThan(REINDEX_STOP_AFTER + 4)
    expect(result.indexed).toBe(0)
    expect(result.stopped).toEqual([
      {
        hookId: 'index-structures',
        message: reindexStopMessage('ModuleNotFoundError: rdkit'),
      },
    ])
    expect(recordStop).toHaveBeenCalledTimes(1)
    expect(recordStop).toHaveBeenCalledWith(
      expect.objectContaining({ extensionId: 'e1', extensionKey: 'chem' }),
    )
  })

  it('keeps going when some records work, or the failures differ', async () => {
    let call = 0

    const runHook = vi.fn<NonNullable<ReindexOptions['runHook']>>(async () => {
      call++

      if (call % 3 === 0) {
        return { index: [{ index: 'structures', text: 'C1CCCCC1' }] }
      }

      throw new Error(`bad structure ${call}`)
    })

    const recordStop = vi.fn(async () => {})

    const result = await reindexPlugin(
      recordsClient(60),
      caller,
      'chem',
      deps(),
      {
        runHook,
        recordStop,
      },
    )

    expect(runHook).toHaveBeenCalledTimes(60)
    expect(result.stopped).toEqual([])
    expect(recordStop).not.toHaveBeenCalled()
  })
})
