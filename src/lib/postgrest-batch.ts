import { z } from 'zod'

import { isBatchableRead } from './batchable-reads'
import { errorEnvelope } from './errors'
import { handleProxyRequest } from './postgrest-proxy'
import type { ProxyDeps } from './postgrest-proxy'
import { BATCH_MAX_READS } from './read-batch'
import { stampRequestId, resolveRequestId } from './request-id'

const batchBody = z.object({
  reads: z
    .array(
      z.object({
        path: z.string().min(2).max(8192).startsWith('/'),
        method: z.enum(['GET', 'POST']),
        headers: z.record(z.string(), z.string()).default({}),
        body: z.string().max(65536).optional(),
      }),
    )
    .min(1)
    .max(BATCH_MAX_READS),
})

const INHERITED_HEADERS = [
  'cookie',
  'x-sheetbase-client-id',
  'x-sheetbase-workspace',
  'user-agent',
  'accept-language',
] as const

const OWN_HEADERS = ['accept', 'prefer', 'range', 'content-type'] as const

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null

  return () => {
    pending ??= load()

    return pending
  }
}

function sharedSignIn(deps: ProxyDeps, headers: Headers): ProxyDeps {
  const session = once(() => deps.getSession(headers))
  const minted = new Map<string, Promise<string>>()

  const workspaces = new Map<
    string,
    ReturnType<ProxyDeps['getWorkspaceForUser']>
  >()

  return {
    ...deps,
    getSession: () => session(),
    getWorkspaceForUser: (userId) => {
      let found = workspaces.get(userId)

      if (!found) {
        found = deps.getWorkspaceForUser(userId)
        workspaces.set(userId, found)
      }

      return found
    },
    mintToken: (input) => {
      const key = JSON.stringify(input)
      let token = minted.get(key)

      if (!token) {
        token = deps.mintToken(input)
        minted.set(key, token)
      }

      return token
    },
  }
}

export async function handleBatchRequest(
  request: Request,
  deps: ProxyDeps,
): Promise<Response> {
  const requestId = resolveRequestId(request.headers)

  if (request.headers.get('authorization') !== null) {
    return stampRequestId(
      errorEnvelope({
        category: 'unauthenticated',
        status: 401,
        message: 'Batched reads need a browser session.',
        requestId,
      }),
      requestId,
    )
  }

  const parsed = batchBody.safeParse(
    await request.json().catch(() => undefined),
  )

  if (!parsed.success) {
    return stampRequestId(
      errorEnvelope({
        category: 'validation_error',
        status: 400,
        message: 'The batch is not a list of reads.',
        requestId,
      }),
      requestId,
    )
  }

  const inherited = new Headers()

  for (const name of INHERITED_HEADERS) {
    const value = request.headers.get(name)

    if (value) inherited.set(name, value)
  }

  const shared = sharedSignIn(deps, request.headers)
  const origin = new URL(request.url).origin

  const results = await Promise.all(
    parsed.data.reads.map(async (read) => {
      const headers = new Headers(inherited)

      for (const name of OWN_HEADERS) {
        const value = read.headers[name]

        if (value) headers.set(name, value)
      }

      const url = new URL(`/api/db${read.path}`, origin)
      const stable = isBatchableRead(read.method, read.path)

      if (!stable || !url.pathname.startsWith('/api/db/')) {
        const refused = errorEnvelope({
          category: 'validation_error',
          status: 400,
          message: 'Only reads can be batched.',
          requestId,
        })

        return {
          status: refused.status,
          body: await refused.text(),
          contentRange: null,
        }
      }

      const response = await handleProxyRequest(
        new Request(url, {
          method: read.method,
          headers:
            read.method === 'POST' && !headers.has('content-type')
              ? new Headers([...headers, ['content-type', 'application/json']])
              : headers,
          body: read.method === 'POST' ? (read.body ?? '{}') : undefined,
        }),
        url.pathname.slice('/api/db/'.length),
        shared,
      )

      return {
        status: response.status,
        body: await response.text(),
        contentRange: response.headers.get('content-range'),
        retryAfter: response.headers.get('retry-after'),
      }
    }),
  )

  return stampRequestId(Response.json({ results }), requestId)
}
