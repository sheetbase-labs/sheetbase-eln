// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import type { ClientPortalRecordDocument } from '#/lib/client-portal'
import type { SessionAuthResult } from '#/lib/request-auth'

import { handleClientPortalRecordPdf } from './client-portal-pdf-route.server'
import type { ClientPortalPdfDeps } from './client-portal-pdf-route.server'

const RECORD = '00000000-0000-4000-8000-000000000500'
const WS = '00000000-0000-4000-8000-000000000501'
const PDF = Uint8Array.from([37, 80, 68, 70, 45])

const document: ClientPortalRecordDocument = {
  recordId: RECORD,
  identifier: 'EXP-0042',
  title: 'Assay report',
  kind: 'experiment',
  projectTitle: 'Project',
  approvedAt: null,
  approvedByName: null,
  signatureMeaning: null,
  integrityDigest: null,
  verificationCode: null,
  revisionStructureVersion: null,
  blockSnapshot: [],
  reportSections: [],
}

const signedIn: SessionAuthResult = {
  ok: true,
  context: {
    userId: 'u',
    workspaceId: WS,
    sessionId: 's',
    token: 'portal-token',
  },
}

function makeDeps(overrides: Partial<ClientPortalPdfDeps> = {}) {
  const fetchDocument = vi.fn<ClientPortalPdfDeps['fetchDocument']>(
    async () => ({ status: 200, body: document }),
  )

  const renderPdf = vi.fn<ClientPortalPdfDeps['renderPdf']>(async () => PDF)

  const deps: ClientPortalPdfDeps = {
    resolveAuth: async () => signedIn,
    fetchDocument,
    readLogo: async () => null,
    renderPdf,
    errorResponse: async (status, code, message) =>
      new Response(JSON.stringify({ error: { code, message } }), { status }),
    ...overrides,
  }

  return { deps, fetchDocument, renderPdf }
}

const get = (recordId: string, deps: ClientPortalPdfDeps) =>
  handleClientPortalRecordPdf(
    new Request(`http://x/api/client-portal/records/${recordId}/pdf`),
    recordId,
    deps,
  )

interface ErrorBody {
  error: { code: string; message: string }
}

async function errorOf(response: Response): Promise<ErrorBody['error']> {
  // SAFETY: requestErrorResponse always answers this envelope.
  return ((await response.json()) as ErrorBody).error
}

describe('client portal record PDF endpoint', () => {
  it('passes a failed session check through unchanged', async () => {
    const { deps, fetchDocument } = makeDeps({
      resolveAuth: async () => ({
        ok: false,
        status: 401,
        code: 'unauthenticated',
        message: 'Sign in to continue.',
      }),
    })

    const response = await get(RECORD, deps)

    expect(response.status).toBe(401)
    expect(await errorOf(response)).toEqual({
      code: 'unauthenticated',
      message: 'Sign in to continue.',
    })
    expect(fetchDocument).not.toHaveBeenCalled()
  })

  it.each(['not-a-uuid', '../etc/passwd', `${RECORD}0`])(
    'answers 404 for the record id %s without asking the database',
    async (recordId) => {
      const { deps, fetchDocument } = makeDeps()
      const response = await get(recordId, deps)

      expect(response.status).toBe(404)
      expect((await errorOf(response)).code).toBe('not_found')
      expect(fetchDocument).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['a non-200 status', { status: 403, body: document }],
    ['a null document', { status: 200, body: null }],
    ['an error object', { status: 200, body: { error: 'nope' } }],
  ])('answers 404 for %s', async (_name, answer) => {
    const { deps, renderPdf } = makeDeps({
      fetchDocument: async () => answer,
    })

    const response = await get(RECORD, deps)

    expect(response.status).toBe(404)
    expect(await errorOf(response)).toEqual({
      code: 'not_found',
      message: 'This document is not shared with your portal.',
    })
    expect(renderPdf).not.toHaveBeenCalled()
  })

  it('asks for the record with the portal session token', async () => {
    const { deps, fetchDocument } = makeDeps()

    await get(RECORD, deps)

    expect(fetchDocument).toHaveBeenCalledWith(RECORD, 'portal-token')
  })

  it('still renders when the workspace logo cannot be read', async () => {
    const { deps, renderPdf } = makeDeps({
      readLogo: async () => {
        throw new Error('storage unavailable')
      },
    })

    const response = await get(RECORD, deps)

    expect(response.status).toBe(200)
    expect(renderPdf).toHaveBeenCalledWith(document, { logo: null })
  })

  it('streams the rendered PDF as a private attachment', async () => {
    const logo = { bytes: Uint8Array.from([1, 2, 3]), mediaType: 'image/png' }
    const { deps, renderPdf } = makeDeps({ readLogo: async () => logo })
    const response = await get(RECORD, deps)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="EXP-0042.pdf"',
    )
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF)
    expect(renderPdf).toHaveBeenCalledWith(document, { logo })
  })
})
