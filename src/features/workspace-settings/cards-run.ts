import { runRpcAction } from '#/lib/assistant-admin-cards'
import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import { WORKSPACE_SETTINGS_RPC } from './cards'
import type { WorkspaceSettingsAction } from './cards'

export async function runWorkspaceSettingsAction(
  client: Pick<DataClient, 'rpc'>,
  action: WorkspaceSettingsAction,
): Promise<FeatureActionResult | undefined> {
  if (action.kind === 'workspace_settings.ai') {
    const { updateAiSettingsFn } = await import('#/lib/ai-settings-actions')
    const { updateAiSettingsSchema } = await import('#/lib/ai-settings')

    await updateAiSettingsFn({
      data: updateAiSettingsSchema.parse(action.params),
    })

    return action.openHref ? { openHref: action.openHref } : undefined
  }

  if (action.kind === 'workspace_settings.access') {
    const { roles, ...rest } = action.params

    const roleList = Array.isArray(roles) ? roles : []

    const applyRole = async (index: number): Promise<void> => {
      const role = roleList[index]

      if (role === undefined) return

      await client.rpc(WORKSPACE_SETTINGS_RPC[action.kind], {
        ...rest,
        p_role: role,
      })
      await applyRole(index + 1)
    }

    await applyRole(0)

    return action.openHref ? { openHref: action.openHref } : undefined
  }

  return runRpcAction(client, WORKSPACE_SETTINGS_RPC, action)
}
