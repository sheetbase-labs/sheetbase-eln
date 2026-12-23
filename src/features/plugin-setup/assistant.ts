import { defineAssistant } from '../define'
import { isPluginSetupAction } from './cards'
import type { PluginSetupAction, PluginSetupProposeToolName } from './cards'

export const assistant = defineAssistant<
  PluginSetupAction,
  PluginSetupProposeToolName
>()({
  isAction: isPluginSetupAction,
  async run(client, action) {
    const { runPluginSetupAction } = await import('./cards-run')

    return runPluginSetupAction(client, action)
  },
  cardWords: { 'plugin_setup.apply': 'features.pluginSetup.cards.apply' },
})
