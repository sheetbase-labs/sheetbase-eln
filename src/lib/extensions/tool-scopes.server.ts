import { VALID_SCOPES } from '../api-credential-scopes'
import type { Scope } from '../api-credential-scopes'
import { AI_FEATURE_FLAG_KEYS } from '../ai-feature-flags'
import type { AiFeatureFlags } from '../ai-feature-flags'
import { createDataClient } from '../data-client'
import { handleMcpMessage } from '../mcp/handler'
import type { McpContext } from '../mcp/handler'
import { LAB_RPCS } from '../lab-api-surface'
import { z } from 'zod'

// Which `permissions` entry a plugin needs before it can call an app tool.
// Worked out from the MCP server itself: list the tools with every scope, then
// again without each scope, and a tool that disappears needs that scope. It
// cannot go out of date, and it is what the reference and the error message
// ("add projects:read to permissions") are written from.

export interface ToolNeeds {
  tool: string
  /** Every one of these. */
  needs: Scope[]
  /** Or, when no one scope is required, any one of these. */
  anyOf: Scope[]
}

const toolList = z.object({
  result: z.object({ tools: z.array(z.object({ name: z.string() })) }),
})

const everything = Object.fromEntries(
  AI_FEATURE_FLAG_KEYS.map((key) => [key, true]),
)

// SAFETY: the keys are exactly AI_FEATURE_FLAG_KEYS, so this is a full AiFeatureFlags.
const allFlags = everything as AiFeatureFlags

const silentClient = createDataClient(async () => Response.json([]))

async function toolNames(scopes: Scope[]): Promise<Set<string>> {
  const context: McpContext = {
    workspaceId: 'reference',
    actor: { kind: 'user', id: 'reference' },
    scopes,
    flags: allFlags,
    client: silentClient,
    credentialId: 'reference',
    token: 'reference',
  }

  const answer = await handleMcpMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    context,
  )

  const parsed = toolList.safeParse(answer)

  return new Set(
    parsed.success ? parsed.data.result.tools.map((t) => t.name) : [],
  )
}

let cached: Promise<ToolNeeds[]> | null = null

export function toolScopeTable(): Promise<ToolNeeds[]> {
  cached ??= buildTable()

  return cached
}

async function buildTable(): Promise<ToolNeeds[]> {
  const all = [...VALID_SCOPES]
  const full = await toolNames(all)
  const needs = new Map<string, Scope[]>()

  for (const scope of all) {
    const without = await toolNames(all.filter((other) => other !== scope))

    for (const name of full)
      if (!without.has(name))
        needs.set(name, [...(needs.get(name) ?? []), scope])
  }

  const lone = [...full].filter((name) => !needs.has(name))
  const steps: Array<Set<string>> = []

  for (let count = 1; count <= all.length; count++)
    steps.push(await toolNames(all.slice(count)))

  const anyOf = new Map<string, Scope[]>()

  for (const name of lone) {
    const gone = steps.findIndex((visible) => !visible.has(name)) + 1

    if (gone === 0) continue
    const removed = all.slice(0, gone)
    const essential: Scope[] = []

    for (const scope of removed) {
      const rest = all.filter(
        (other) => !removed.includes(other) || other === scope,
      )

      if ((await toolNames(rest)).has(name)) essential.push(scope)
    }

    anyOf.set(name, essential)
  }

  return [...full].sort().map((tool) => ({
    tool,
    needs: needs.get(tool) ?? [],
    anyOf: anyOf.get(tool) ?? [],
  }))
}

export interface LabActionNeeds {
  action: string
  scope: Scope
  writes: boolean
  summary: string
}

export function labActionTable(): LabActionNeeds[] {
  return Object.entries(LAB_RPCS)
    .map(([action, rpc]) => ({
      action,
      scope: rpc.scope,
      writes: rpc.scope.endsWith(':write'),
      summary: rpc.summary,
    }))
    .sort((a, b) => a.action.localeCompare(b.action))
}

/**
 * The sentence for a plugin whose manifest did not ask for what a tool needs,
 * or null when the tool is unknown or the plugin asked for enough.
 */
export async function missingPermissionMessage(
  tool: string,
  granted: readonly Scope[],
): Promise<string | null> {
  const row = (await toolScopeTable()).find((entry) => entry.tool === tool)

  if (!row) return null
  const missing = row.needs.filter((scope) => !granted.includes(scope))

  if (missing.length > 0)
    return `This plugin did not ask for ${missing.join(' and ')}, which ${tool} needs. Add ${missing.length === 1 ? 'it' : 'them'} to "permissions" in plugin.json.`

  if (
    row.anyOf.length > 0 &&
    !row.anyOf.some((scope) => granted.includes(scope))
  )
    return `This plugin has no read permission, which ${tool} needs. Add one, such as projects:read, to "permissions" in plugin.json.`

  return null
}
