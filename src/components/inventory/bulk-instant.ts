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

interface BulkRunResult {
  outcome: BulkOutcome | null
  failure: Error | null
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
        const result: BulkRunResult = { outcome: null, failure: null }

        await createInstantBulk(queryClient, entity, {
          keys,
          apply,
          save: async (rows) => {
            try {
              result.outcome = await save(
                new Map(
                  [...rows].map(([key, row]) => [key, spec.version(row)]),
                ),
              )
            } catch (error) {
              result.failure =
                error instanceof Error ? error : new Error(String(error))
              throw result.failure
            }

            return new Map(
              result.outcome.failed.map((failed) => [
                failed.id,
                failed.message,
              ]),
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
        if (result.failure) throw result.failure

        return result.outcome ?? { doneIds: [], done: [], failed: [] }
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
