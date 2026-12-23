import { z } from 'zod'

import { assistantToolsFrom } from '#/lib/operations/descriptor'
import type { JsonValue } from '#/lib/workspace-admin'

import { PLUGIN_STORE_OPERATIONS } from './operations'
import type {
  PLUGIN_STORE_DELETE_TOOL,
  PLUGIN_STORE_SET_TOOL,
} from './operations'

export const PLUGIN_STORE_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(PLUGIN_STORE_OPERATIONS, 'propose')

export type PluginStoreProposeToolName =
  typeof PLUGIN_STORE_SET_TOOL | typeof PLUGIN_STORE_DELETE_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const plugin = z
  .string()
  .min(1)
  .max(120)
  .describe('The plugin, by its name or key.')

const key = z
  .string()
  .regex(/^[A-Za-z0-9_.:/-]{1,200}$/)
  .describe('The key: letters, digits and _ . : / -.')

export const proposePluginStoreSetSchema = z.strictObject({
  title,
  summary,
  plugin,
  key,
  value: z.json().describe('The value to keep: any JSON, up to 64 KB.'),
})

export const proposePluginStoreDeleteSchema = z.strictObject({
  title,
  summary,
  plugin,
  key,
})

export type PluginStoreAction =
  | {
      kind: 'plugin_store.set'
      plugin: string
      key: string
      value: JsonValue
    }
  | { kind: 'plugin_store.delete'; plugin: string; key: string }

const KINDS: readonly string[] = ['plugin_store.set', 'plugin_store.delete']

export function isPluginStoreAction(action: {
  kind: string
}): action is PluginStoreAction {
  return KINDS.includes(action.kind)
}
