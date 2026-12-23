import { defineFeature } from '../define'
import {
  PLUGIN_SETUP_APPLY_TOOL,
  PLUGIN_SETUP_LIST_TOOL,
  PLUGIN_SETUP_OPERATIONS,
  PLUGIN_SETUP_PREVIEW_TOOL,
} from './operations'

export const feature = defineFeature({
  name: 'plugin-setup',
  operations: PLUGIN_SETUP_OPERATIONS,
  eventLabels: { 'extension.setup.applied': 'A plugin’s setup is applied' },
  agentArea: { area: 'Plugin setup', match: /plugin_setup/ },
  assistantReadTools: [PLUGIN_SETUP_LIST_TOOL, PLUGIN_SETUP_PREVIEW_TOOL],
  assistantCardActions: {
    [PLUGIN_SETUP_APPLY_TOOL]: 'add what a plugin’s setup brings',
  },
})
