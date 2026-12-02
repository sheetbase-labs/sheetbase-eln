/**
 * Backups of the workspace: read how they are doing, change the schedule and
 * ask for one now. One declaration gives each its API entry (allowlist,
 * OpenAPI, docs, SDKs), the MCP action, the pipeline action and the assistant
 * card name.
 *
 * Every call acts as the person the token belongs to, and the database still
 * checks their access: reading needs to see Backups and export, changing the
 * schedule or asking for a backup needs to manage it. Where copies are sent
 * (the off-site bucket and its secret key) is not here: a secret never goes
 * through a token.
 */
import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
): OperationInput => ({ ...input(name, type, required), description })

const workspace = (): OperationInput => ({
  ...note('p_workspace_id', 'uuid', 'Your workspace id.'),
  server: 'workspace',
})

const DOCS = 'backup-api.md'

export const BACKUP_OPERATIONS = defineOperations([
  {
    name: 'get_backup_status',
    label: 'See how backups are doing',
    summary:
      'See the backup schedule, the newest backups and how old the last good one is',
    description:
      'The backup schedule (`enabled`, `frequency`, `keepCount`), the ten newest runs, when the last good backup finished (`lastSucceededAt`) and its age in seconds (`recoveryPointAgeSeconds`, the most data a restore would lose), since when backups have been failing (`failingSince`, `lastError`), whether an off-site bucket is set (`offsiteTarget`, without its keys) and whether a requested backup is waiting. Needs to see Backups and export.',
    kind: 'read',
    inputs: [workspace()],
    result: 'json',
    docsPage: DOCS,
  },
  {
    name: 'set_backup_settings',
    label: 'Change the backup schedule',
    summary:
      'Turn scheduled backups on or off, and set how often and how many to keep',
    description:
      'Sets whether the server backs the workspace up by itself, how often (`daily` or `weekly`) and how many good copies to keep (1 to 90). Needs to manage Backups and export. Returns the settings. Sends `workspace.backup.settings_changed`.',
    kind: 'write',
    inputs: [
      workspace(),
      note('p_enabled', 'bool', 'Scheduled backups on or off.'),
      note('p_frequency', 'text', '`daily` or `weekly`.'),
      note('p_keep_count', 'int', 'How many good copies to keep, 1 to 90.'),
    ],
    result: 'json',
    assistant: {
      tool: 'sheetbase.backups.settings',
      presentation: 'card',
      vocabulary: 'propose',
    },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'request_backup',
    label: 'Back up now',
    summary: 'Ask for a backup of the whole workspace now',
    description:
      'Asks the server to make a backup now, the same archive as the schedule makes, sent to wherever backups go. The server picks the request up within a minute; read `get_backup_status` for the result. Needs to manage Backups and export. Returns `{ requested, alreadyWaiting }`. Sends `workspace.backup.succeeded` or `workspace.backup.failed` when it ends.',
    kind: 'write',
    inputs: [workspace()],
    result: 'json',
    assistant: {
      tool: 'sheetbase.backups.run',
      presentation: 'card',
      vocabulary: 'propose',
    },
    pipeline: {},
    docsPage: DOCS,
  },
])
