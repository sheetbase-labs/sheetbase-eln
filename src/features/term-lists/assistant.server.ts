import { defineAssistantServer } from '../define.server'
import {
  buildTermListProposal,
  isTermListProposalTool,
  termListProposalDefs,
} from './cards.server'
import {
  isTermListReadTool,
  runTermListReadTool,
  termListReadDefs,
} from './reads.server'

export const assistantServer = defineAssistantServer({
  readDefs: termListReadDefs,
  isReadTool: isTermListReadTool,
  runReadTool: runTermListReadTool,
  proposalDefs: termListProposalDefs,
  isProposalTool: isTermListProposalTool,
  buildProposal: (name, args, context) =>
    isTermListProposalTool(name)
      ? buildTermListProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
