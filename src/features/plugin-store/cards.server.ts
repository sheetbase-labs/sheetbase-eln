import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { parse, pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'
import type { JsonValue } from '#/lib/workspace-admin'

import {
  PLUGIN_STORE_PROPOSE_TOOL_NAMES,
  proposePluginStoreDeleteSchema,
  proposePluginStoreSetSchema,
} from './cards'
import type { PluginStoreProposeToolName } from './cards'
import { PLUGIN_STORE_DELETE_TOOL, PLUGIN_STORE_SET_TOOL } from './operations'
import type { ToolArguments } from '../define.server'

type Outcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

const PAGE = '/settings/workspace/plugins'

interface PluginRow {
  key: string
  name: string
}

interface StoredRow {
  value: JsonValue
}

export function isPluginStoreProposalTool(
  name: string,
): name is PluginStoreProposeToolName {
  return PLUGIN_STORE_PROPOSE_TOOL_NAMES.includes(name)
}

export function pluginStoreProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PLUGIN_STORE_SET_TOOL,
      `Propose keeping a value in a plugin’s store, such as fixing a setting a plugin saved. Read the store first to see what is there. ${NOTE}`,
      proposePluginStoreSetSchema,
    ),
    toolDef(
      PLUGIN_STORE_DELETE_TOOL,
      `Propose removing one value from a plugin’s store. ${NOTE}`,
      proposePluginStoreDeleteSchema,
    ),
  ]
}

async function findPlugin(
  client: DataClient,
  text: string,
): Promise<Lookup<PluginRow>> {
  const like = likeValue(text)

  const rows = await client.list<PluginRow>(
    'extensions',
    `?or=(name.ilike.${like},key.ilike.${like})&select=key,name&order=name.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'plugin',
    (row) => `${row.name} (${row.key})`,
    (row) => row.key === lower || row.name.toLowerCase() === lower,
  )
}

const show = (value: JsonValue | undefined): string =>
  value === undefined ? 'Nothing' : JSON.stringify(value).slice(0, 200)

export async function buildPluginStoreProposal(
  name: PluginStoreProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<Outcome> {
  const { client } = context

  const done = (proposal: Omit<AssistantProposal, 'tool'>): Outcome => ({
    ok: true,
    proposal: { tool: name, ...proposal },
  })

  const setting = name === PLUGIN_STORE_SET_TOOL

  const parsed = parse(
    setting ? proposePluginStoreSetSchema : proposePluginStoreDeleteSchema,
    args,
  )

  if (!parsed.ok) return { ok: false, message: parsed.message }
  const input = parsed.data

  const found = await findPlugin(client, input.plugin)

  if (!found.ok) return { ok: false, message: found.message }

  const stored = await client.list<StoredRow>(
    'plugin_store',
    `?extension_key=eq.${encodeURIComponent(found.value.key)}&key=eq.${encodeURIComponent(input.key)}&select=value&limit=1`,
  )

  const before = stored.at(0)?.value

  if ('value' in input) {
    // SAFETY: the card's schema accepts JSON only (z.json()).
    const next = input.value as JsonValue

    return done({
      title: input.title,
      summary: input.summary,
      target: `${found.value.name} · ${input.key}`,
      deepLink: PAGE,
      changes: [{ label: 'Value', before: show(before), after: show(next) }],
      action: {
        kind: 'plugin_store.set',
        plugin: found.value.key,
        key: input.key,
        value: next,
      },
    })
  }

  if (before === undefined)
    return {
      ok: false,
      message: `${found.value.name} keeps nothing under ${input.key}.`,
    }

  return done({
    title: input.title,
    summary: input.summary,
    target: `${found.value.name} · ${input.key}`,
    deepLink: PAGE,
    changes: [{ label: 'Value', before: show(before), after: 'Removed' }],
    action: {
      kind: 'plugin_store.delete',
      plugin: found.value.key,
      key: input.key,
    },
  })
}
