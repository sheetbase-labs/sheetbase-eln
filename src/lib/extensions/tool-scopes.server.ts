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

  const withoutEach = await Promise.all(
    all.map(async (scope) => ({
      scope,
      visible: await toolNames(all.filter((other) => other !== scope)),
    })),
  )

  const needs = new Map<string, Scope[]>()

  for (const { scope, visible } of withoutEach)
    for (const name of full)
      if (!visible.has(name))
        needs.set(name, [...(needs.get(name) ?? []), scope])

  // Tools no single scope hides need any one of a group: take scopes off one
  // by one until the tool goes, then keep the ones whose return brings it back.
  const steps = await Promise.all(
    all.map((_, index) => toolNames(all.slice(index + 1))),
  )

  const anyOf = new Map<string, Scope[]>()

  await Promise.all(
    [...full]
      .filter((name) => !needs.has(name))
      .map(async (name) => {
        const gone = steps.findIndex((visible) => !visible.has(name)) + 1

        if (gone === 0) return
        const removed = new Set(all.slice(0, gone))

        const back = await Promise.all(
          [...removed].map(async (scope) => ({
            scope,
            visible: await toolNames(
              all.filter((other) => !removed.has(other) || other === scope),
            ),
          })),
        )

        anyOf.set(
          name,
          back.filter((entry) => entry.visible.has(name)).map((e) => e.scope),
        )
      }),
  )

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
  const has = new Set(granted)
  const missing = row.needs.filter((scope) => !has.has(scope))

  if (missing.length > 0)
    return `This plugin did not ask for ${missing.join(' and ')}, which ${tool} needs. Add ${missing.length === 1 ? 'it' : 'them'} to "permissions" in plugin.json.`

  if (row.anyOf.length > 0 && !row.anyOf.some((scope) => has.has(scope)))
    return `This plugin has no read permission, which ${tool} needs. Add one, such as projects:read, to "permissions" in plugin.json.`

  return null
}
