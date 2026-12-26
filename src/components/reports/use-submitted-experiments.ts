import { useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import { fetchSubmittedRecords } from '#/lib/report-evidence'
import type { SubmittedRecord } from '#/lib/report-evidence'
import { reportKeys } from '#/lib/reports'

/** The most experiments one comparison or new report takes. */
export const EXPERIMENT_LIMIT = 50

/** The experiments with results to show, in a project or among those chosen. */
export function useSubmittedExperiments(
  projectId: string | null,
  ids?: readonly string[],
) {
  return useQuery({
    queryKey: [...reportKeys.evidence(projectId), 'submitted', ids],
    queryFn: () =>
      fetchSubmittedRecords(notebookDataClient, ids ? { ids } : { projectId }),
  })
}

export function experimentOptions(records: readonly SubmittedRecord[] = []) {
  return records.map((record) => ({
    id: record.id,
    label: record.title,
    identifier: record.identifier,
  }))
}
