import { createTransaction } from '@tanstack/db'
import { useLiveQuery } from '@tanstack/react-db'
import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { InstantEntity, InstantStore } from './instant-entity'
import { toast } from '#/components/ui/sonner'

// The shared save path. Every screen change goes through here:
//
// 1. The guess is drawn at once (TanStack DB optimistic state), on every
//    screen that shows the row.
// 2. The save runs behind it. Saves to the same row go one after another, and
//    each sends the version the server last confirmed, so quick repeated
//    edits never trip the "someone else changed this" check on themselves.
// 3. When the server answers, its row replaces the guess in the same frame,
//    so nothing flickers back to the old value first.
// 4. When the server refuses, the guess is taken back, the reason is shown,
//    and `onFailed` gets the input so the screen can give the typing back.
//
// Signing, approving and releasing don't come through here: they are legal
// records, so the screen waits for the server before saying they happened.

export interface InstantSaveOptions<T extends object, TInput, TResult> {
  // Which row the save changes.
  key: (input: TInput) => string

  // The guess. Change the draft in place; it is the row as shown now.
  apply: (draft: T, input: TInput) => void

  // The server call. `confirmed` is the server's row the change was made
  // on: send its version so a clash with someone else's edit is refused.
  save: (input: TInput, confirmed: T) => Promise<TResult>

  // The confirmed row in the result, when the server returns one. Without it
  // the row is fetched again before the guess is dropped. `confirmed` is the
  // row the save was made on, for fields the server's answer leaves out.
  row?: (result: TResult, confirmed: T) => T | null

  describeError: (error: Error) => string

  // Where the reason goes. A toast unless the caller says otherwise.
  report?: (message: string) => void

  // Other things the save changes on the server (history, counts, lists).
  // They refresh after the save lands; the row itself never waits for them.
  invalidates?: (input: TInput) => QueryKey[]

  // Refetch the row when the server refuses (a clash with someone else's
  // edit means our copy is out of date).
  refetch?: (input: TInput) => Promise<void>

  onSaved?: (result: TResult, input: TInput) => void
  onFailed?: (error: Error, input: TInput) => void
}

export interface InstantSave<TInput> {
  // Settles once the save has landed or been undone; never rejects.
  run: (input: TInput) => Promise<void>
}

// Saves to one row queue behind each other across every hook that saves it.
// Each entry settles with the row its save left on the server.
export type Queue = Map<string, Promise<object | undefined>>

const queues = new WeakMap<QueryClient, Queue>()

// Shared with instant-bulk.ts, so a bulk change waits behind a single save of
// the same row, and the other way round.
export function queueFor(queryClient: QueryClient) {
  let found = queues.get(queryClient)

  if (!found) {
    found = new Map()
    queues.set(queryClient, found)
  }

  return found
}

export function createInstantSave<T extends object, TInput, TResult>(
  queryClient: QueryClient,
  entity: InstantEntity<T>,
  options: InstantSaveOptions<T, TInput, TResult>,
): InstantSave<TInput> {
  const store = entity.store(queryClient)
  const queue = queueFor(queryClient)

  // The server call, in turn behind earlier saves to the same row. `seen` is
  // the server's row as it was when the person acted: its version is what we
  // send, so a change someone else made in between is caught by the server's
  // version check instead of being overwritten. A save queued behind one of
  // our own sends the version that save produced instead.
  const persist = async (input: TInput, seen: T | undefined) => {
    const key = options.key(input)
    const before = queue.get(key)

    const turn = (before ?? Promise.resolve(undefined))
      .then(
        // SAFETY: every entry under this key was set below by a save of this
        // entity, and settles with that entity's row.
        (ours) => (ours as T | undefined) ?? seen,
        () => seen,
      )
      .then(async (base) => {
        if (!base) throw new Error(`${entity.config.name} ${key} is not loaded`)

        const result = await options.save(input, base)
        const row = options.row?.(result, base)

        // Written as a synced row while the guess still shows; TanStack DB
        // swaps one for the other when this returns, in the same frame.
        if (row) store.ingest([row])
        else await options.refetch?.(input)

        options.onSaved?.(result, input)

        return row ?? store.confirmed(key)
      })

    queue.set(key, turn)

    try {
      await turn

      for (const queryKey of options.invalidates?.(input) ?? [])
        void queryClient.invalidateQueries({ queryKey })
    } finally {
      if (queue.get(key) === turn) queue.delete(key)
    }
  }

  const failed = (error: Error, input: TInput) => {
    ;(options.report ?? toast.error)(options.describeError(error))
    options.onFailed?.(error, input)
    void options.refetch?.(input)
  }

  return {
    run: (input) => {
      const key = options.key(input)
      const seen = store.confirmed(key)
      store.touch(key, true)

      const tx = createTransaction({
        autoCommit: false,
        mutationFn: () => persist(input, seen),
      })

      tx.mutate(() => {
        store.collection.update(key, (draft) =>
          // SAFETY: the draft is a proxy of a row of this collection, whose
          // rows are all T.
          options.apply(draft as T, input),
        )
      })

      // A guess that changes nothing on screen leaves TanStack DB nothing to
      // commit, and it would skip the server call. Save it anyway.
      const done =
        tx.mutations.length > 0
          ? tx.commit().then(() => undefined)
          : (tx.rollback(), persist(input, seen))

      return done
        .catch((cause: Error | string) =>
          failed(cause instanceof Error ? cause : new Error(cause), input),
        )
        .finally(() => store.touch(key, false))
    },
  }
}

