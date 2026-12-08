import { defineAssistantServer } from '../define.server'
import {
  buildElnImportProposal,
  elnImportProposalDefs,
  isElnImportProposalTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: elnImportProposalDefs,
  isProposalTool: isElnImportProposalTool,
  buildProposal: (name, args, context) =>
    buildElnImportProposal(name, args, context),
})
