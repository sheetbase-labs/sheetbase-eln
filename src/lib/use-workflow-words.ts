import { useSyncExternalStore } from 'react'

import {
  subscribeWorkflowWords,
  workflowWordsVersion,
} from '#/lib/workflow-words'

/** Draws the caller again when the lab's own status words arrive or change. */
export function useWorkflowWordsVersion(): number {
  return useSyncExternalStore(
    subscribeWorkflowWords,
    workflowWordsVersion,
    () => 0,
  )
}
