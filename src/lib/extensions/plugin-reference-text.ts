import { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import {
  POINT_FUNCTIONS,
  POINT_SUMMARIES,
  buildPluginJsonSchema,
} from './plugin-schema'
import { EXTENSION_PLACES } from './points'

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

  return EXTENSION_PLACES.map((point) => {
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
    `${EXTENSION_PLACES.length} places take a plugin. Each is a list under \`provides\` in plugin.json.`,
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
    '### The plugin store',
    '',
    'Every plugin has a store for small pieces of data it keeps for the whole lab. It needs no permission, only a person who can write. Sheetbase fixes whose store it is, so a plugin cannot reach another plugin’s. A value is at most 64 KB; a plugin keeps at most 1,000 keys and 5 MB. Removing the plugin removes its store; upgrading it keeps it.',
    '',
    '| Tool | Arguments | Answers |',
    '| ---- | --------- | ------- |',
    '| `sheetbase.store.get` | `key` | `{key, value, version, size_bytes, updated_at}` or null |',
    '| `sheetbase.store.list` | `prefix?`, `limit?` | a list of entries, by key |',
    '| `sheetbase.store.set` | `key`, `value`, `expected_version?` | the entry; the same value again changes nothing; `expected_version` 0 means only if new |',
    '| `sheetbase.store.delete` | `key` | the removed entry, or null |',
    '',
    'In Python: `from sheetbase_plugin import store`, then `store.get`, `store.put`, `store.delete`, `store.keys`.',
    '',
    '### Reactions that act',
    '',
    'An event hook or an after-save record hook answers with the usual notes, flags and changes, and also with:',
    '',
    '- `acts`: a list of up to 10 `{key, action, arguments}`. `action` is a lab action (see Lab actions in the developer kit reference). It runs as the person whose change set the reaction off, under the workspace’s agent permissions (Auto runs now, Ask waits for that person under Pipelines > Agents > Lab actions, Never is refused), and needs the permission the action needs. `key` makes a retry safe: the same event, hook and key never makes the change twice. `p_workspace_id` is filled in for you. The event the plugin receives has `occurredAt` (an ISO time); build times and the like on it, not on the clock, so a retry asks for exactly the same thing. If nobody made the change (a service or a pipeline), nothing runs. A plugin may ask for at most 100 changes an hour for each person.',
    '- `store`: a list of up to 10 `{key, value}` or `{key, remove: true}` kept in the plugin’s own store, no confirmation needed.',
    '',
    'A reaction can read while it runs with `host_call`: its store (`sheetbase.store.get`, `sheetbase.store.list`), lab reads through `sheetbase.lab.act`, and `sheetbase.canonical.read`, `sheetbase.search`, `sheetbase.events.read` and the dataset row tools. Writes through `host_call` are refused in a reaction. What a reaction changes carries the plugin’s mark, and plugins do not react to it, so a reaction cannot set itself off again. In Python: `store.act(key, action, **arguments)`, `store.keep(key, value)`, `store.forget(key)`. Every try is in the audit trail as done through the plugin.',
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
