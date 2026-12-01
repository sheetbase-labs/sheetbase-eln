import type { DataClient } from '#/lib/data-client'
import {
  applyRecordWorkflowPreset,
  removeRecordWorkflow,
  saveRecordWorkflow,
} from '#/lib/record-workflows'

import type { FeatureActionResult } from '../define'
import type { WorkflowSettingsAction } from './settings-cards'

const page = (kind: string | null) =>
  `/settings/lab/record-workflows?kind=${encodeURIComponent(kind ?? 'default')}`

/**
 * Runs a workflow card's action. Loaded only in the browser, when a button is
 * pressed, in the person's own session: they, not the assistant, are the one
 * changing the workflow.
 */
export async function runWorkflowSettingsAction(
  client: DataClient,
  action: WorkflowSettingsAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'record_workflow.change':
      await saveRecordWorkflow(client, action.workflowKind, action.payload, {
        expectedVersion: action.expectedVersion,
        remap: action.remap,
        reason: action.reason,
      })

      return { openHref: page(action.workflowKind) }
    case 'record_workflow.preset':
      await applyRecordWorkflowPreset(
        client,
        action.workflowKind,
        action.preset,
        {
          reason: action.reason,
        },
      )

      return { openHref: page(action.workflowKind) }
    case 'record_workflow.use_default':
      await removeRecordWorkflow(client, action.workflowKind, {
        reason: action.reason,
      })

      return { openHref: page(action.workflowKind) }
  }
}
