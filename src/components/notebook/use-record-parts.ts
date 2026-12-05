import { useQuery } from '@tanstack/react-query'

import {
  fetchPartsForRecord,
  partQueryKeys,
  partsProgress,
} from '#/lib/experiment-parts'
import type { PartBlockLike } from '#/lib/experiment-parts'
import { notebookDataClient } from '#/lib/notebook-data'

export function useRecordParts(recordId: string, enabled = true) {
  return useQuery({
    queryKey: partQueryKeys.forRecord(recordId),
    queryFn: () => fetchPartsForRecord(notebookDataClient, recordId),
    enabled,
  })
}

export function useRecordPartsProgress(
  recordId: string,
  blocks: readonly PartBlockLike[],
  enabled = true,
) {
  const query = useRecordParts(recordId, enabled)

  return {
    parts: partsProgress(query.data ?? [], blocks),
    isLoading: query.isLoading,
  }
}
