import { z } from 'zod'

import { BACKUP_READ_TOOL } from './cards'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

/**
 * What the assistant can read about backups: the schedule, the newest runs,
 * how old the last good copy is and whether backups are failing. Read through
 * the same call as the API, as the signed-in person.
 */
export const backupReadSchema = z.strictObject({})

export function backupReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      BACKUP_READ_TOOL,
      'Read how backups are doing: the schedule, the ten newest backups, when the last good one finished and how old it is (the most data a restore would lose), whether backups are failing and why, and whether an off-site bucket is set.',
      backupReadSchema,
    ),
  ]
}

export const isBackupReadTool = (name: string): boolean =>
  name === BACKUP_READ_TOOL

export async function runBackupReadTool(
  _name: string,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw tool input is immediately checked by backupReadSchema before use.
  args: unknown,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = backupReadSchema.safeParse(args ?? {})

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const status = await context.client.rpc('get_backup_status', {
      p_workspace_id: context.workspaceId,
    })

    return {
      text: JSON.stringify({ status, page: '/settings/workspace/backups' }),
      isError: false,
    }
  } catch {
    return { text: 'That could not be read just now.', isError: true }
  }
}
