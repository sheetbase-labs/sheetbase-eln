import { z } from 'zod'

import { noAiFeatureFlags } from '#/lib/ai-feature-flags'
import type { AiFeatureFlags } from '#/lib/ai-feature-flags'
import type { Scope } from '#/lib/api-credential-scopes'
import { CredentialError } from '#/lib/api-credentials'
import type { VerifiedCredential } from '#/lib/api-credentials'
import type { DataClient } from '#/lib/data-client'
import { logger, redact } from '#/lib/logger'
import type { McpContext } from '#/lib/mcp/handler'
import { JSON_RPC_ERRORS, failure } from '#/lib/mcp/protocol'
import type { JsonRpcResponse } from '#/lib/mcp/protocol'
import { annotateRequest } from '#/lib/request-log'

const MAX_BODY_BYTES = 1_000_000

export interface McpHttpDeps {
  verifyCredential: (token: string) => Promise<VerifiedCredential>
  mintPersonalApiToken: (claims: {
    workspaceId: string
    credentialId: string
    userId: string
    scopes: Scope[]
  }) => Promise<string>
  mintApiClientToken: (claims: {
    workspaceId: string
    credentialId: string
    scopes: Scope[]
  }) => Promise<string>
  createServerDataClient: (token: string) => Promise<DataClient>
  readAiFeatureFlags: (
    client: DataClient,
    workspaceId: string,
  ) => Promise<AiFeatureFlags>
  handleMcpBody: (
    body: z.core.util.JSONType,
    context: McpContext,
  ) => Promise<JsonRpcResponse | null>
  annotateRequest?: typeof annotateRequest
  randomUuid?: () => string
}

// The modules that read the environment load on first use, so the handler
// itself can be driven by tests without a configured server.
export function realMcpHttpDeps(): McpHttpDeps {
  return {
    verifyCredential: async (token) => {
      const [{ db }, credentials] = await Promise.all([
        import('#/db/client.server'),
        import('#/lib/api-credentials'),
      ])

      return credentials.verifyCredential(db, token)
    },
    mintPersonalApiToken: async (claims) => {
      const [{ env }, credentials] = await Promise.all([
        import('#/env.server'),
        import('#/lib/api-credentials'),
      ])

      return credentials.mintPersonalApiToken(env.PGRST_JWT_SECRET, claims)
    },
    mintApiClientToken: async (claims) => {
      const [{ env }, credentials] = await Promise.all([
        import('#/env.server'),
        import('#/lib/api-credentials'),
      ])

      return credentials.mintApiClientToken(env.PGRST_JWT_SECRET, claims)
    },
    createServerDataClient: async (token) => {
      const { createServerDataClient } =
        await import('#/lib/server-data-client.server')

      return createServerDataClient(token)
    },
    readAiFeatureFlags: async (client, workspaceId) => {
      const { readAiFeatureFlags } = await import('#/lib/ai-feature-flags')

      return readAiFeatureFlags(client, workspaceId)
    },
    handleMcpBody: async (body, context) => {
      const { handleMcpBody } = await import('#/lib/mcp/handler')

      return handleMcpBody(body, context)
    },
    annotateRequest,
    randomUuid: () => crypto.randomUUID(),
  }
}

function jsonResponse(
  body: JsonRpcResponse,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  })
}

function rpcFailure(
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
): Response {
  return jsonResponse(failure(null, code, message), status, headers)
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get('authorization')

  if (!header) return null
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())

  return match?.[1] ?? null
}

const ENVELOPE_METHOD = z.object({ method: z.string() })
const ENVELOPE_TOOL = z.object({ params: z.object({ name: z.string() }) })

function methodOf(body: z.core.util.JSONType): string {
  const declared = ENVELOPE_METHOD.safeParse(body)

  return declared.success ? declared.data.method.slice(0, 80) : 'unknown'
}

function toolOf(body: z.core.util.JSONType): string | null {
  const declared = ENVELOPE_TOOL.safeParse(body)

  return declared.success ? declared.data.params.name.slice(0, 120) : null
}

