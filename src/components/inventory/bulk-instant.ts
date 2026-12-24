import { useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import { createInstantBulk } from '#/lib/instant'
import type { InstantEntity } from '#/lib/instant'

import type { BulkInstant, BulkRun } from './record-bulk-bar'
import type { BulkOutcome } from '#/lib/bulk-records'

// What a list says about its rows so the bulk bar can show a change to a small
// selection at once: how to read a row's version, and the guess for each
// change. Import this only from lazily loaded list pages: it brings TanStack
// DB with it.
export interface BulkInstantSpec<T extends object> {
  version: (row: T) => number
  archive: (draft: T) => void
  restore: (draft: T) => void
  move?: (draft: T, location: string) => void
}

export function useBulkInstant<T extends object>(
  entity: InstantEntity<T>,
  spec: BulkInstantSpec<T>,
): BulkInstant {
  const queryClient = useQueryClient()

  return useMemo(() => {
    const runner =
      (apply: (draft: T) => void): BulkRun =>
      async (keys, save) => {
        let outcome: BulkOutcome | null = null
        let failure: Error | null = null

        await createInstantBulk(queryClient, entity, {
          keys,
          apply,
          save: async (rows) => {
            try {
              outcome = await save(
                new Map(
                  [...rows].map(([key, row]) => [key, spec.version(row)]),
                ),
              )
            } catch (error) {
              failure =
                error instanceof Error ? error : new Error(String(error))
              throw failure
            }

            return new Map(
              outcome.failed.map((failed) => [failed.id, failed.message]),
            )
          },
          // The lists fetch again; the guesses go once they have.
          refresh: () =>
            queryClient.invalidateQueries({ queryKey: ['ui-port'] }),
          describeFailures: () => '',
          describeError: () => '',
          // The bar says what happened, once, with its own toast.
          report: () => {},
        }).run()

        // The bar reports a refused call itself.
        if (failure) throw failure

        return outcome ?? { doneIds: [], done: [], failed: [] }
      }

    return {
      archive: runner((draft) => spec.archive(draft)),
      restore: runner((draft) => spec.restore(draft)),
      move: spec.move
        ? (location) => runner((draft) => spec.move?.(draft, location))
        : undefined,
    }
  }, [queryClient, entity, spec])
}
