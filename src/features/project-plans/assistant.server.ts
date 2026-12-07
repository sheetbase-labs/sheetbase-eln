import {
  buildProjectPlansProposal,
  isProjectPlansProposalTool,
  projectPlansProposalDefs,
} from './cards.server'
import {
  isProjectPlansReadTool,
  projectPlansReadDefs,
  runProjectPlansReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: projectPlansReadDefs,
  isReadTool: isProjectPlansReadTool,
  runReadTool: runProjectPlansReadTool,
  proposalDefs: projectPlansProposalDefs,
  isProposalTool: isProjectPlansProposalTool,
  buildProposal: (name, args, context) =>
    isProjectPlansProposalTool(name)
      ? buildProjectPlansProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
