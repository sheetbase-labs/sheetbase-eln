// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { noAiFeatureFlags } from '#/lib/ai-feature-flags'
import { VALID_SCOPES } from '#/lib/api-credential-scopes'
import { CredentialError } from '#/lib/api-credentials'
import type { VerifiedCredential } from '#/lib/api-credentials'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { JSON_RPC_ERRORS } from '#/lib/mcp/protocol'
import type { JsonRpcResponse } from '#/lib/mcp/protocol'

import { handleMcpDelete, handleMcpGet, handleMcpPost } from './http.server'
import type { McpHttpDeps } from './http.server'

const WS = '00000000-0000-4000-8000-000000000400'
const USER = '00000000-0000-4000-8000-000000000401'
const CREDENTIAL = '00000000-0000-4000-8000-000000000402'
const SCOPES = [VALID_SCOPES[0]]
const CLIENT: DataClient = createDataClient(async () => new Response('[]'))

const personal: VerifiedCredential = {
  id: CREDENTIAL,
  workspaceId: WS,
  kind: 'personal',
  createdByUserId: USER,
  scopes: SCOPES,
}

const service: VerifiedCredential = { ...personal, kind: 'service' }

function reply(id: number): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result: {} }
}

function makeDeps(overrides: Partial<McpHttpDeps> = {}) {
  const handleMcpBody = vi.fn<McpHttpDeps['handleMcpBody']>(async () =>
    reply(1),
  )

  const deps: McpHttpDeps = {
    verifyCredential: async () => personal,
    mintPersonalApiToken: async () => 'personal-token',
    mintApiClientToken: async () => 'client-token',
    createServerDataClient: async () => CLIENT,
    readAiFeatureFlags: async () => ({ ...noAiFeatureFlags() }),
    handleMcpBody,
    randomUuid: () => 'fixed-session-id',
    ...overrides,
  }

  return { deps, handleMcpBody }
}

function post(
  body: string,
  headers: Record<string, string> = { authorization: 'Bearer sbk_secret' },
): Request {
  return new Request('http://x/api/mcp', { method: 'POST', headers, body })
}

const rpc = (method: string) =>
  JSON.stringify({ jsonrpc: '2.0', id: 1, method })

interface ErrorEnvelope {
  error: { code: number }
}

async function errorCode(response: Response): Promise<number> {
  // SAFETY: every failure from this route is a JSON-RPC error envelope.
  const envelope = (await response.json()) as ErrorEnvelope

  return envelope.error.code
}

describe('POST /api/mcp authentication', () => {
  it.each([
    ['no Authorization header', {}],
    ['a non-Bearer scheme', { authorization: 'Basic abc' }],
    ['an empty Bearer token', { authorization: 'Bearer ' }],
  ])('answers 401 with %s', async (_name, headers) => {
    const { deps, handleMcpBody } = makeDeps()
    const response = await handleMcpPost(post(rpc('ping'), headers), deps)

    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer realm="sheetbase"',
    )
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await errorCode(response)).toBe(JSON_RPC_ERRORS.invalidRequest)
    expect(handleMcpBody).not.toHaveBeenCalled()
  })

  it('answers 401 without retry-after for a rejected credential', async () => {
    const { deps } = makeDeps({
      verifyCredential: async () => {
        throw new CredentialError('invalid_credential', 'Invalid credential.')
      },
    })

    const response = await handleMcpPost(post(rpc('ping')), deps)

    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer realm="sheetbase"',
    )
    expect(response.headers.get('retry-after')).toBeNull()
    expect(await errorCode(response)).toBe(JSON_RPC_ERRORS.invalidRequest)
  })

  it('answers 429 with retry-after for a rate-limited credential', async () => {
    const { deps } = makeDeps({
      verifyCredential: async () => {
        throw new CredentialError('rate_limited', 'Too many attempts.')
      },
    })

    const response = await handleMcpPost(post(rpc('ping')), deps)

    expect(response.status).toBe(429)
    expect(response.headers.get('www-authenticate')).toBe(
      'Bearer realm="sheetbase"',
    )
    expect(response.headers.get('retry-after')).toBe('60')
  })

  it('does not swallow unexpected verification failures', async () => {
    const { deps } = makeDeps({
      verifyCredential: async () => {
        throw new Error('database down')
      },
    })

    await expect(handleMcpPost(post(rpc('ping')), deps)).rejects.toThrow(
      'database down',
    )
  })
})

