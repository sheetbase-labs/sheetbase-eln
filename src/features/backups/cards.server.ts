import {
  BACKUP_PROPOSE_TOOL_NAMES,
  BACKUP_RUN_TOOL,
  BACKUP_SETTINGS_TOOL,
  proposeBackupRunSchema,
  proposeBackupSettingsSchema,
} from './cards'
import type { BackupProposeToolName } from './cards'
import { toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { parse } from '#/lib/assistant-upkeep.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

/**
 * Backup cards (see `assistant.ts`). Each reads how backups stand under the
 * signed-in person's own access and returns a card that shows it before and
 * after. Nothing is written here; the button calls the ordinary RPC, which
 * checks their access again.
 */

type Outcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

export function isBackupProposalTool(
  name: string,
): name is BackupProposeToolName {
  return BACKUP_PROPOSE_TOOL_NAMES.includes(name)
}

export function backupProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      BACKUP_SETTINGS_TOOL,
      `Propose changing the backup schedule: on or off, daily or weekly, how many copies to keep. Read the backups area first. For people who manage Backups and export. Where backups are sent needs a secret key, so the person sets that on the Backups page. ${NOTE}`,
      proposeBackupSettingsSchema,
    ),
    toolDef(
      BACKUP_RUN_TOOL,
      `Propose making a backup of the whole workspace now. For people who manage Backups and export. ${NOTE}`,
      proposeBackupRunSchema,
    ),
  ]
}

interface Status {
  settings: {
    enabled: boolean
    frequency: 'daily' | 'weekly'
    keepCount: number
  }
  requestWaiting?: boolean
}

export async function buildBackupProposal(
  name: BackupProposeToolName,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Each tool case parses raw input before using it or accessing data.
  args: unknown,
  context: LabToolContext,
): Promise<Outcome> {
  const { client, workspaceId } = context

  const status = await client.rpc<Status>('get_backup_status', {
    p_workspace_id: workspaceId,
  })

  if (name === BACKUP_RUN_TOOL) {
    const parsed = parse(proposeBackupRunSchema, args)

    if (!parsed.ok) return { ok: false, message: parsed.message }

    if (status.requestWaiting)
      return { ok: false, message: 'A backup is already waiting to start.' }

    return {
      ok: true,
      proposal: {
        tool: name,
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: 'Backups',
        deepLink: '/settings/workspace/backups',
        changes: [{ label: 'Back up', before: null, after: 'Now' }],
        action: { kind: 'backups.run', workspaceId },
      },
    }
  }

  const parsed = parse(proposeBackupSettingsSchema, args)

  if (!parsed.ok) return { ok: false, message: parsed.message }
  const input = parsed.data
  const before = status.settings

  const after = {
    enabled: input.enabled ?? before.enabled,
    frequency: input.frequency ?? before.frequency,
    keepCount: input.keepCount ?? before.keepCount,
  }

  if (
    after.enabled === before.enabled &&
    after.frequency === before.frequency &&
    after.keepCount === before.keepCount
  )
    return { ok: false, message: 'Backups are already set that way.' }

  const changes = [
    after.enabled !== before.enabled && {
      label: 'Scheduled backups',
      before: before.enabled ? 'On' : 'Off',
      after: after.enabled ? 'On' : 'Off',
    },
    after.frequency !== before.frequency && {
      label: 'How often',
      before: before.frequency === 'daily' ? 'Every day' : 'Every week',
      after: after.frequency === 'daily' ? 'Every day' : 'Every week',
    },
    after.keepCount !== before.keepCount && {
      label: 'Copies to keep',
      before: String(before.keepCount),
      after: String(after.keepCount),
    },
  ].filter((change) => change !== false)

  return {
    ok: true,
    proposal: {
      tool: name,
      title: input.title,
      summary: input.summary,
      target: 'Backup schedule',
      deepLink: '/settings/workspace/backups',
      changes,
      action: { kind: 'backups.settings', workspaceId, ...after },
    },
  }
}
