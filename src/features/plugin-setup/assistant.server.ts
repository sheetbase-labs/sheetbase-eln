import { defineAssistantServer } from '../define.server'
import {
  buildPluginSetupProposal,
  isPluginSetupProposalTool,
  isPluginSetupReadTool,
  pluginSetupProposalDefs,
  pluginSetupReadDefs,
  runPluginSetupReadTool,
} from './cards.server'

export const assistantServer = defineAssistantServer({
  readDefs: pluginSetupReadDefs,
  isReadTool: isPluginSetupReadTool,
  runReadTool: runPluginSetupReadTool,
  proposalDefs: pluginSetupProposalDefs,
  isProposalTool: isPluginSetupProposalTool,
  buildProposal: buildPluginSetupProposal,
})
