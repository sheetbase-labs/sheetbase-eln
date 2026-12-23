import { defineAssistant } from '../define'
import { isPluginStoreAction } from './cards'
import type { PluginStoreAction, PluginStoreProposeToolName } from './cards'

const words = (key: string) => `features.pluginStore.cards.${key}`

export const assistant = defineAssistant<
  PluginStoreAction,
  PluginStoreProposeToolName
>()({
  isAction: isPluginStoreAction,
  async run(client, action) {
    const { runPluginStoreAction } = await import('./cards-run')

    return runPluginStoreAction(client, action)
  },
  cardWords: {
    'plugin_store.set': words('set'),
    'plugin_store.delete': words('delete'),
  },
})
