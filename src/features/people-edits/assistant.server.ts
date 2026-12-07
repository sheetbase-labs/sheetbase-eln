import { defineAssistantServer } from '../define.server'
import {
  buildPeopleEditsProposal,
  isPeopleEditsProposalTool,
  peopleEditsProposalDefs,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: peopleEditsProposalDefs,
  isProposalTool: isPeopleEditsProposalTool,
  buildProposal: (name, args, context) =>
    isPeopleEditsProposalTool(name)
      ? buildPeopleEditsProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
