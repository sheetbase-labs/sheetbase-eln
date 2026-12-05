import { useSyncExternalStore } from 'react'

import {
  subscribeWorkflowWords,
  workflowWordsVersion,
} from '#/lib/workflow-words'

export function useWorkflowWordsVersion(): number {
  return useSyncExternalStore(
    subscribeWorkflowWords,
    workflowWordsVersion,
    () => 0,
  )
}
