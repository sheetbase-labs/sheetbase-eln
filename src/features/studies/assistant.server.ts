import { defineAssistantServer } from '../define.server'
import {
  buildStudiesProposal,
  isStudiesProposalTool,
  studiesProposalDefs,
} from './cards.server'
import {
  isStudyReadTool,
  runStudyReadTool,
  studyReadDefs,
} from './reads.server'

export const assistantServer = defineAssistantServer({
  readDefs: studyReadDefs,
  isReadTool: isStudyReadTool,
  runReadTool: runStudyReadTool,
  proposalDefs: studiesProposalDefs,
  isProposalTool: isStudiesProposalTool,
  buildProposal: (name, args, context) =>
    isStudiesProposalTool(name)
      ? buildStudiesProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
