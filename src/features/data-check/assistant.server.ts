import { defineAssistantServer } from '../define.server'
import {
  buildDataCheckProposal,
  dataCheckProposalDefs,
  isDataCheckProposalTool,
} from './cards.server'
import {
  dataCheckReadDefs,
  isDataCheckReadTool,
  runDataCheckReadTool,
} from './reads.server'

export const assistantServer = defineAssistantServer({
  readDefs: dataCheckReadDefs,
  isReadTool: isDataCheckReadTool,
  runReadTool: runDataCheckReadTool,
  proposalDefs: dataCheckProposalDefs,
  isProposalTool: isDataCheckProposalTool,
  buildProposal: (name, args, context) =>
    isDataCheckProposalTool(name)
      ? buildDataCheckProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
