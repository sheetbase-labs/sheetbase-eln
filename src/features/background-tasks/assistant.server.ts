import { defineAssistantServer } from '../define.server'
import {
  backgroundTaskProposalDefs,
  backgroundTaskReadDefs,
  buildBackgroundTaskProposal,
  isBackgroundTaskProposalTool,
  isBackgroundTaskReadTool,
  runBackgroundTaskReadTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  readDefs: backgroundTaskReadDefs,
  isReadTool: isBackgroundTaskReadTool,
  runReadTool: runBackgroundTaskReadTool,
  proposalDefs: backgroundTaskProposalDefs,
  isProposalTool: isBackgroundTaskProposalTool,
  buildProposal: buildBackgroundTaskProposal,
})
