import { format, resolveConfig } from 'prettier'
import { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import {
  POINT_FUNCTIONS,
  POINT_SUMMARIES,
  buildPluginJsonSchema,
} from './plugin-schema'
import { EXTENSION_SWITCH_POINTS } from './points'

// What a plugin author is told about plugin.json, written from the app's own
// checks so it cannot go stale. `pnpm plugins:generate` rewrites the files,
// and plugin-reference.test.ts fails when they are out of date.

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

const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ')

const code = (text: string) => `\`${text}\``

const declarationSchema = z.looseObject({
  required: z.array(z.string()).default([]),
  properties: z.record(z.string(), z.unknown()).default({}),
})

const manifestSchemaProvides = z.looseObject({
  properties: z.looseObject({
    provides: z.looseObject({
      properties: z.record(
        z.string(),
        z.looseObject({ items: declarationSchema }),
      ),
    }),
  }),
})

function pointRows(): string[] {
  const points = manifestSchemaProvides.parse(buildPluginJsonSchema())
    .properties.provides.properties

  return EXTENSION_SWITCH_POINTS.map((point) => {
    const { required, properties } = points[point].items

    const needed = new Set(required)
    const optional = Object.keys(properties).filter((key) => !needed.has(key))

    return `| ${code(point)} | ${cell(POINT_SUMMARIES[point])} | ${cell(code(POINT_FUNCTIONS[point]))} | ${required.map(code).join(', ')} | ${optional.map(code).join(', ')} |`
  })
}

/** The reference for plugin authors, written from the code. */
export async function renderPluginReference(): Promise<string> {
  const { labActionTable, toolScopeTable } =
    await import('./tool-scopes.server')

  const tools = await toolScopeTable()
  const actions = labActionTable()

  const lines = [
    '# Plugin reference',
    '',
    'Written from the app by `pnpm plugins:generate`, so it matches what Sheetbase checks.',
    'plugins-api.md explains how plugins work; this page is the lookup.',
    'Editors can check a `plugin.json` against `sdks/plugin-python/src/sheetbase_plugin/plugin.schema.json`',
    '(add `"$schema": "./plugin.schema.json"`, or copy the file next to it).',
    '',
    '## Points',
    '',
    `${EXTENSION_SWITCH_POINTS.length} places take a plugin. Each is a list under \`provides\` in plugin.json.`,
    'Every entry also has `id` and `title`; a `run` is a Python function written `module:function`.',
    '',
    '| Point | What it adds | Your function | Required keys | Optional keys |',
    '| ----- | ------------ | ------------- | ------------- | ------------- |',
    ...pointRows(),
    '',
    '## Permissions',
    '',
    '`permissions` in plugin.json lists the scopes a plugin may use when it calls an app tool.',
    'A call without the scope is refused with a message that names it. The scopes are:',
    VALID_SCOPES.map(code).join(', ') + '.',
    '',
    '### App tools',
    '',
    'Call these with `host_call(name, arguments)` from Python or `sheetbase.host(name, arguments)` from a screen.',
    '',
    '| Tool | Needs |',
    '| ---- | ----- |',
    ...tools.map((row) => {
      const needs =
        row.needs.length > 0
          ? row.needs.map(code).join(' and ')
          : row.anyOf.length > 0
            ? `any one of ${row.anyOf.map(code).join(', ')}`
            : 'nothing beyond the workspace switch'

      return `| ${code(row.tool)} | ${needs} |`
    }),
    '',
    '### Lab actions',
    '',
    'Through `sheetbase.lab.act`: pass `{"action": name, "arguments": {...}}`. A write asks the person first.',
    '',
    '| Action | Needs | Changes data | What it does |',
    '| ------ | ----- | ------------ | ------------ |',
    ...actions.map(
      (row) =>
        `| ${code(row.action)} | ${code(row.scope)} | ${row.writes ? 'yes' : 'no'} | ${cell(row.summary)} |`,
    ),
    '',
  ]

  const options = await resolveConfig(PLUGIN_REFERENCE_PATH)

  return format(lines.join('\n'), { ...options, parser: 'markdown' })
}
