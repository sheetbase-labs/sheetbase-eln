import { z } from 'zod'

import { VALID_SCOPES } from '../api-credential-scopes'
import type { Scope } from '../api-credential-scopes'
import { AI_FEATURE_FLAG_KEYS } from '../ai-feature-flags'
import type { AiFeatureFlags } from '../ai-feature-flags'
import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import { handleMcpMessage } from '../mcp/handler'
import type { McpContext } from '../mcp/handler'
import { LAB_ACT_TOOL_NAME } from '../mcp/lab'
import { pipelineJsonObjectSchema } from '../pipelines/types'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolveSessionAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { checkAppAction } from './app-actions'
import { listExtensions } from './client'
import type { ExtensionWire } from './client'
import { extensionAuditIdentity } from './contract'
import type { ExtensionAuditIdentity } from './contract'
import { parseExtensionManifest } from './manifest'
import type { ExtensionValue } from './points'
import { missingPermissionMessage } from './tool-scopes.server'
import { defaultDeps } from './runtime.server'
import type { ExtensionRuntimeDeps } from './runtime.server'

const idPattern = /^[a-z][a-z0-9-]{0,48}$/

const toolResultSchema = z.object({
  content: z.array(z.object({ text: z.string().optional() })).optional(),
  isError: z.boolean().optional(),
  structuredContent: z.json().optional(),
})

type ToolResult = z.infer<typeof toolResultSchema>

const EMPTY_TOOL_RESULT: ToolResult = {}

const hostArgumentsSchema = z.record(z.string(), z.unknown())

type HostArguments = z.infer<typeof hostArgumentsSchema>

const bodySchema = z.strictObject({
  extensionKey: z.string().regex(idPattern),
  point: z.string().regex(idPattern),

  name: z.string().regex(/^[a-zA-Z][a-zA-Z0-9._-]{0,99}$/),
  arguments: hostArgumentsSchema.default({}),
  confirmed: z.boolean().default(false),
})

export interface PluginHostRouteDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient
  runtime: Pick<ExtensionRuntimeDeps, 'audit'>
}

const scopeNames = new Set<string>(VALID_SCOPES)

const isScope = (value: string): value is Scope => scopeNames.has(value)

