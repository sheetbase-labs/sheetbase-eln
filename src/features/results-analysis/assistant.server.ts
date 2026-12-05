import {
  analysisProposalDefs,
  analysisReadDefs,
  buildAnalysisProposal,
  isAnalysisProposalTool,
  isAnalysisReadTool,
  runAnalysisReadTool,
} from '#/lib/results-analysis.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: analysisReadDefs,
  isReadTool: isAnalysisReadTool,
  runReadTool: runAnalysisReadTool,
  proposalDefs: analysisProposalDefs,
  isProposalTool: isAnalysisProposalTool,
  buildProposal: (name, args, context) =>
    buildAnalysisProposal(name, args, context),
})
