import { QueryClient } from '@tanstack/react-query'

import {
  DataClientError,
  dropSharedReads,
  onRowsChanged,
} from '#/lib/data-client'
import { requestShellRefresh } from '#/lib/shell-refresh'

export function shouldRetryQuery(failureCount: number, error: Error): boolean {
  if (
    error instanceof DataClientError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  ) {
    return false
  }

  return failureCount < 3
}

const EDITING_CACHES = new Set([
  'notebook',
  'scientific-table',
  'scientific-tables',
  'scientific-rows',
  'scientific-all-rows',
  'scientific-formulas',
  'scientific-dependencies',
  'scientific-calculation-results',
  'formula',
  'calculation',
  'comments',
])

function isFrozenRevisionQuery(queryKey: readonly unknown[]): boolean {
  return queryKey[0] === 'rev-007' && queryKey[1] === 'revision'
}

function isEditingCache(key: string): boolean {
  return (
    EDITING_CACHES.has(key) ||
    key.startsWith('sheet-') ||
    key === 'composed-sheet'
  )
}

const EDITING_PATHS =
  /^\/(blocks?|comments?|scientific_|rpc\/\w*(block|scientific|sheet|cell|comment|row|formula|draft)\w*)/

export function refreshAfterWrites(
  queryClient: QueryClient,
  delayMs = 400,
  minIntervalMs = 6000,
): () => void {
  let lastRun = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let shellTimer: ReturnType<typeof setTimeout> | null = null
  let shellWanted = false

  const stop = onRowsChanged((path) => {
    if (EDITING_PATHS.test(path)) return
    shellWanted = true

    if (timer !== null) return
    const wait = Math.max(delayMs, lastRun + minIntervalMs - Date.now())
    timer = setTimeout(() => {
      timer = null
      lastRun = Date.now()
      void queryClient.invalidateQueries({
        predicate: (query) =>
          !isEditingCache(String(query.queryKey[0])) &&
          !isFrozenRevisionQuery(query.queryKey),
      })

      if (shellWanted && shellTimer === null) {
        shellWanted = false
        requestShellRefresh()

        shellTimer = setTimeout(() => {
          shellTimer = null

          if (shellWanted) {
            shellWanted = false
            requestShellRefresh()
          }
        }, 3000)
      }
    }, wait)
  })

  return () => {
    stop()

    if (timer !== null) clearTimeout(timer)

    if (shellTimer !== null) clearTimeout(shellTimer)
    timer = null
    shellTimer = null
  }
}

/**
 * The data client answers a repeated read from memory for a second. Saves and
 * live events clear that memory, but work done elsewhere (a pipeline run, a
 * server route) changes rows without either, and its refresh then got the
 * answer from before the work ended. Asking for fresh data now always reads.
 */
export function readFreshAfterInvalidation(queryClient: QueryClient): void {
  const invalidate = queryClient.invalidateQueries.bind(queryClient)
  let clearedThisTick = false

  queryClient.invalidateQueries = (...args) => {
    // One refresh often names several keys; reads they share still go out once.
    if (!clearedThisTick) {
      clearedThisTick = true
      dropSharedReads()
      queueMicrotask(() => {
        clearedThisTick = false
      })
    }

    return invalidate(...args)
  }
}

export function createRouterContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,

        staleTime: 30_000,
      },
    },
  })

  if (typeof window !== 'undefined') {
    readFreshAfterInvalidation(queryClient)
    refreshAfterWrites(queryClient)
  }

  return {
    queryClient,
  }
}
