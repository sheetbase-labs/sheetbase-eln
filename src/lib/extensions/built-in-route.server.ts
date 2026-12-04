import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { ensureBuiltInPlugins } from './built-in.server'
import type { BuiltInResult } from './built-in.server'

export interface BuiltInRouteDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient

  ensureBuiltIn?: (
    client: DataClient,
    context: { workspaceId: string; userId: string },
  ) => Promise<BuiltInResult[]>
}

const running = new Map<string, Promise<BuiltInResult[]>>()

async function ensureOnce(
  ensure: NonNullable<BuiltInRouteDeps['ensureBuiltIn']>,
  client: DataClient,
  context: { workspaceId: string; userId: string },
): Promise<BuiltInResult[]> {
  const pending = running.get(context.workspaceId)

  if (pending) return pending

  const install = (async () => {
    try {
      return await ensure(client, context)
    } catch {
      return await ensure(client, context)
    }
  })()

  running.set(context.workspaceId, install)

  try {
    return await install
  } finally {
    running.delete(context.workspaceId)
  }
}

export async function handleBuiltInPlugins(
  request: Request,
  deps: BuiltInRouteDeps = {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
  },
): Promise<Response> {
  if (request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    'admin:write',
    deps.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const client = deps.makeClient(context.token)

  try {
    await client.rpc('require_capability', {
      p_workspace_id: context.workspaceId,
      p_capability: 'extensions.manage',
    })
  } catch {
    return requestErrorResponse(
      403,
      'forbidden',
      'Only an owner or administrator can install plugins.',
    )
  }

  try {
    const ensure = deps.ensureBuiltIn ?? ensureBuiltInPlugins
    const results = await ensureOnce(ensure, client, context)

    return Response.json({ plugins: results })
  } catch (error) {
    return requestErrorResponse(
      409,
      'install_refused',
      error instanceof Error
        ? error.message
        : 'The built-in plugins could not be installed.',
    )
  }
}
