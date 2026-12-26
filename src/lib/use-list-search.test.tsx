import { act, cleanup, renderHook } from '@testing-library/react'
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useListSearch } from './use-list-search'

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function setup() {
  const history = createMemoryHistory({ initialEntries: ['/analysis'] })
  const router = createRouter({ routeTree: createRootRoute(), history })
  const onSearch = vi.fn()

  const { result } = renderHook(() => useListSearch('', onSearch), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <RouterContextProvider router={router}>{children}</RouterContextProvider>
    ),
  })

  return { history, onSearch, result }
}

describe('useListSearch', () => {
  it('writes the search once typing stops', () => {
    const { onSearch, result } = setup()

    act(() => {
      result.current.setValue('ELISA')
    })
    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(onSearch).toHaveBeenCalledExactlyOnceWith('ELISA')
  })

  it('leaves the address alone once a record is opening', () => {
    const { history, onSearch, result } = setup()

    act(() => {
      result.current.setValue('ELISA')
    })
    act(() => {
      history.push('/analysis/AN-0004')
    })
    act(() => {
      vi.advanceTimersByTime(500)
    })

    expect(onSearch).not.toHaveBeenCalled()
  })
})
