import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { createInstantBulk } from './instant-bulk'
import { defineInstantEntity } from './instant-entity'

interface Row {
  id: string
  archived: boolean
  version: number
}

const entity = defineInstantEntity<Row>({
  name: 'bulk-row',
  getKey: (row) => row.id,
  version: (row) => row.version,
})

const start: Row[] = ['a', 'b', 'c'].map((id) => ({
  id,
  archived: false,
  version: 1,
}))

function setup() {
  const queryClient = new QueryClient()
  const store = entity.store(queryClient)
  store.ingest(start)

  const report = vi.fn()
  const sent: { id: string; version: number }[] = []
  let answer: (refused: Map<string, string>) => void = () => {}
  let refreshed = false

  const bulk = createInstantBulk(queryClient, entity, {
    keys: ['a', 'b', 'c'],
    apply: (draft) => {
      draft.archived = true
    },
    save: (rows) => {
      for (const [id, row] of rows) sent.push({ id, version: row.version })

      return new Promise((resolve) => {
        answer = resolve
      })
    },
    // The refetched list: the server archived a and c, and refused b.
    refresh: () => {
      refreshed = true
      store.ingest([
        { id: 'a', archived: true, version: 2 },
        { id: 'c', archived: true, version: 2 },
      ])

      return Promise.resolve()
    },
    describeFailures: (failed) =>
      [...failed].map(([id, why]) => `${id}: ${why}`).join('; '),
    describeError: (error) => `Not saved: ${error.message}`,
    report,
  })

  const archived = () =>
    ['a', 'b', 'c'].map((id) => store.collection.get(id)?.archived)

  return {
    store,
    bulk,
    report,
    sent,
    archived,
    answer: (m: Map<string, string>) => answer(m),
    refreshed: () => refreshed,
  }
}

describe('createInstantBulk', () => {
  it('shows every row changed at once and puts back only the refused one', async () => {
    const { bulk, report, sent, archived, answer, refreshed } = setup()

    const done = bulk.run()
    await vi.waitFor(() => expect(sent).toHaveLength(3))
    expect(archived()).toEqual([true, true, true])
    expect(sent.map((s) => s.version)).toEqual([1, 1, 1])

    answer(new Map([['b', 'This one is locked.']]))
    const refused = await done

    expect(refused).toEqual(['b'])
    expect(refreshed()).toBe(true)
    expect(archived()).toEqual([true, false, true])
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith('b: This one is locked.')
  })

  it('puts every row back and says why when the whole call fails', async () => {
    const queryClient = new QueryClient()
    const store = entity.store(queryClient)
    store.ingest(start.map((row) => ({ ...row, id: `x${row.id}` })))
    const report = vi.fn()

    const bulk = createInstantBulk(queryClient, entity, {
      keys: ['xa', 'xb'],
      apply: (draft) => {
        draft.archived = true
      },
      save: () => Promise.reject(new Error('offline')),
      refresh: () => Promise.resolve(),
      describeFailures: () => 'unused',
      describeError: (error) => `Not saved: ${error.message}`,
      report,
    })

    await bulk.run()

    expect(store.collection.get('xa')?.archived).toBe(false)
    expect(store.collection.get('xb')?.archived).toBe(false)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report).toHaveBeenCalledWith('Not saved: offline')
  })

  it('keeps a changed row changed when the fetched list no longer has it', async () => {
    const queryClient = new QueryClient()
    const store = entity.store(queryClient)
    store.ingest(start.map((row) => ({ ...row, id: `y${row.id}` })))

    const bulk = createInstantBulk(queryClient, entity, {
      keys: ['ya', 'yb'],
      apply: (draft) => {
        draft.archived = true
      },
      save: () => Promise.resolve(new Map()),
      // Archived rows leave the list, so nothing fetched mentions them.
      refresh: () => Promise.resolve(),
      describeFailures: () => 'unused',
      describeError: (error) => error.message,
      report: vi.fn(),
    })

    await bulk.run()

    expect(store.collection.get('ya')?.archived).toBe(true)
    expect(store.confirmed('yb')?.archived).toBe(true)
  })
})