export async function handleMcpPost(
  request: Request,
  deps: McpHttpDeps,
): Promise<Response> {
  const token = bearerToken(request)

  if (!token) {
    return rpcFailure(
      401,
      JSON_RPC_ERRORS.invalidRequest,
      'A Sheetbase credential is required.',
      { 'www-authenticate': 'Bearer realm="sheetbase"' },
    )
  }

  let credential: VerifiedCredential

  try {
    credential = await deps.verifyCredential(token)
  } catch (error) {
    if (error instanceof CredentialError) {
      const status = error.code === 'rate_limited' ? 429 : 401

      return rpcFailure(
        status,
        JSON_RPC_ERRORS.invalidRequest,
        error.message,
        status === 429
          ? {
              'www-authenticate': 'Bearer realm="sheetbase"',
              'retry-after': '60',
            }
          : { 'www-authenticate': 'Bearer realm="sheetbase"' },
      )
    }

    throw error
  }

  const declaredLength = Number(request.headers.get('content-length') ?? '0')

  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return rpcFailure(413, JSON_RPC_ERRORS.invalidRequest, 'Request too large.')
  }

  const text = await request.text()

  if (text.length > MAX_BODY_BYTES) {
    return rpcFailure(413, JSON_RPC_ERRORS.invalidRequest, 'Request too large.')
  }

  let body: z.core.util.JSONType

  try {
    body = JSON.parse(text)
  } catch {
    return rpcFailure(
      400,
      JSON_RPC_ERRORS.parse,
      'The request body is not valid JSON.',
    )
  }

  const method = methodOf(body)
  const tool = toolOf(body)
  deps.annotateRequest?.({
    auth: credential.kind,
    workspace: { id: credential.workspaceId },
    mcp: { method, tool },
  })
  logger.info(
    'ai.mcp.request',
    redact({
      workspaceId: credential.workspaceId,
      credentialId: credential.id,
      credentialKind: credential.kind,
      method,
      tool,
    }),
  )

  const postgrestToken =
    credential.kind === 'personal'
      ? await deps.mintPersonalApiToken({
          workspaceId: credential.workspaceId,
          credentialId: credential.id,
          userId: credential.createdByUserId,
          scopes: credential.scopes,
        })
      : await deps.mintApiClientToken({
          workspaceId: credential.workspaceId,
          credentialId: credential.id,
          scopes: credential.scopes,
        })

  const client = await deps.createServerDataClient(postgrestToken)
  let flags: AiFeatureFlags

  try {
    flags = await deps.readAiFeatureFlags(client, credential.workspaceId)
  } catch (error) {
    flags = noAiFeatureFlags()
    logger.warn(
      'ai.mcp.flags_unavailable',
      redact({
        workspaceId: credential.workspaceId,
        credentialId: credential.id,
        errorName: error instanceof Error ? error.name : 'unknown',
      }),
    )
  }

  const context: McpContext = {
    workspaceId: credential.workspaceId,
    actor:
      credential.kind === 'personal'
        ? ({ kind: 'user', id: credential.createdByUserId } as const)
        : ({ kind: 'service_credential', id: credential.id } as const),
    scopes: credential.scopes,
    flags,
    client,
    credentialId: credential.id,
    token: postgrestToken,
  }

  const response = await deps.handleMcpBody(body, context)

  if (response === null) {
    return new Response(null, {
      status: 202,
      headers: { 'cache-control': 'no-store' },
    })
  }

  const headers: Record<string, string> = {}

  if (method === 'initialize') {
    headers['mcp-session-id'] = (
      deps.randomUuid ?? (() => crypto.randomUUID())
    )()
  }

  return jsonResponse(response, 200, headers)
}

export function handleMcpGet(): Response {
  return rpcFailure(405, JSON_RPC_ERRORS.invalidRequest, 'Use POST /api/mcp.', {
    allow: 'POST, DELETE',
  })
}

export function handleMcpDelete(): Response {
  return new Response(null, {
    status: 204,
    headers: { 'cache-control': 'no-store' },
  })
}
