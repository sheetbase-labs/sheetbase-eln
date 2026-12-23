import { z } from 'zod'

import type { DataClient } from './data-client'
import {
  decisionKey,
  labSetupPreviewSchema,
  labSetupResultSchema,
} from './setup-file'
import type { SetupDecisions, SetupPreview } from './setup-file'

// What a plugin's own setup (setup.json in its package) is doing in this lab:
// never applied by installing, always previewed and decided by an admin. The
// document format is the setup file's (docs/api/setup-file-api.md).

export const pluginSetupQueryKey = ['plugin-setups'] as const

export const PLUGIN_SETUP_STATES = [
  'none',
  'new',
  'reviewed',
  'changed',
] as const

export type PluginSetupState = (typeof PLUGIN_SETUP_STATES)[number]

export const pluginSetupInfoSchema = z.object({
  extensionId: z.string(),
  key: z.string(),
  name: z.string(),
  version: z.string(),
  hasSetup: z.boolean(),
  state: z.enum(PLUGIN_SETUP_STATES),
  items: z.number(),
  appliedVersion: z.string().nullish(),
  appliedAt: z.string().nullish(),
})

export type PluginSetupInfo = z.infer<typeof pluginSetupInfoSchema>

export const pluginSetupPreviewSchema = pluginSetupInfoSchema.extend({
  preview: labSetupPreviewSchema.optional(),
})

export type PluginSetupPreview = z.infer<typeof pluginSetupPreviewSchema>

export async function listPluginSetups(
  client: DataClient,
): Promise<PluginSetupInfo[]> {
  return z
    .array(pluginSetupInfoSchema)
    .parse(await client.rpc('list_plugin_setups', {}))
}

export async function previewPluginSetup(
  client: DataClient,
  extensionId: string,
): Promise<PluginSetupPreview> {
  return pluginSetupPreviewSchema.parse(
    await client.rpc('preview_plugin_setup', { p_extension_id: extensionId }),
  )
}

export async function applyPluginSetup(
  client: DataClient,
  extensionId: string,
  decisions: SetupDecisions,
) {
  return labSetupResultSchema.parse(
    await client.rpc('apply_plugin_setup', {
      p_extension_id: extensionId,
      p_decisions: decisions,
    }),
  )
}

// New items are taken; anything that differs from what the lab has stays as it
// is until the admin chooses otherwise.
export function defaultSetupDecisions(preview: SetupPreview): SetupDecisions {
  // SAFETY: every value is 'create' or 'skip', both valid SetupChoice values.
  return Object.fromEntries(
    preview.items.map((item) => [
      decisionKey(item),
      item.action === 'create' ? 'create' : 'skip',
    ]),
  ) as SetupDecisions
}

export function setupStateNeedsReview(state: PluginSetupState): boolean {
  return state === 'new' || state === 'changed'
}
