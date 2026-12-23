import { defineAssistantServer } from '../define.server'
import {
  buildLabSetupProposal,
  isLabSetupProposalTool,
  isLabSetupReadTool,
  labSetupProposalDefs,
  labSetupReadDefs,
  runLabSetupReadTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  readDefs: labSetupReadDefs,
  isReadTool: isLabSetupReadTool,
  runReadTool: runLabSetupReadTool,
  proposalDefs: labSetupProposalDefs,
  isProposalTool: isLabSetupProposalTool,
  buildProposal: buildLabSetupProposal,
})
