import { useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchRecordWorkflow,
  kindHasWorkflow,
  recordWorkflowKeys,
} from '#/lib/record-workflows'

export function useRecordWorkflow(kind: string) {
  return useQuery({
    queryKey: recordWorkflowKeys.kind(kind),
    queryFn: () => fetchRecordWorkflow(notebookDataClient, kind),
    enabled: kindHasWorkflow(kind),
    staleTime: 60_000,
  })
}
