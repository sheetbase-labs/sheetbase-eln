import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import type { PluginStoreAction } from './cards'

const PAGE = '/settings/workspace/plugins'

export async function runPluginStoreAction(
  client: DataClient,
  action: PluginStoreAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'plugin_store.set':
      await client.rpc('set_plugin_store_value', {
        p_plugin: action.plugin,
        p_key: action.key,
        p_value: action.value,
      })

      return { openHref: PAGE }
    case 'plugin_store.delete':
      await client.rpc('delete_plugin_store_value', {
        p_plugin: action.plugin,
        p_key: action.key,
      })

      return { openHref: PAGE }
  }
}
