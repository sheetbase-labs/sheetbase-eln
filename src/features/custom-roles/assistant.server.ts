import { defineAssistantServer } from '../define.server'
import {
  buildCustomRolesProposal,
  customRolesProposalDefs,
  isCustomRolesProposalTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: customRolesProposalDefs,
  isProposalTool: isCustomRolesProposalTool,
  buildProposal: (name, args, context) =>
    isCustomRolesProposalTool(name)
      ? buildCustomRolesProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
