/**
 * Backups of the whole workspace: the schedule, a backup on demand, how old
 * the newest good copy is and when one fails or runs late, on the API, MCP,
 * the assistant, pipelines and webhooks. Where copies are sent (the off-site
 * bucket and its secret key) is set only in the app, never through a token.
 */
import {
  BACKUP_PROPOSE_TOOL_NAMES,
  BACKUP_READ_TOOL_NAMES,
  BACKUP_RUN_TOOL,
  BACKUP_SETTINGS_TOOL,
} from './cards'
import { BACKUP_EVENTS, BACKUP_EVENT_LABELS } from './events'
import { BACKUP_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'backups',
  operations: BACKUP_OPERATIONS,
  events: BACKUP_EVENTS,
  eventLabels: BACKUP_EVENT_LABELS,
  agentArea: {
    area: 'Backups',
    match: /backup/,
    beforeCore: true,
  },
  assistantReadTools: BACKUP_READ_TOOL_NAMES,
  assistantProposeTools: BACKUP_PROPOSE_TOOL_NAMES,
  assistantCardActions: {
    [BACKUP_SETTINGS_TOOL]: 'change the backup schedule',
    [BACKUP_RUN_TOOL]: 'back up the workspace now',
  },
})
