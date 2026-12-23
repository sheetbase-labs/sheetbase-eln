import { format, resolveConfig } from 'prettier'

import { buildPluginJsonSchema } from './plugin-schema'

// What a plugin author is told about plugin.json, written from the app's own
// checks so it cannot go stale. `pnpm plugins:generate` rewrites the files,
// and plugin-reference.test.ts fails when they are out of date.

export const PLUGIN_SCHEMA_PATH =
  'sdks/plugin-python/src/sheetbase_plugin/plugin.schema.json'

export async function renderPluginSchema(): Promise<string> {
  const options = await resolveConfig(PLUGIN_SCHEMA_PATH)

  return format(JSON.stringify(buildPluginJsonSchema()), {
    ...options,
    parser: 'json',
  })
}
