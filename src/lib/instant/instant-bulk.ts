import { createTransaction } from '@tanstack/db'
import type { QueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'

import type { InstantEntity } from './instant-entity'
import { queueFor } from './instant-save'

// The shared save path for a change to several rows at once (a small
// selection: bigger ones go to the background worker).
//
// Every selected row shows the change at once. The server work runs behind it
// as one call. Each row has its own transaction, so when the server refuses
// some rows only those go back, and one message says why. Rows that were saved
// stay, and the screen swaps the guess for the fetched rows without a flicker.
export interface InstantBulkOptions<T extends object> {
  keys: readonly string[]

  // The guess for one row. Change the draft in place.
  apply: (draft: T, key: string) => void

  // The server work. `rows` holds the server's row for each key as it was
  // when the person acted (or as a save of ours to it left it): send its
  // version. Answer with the keys the server refused and why.
  save: (rows: ReadonlyMap<string, T>) => Promise<ReadonlyMap<string, string>>

  // Fetch the lists again. Guesses are dropped after this settles.
  refresh: () => Promise<void>

  // One message for everything that went wrong. A toast unless redirected.
  describeFailures: (failed: ReadonlyMap<string, string>) => string
  describeError: (error: Error) => string
  report?: (message: string) => void
}

export interface InstantBulk {
  // Settles once the server has answered and the screen is settled; never
  // rejects. Resolves with the keys the server refused.
  run: () => Promise<string[]>
}

export function createInstantBulk<T extends object>(
  queryClient: QueryClient,
  entity: InstantEntity<T>,
  options: InstantBulkOptions<T>,
): InstantBulk {
  const store = entity.store(queryClient)
  const queue = queueFor(queryClient)
  const report = options.report ?? toast.error

  return {
    run: async () => {
      const seen = new Map<string, T>()

      for (const key of options.keys) {
        const row = store.confirmed(key)

        if (row) seen.set(key, row)
      }

      const keys = [...seen.keys()]

      // The server call, behind any single save of the same rows, whose
      // answers are the versions to send.
      const server = (async () => {
        const rows = new Map<string, T>()

        await Promise.all(
          keys.map(async (key) => {
            const earlier = await queue.get(key)?.catch(() => undefined)
            // SAFETY: every entry under a key of this entity settles with
            // that entity's row (instant-save.ts).
            rows.set(key, (earlier as T | undefined) ?? seen.get(key)!)
          }),
        )

        const failed = await options.save(rows)

        await options.refresh()

        // Let React draw the fetched rows before the guesses go, so nothing
        // flickers back to the old values.
        await new Promise((resolve) => setTimeout(resolve, 32))

        return failed
      })()

      // A single save to one of these rows waits for this change.
      const turns = new Map<string, Promise<object | undefined>>()

      for (const key of keys) {
        const turn = server.then(
          () => store.confirmed(key) ?? seen.get(key),
          () => seen.get(key),
        )

        turns.set(key, turn)
        queue.set(key, turn)
      }

      const refused: string[] = []
      const refusedKeys = new Set<string>()
      const failures: Error[] = []

      await Promise.all(
        keys.map((key) => {
          store.touch(key, true)

          const tx = createTransaction({
            autoCommit: false,
            mutationFn: async () => {
              const failed = await server
              const why = failed.get(key)

              if (why !== undefined) {
                refused.push(key)
                refusedKeys.add(key)
                throw new Error(why)
              }

              // The server did it, so the confirmed row says so too. The
              // fetched list may no longer hold the row (an archived one
              // leaves it), and the old row must not come back when the
              // guess goes.
              const base = store.confirmed(key) ?? seen.get(key)

              if (base) {
                const next = structuredClone(base)

                options.apply(next, key)
                store.ingest([next])
              }
            },
          })

          tx.mutate(() => {
            store.collection.update(key, (draft) =>
              // SAFETY: the draft is a proxy of a row of this collection,
              // whose rows are all T.
              options.apply(draft as T, key),
            )
          })

          // A guess that changes nothing on screen has nothing to commit; the
          // server still handles the row.
          const done =
            tx.mutations.length > 0
              ? tx.commit()
              : Promise.resolve(tx.rollback())

          return done
            .catch((cause: Error | string) => {
              if (!refusedKeys.has(key))
                failures.push(cause instanceof Error ? cause : new Error(cause))
            })
            .finally(() => store.touch(key, false))
        }),
      )

      // Leave the queue alone for rows a later save has since queued behind us.
      for (const [key, turn] of turns)
        if (queue.get(key) === turn) queue.delete(key)

      if (failures.length > 0) report(options.describeError(failures[0]))
      else if (refused.length > 0) {
        const server_ = await server
        report(options.describeFailures(server_))
      }

      return refused
    },
  }
}
