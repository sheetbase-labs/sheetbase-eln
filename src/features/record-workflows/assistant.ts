/** The move card in the browser: which action is ours, how it runs, its words. */
import { defineAssistant } from '../define'
import { isRecordWorkflowAction } from './cards'
import type {
  RecordWorkflowAction,
  RecordWorkflowProposeToolName,
} from './cards'

export const assistant = defineAssistant<
  RecordWorkflowAction,
  RecordWorkflowProposeToolName
>()({
  isAction: isRecordWorkflowAction,
  async run(client, action) {
    // Loaded only when the card's button is pressed.
    const { runRecordWorkflowAction } = await import('./cards-run')

    return runRecordWorkflowAction(client, action)
  },
  cardWords: {
    'record_workflow.move': 'features.recordWorkflows.cards.moveRecord',
  },
})
