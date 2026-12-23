import { defineAssistantServer } from '../define.server'
import {
  buildPluginStoreProposal,
  isPluginStoreProposalTool,
  pluginStoreProposalDefs,
} from './cards.server'
import {
  isPluginStoreReadTool,
  pluginStoreReadDefs,
  runPluginStoreReadTool,
} from './reads.server'

export const assistantServer = defineAssistantServer({
  readDefs: pluginStoreReadDefs,
  isReadTool: isPluginStoreReadTool,
  runReadTool: runPluginStoreReadTool,
  proposalDefs: pluginStoreProposalDefs,
  isProposalTool: isPluginStoreProposalTool,
  buildProposal: (name, args, context) =>
    isPluginStoreProposalTool(name)
      ? buildPluginStoreProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
