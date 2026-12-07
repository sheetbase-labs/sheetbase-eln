import { defineAssistantServer } from '../define.server'
import {
  buildLabEditsProposal,
  isLabEditsProposalTool,
  labEditsProposalDefs,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: labEditsProposalDefs,
  isProposalTool: isLabEditsProposalTool,
  buildProposal: (name, args, context) =>
    isLabEditsProposalTool(name)
      ? buildLabEditsProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
