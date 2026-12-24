import { createServerDataClient } from '../connectors/enterprise/execution.server'
import type { DataClient } from '../data-client'
import {
  realSessionAuthDeps,
  requestErrorResponse,
  resolvePersonalAuth,
} from '../request-auth'
import type { SessionAuthDeps } from '../request-auth'
import { listCatalogue, readCataloguePackage } from './catalogue.server'
import { defaultDeps, respondToPackage } from './install.server'
import { signersFor } from './trust.server'
import type { PluginInstallDeps } from './install.server'

export interface CatalogueRouteDeps {
  auth: SessionAuthDeps
  makeClient: (token: string) => DataClient
  install: PluginInstallDeps
  plugins?: string
  examples?: string
}

/**
 * GET lists the plugins this install can add. POST `?entry=…&mode=check` shows
 * one as the install check does; `&mode=install&acknowledge=1` adds it. Both
 * go through the same signature check as an uploaded file.
 */
export async function handlePluginCatalogue(
  request: Request,
  deps: CatalogueRouteDeps = {
    auth: realSessionAuthDeps,
    makeClient: createServerDataClient,
    install: defaultDeps(),
  },
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST')
    return requestErrorResponse(405, 'method_not_allowed', 'Use GET or POST.')

  const auth = await resolvePersonalAuth(
    request.headers,
    request.method === 'GET' ? 'lab:read' : 'admin:write',
    deps.auth,
  )

  if (!auth.ok)
    return requestErrorResponse(auth.status, auth.code, auth.message)
  const { context } = auth
  const client = deps.makeClient(context.token)

  if (request.method === 'GET')
    return Response.json({
      plugins: await listCatalogue(
        client,
        deps.plugins,
        deps.examples,
        (await signersFor(client)).signers,
      ),
    })

  try {
    await client.rpc('require_capability', {
      p_workspace_id: context.workspaceId,
      p_capability: 'extensions.manage',
    })
  } catch {
    return requestErrorResponse(
      403,
      'forbidden',
      'Only an owner or administrator can add plugins.',
    )
  }

  const url = new URL(request.url)
  const entry = url.searchParams.get('entry') ?? ''
  const found = await readCataloguePackage(entry, deps.plugins, deps.examples)

  if (!found)
    return requestErrorResponse(404, 'not_found', 'That plugin isn’t listed.')

  const mode = url.searchParams.get('mode') === 'install' ? 'install' : 'check'

  if (mode === 'install' && url.searchParams.get('acknowledge') !== '1')
    return requestErrorResponse(
      400,
      'not_acknowledged',
      'Say that you have read what this plugin does and trust it before installing.',
    )

  return respondToPackage(found.pkg, {
    url,
    mode,
    deps: deps.install,
    client,
    context,
  })
}
