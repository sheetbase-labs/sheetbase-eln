import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { notebookDataClient } from './notebook-data'
import { useCanArchive } from './use-can-archive'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function setup(status: string, state: string | null, closed = false) {
  const list = vi
    .spyOn(notebookDataClient, 'list')
    .mockImplementation((resource) =>
      Promise.resolve(
        resource === 'review_submissions' && state
          ? [{ id: 's1', revision_id: 'r1', state }]
          : [],
      ),
    )

  const client = new QueryClient()

  const hook = renderHook(
    () =>
      useCanArchive({
        recordId: 'e1',
        kind: 'experiment',
        status,
        closed,
      }),
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  )

  return { ...hook, list, client }
}

describe('useCanArchive', () => {
  it("says no during a review that the lab's own status does not show", async () => {
    const { result } = setup('doing', 'submitted')
    await waitFor(() => expect(result.current).toBe(false))
  })

  it.each(['withdrawn', 'changes_requested', null])(
    'says yes once the review is %s',
    async (state) => {
      const { result, client } = setup('doing', state)
      await waitFor(() => expect(client.isFetching()).toBe(0))
      expect(result.current).toBe(true)
    },
  )

  it('goes by the built-in status before the review has loaded', () => {
    expect(setup('in_review', null).result.current).toBe(false)
  })

  it('says no without asking once the record is signed or archived', () => {
    const { result, list } = setup('doing', 'submitted', true)
    expect(result.current).toBe(false)
    expect(list).not.toHaveBeenCalled()
  })
})
