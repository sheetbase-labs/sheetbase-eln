import { defineAssistantServer } from '../define.server'
import {
  buildLabMoveProposal,
  isLabMoveProposalTool,
  isLabMoveReadTool,
  labMoveProposalDefs,
  labMoveReadDefs,
  runLabMoveReadTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  readDefs: labMoveReadDefs,
  isReadTool: isLabMoveReadTool,
  runReadTool: runLabMoveReadTool,
  proposalDefs: labMoveProposalDefs,
  isProposalTool: isLabMoveProposalTool,
  buildProposal: buildLabMoveProposal,
})
