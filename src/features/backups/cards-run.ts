import type { DataClient } from '#/lib/data-client'
import type { BackupAction } from './cards'
import type { FeatureActionResult } from '../define'

/** Runs a backup card's action. Loaded only in the browser, when a button is pressed. */
export async function runBackupAction(
  client: DataClient,
  action: BackupAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'backups.settings':
      await client.rpc('set_backup_settings', {
        p_workspace_id: action.workspaceId,
        p_enabled: action.enabled,
        p_frequency: action.frequency,
        p_keep_count: action.keepCount,
      })

      return { openHref: '/settings/workspace/backups' }
    case 'backups.run':
      await client.rpc('request_backup', { p_workspace_id: action.workspaceId })

      return { openHref: '/settings/workspace/backups' }
  }
}
