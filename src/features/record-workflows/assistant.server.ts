/** Record workflows for the model: a read that answers, and cards that move a record or change a workflow. */
import {
  buildMoveRecordProposal,
  isMoveRecordProposalTool,
  moveRecordProposalDefs,
} from './cards.server'
import {
  isRecordWorkflowReadTool,
  recordWorkflowReadDefs,
  runRecordWorkflowReadTool,
} from './reads.server'
import {
  buildWorkflowSettingsProposal,
  isWorkflowSettingsProposalTool,
  workflowSettingsProposalDefs,
} from './settings-cards.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: recordWorkflowReadDefs,
  isReadTool: isRecordWorkflowReadTool,
  runReadTool: runRecordWorkflowReadTool,
  proposalDefs: () => [
    ...moveRecordProposalDefs(),
    ...workflowSettingsProposalDefs(),
  ],
  isProposalTool: (name) =>
    isMoveRecordProposalTool(name) || isWorkflowSettingsProposalTool(name),
  buildProposal: (name, args, context) => {
    if (isMoveRecordProposalTool(name)) {
      return buildMoveRecordProposal(name, args, context)
    }

    if (isWorkflowSettingsProposalTool(name)) {
      return buildWorkflowSettingsProposal(name, args, context)
    }

    return Promise.resolve({ ok: false, message: 'Unknown tool.' })
  },
})
