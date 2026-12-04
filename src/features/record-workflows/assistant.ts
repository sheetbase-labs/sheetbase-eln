import { defineAssistant } from '../define'
import { isRecordWorkflowAction } from './cards'
import type {
  RecordWorkflowAction,
  RecordWorkflowProposeToolName,
} from './cards'
import { isWorkflowSettingsAction } from './settings-cards'
import type {
  WorkflowSettingsAction,
  WorkflowSettingsToolName,
} from './settings-cards'

const words = (key: string) => `features.recordWorkflows.cards.${key}`

export const assistant = defineAssistant<
  RecordWorkflowAction | WorkflowSettingsAction,
  RecordWorkflowProposeToolName | WorkflowSettingsToolName
>()({
  isAction: (action): action is RecordWorkflowAction | WorkflowSettingsAction =>
    isRecordWorkflowAction(action) || isWorkflowSettingsAction(action),
  async run(client, action) {
    if (isWorkflowSettingsAction(action)) {
      const { runWorkflowSettingsAction } = await import('./settings-cards-run')

      return runWorkflowSettingsAction(client, action)
    }

    const { runRecordWorkflowAction } = await import('./cards-run')

    return runRecordWorkflowAction(client, action)
  },
  cardWords: {
    'record_workflow.move': words('moveRecord'),
    'record_workflow.change': words('change'),
    'record_workflow.preset': words('preset'),
    'record_workflow.use_default': words('useDefault'),
  },
})
