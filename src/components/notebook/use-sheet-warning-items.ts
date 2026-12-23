import { useQueries } from '@tanstack/react-query'

import { t } from '#/copy'
import { submissionSheetInstanceIds } from '#/lib/notebook-submission'
import {
  preSignWarningText,
  sheetPayloadTitle,
  sheetStateWarnings,
} from '#/lib/pre-sign-review'
import { isCanonicalSheetBlock, sheetBlockInstanceId } from '#/lib/sheet-block'
import { fetchSheetInstance } from '#/lib/sheet-instance-data'
import { readSheetInstanceCalculationResults } from '#/lib/sheet-local-data'
import type { NotebookBlock } from '#/lib/notebook-data'

export interface SheetWarningItem {
  id: string
  label: string
  detail: string
  blocking: boolean
}

export interface SheetWarnings {
  items: SheetWarningItem[]
  names: Record<string, string>
}

export function useSheetWarningItems(
  blocks: NotebookBlock[],
  open: boolean,
): SheetWarnings {
  const sheetIds = open ? submissionSheetInstanceIds(blocks) : []

  const sheetStates = useQueries({
    queries: sheetIds.map((instanceId) => ({
      queryKey: ['ui-port', 'submit-sheet-state', instanceId],
      queryFn: () => fetchSheetInstance(instanceId),
      staleTime: 0,
      retry: false,
    })),
  })

  // A plain sheet calculates from its own rows. A calculated column with no
  // value in some of them is worth a look before the reviewer sees it.
  const calculationReads = useQueries({
    queries: sheetIds.map((instanceId, index) => {
      const instance = sheetStates[index]?.data

      const calculations = (instance?.state.instanceCalculations ?? []).filter(
        (calculation) => calculation.lifecycle === 'active',
      )

      const rowKeys = Object.keys(instance?.state.localValues ?? {})
        .filter((key) => !key.startsWith('sb-row-v1:'))
        .slice(0, 200)

      return {
        queryKey: [
          'ui-port',
          'submit-sheet-calculations',
          instanceId,
          instance?.revision,
        ],
        enabled:
          !!instance &&
          !instance.sourceDefinitionVersionId &&
          calculations.length > 0 &&
          rowKeys.length > 0,
        queryFn: async () => {
          const read = await readSheetInstanceCalculationResults(
            instanceId,
            rowKeys,
          )

          return calculations.flatMap((calculation) => ({
            id: calculation.id,
            label: calculation.label,
            blank: rowKeys.filter((rowKey) => {
              const result = read.results.find(
                (item) =>
                  item.rowKey === rowKey &&
                  item.calculationId === calculation.id,
              )

              return (
                result?.calculatedValue === undefined ||
                result.calculatedValue === null
              )
            }).length,
          }))
        },
        staleTime: 0,
        retry: false,
      }
    }),
  })

  const sheetWarningItems: SheetWarningItem[] = sheetIds.flatMap(
    (instanceId, index) => {
      const state = sheetStates[index]?.data?.state

      if (!state) return []

      const block = blocks.find(
        (b) =>
          (b.type === 'sheet' || b.type === 'sheet_shared') &&
          isCanonicalSheetBlock(b.payload) &&
          sheetBlockInstanceId(b.payload) === instanceId,
      )

      const named =
        sheetStates[index]?.data?.name.trim() ||
        sheetPayloadTitle(block?.payload)

      const where =
        named ||
        t('notebook.submitNotebookDialog.sheetNumber', { n: index + 1 })

      const warnings = sheetStateWarnings(instanceId, where, state)
      const noUnit = warnings.filter((w) => w.kind === 'missing-unit')

      const others = warnings
        .filter((w) => w.kind !== 'missing-unit')
        .map((warning) => ({
          id: warning.id,
          label: preSignWarningText(warning),
          detail: t('notebook.submitNotebookDialog.valueWarningDetail'),
          blocking: false,
        }))

      const blankCalculations = (calculationReads[index]?.data ?? [])
        .filter((calculation) => calculation.blank > 0)
        .map((calculation) => ({
          id: `blank-calculation:${instanceId}:${calculation.id}`,
          label: t('notebook.submitNotebookDialog.calculationBlank', {
            sheet: where,
            label: calculation.label,
            count: calculation.blank,
          }),
          detail: t('notebook.submitNotebookDialog.calculationBlankDetail'),
          blocking: false,
        }))

      return noUnit.length === 0
        ? [...blankCalculations, ...others]
        : [
            {
              id: `units:${instanceId}`,
              label: t('notebook.submitNotebookDialog.sheetUnitsMissing', {
                sheet: where,
                count: noUnit.length,
              }),
              detail: t('notebook.submitNotebookDialog.sheetUnitsDetail', {
                columns: noUnit.map((w) => w.field).join(', '),
              }),
              blocking: false,
            },
            ...blankCalculations,
            ...others,
          ]
    },
  )

  const names: Record<string, string> = {}

  sheetIds.forEach((instanceId, index) => {
    const block = blocks.find(
      (b) =>
        (b.type === 'sheet' || b.type === 'sheet_shared') &&
        isCanonicalSheetBlock(b.payload) &&
        sheetBlockInstanceId(b.payload) === instanceId,
    )

    const named =
      sheetStates[index]?.data?.name.trim() || sheetPayloadTitle(block?.payload)

    if (named) names[instanceId] = named
  })

  return { items: sheetWarningItems, names }
}
