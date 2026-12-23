import { z } from 'zod'

import type { Scope } from '../api-credential-scopes'
import type { DataClient } from '../data-client'
import { agentActionResult, recordableResult } from '../agent-action-policy'
import { isWriteScope, LAB_RPCS } from '../lab-api-surface'
import type { LabRpc, LabType } from '../lab-api-surface'

export const LAB_ACT_TOOL_NAME = 'sheetbase.lab.act'

const ACTIONS = Object.keys(LAB_RPCS)

const DATE = /^\d{4}-\d{2}-\d{2}$/

function valueSchema(type: LabType): z.ZodType<z.JSONType> {
  switch (type) {
    case 'uuid':
      return z.string().uuid()
    case 'text':
    case 'ts':
    case 'time':
      return z.string()
    case 'date':
      return z.string().regex(DATE, 'Use YYYY-MM-DD.')
    case 'int':
    case 'bigint':
      return z.number().int()
    case 'num':
      return z.number()
    case 'bool':
      return z.boolean()
    case 'json':
      return z.union([z.record(z.string(), z.json()), z.array(z.json())])
    case 'text[]':
      return z.array(z.string())
    case 'int[]':
      return z.array(z.number().int())
    case 'uuid[]':
      return z.array(z.string().uuid())
  }
}

export function argumentSchema(rpc: LabRpc) {
  const fields: Record<string, z.ZodType<z.JSONType | undefined>> = {}

  for (const [name, type, required] of rpc.params) {
    const base = valueSchema(type)
    fields[name] = required ? base : base.optional()
  }

  return z.strictObject(fields)
}

function describeActions(): string {
  return ACTIONS.map((name) => {
    const rpc = LAB_RPCS[name]

    const params = rpc.params
      .map(([p, type, required]) => `${p}${required ? '' : '?'}: ${type}`)
      .join(', ')

    const needs = rpc.scope.startsWith('lab:') ? '' : ` Needs ${rpc.scope}.`

    return `- ${name}(${params}): ${rpc.summary}.${needs}`
  }).join('\n')
}

export const labActSchema = z.strictObject({
  action: z.enum(ACTIONS),
  arguments: z.record(z.string(), z.unknown()).default({}),
})

