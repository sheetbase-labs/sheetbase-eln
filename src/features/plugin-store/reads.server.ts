import { z } from 'zod'

import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import type { ToolArguments } from '../define.server'
import { PLUGIN_STORE_READ_TOOL } from './operations'

export const pluginStoreReadArgs = z.strictObject({
  plugin: z
    .string()
    .regex(/^[a-z][a-z0-9-]{0,48}$/)
    .describe('The plugin’s key, such as `plate-tools`.'),
  key: z
    .string()
    .regex(/^[A-Za-z0-9_.:/-]{1,200}$/)
    .optional()
    .describe('One key. Leave out to list the plugin’s keys.'),
})

export function pluginStoreReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PLUGIN_STORE_READ_TOOL,
      'Read what a plugin keeps for the lab: one value by key, or the list of its keys with sizes. Use it to answer what a plugin has saved or why it behaves a certain way. Changes nothing.',
      pluginStoreReadArgs,
    ),
  ]
}

export const isPluginStoreReadTool = (name: string): boolean =>
  name === PLUGIN_STORE_READ_TOOL

const rowSchema = z.object({
  key: z.string(),
  value: z.json(),
  size_bytes: z.number(),
  version: z.number(),
  updated_at: z.string(),
})

export async function runPluginStoreReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = pluginStoreReadArgs.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }
  const { plugin, key } = parsed.data

  try {
    const rows = z
      .array(rowSchema)
      .parse(
        await context.client.list(
          'plugin_store',
          `?extension_key=eq.${encodeURIComponent(plugin)}${
            key ? `&key=eq.${encodeURIComponent(key)}` : ''
          }&select=key,value,size_bytes,version,updated_at&order=key.asc&limit=200`,
        ),
      )

    if (key)
      return {
        text: JSON.stringify(rows.at(0) ?? { found: false, plugin, key }),
        isError: false,
      }

    return {
      text: JSON.stringify({
        plugin,
        keys: rows.map(({ key: k, size_bytes, version, updated_at }) => ({
          key: k,
          sizeBytes: size_bytes,
          version,
          updatedAt: updated_at,
        })),
      }),
      isError: false,
    }
  } catch {
    return { text: 'The plugin’s store could not be read.', isError: true }
  }
}
