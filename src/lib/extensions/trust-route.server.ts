import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { pluginTrustReport } from './trust.server'

export interface TrustRouteDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient
}

/**
 * GET: who signed what. The signers this lab trusts, each installed plugin's
 * signature as it stands now, and the catalogue with its signers. Anyone who
 * can see plugins can read it; it changes nothing.
 */
export async function handlePluginTrust(
  request: Request,
  deps: TrustRouteDeps = {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
  },
): Promise<Response> {
  if (request.method !== 'GET')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET.')

  const auth = await resolvePersonalAuth(request.headers, 'lab:read', deps.auth)

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)

  return Response.json(
    await pluginTrustReport(
      deps.makeClient(auth.context.token),
      auth.context.workspaceId,
    ),
  )
}
