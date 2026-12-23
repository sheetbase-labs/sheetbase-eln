import { format, resolveConfig } from 'prettier'
import { buildPluginJsonSchema } from './plugin-schema'
import { referenceLines } from './plugin-reference-text'

// What a plugin author is told about plugin.json, written from the app's own
// checks so it cannot go stale. `pnpm plugins:generate` rewrites the files,
// and plugin-reference.test.ts fails when they are out of date. The tables of
// app tools are not committed: they change with every tool anyone adds, so the
// kit writes them when it is downloaded (plugin-reference-text.ts).

export const PLUGIN_REFERENCE_PATH = 'docs/api/plugin-reference.md'

export const PLUGIN_SCHEMA_PATH =
  'sdks/plugin-python/src/sheetbase_plugin/plugin.schema.json'

export async function renderPluginSchema(): Promise<string> {
  const options = await resolveConfig(PLUGIN_SCHEMA_PATH)

  return format(JSON.stringify(buildPluginJsonSchema()), {
    ...options,
    parser: 'json',
  })
}

/** The reference committed to the repository: points and scopes, no tool tables. */
export async function renderPluginReference(): Promise<string> {
  const options = await resolveConfig(PLUGIN_REFERENCE_PATH)

  return format(referenceLines(null).join('\n'), {
    ...options,
    parser: 'markdown',
  })
}
