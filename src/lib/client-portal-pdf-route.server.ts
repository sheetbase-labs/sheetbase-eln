import { z } from 'zod'

import type { ClientPortalRecordDocument } from '#/lib/client-portal'
import type { renderClientPortalRecordPdf } from '#/lib/client-portal-pdf'
import type { SessionAuthResult } from '#/lib/request-auth'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface ClientPortalPdfDeps {
  resolveAuth: (headers: Headers) => Promise<SessionAuthResult>
  fetchDocument: (
    recordId: string,
    token: string,
  ) => Promise<{
    status: number
    body: ClientPortalRecordDocument | null | { error: unknown }
  }>
  readLogo: (
    workspaceId: string,
  ) => Promise<{ bytes: Uint8Array; mediaType: string } | null>
  renderPdf: typeof renderClientPortalRecordPdf
  errorResponse: (
    status: number,
    code: string,
    message: string,
  ) => Promise<Response>
}

// The modules that read the environment load on first use, so the handler
// itself can be driven by tests without a configured server.
export function realClientPortalPdfDeps(): ClientPortalPdfDeps {
  return {
    resolveAuth: async (headers) => {
      const { realSessionAuthDeps, resolveSessionAuth } =
        await import('#/lib/request-auth')

      return resolveSessionAuth(headers, realSessionAuthDeps)
    },
    fetchDocument: async (recordId, token) => {
      const { postgrestRpc } = await import('#/lib/request-auth')

      return postgrestRpc<ClientPortalRecordDocument | null>(
        'client_portal_record_document',
        { p_record_id: recordId },
        token,
      )
    },
    readLogo: async (workspaceId) => {
      const { readWorkspaceLogoBytes } =
        await import('#/lib/workspace-logo-routes')

      return readWorkspaceLogoBytes(workspaceId)
    },
    renderPdf: async (document, render) => {
      const { renderClientPortalRecordPdf } =
        await import('#/lib/client-portal-pdf')

      return renderClientPortalRecordPdf(document, render)
    },
    errorResponse: async (status, code, message) => {
      const { requestErrorResponse } = await import('#/lib/request-auth')

      return requestErrorResponse(status, code, message)
    },
  }
}

export async function handleClientPortalRecordPdf(
  request: Request,
  recordId: string,
  deps: ClientPortalPdfDeps,
): Promise<Response> {
  const auth = await deps.resolveAuth(request.headers)

  if (!auth.ok) {
    return await deps.errorResponse(auth.status, auth.code, auth.message)
  }

  if (!UUID.test(recordId)) {
    return await deps.errorResponse(404, 'not_found', 'Record not found.')
  }

  const { status, body } = await deps.fetchDocument(
    recordId,
    auth.context.token,
  )

  const objectBody = z.record(z.string(), z.unknown()).safeParse(body)

  if (status !== 200 || !objectBody.success || 'error' in objectBody.data) {
    return await deps.errorResponse(
      404,
      'not_found',
      'This document is not shared with your portal.',
    )
  }

  // SAFETY: the RPC is declared to answer ClientPortalRecordDocument, and the decode above establishes this reply is that document rather than the error envelope.
  const document = body as ClientPortalRecordDocument
  const logo = await deps.readLogo(auth.context.workspaceId).catch(() => null)
  const bytes = await deps.renderPdf(document, { logo })

  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${document.identifier}.pdf"`,
      'cache-control': 'private, no-store',
    },
  })
}
