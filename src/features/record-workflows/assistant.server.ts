/** Record workflows for the model: it answers in the reply, and proposes a move as a card. */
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
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: recordWorkflowReadDefs,
  isReadTool: isRecordWorkflowReadTool,
  runReadTool: runRecordWorkflowReadTool,
  proposalDefs: moveRecordProposalDefs,
  isProposalTool: isMoveRecordProposalTool,
  buildProposal: (name, args, context) =>
    isMoveRecordProposalTool(name)
      ? buildMoveRecordProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