export async function handlePluginHost(
  request: Request,
  deps: PluginHostRouteDeps = defaultRouteDeps(),
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')
  const auth = await resolveSessionAuth(request.headers, deps.auth)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  let raw: ExtensionValue

  try {
    raw = await request.json()
  } catch {
    return requestErrorResponse(400, 'bad_request', 'Send a JSON body.')
  }

  const parsed = bodySchema.safeParse(raw)

  if (!parsed.success)
    return requestErrorResponse(
      400,
      'bad_request',
      'The request could not be read.',
    )
  const body = parsed.data
  const client = deps.makeClient(context.token)

  const install = (await listExtensions(client)).find(
    (row) => row.key === body.extensionKey,
  )

  if (!install)
    return requestErrorResponse(
      404,
      'not_installed',
      'That plugin is not installed.',
    )

  if (
    install.status !== 'enabled' ||
    install.disabled_points.includes(body.point)
  )
    return requestErrorResponse(
      409,
      'not_enabled',
      'An administrator has switched this part of the plugin off.',
    )

  const outcome = await performHostCall(deps, {
    workspaceId: context.workspaceId,
    userId: context.userId,
    client,
    install,
    point: body.point,
    name: body.name,
    arguments: body.arguments,
    confirmed: body.confirmed,
  })

  if (!outcome.ok)
    return requestErrorResponse(outcome.status, outcome.code, outcome.message)

  return Response.json(
    { name: body.name, result: outcome.result },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

type HostCallAuditPayload = {
  change: 'used-app'
  extensionKey: string
  point: string
  tool: string
  writes: boolean
  ok: boolean
  error?: string
} & ExtensionAuditIdentity

export type HostCallOutcome =
  | { ok: true; result: unknown }
  | {
      ok: false
      status: number
      code: string
      message: string

      summary?: string
    }

const fail = (
  status: number,
  code: string,
  message: string,
  summary?: string,
): HostCallOutcome => {
  if (!summary) return { ok: false, status, code, message }

  return { ok: false, status, code, message, summary }
}

export interface HostCall {
  workspaceId: string
  userId: string
  client: DataClient
  install: ExtensionWire
  point: string
  name: string

  arguments: HostArguments
  confirmed: boolean
}

export async function performHostCall(
  deps: Pick<PluginHostRouteDeps, 'runtime'>,
  call: HostCall,
): Promise<HostCallOutcome> {
  let manifest

  try {
    manifest = parseExtensionManifest(call.install.manifest)
  } catch {
    return fail(409, 'bad_manifest', 'That plugin is damaged.')
  }

  const toolArguments = pipelineJsonObjectSchema.safeParse(call.arguments)

  if (!toolArguments.success)
    return fail(
      400,
      'invalid_arguments',
      'The tool arguments must be a JSON object.',
    )

  const granted = manifest.scopes.filter(isScope)

  let writes = false
  let label = call.name

  let run: () => Promise<ExtensionValue>

  if (call.name === LAB_ACT_TOOL_NAME) {
    const action = toolArguments.data.action
    const checked = checkAppAction(action, toolArguments.data.arguments ?? {})

    if (!checked.ok) return fail(400, 'invalid_arguments', checked.message)

    if (!granted.includes(checked.rpc.scope))
      return fail(
        403,
        'scope_missing',
        `This plugin did not ask for ${checked.rpc.scope}, which ${checked.action} needs.`,
      )
    writes = checked.writes
    label = `${call.name}:${checked.action}`

    const args = z
      .record(z.string(), z.json())
      .parse(
        Object.fromEntries(
          Object.entries(checked.args).filter(
            ([, value]) => value !== undefined,
          ),
        ),
      )

    run = () => call.client.rpc<ExtensionValue>(checked.action, args)

    if (writes && !call.confirmed)
      return fail(
        409,
        'confirmation_needed',
        'This changes something, so the person has to confirm it first.',
        checked.rpc.summary,
      )
  } else {
    const missing = await missingPermissionMessage(call.name, granted)

    if (missing) return fail(403, 'scope_missing', missing)

    const mcp: McpContext = {
      workspaceId: call.workspaceId,
      actor: { kind: 'user', id: call.userId },
      scopes: granted,
      // SAFETY: `AiFeatureFlagKey` is derived from `AI_FEATURE_FLAG_KEYS`, so mapping

      flags: Object.fromEntries(
        AI_FEATURE_FLAG_KEYS.map((key) => [key, true]),
      ) as AiFeatureFlags,
      client: call.client,
      credentialId: `plugin:${call.install.key}`,
    }

    run = async () => {
      const response = await handleMcpMessage(
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: call.name, arguments: toolArguments.data },
        },
        mcp,
      )

      if (!response || 'error' in response)
        throw new Error(
          response && 'error' in response
            ? response.error.message
            : 'The tool did not answer.',
        )

      const parsedResult = toolResultSchema.safeParse(response.result)

      const result = parsedResult.success
        ? parsedResult.data
        : EMPTY_TOOL_RESULT

      const text = result.content?.map((part) => part.text ?? '').join('\n')

      if (result.isError) throw new Error(text || 'The tool refused.')

      if (result.structuredContent !== undefined)
        return result.structuredContent

      try {
        return JSON.parse(text ?? 'null')
      } catch {
        return text ?? null
      }
    }
  }

  const audit = (ok: boolean, error?: string) => {
    const payload: HostCallAuditPayload = {
      change: 'used-app',
      extensionKey: call.install.key,
      point: call.point,
      tool: label,
      writes,
      ok,
      ...extensionAuditIdentity({
        extensionId: call.install.id,
        extensionKey: call.install.key,
        manifest,
      }),
    }

    if (error) payload.error = error.slice(0, 300)

    return deps.runtime
      .audit({
        workspaceId: call.workspaceId,
        actorUserId: call.userId,
        extensionId: call.install.id,
        payload: { ...payload },
      })
      .catch(() => undefined)
  }

  try {
    const result = await run()
    await audit(true)

    return { ok: true, result: result ?? null }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'The action could not be done.'

    await audit(false, message)

    return fail(422, 'action_failed', message)
  }
}

function defaultRouteDeps(): PluginHostRouteDeps {
  return {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
    runtime: defaultDeps(),
  }
}
