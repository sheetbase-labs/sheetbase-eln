import { QueryClient } from '@tanstack/react-query'

import { DataClientError, onRowsChanged } from '#/lib/data-client'
import { requestShellRefresh } from '#/lib/shell-refresh'

/**
 * A request the server refused (not found, not allowed, bad input) answers the
 * same way every time, so retrying it only repeats the wait and the request.
 * Timeouts, rate limits and server or network failures still retry.
 */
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

/**
 * Caches that hold what a person is typing into or editing cell by cell. A
 * write made from them must not refetch them under the person's hands.
 */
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

/** Sheet grids are edited in place too; refetching one mid-edit drops the selection. */
/**
 * A frozen revision and its sheet evidence are sealed when it is submitted, so
 * a blanket refresh only redraws what cannot have changed. Writes that do
 * change it (a new decision, a withdrawal) invalidate it by key.
 */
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

/** Writes that come from typing or cell editing, which no sidebar count shows. */
const EDITING_PATHS =
  /^\/(blocks?|comments?|scientific_|rpc\/\w*(block|scientific|sheet|cell|comment|row|formula|draft)\w*)/

/**
 * After this tab saves something, every other cached list, count, header and
 * sidebar row that could show it is marked stale (and refetched when on
 * screen). Without this each mutation has to remember every other place that
 * shows its data, and the ones it forgets keep the old value until a reload.
 * Writes that arrive in a burst are folded into one refresh, and refreshes
 * are spaced out: a long import or review makes many writes, and refetching
 * every open view after each one would swamp the server's rate limit.
 */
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
    // The sidebar's counts, pinned items and bell come from the shell, which is
    // loaded separately from the queries. Writes from a notebook or a grid
    // arrive many times a minute and cannot change them, and nothing else on
    // screen shows them, so they skip the refresh altogether.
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
        // At most one shell reload every few seconds.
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

export function createRouterContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        // Live reconciliation is handled by the LIVE-003 SSE coordinator
        // (src/lib/live-events.ts), which invalidates the narrowest
        // affected query keys when a durable change event arrives.
        // Window-focus refetching would duplicate that work with a burst
        // of requests every time the user alt-tabs back, which makes the
        // app feel sluggish. Disable it; the stream keeps caches fresh.
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
        // A short stale window lets cached data render immediately on
        // remount/navigation without forcing a background refetch on
        // every single mount (the default staleTime of 0 refetches on
        // every mount, which churns the network and the UI).
        staleTime: 30_000,
      },
    },
  })

  if (typeof window !== 'undefined') refreshAfterWrites(queryClient)

  return {
    queryClient,
  }
}
