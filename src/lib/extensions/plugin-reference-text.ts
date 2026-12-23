import { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import {
  POINT_FUNCTIONS,
  POINT_SUMMARIES,
  buildPluginJsonSchema,
} from './plugin-schema'
import { EXTENSION_SWITCH_POINTS } from './points'

// The text of the plugin reference, with no formatter in it so the app server
// can build it too. plugin-reference.ts formats the committed copy.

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

export interface ReferenceTools {
  tools: Array<{ tool: string; needs: string[]; anyOf: string[] }>
  actions: Array<{
    action: string
    scope: string
    writes: boolean
    summary: string
  }>
}

/**
 * The reference as lines of Markdown. The tables of app tools and lab actions
 * change with every tool anyone adds, so the copy committed to the repository
 * leaves them out (two pull requests that each add a tool could not both pass
 * a freshness check) and the developer kit, built when asked, carries them.
 */
export function referenceLines(withTools: ReferenceTools | null): string[] {
  const lines = [
    '# Plugin reference',
    '',
    withTools
      ? 'Written from the app that made this kit, so it matches what that Sheetbase checks.'
      : 'Written from the app by `pnpm plugins:generate`, so it matches what Sheetbase checks.',
    'plugins-api.md explains how plugins work; this page is the lookup.',
    'Editors can check a `plugin.json` against `plugin.schema.json` (add `"$schema": "<path to it>"`;',
    '`sheetbase-plugin init` does this for you).',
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
  ]

  if (!withTools)
    return [
      ...lines,
      'Which scope each app tool and lab action needs is listed in the plugin reference that comes with the',
      'developer kit (Settings > Workspace > Plugins > Developer kit), because it is written from the tools',
      'your Sheetbase has. A refused call also names the scope it was missing.',
      '',
    ]

  return [
    ...lines,
    '### App tools',
    '',
    'Call these with `host_call(name, arguments)` from Python or `sheetbase.host(name, arguments)` from a screen.',
    '',
    '| Tool | Needs |',
    '| ---- | ----- |',
    ...withTools.tools.map((row) => {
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
    ...withTools.actions.map(
      (row) =>
        `| ${code(row.action)} | ${code(row.scope)} | ${row.writes ? 'yes' : 'no'} | ${cell(row.summary)} |`,
    ),
    '',
  ]
}

/** The full reference, with the tool tables, as the kit carries it. */
export async function renderKitReference(): Promise<string> {
  const { labActionTable, toolScopeTable } =
    await import('./tool-scopes.server')

  return referenceLines({
    tools: await toolScopeTable(),
    actions: labActionTable(),
  }).join('\n')
}
