import { defineAssistantServer } from '../define.server'
import {
  buildVocabularyProposal,
  isVocabularyProposalTool,
  vocabularyProposalDefs,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  proposalDefs: vocabularyProposalDefs,
  isProposalTool: isVocabularyProposalTool,
  buildProposal: (name, args, context) =>
    isVocabularyProposalTool(name)
      ? buildVocabularyProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
