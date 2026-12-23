import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { DataClient } from '#/lib/data-client'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import type { ComposedSheetSnapshot } from '#/lib/sheet-composition-data'
import {
  readSheetInstanceCalculationResults,
  recalculateSheetInstance,
} from '#/lib/sheet-local-data'
import type { SheetInstanceCalculationResult } from '#/lib/sheet-local-data'

export function useCanonicalWorkspaceCalculations({
  instance,
  composedSnapshot,
  canWrite,
  client,
}: {
  instance: SheetInstance
  composedSnapshot: ComposedSheetSnapshot | null
  canWrite: boolean
  client: DataClient
}) {
  const rowKeys = useMemo(
    () =>
      composedSnapshot && composedSnapshot.identity.kind !== 'local'
        ? composedSnapshot.rows.map((row) => row.rowKey)
        : Object.keys(instance.state.localValues),
    [composedSnapshot, instance.state.localValues],
  )

  return useQuery({
    queryKey: [
      'sheet-calc-results',
      instance.id,
      instance.revision,
      rowKeys,
      canWrite,

      composedSnapshot?.identity.kind === 'local',
    ],
    enabled: rowKeys.length > 0,
    queryFn: async () => {
      // A plain sheet has no composed snapshot: its own rows and its own
      // calculations are all there is, and they are calculated the same way as
      // a sheet whose rows are typed in.
      if (
        canWrite &&
        (instance.state.instanceCalculations?.some(
          (calculation) => calculation.lifecycle === 'active',
        ) ||
          composedSnapshot?.definitionConfiguration?.calculations.length)
      ) {
        const offsets = new Set(
          !composedSnapshot || composedSnapshot.identity.kind === 'local'
            ? Array.from(
                {
                  length: Math.max(1, Math.ceil(rowKeys.length / 200)),
                },
                (_, index) => index * 200,
              )
            : composedSnapshot.rows.map((row) => row.compositionOffset ?? 0),
        )

        await [...offsets].reduce<Promise<void>>(
          (previous, offset) =>
            previous.then(async () => {
              await recalculateSheetInstance({
                instanceId: instance.id,
                expectedRevision: instance.revision,
                offset,
                limit: 200,
              })
            }),
          Promise.resolve(),
        )
      }

      const batches = await Promise.all(
        Array.from({ length: Math.ceil(rowKeys.length / 200) }, (_, index) =>
          readSheetInstanceCalculationResults(
            instance.id,
            rowKeys.slice(index * 200, (index + 1) * 200),
            client,
          ),
        ),
      )

      const rows = batches.flatMap((batch) => batch.results)

      const mapped: Record<
        string,
        Record<string, SheetInstanceCalculationResult['calculatedValue']>
      > = {}

      for (const row of rows) {
        mapped[row.rowKey] ??= {}
        mapped[row.rowKey][row.calculationId] = row.calculatedValue
      }

      return { mapped, rows }
    },
  })
}
