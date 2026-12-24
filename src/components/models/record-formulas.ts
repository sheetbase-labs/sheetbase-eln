import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { notebookDataClient } from '#/lib/notebook-data'
import { isRecordFormulaField } from '#/lib/record-formula'
import type { ModelFieldDefinition } from '#/lib/model-fields'

const resultsSchema = z.array(
  z.object({
    results: z.record(
      z.string(),
      z.object({
        status: z.enum(['value', 'blank', 'error']),
        message: z.string().optional(),
      }),
    ),
  }),
)

export type RecordFormulaStatus = {
  status: 'value' | 'blank' | 'error'
  message?: string
}

const keys = {
  results: (recordId: string) =>
    ['ui-port', 'record-models', 'formula-results', recordId] as const,
}

export function calculatedFields(
  fields: readonly ModelFieldDefinition[],
): ModelFieldDefinition[] {
  return fields.filter(isRecordFormulaField)
}

/** Asks the app to work a record's calculated fields out from its other fields. */
export async function refreshRecordFormulas(recordId: string): Promise<void> {
  await fetch('/api/record-formulas', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ recordId }),
  }).catch(() => undefined)
}

/**
 * What each calculated field of a record came to. Opening the record brings
 * its calculated fields up to date first, so a change made by the API or an
 * import shows here without waiting.
 */
export function useRecordFormulas(
  recordId: string,
  fields: readonly ModelFieldDefinition[],
  enabled: boolean,
) {
  const queryClient = useQueryClient()
  const calculated = calculatedFields(fields).length > 0

  const results = useQuery({
    queryKey: keys.results(recordId),
    enabled: enabled && calculated && Boolean(recordId),
    staleTime: 5_000,
    queryFn: async () => {
      await refreshRecordFormulas(recordId)

      const rows = await notebookDataClient.list<unknown>(
        'record_formula_results',
        `?record_id=eq.${encodeURIComponent(recordId)}&select=results`,
      )

      return resultsSchema.parse(rows).at(0)?.results ?? {}
    },
  })

  useEffect(() => {
    if (results.dataUpdatedAt > 0)
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'record-models', 'record', recordId],
      })
  }, [results.dataUpdatedAt, queryClient, recordId])

  return {
    byField: results.data ?? {},
    refresh: async () => {
      await refreshRecordFormulas(recordId)
      await queryClient.invalidateQueries({ queryKey: keys.results(recordId) })
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'record-models', 'record', recordId],
      })
    },
  }
}
