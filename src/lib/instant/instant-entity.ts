import { createCollection } from '@tanstack/db'
import type { Collection, SyncConfig } from '@tanstack/db'
import type { QueryClient } from '@tanstack/react-query'

import { registerLiveKeys } from '#/lib/live-keys'
import type { LiveKeys } from '#/lib/live-keys'

// The one place the app touches TanStack DB's collection API. Screens read
// rows through `useInstantRow` / `useInstantRows` and change them through
// `useInstantSave`; nothing else imports @tanstack/db, so a change in the
// release candidate lands here and in instant-save.ts only.
//
// An entity is a client-side store of rows of one kind (samples, ...), keyed
// by id. TanStack Query still does every fetch and still owns loading, errors,
// paging and live-event invalidation. Each fetch copies its rows in here
// (`ingest`), and screens draw rows from here, so a save shown before the
// server answers appears on every screen that shows that row at once: the
// record page, the list row and the side panel.

type Sync<T extends object> = Pick<
  Parameters<SyncConfig<T, string>['sync']>[0],
  'begin' | 'write' | 'commit'
>

export interface InstantEntityConfig<T extends object> {
  name: string
  getKey: (row: T) => string

  // A server version that only goes up, so a slow fetch that started before
  // a save can't put older values back on screen after the save lands.
  version: (row: T) => number

  // Someone else's change: which live events touch these rows, and which
  // queries to refetch for one. Their rows come back through the fetch and
  // replace ours by version, so a save of ours in flight still shows.
  live?: { entityTypes: readonly string[]; keys: LiveKeys }
}

export interface InstantStore<T extends object> {
  collection: Collection<T, string>
  confirmed: (key: string) => T | undefined
  ingest: (rows: readonly T[]) => void
  remove: (key: string) => void

  // Our own saves, so a list fetched before one landed can still show its
  // row (an Undo brings back a row the last fetch no longer had). `touch`
  // marks the row at the start and end of a save; `busy` is true while one
  // is in flight; `touchedAt` is the mark of its last save, compared with
  // `now()` taken when a list's rows arrived.
  touch: (key: string, busy: boolean) => void
  busy: (key: string) => boolean
  touchedAt: (key: string) => number
  now: () => number
}

export interface InstantEntity<T extends object> {
  config: InstantEntityConfig<T>
  store: (queryClient: QueryClient) => InstantStore<T>
}

export function defineInstantEntity<T extends object>(
  config: InstantEntityConfig<T>,
): InstantEntity<T> {
  // One store per QueryClient: the app has one, and every test gets its own.
  const stores = new WeakMap<QueryClient, InstantStore<T>>()

  if (config.live) registerLiveKeys(config.live.entityTypes, config.live.keys)

  return {
    config,
    store: (queryClient) => {
      let found = stores.get(queryClient)

      if (!found) {
        found = createStore(config)
        stores.set(queryClient, found)
      }

      return found
    },
  }
}

function createStore<T extends object>(
  config: InstantEntityConfig<T>,
): InstantStore<T> {
  // What the server last told us about each row. Saves read the version they
  // send from here, never from the screen, which may hold a guess.
  const confirmed = new Map<string, T>()
  let sync: Sync<T> | null = null
  const waiting: (() => void)[] = []

  const run = (work: (live: Sync<T>) => void) => {
    if (sync) work(sync)
    else
      waiting.push(() => {
        if (sync) work(sync)
      })
  }

  const collection = createCollection<T, string>({
    id: `instant-${config.name}`,
    getKey: config.getKey,
    // Rows stay while any screen is open; the store is per page session.
    gcTime: Number.POSITIVE_INFINITY,
    startSync: true,
    sync: {
      rowUpdateMode: 'full',
      sync: ({ begin, write, commit, markReady }) => {
        sync = { begin, write, commit }
        markReady()

        for (const work of waiting.splice(0)) work()

        return () => {
          sync = null
        }
      },
    },
  })

  const ingest = (rows: readonly T[]) => {
    const fresh = rows.filter((row) => {
      const held = confirmed.get(config.getKey(row))

      if (!held) return true

      const ahead = config.version(row) - config.version(held)

      return ahead > 0 || (ahead === 0 && !sameRow(row, held))
    })

    if (fresh.length === 0) return

    for (const row of fresh) confirmed.set(config.getKey(row), row)

    run(({ begin, write, commit }) => {
      begin()

      for (const row of fresh) {
        const key = config.getKey(row)
        write({
          type: seen.has(key) ? 'update' : 'insert',
          value: row,
        })
        seen.add(key)
      }

      void commit()
    })
  }

  // Keys already written, including ones whose write is still queued behind
  // a save (the collection applies synced writes once the save settles).
  const seen = new Set<string>()

  const remove = (key: string) => {
    if (!confirmed.delete(key)) return

    run(({ begin, write, commit }) => {
      begin()
      write({ type: 'delete', key })
      void commit()
      seen.delete(key)
    })
  }

  let clock = 0
  const touched = new Map<string, number>()
  const inFlight = new Map<string, number>()

  const touch = (key: string, busy: boolean) => {
    touched.set(key, ++clock)
    const count = (inFlight.get(key) ?? 0) + (busy ? 1 : -1)

    if (count > 0) inFlight.set(key, count)
    else inFlight.delete(key)
  }

  return {
    collection,
    confirmed: (key) => confirmed.get(key),
    ingest,
    remove,
    touch,
    busy: (key) => inFlight.has(key),
    touchedAt: (key) => touched.get(key) ?? 0,
    now: () => ++clock,
  }
}

function sameRow<T>(a: T, b: T): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
