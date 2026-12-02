import { z } from 'zod'

import { BACKUP_OPERATIONS } from './operations'
import { assistantToolsFrom } from '#/lib/operations/descriptor'

/**
 * Backup cards from the assistant: change the schedule, or back up now. The
 * server reads how backups stand and sends back a card; nothing happens until
 * the person presses the button, which calls the ordinary RPC as them. Where
 * backups are sent needs a secret key, so that is set only on the Backups page.
 */

export const BACKUP_SETTINGS_TOOL = 'sheetbase.backups.settings'
export const BACKUP_RUN_TOOL = 'sheetbase.backups.run'
export const BACKUP_READ_TOOL = 'sheetbase.backups.read'
export const BACKUP_READ_TOOL_NAMES = [BACKUP_READ_TOOL] as const

/** The tool names come from the operation declarations, so they cannot drift. */
export const BACKUP_PROPOSE_TOOL_NAMES: readonly string[] = assistantToolsFrom(
  BACKUP_OPERATIONS,
  'propose',
)

export type BackupProposeToolName =
  typeof BACKUP_SETTINGS_TOOL | typeof BACKUP_RUN_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

export const proposeBackupSettingsSchema = z.strictObject({
  title,
  summary,
  enabled: z.boolean().optional().describe('Scheduled backups on or off.'),
  frequency: z.enum(['daily', 'weekly']).optional(),
  keepCount: z
    .number()
    .int()
    .min(1)
    .max(90)
    .optional()
    .describe('How many good copies to keep.'),
})

export const proposeBackupRunSchema = z.strictObject({ title, summary })

export type BackupAction =
  | {
      kind: 'backups.settings'
      workspaceId: string
      enabled: boolean
      frequency: 'daily' | 'weekly'
      keepCount: number
    }
  | { kind: 'backups.run'; workspaceId: string }

const KINDS: readonly string[] = ['backups.settings', 'backups.run']

export function isBackupAction(action: {
  kind: string
}): action is BackupAction {
  return KINDS.includes(action.kind)
}
