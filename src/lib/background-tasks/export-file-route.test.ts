// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { handleBackgroundExportFile } from './export-file-route.server'
import type { ExportFileIo } from './export-file-route.server'
import type { SessionAuthDeps } from '#/lib/request-auth'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://unused:unused@127.0.0.1:1/unused')
  vi.stubEnv('FORMULA_DATABASE_URL', 'postgresql://unused:unused@127.0.0.1:1/x')
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

const auth: SessionAuthDeps = {
  getSession: async (headers) =>
    headers.get('x-test-user')
      ? { user: { id: 'u1' }, session: { id: 's' } }
      : null,
  getWorkspaceForUser: async () => ({ id: 'ws' }),
  mintToken: async () => 'tok',
}

const TASK = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'

const stored = {
  getStream: async () => ({
    // SAFETY: a Response made from a string always has a body.
    stream: new Response('zip bytes').body as ReadableStream<Uint8Array>,
    byteSize: 9,
  }),
}

function ioWith(visible: unknown[], expired = false): ExportFileIo {
  return {
    rpc: async () =>
      expired
        ? { status: 404, body: { message: 'expired' } }
        : {
            status: 200,
            body: { key: 'k/1', name: 'P1 Big', projectId: PROJECT },
          },
    select: async () => ({ status: 200, body: visible }),
  }
}

const request = (headers: Record<string, string> = { 'x-test-user': 'u1' }) =>
  new Request(`http://t/api/background-tasks/${TASK}/file`, { headers })

describe('downloading a finished background export', () => {
  it('gives the file to the person who started it while they can see the project', async () => {
    const response = await handleBackgroundExportFile(
      request(),
      TASK,
      auth,
      stored,
      ioWith([{ id: 'e1' }]),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toContain('P1 Big.eln')
    expect(await response.text()).toBe('zip bytes')
  })

  it('refuses someone who has since lost access to the project', async () => {
    const response = await handleBackgroundExportFile(
      request(),
      TASK,
      auth,
      stored,
      ioWith([]),
    )

    expect(response.status).toBe(404)
  })

  it('refuses anyone who is not signed in, another person, or an expired file', async () => {
    expect(
      (
        await handleBackgroundExportFile(
          request({}),
          TASK,
          auth,
          stored,
          ioWith([{ id: 'e1' }]),
        )
      ).status,
    ).toBe(401)

    expect(
      (
        await handleBackgroundExportFile(
          request(),
          TASK,
          auth,
          stored,
          ioWith([{ id: 'e1' }], true),
        )
      ).status,
    ).toBe(404)
    expect(
      (
        await handleBackgroundExportFile(
          request(),
          'not-a-uuid',
          auth,
          stored,
          ioWith([{ id: 'e1' }]),
        )
      ).status,
    ).toBe(404)
  })
})
