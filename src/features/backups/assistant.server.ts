/** Backup tools for the model: a read that answers, and cards that propose. */
import {
  backupProposalDefs,
  buildBackupProposal,
  isBackupProposalTool,
} from './cards.server'
import {
  backupReadDefs,
  isBackupReadTool,
  runBackupReadTool,
} from './reads.server'
import { defineAssistantServer } from '../define.server'

export const assistantServer = defineAssistantServer({
  readDefs: backupReadDefs,
  isReadTool: isBackupReadTool,
  runReadTool: runBackupReadTool,
  proposalDefs: backupProposalDefs,
  isProposalTool: isBackupProposalTool,
  buildProposal: (name, args, context) =>
    isBackupProposalTool(name)
      ? buildBackupProposal(name, args, context)
      : Promise.resolve({ ok: false, message: 'Unknown tool.' }),
})
