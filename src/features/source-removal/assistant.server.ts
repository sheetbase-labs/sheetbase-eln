import { defineAssistantServer } from '../define.server'
import {
  buildSourceRemovalProposal,
  isSourceRemovalProposalTool,
  sourceRemovalProposalDefs,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: sourceRemovalProposalDefs,
  isProposalTool: isSourceRemovalProposalTool,
  buildProposal: (name, args, context) =>
    isSourceRemovalProposalTool(name)
      ? buildSourceRemovalProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
