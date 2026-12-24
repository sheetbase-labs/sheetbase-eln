import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { defineInstantEntity } from './instant-entity'
import { createInstantSave, useInstantRows } from './instant-save'

interface Row {
  id: string
  archived: boolean
  version: number
}

const entity = defineInstantEntity<Row>({
  name: 'list-row',
  getKey: (row) => row.id,
  version: (row) => row.version,
})

const active = (row: Row) => !row.archived

afterEach(cleanup)

describe('useInstantRows', () => {
  it('brings a row back at its old place when an undo changes it after the list dropped it', async () => {
    const queryClient = new QueryClient()

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    let server: Row[] = [
      { id: 'a', archived: false, version: 1 },
      { id: 'b', archived: false, version: 1 },
      { id: 'c', archived: false, version: 1 },
    ]

    const setArchived = (archived: boolean) => {
      server = server.map((row) =>
        row.id === 'b' ? { ...row, archived, version: row.version + 1 } : row,
      )

      return Promise.resolve(server.find((row) => row.id === 'b')!)
    }

    const save = createInstantSave(queryClient, entity, {
      key: () => 'b',
      apply: (draft, archived: boolean) => {
        draft.archived = archived
      },
      save: (archived) => setArchived(archived),
      row: (saved) => saved,
      describeError: (error) => error.message,
      report: vi.fn(),
    })

    const { result, rerender } = renderHook(
      ({ rows }: { rows: Row[] }) => useInstantRows(entity, rows, active),
      { wrapper, initialProps: { rows: server } },
    )

    const ids = () => result.current?.map((row) => row.id)
    expect(ids()).toEqual(['a', 'b', 'c'])

    // Archived: it leaves at once, and the list fetched again no longer has it.
    await act(() => save.run(true))
    expect(ids()).toEqual(['a', 'c'])
    rerender({ rows: server.filter(active) })
    expect(ids()).toEqual(['a', 'c'])

    // Undo: it is back in its place before the list is fetched again...
    let undone: Promise<void> | undefined

    act(() => {
      undone = save.run(false)
    })

    expect(ids()).toEqual(['a', 'b', 'c'])
    await act(() => undone)
    expect(ids()).toEqual(['a', 'b', 'c'])

    // ...and stays once it is.
    rerender({ rows: server.filter(active) })
    await waitFor(() => expect(ids()).toEqual(['a', 'b', 'c']))
  })
})
