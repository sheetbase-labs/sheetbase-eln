import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchStoredWorkflows,
  recordWorkflowKeys,
} from '#/lib/record-workflows'
import { setWorkflowWords } from '#/lib/workflow-words'

export function WorkflowWordsSync({ workspaceId }: { workspaceId: string }) {
  const stored = useQuery({
    queryKey: [...recordWorkflowKeys.all, 'stored', workspaceId],
    queryFn: () => fetchStoredWorkflows(notebookDataClient),
    staleTime: 5 * 60_000,
  })

  useEffect(() => {
    if (stored.data) setWorkflowWords(stored.data)
  }, [stored.data])

  return null
}