describe('POST /api/mcp body handling', () => {
  it('rejects a declared length over 1 MB before reading the body', async () => {
    const { deps, handleMcpBody } = makeDeps()

    const request = post(rpc('ping'), {
      authorization: 'Bearer sbk_secret',
      'content-length': '1000001',
    })

    const text = vi.spyOn(request, 'text')
    const response = await handleMcpPost(request, deps)

    expect(response.status).toBe(413)
    expect(text).not.toHaveBeenCalled()
    expect(handleMcpBody).not.toHaveBeenCalled()
  })

  it('rejects a body over 1 MB that did not declare its length', async () => {
    const { deps, handleMcpBody } = makeDeps()

    const request = new Request('http://x/api/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer sbk_secret' },
      body: 'x'.repeat(1_000_001),
    })

    request.headers.delete('content-length')

    const response = await handleMcpPost(request, deps)

    expect(response.status).toBe(413)
    expect(handleMcpBody).not.toHaveBeenCalled()
  })

  it('answers 400 with the parse error for malformed JSON', async () => {
    const { deps, handleMcpBody } = makeDeps()
    const response = await handleMcpPost(post('{not json'), deps)

    expect(response.status).toBe(400)
    expect(await errorCode(response)).toBe(JSON_RPC_ERRORS.parse)
    expect(handleMcpBody).not.toHaveBeenCalled()
  })
})

describe('POST /api/mcp dispatch', () => {
  it('mints a personal token and acts as the user', async () => {
    const mintPersonal = vi.fn(async () => 'personal-token')
    const mintClient = vi.fn(async () => 'client-token')

    const { deps, handleMcpBody } = makeDeps({
      mintPersonalApiToken: mintPersonal,
      mintApiClientToken: mintClient,
    })

    const response = await handleMcpPost(post(rpc('ping')), deps)
    const context = handleMcpBody.mock.calls[0][1]

    expect(response.status).toBe(200)
    expect(mintPersonal).toHaveBeenCalledWith({
      workspaceId: WS,
      credentialId: CREDENTIAL,
      userId: USER,
      scopes: SCOPES,
    })
    expect(mintClient).not.toHaveBeenCalled()
    expect(context.actor).toEqual({ kind: 'user', id: USER })
    expect(context.token).toBe('personal-token')
    expect(context.client).toBe(CLIENT)
  })

  it('mints an API client token and acts as the service credential', async () => {
    const mintPersonal = vi.fn(async () => 'personal-token')
    const mintClient = vi.fn(async () => 'client-token')

    const { deps, handleMcpBody } = makeDeps({
      verifyCredential: async () => service,
      mintPersonalApiToken: mintPersonal,
      mintApiClientToken: mintClient,
    })

    await handleMcpPost(post(rpc('ping')), deps)
    const context = handleMcpBody.mock.calls[0][1]

    expect(mintClient).toHaveBeenCalledWith({
      workspaceId: WS,
      credentialId: CREDENTIAL,
      scopes: SCOPES,
    })
    expect(mintPersonal).not.toHaveBeenCalled()
    expect(context.actor).toEqual({
      kind: 'service_credential',
      id: CREDENTIAL,
    })
    expect(context.token).toBe('client-token')
  })

  it('falls back to no AI features when the flags cannot be read', async () => {
    const { deps, handleMcpBody } = makeDeps({
      readAiFeatureFlags: async () => {
        throw new Error('postgrest unavailable')
      },
    })

    const response = await handleMcpPost(post(rpc('ping')), deps)

    expect(response.status).toBe(200)
    expect(handleMcpBody.mock.calls[0][1].flags).toEqual(noAiFeatureFlags())
  })

  it('answers 202 with an empty body for a notification', async () => {
    const { deps } = makeDeps()
    deps.handleMcpBody = async () => null

    const response = await handleMcpPost(
      post(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/x' })),
      deps,
    )

    expect(response.status).toBe(202)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.text()).toBe('')
  })

  it('issues a session id for initialize only', async () => {
    const { deps } = makeDeps()

    const initialize = await handleMcpPost(post(rpc('initialize')), deps)
    const other = await handleMcpPost(post(rpc('tools/list')), deps)

    expect(initialize.headers.get('mcp-session-id')).toBe('fixed-session-id')
    expect(other.headers.get('mcp-session-id')).toBeNull()
    expect(initialize.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    )
  })

  it('reports the request to the request log', async () => {
    const annotate = vi.fn()
    const { deps } = makeDeps({ annotateRequest: annotate })

    await handleMcpPost(
      post(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'sheetbase.search' },
        }),
      ),
      deps,
    )

    expect(annotate).toHaveBeenCalledWith({
      auth: 'personal',
      workspace: { id: WS },
      mcp: { method: 'tools/call', tool: 'sheetbase.search' },
    })
  })
})

describe('other methods on /api/mcp', () => {
  it('answers GET with 405 and the allowed methods', async () => {
    const response = handleMcpGet()

    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST, DELETE')
    expect(await errorCode(response)).toBe(JSON_RPC_ERRORS.invalidRequest)
  })

  it('answers DELETE with an uncached 204', () => {
    const response = handleMcpDelete()

    expect(response.status).toBe(204)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})
