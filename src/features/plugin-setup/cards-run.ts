import type { DataClient } from '#/lib/data-client'
import { applyPluginSetup } from '#/lib/plugin-setup'
import { resultNote } from '#/lib/setup-file'

import type { FeatureActionResult } from '../define'
import type { PluginSetupAction } from './cards'

export async function runPluginSetupAction(
  client: DataClient,
  action: PluginSetupAction,
): Promise<FeatureActionResult | undefined> {
  const result = await applyPluginSetup(client, action.extensionId, {})

  if (result.counts.failed > 0 && result.counts.created === 0) {
    const failed = result.items.find((item) => item.status === 'failed')

    throw new Error(failed?.message ?? 'The setup could not be added.')
  }

  return {
    openHref: '/settings/workspace/plugins',
    note: resultNote(result).replace('Setup imported', `${action.name} setup`),
  }
}