export function labActTool() {
  return {
    name: LAB_ACT_TOOL_NAME,
    description: `Run a lab action as the person this token belongs to, within what they are allowed to do. An action that changes something follows the workspace's agent permissions: it may run now, wait for a person to approve it, or be refused. Needs a personal token with the scope each action lists (lab:write for lab actions, lab:read for lookups) and the workspace's "Agents can act in the lab" setting. Arguments use the p_ names of the matching API call; optional ones are marked ?. Read lab lists with sheetbase.canonical.read. Actions:\n${describeActions()}`,
    inputSchema: z.toJSONSchema(labActSchema, { io: 'input' }),
    annotations: {
      title: 'Run a lab action',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  }
}

const ACT_SCOPES: ReadonlySet<string> = new Set(
  Object.values(LAB_RPCS)
    .map((rpc) => rpc.scope)
    .filter((scope) => scope.startsWith('lab:') || isWriteScope(scope)),
)

export function hasLabActScope(scopes: readonly Scope[]): boolean {
  return scopes.some((scope) => ACT_SCOPES.has(scope))
}

export type LabActOutcome =
  | {
      ok: true
      action: string
      result: unknown
      request?: LabActRequest
      /** The same request already ran on an earlier try; nothing ran now. */
      alreadyDone?: true
    }
  | {
      ok: false
      message: string
      code?: string
      request?: LabActRequest
    }
  | {
      ok: 'waiting'
      action: string
      message: string
      request: LabActRequest
    }

export interface LabActRequest {
  id: string
  status: string
  level: string
}

interface ValidatedAction {
  action: string
  rpc: LabRpc
  args: z.output<ReturnType<typeof argumentSchema>>
}

function sendableArgs(
  args: ValidatedAction['args'],
): Record<string, z.core.util.JSONType> {
  return z
    .record(z.string(), z.json())
    .parse(
      Object.fromEntries(
        Object.entries(args).filter(([, value]) => value !== undefined),
      ),
    )
}

async function checkLabAct(
  input: z.core.util.JSONType | undefined,
  scopes: readonly Scope[],
): Promise<ValidatedAction | Extract<LabActOutcome, { ok: false }>> {
  const parsed = labActSchema.safeParse(input)

  if (!parsed.success) {
    return {
      ok: false,
      message: 'The arguments do not match the lab action schema.',
      code: 'invalid_arguments',
    }
  }

  const { action } = parsed.data
  const rpc = LAB_RPCS[action]

  if (!scopes.includes(rpc.scope)) {
    return {
      ok: false,
      message: `This credential lacks the ${rpc.scope} scope required for ${action}.`,
    }
  }

  const args = argumentSchema(rpc).safeParse(parsed.data.arguments)

  if (!args.success) {
    const first = args.error.issues[0]
    const where = first.path.map(String).join('.') || 'arguments'

    return {
      ok: false,
      message: `Invalid arguments for ${action}: ${where}: ${first.message}.`,
      code: 'invalid_arguments',
    }
  }

  return { action, rpc, args: args.data }
}

export async function runLabAct(
  input: z.core.util.JSONType | undefined,
  scopes: readonly Scope[],
  client: DataClient,
): Promise<LabActOutcome> {
  const checked = await checkLabAct(input, scopes)

  if ('ok' in checked) return checked

  const result = agentActionResult(
    checked.action,
    await client.rpc<z.core.util.JSONType>(
      checked.action,
      sendableArgs(checked.args),
    ),
  )

  return { ok: true, action: checked.action, result }
}

export interface GuardedLabActContext {
  workspaceId: string

  credentialId: string
  scopes: readonly Scope[]
  client: DataClient

  /**
   * A key that is the same on every retry of the same action. With it, asking
   * twice gives back the first request and never runs the action a second
   * time. Without it each call is a new request.
   */
  idempotencyKey?: string

  /** Who is asking, shown with the request. */
  provenance?: Record<string, z.core.util.JSONType>
}

export async function runGuardedLabAct(
  input: z.core.util.JSONType | undefined,
  context: GuardedLabActContext,
): Promise<LabActOutcome> {
  const checked = await checkLabAct(input, context.scopes)

  if ('ok' in checked) return checked
  const { action, rpc, args } = checked

  if (
    !isWriteScope(rpc.scope) ||
    action === 'request_agent_action' ||
    action === 'finish_agent_action'
  ) {
    const result = await context.client.rpc<z.core.util.JSONType>(
      action,
      sendableArgs(args),
    )

    return { ok: true, action, result }
  }

  const waiting = context.idempotencyKey
    ? []
    : await context.client.list<{
        id: string
        status: string
        level: string
        arguments: z.output<ReturnType<typeof argumentSchema>>
      }>(
        'agent_action_requests',
        `?select=id,status,level,arguments&status=eq.pending&action_key=eq.${encodeURIComponent(action)}&order=created_at.desc&limit=20`,
      )

  const same = waiting.find(
    (row) => JSON.stringify(row.arguments) === JSON.stringify(args),
  )

  if (same) {
    return {
      ok: 'waiting',
      action,
      message: WAITING_MESSAGE,
      request: { id: same.id, status: same.status, level: same.level },
    }
  }

  const request = await context.client.rpc<{
    id: string
    status: string
    level: string
  }>('request_agent_action', {
    p_workspace_id: context.workspaceId,
    p_action_key: action,
    p_arguments: sendableArgs(args),
    p_summary: `${rpc.summary}${summariseArguments(args)}`.slice(0, 500),
    p_provenance: context.provenance ?? {
      agentId: `mcp:${context.credentialId}`,
      tool: LAB_ACT_TOOL_NAME,
    },
    p_idempotency_key: context.idempotencyKey ?? `mcp-${crypto.randomUUID()}`,
  })

  const ref: LabActRequest = {
    id: request.id,
    status: request.status,
    level: request.level,
  }

  if (request.status === 'refused') {
    return {
      ok: false,
      code: 'agent_action_never',
      message: `${rpc.summary} is switched off for agents in this workspace. A person can do it in Sheetbase.`,
      request: ref,
    }
  }

  if (request.status === 'pending') {
    return { ok: 'waiting', action, message: WAITING_MESSAGE, request: ref }
  }

  // A retry finds the request it made the first time. If that one was
  // decided or already ran, it is not run again.
  if (request.status === 'rejected') {
    return {
      ok: false,
      message: `${rpc.summary} was not approved.`,
      code: 'agent_action_rejected',
      request: ref,
    }
  }

  if (request.status !== 'approved' || request.level !== 'auto') {
    return {
      ok: true,
      action,
      result: null,
      request: { ...ref, status: request.status },
      alreadyDone: true,
    }
  }

  try {
    const result = agentActionResult(
      action,
      await context.client.rpc<z.core.util.JSONType>(
        action,
        sendableArgs(args),
      ),
    )

    await context.client.rpc('finish_agent_action', {
      p_request_id: request.id,
      p_ok: true,
      p_result: recordableResult(action, result),
      p_error: null,
    })

    return {
      ok: true,
      action,
      result,
      request: { ...ref, status: 'succeeded' },
    }
  } catch (error) {
    await context.client
      .rpc('finish_agent_action', {
        p_request_id: request.id,
        p_ok: false,
        p_result: null,
        p_error: error instanceof Error ? error.message : 'The action failed.',
      })
      .catch(() => undefined)
    throw error
  }
}

const WAITING_MESSAGE =
  'This is waiting for a person to approve it in Sheetbase (it is in their Inbox). Nothing has changed yet. Check the request later with sheetbase.canonical.read on agent_action_requests.'

export function summariseArguments(args: ValidatedAction['args']): string {
  const scalar = z.union([z.string(), z.number(), z.boolean()])

  const parts = Object.entries(args)
    .filter(([, value]) => value !== null && value !== undefined)
    .slice(0, 6)
    .map(([name, value]) => {
      const text = scalar.safeParse(value)

      return `${name.replace(/^p_/, '').replace(/_/g, ' ')} ${
        text.success ? String(text.data) : JSON.stringify(value)
      }`
    })

  return parts.length > 0 ? ` (${parts.join(', ')})` : ''
}
