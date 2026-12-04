import { useQuery } from '@tanstack/react-query'

import { createDataClient } from '#/lib/data-client'
import type { FieldRelationship } from '#/lib/field-definition'

export const FILE_MODEL_KEY = 'file'

export const FILE_RELATIONSHIP: FieldRelationship = {
  target: { kind: 'model', modelKey: FILE_MODEL_KEY },
  cardinality: 'one',
}

export function isFileField(field: {
  logicalType?: string
  relationship?: { target?: { kind?: string; modelKey?: string } } | null
  validation?: { targetModelKey?: unknown } | null
}): boolean {
  if (field.logicalType !== 'reference') return false
  const target = field.relationship?.target

  if (target)
    return target.kind === 'model' && target.modelKey === FILE_MODEL_KEY

  return field.validation?.targetModelKey === FILE_MODEL_KEY
}

export function useRecordProjectId(
  recordId: string,
  enabled: boolean,
): string | null {
  const { data } = useQuery({
    queryKey: ['file-field', 'record-project', recordId],
    queryFn: async () => {
      const rows = await createDataClient().list<{ project_id: string | null }>(
        'records',
        `?id=eq.${encodeURIComponent(recordId)}&select=project_id`,
      )

      return rows.at(0)?.project_id ?? null
    },
    staleTime: 60_000,
    enabled: enabled && recordId !== '',
  })

  return data ?? null
}
