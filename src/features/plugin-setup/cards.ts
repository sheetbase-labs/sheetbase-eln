import { z } from 'zod'

import type { PLUGIN_SETUP_APPLY_TOOL } from './operations'

export type PluginSetupProposeToolName = typeof PLUGIN_SETUP_APPLY_TOOL

const pluginRef = z
  .string()
  .min(1)
  .max(200)
  .describe('The installed plugin: its name in the workspace or its title.')

export const proposePluginSetupSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  plugin: pluginRef,
})

export const previewPluginSetupSchema = z.strictObject({
  plugin: pluginRef,
})

export type PluginSetupAction = {
  kind: 'plugin_setup.apply'
  extensionId: string
  name: string
}

export function isPluginSetupAction(action: {
  kind: string
}): action is PluginSetupAction {
  return action.kind === 'plugin_setup.apply'
}