export function useInstantSave<T extends object, TInput, TResult>(
  entity: InstantEntity<T>,
  options: InstantSaveOptions<T, TInput, TResult>,
): InstantSave<TInput> {
  const queryClient = useQueryClient()
  // The latest options, so callers can pass inline functions.
  const latest = useRef(options)

  useLayoutEffect(() => {
    latest.current = options
  })

  return useMemo(
    () =>
      createInstantSave(queryClient, entity, {
        key: (input) => latest.current.key(input),
        apply: (draft, input) => latest.current.apply(draft, input),
        save: (input, confirmed) => latest.current.save(input, confirmed),
        row: (result, confirmed) =>
          latest.current.row?.(result, confirmed) ?? null,
        describeError: (error) => latest.current.describeError(error),
        report: (message) => (latest.current.report ?? toast.error)(message),
        invalidates: (input) => latest.current.invalidates?.(input) ?? [],
        refetch: (input) =>
          latest.current.refetch?.(input) ?? Promise.resolve(),
        onSaved: (result, input) => latest.current.onSaved?.(result, input),
        onFailed: (error, input) => latest.current.onFailed?.(error, input),
      }),
    [queryClient, entity],
  )
}

// The rows of an entity as shown now: the server's rows with any save still
// in flight drawn over them.
function useShownRows<T extends object>(
  store: InstantStore<T>,
): Map<string, T> | undefined {
  return useLiveQuery(() => store.collection).state
}

// One row, fetched by TanStack Query as before (`data` is the server's row),
// shown with any save in flight drawn over it.
export function useInstantRow<T extends object>(
  entity: InstantEntity<T>,
  row: T | null | undefined,
): T | null | undefined {
  const queryClient = useQueryClient()
  const store = entity.store(queryClient)
  useIngest(
    store,
    useMemo(() => (row ? [row] : undefined), [row]),
  )
  const shown = useShownRows(store)

  if (!row) return row

  return shown?.get(entity.config.getKey(row)) ?? row
}

// A page of rows, fetched and paged by the server as before. `keep` drops a
// row whose change in flight takes it out of this list (archived out of "In
// stock", say) without waiting for the list to be fetched again. A row that
// was in this list, left it, and that a save of ours has since changed (an
// Undo) comes back at its old place until the list is fetched again.
export function useInstantRows<T extends object>(
  entity: InstantEntity<T>,
  rows: readonly T[] | undefined,
  keep?: (row: T) => boolean,
): T[] | undefined {
  const queryClient = useQueryClient()
  const store = entity.store(queryClient)
  useIngest(store, rows)
  const shown = useShownRows(store)
  const placed = usePlaces(store, entity, rows)

  return useMemo(() => {
    if (!rows) return undefined

    const { getKey } = entity.config

    // A fetched row that is ahead of the stored one shows at once, not a
    // render later when it has been copied in (the card would flash back).
    const out = rows.map((row) => {
      const held = shown?.get(getKey(row))

      if (!held) return row

      if (store.busy(getKey(row))) return held

      return entity.config.version(row) > entity.config.version(held)
        ? row
        : held
    })

    const present = new Set(rows.map(getKey))

    for (const [key, at] of placed.at) {
      const row = shown?.get(key)
      const ours = store.busy(key) || store.touchedAt(key) > placed.fetchedAt

      if (row && ours && !present.has(key)) out.splice(at, 0, row)
    }

    return keep ? out.filter(keep) : out
  }, [rows, shown, keep, entity, store, placed])
}

// Where each row of this list last sat, and when the current rows arrived.
function usePlaces<T extends object>(
  store: InstantStore<T>,
  entity: InstantEntity<T>,
  rows: readonly T[] | undefined,
) {
  const [at] = useState(() => new Map<string, number>())

  return useMemo(() => {
    for (const [index, row] of (rows ?? []).entries())
      at.set(entity.config.getKey(row), index)

    return {
      at: [...at].sort((a, b) => a[1] - b[1]),
      fetchedAt: store.now(),
    }
  }, [rows, store, entity, at])
}

// Copy fetched rows into the store after each fetch. Until then the screen
// shows the fetched row itself, which is the same server value.
function useIngest<T extends object>(
  store: InstantStore<T>,
  rows: readonly T[] | undefined,
) {
  useEffect(() => {
    if (rows) store.ingest(rows)
  }, [store, rows])
}
