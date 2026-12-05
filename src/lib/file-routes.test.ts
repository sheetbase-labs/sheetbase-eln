// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import type { ObjectStorage } from './file-storage'
import {
  handleDownload,
  handleUpload,
  handleUploadVersion,
} from './file-routes'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const BAD_IDS = [
  'not-a-uuid',
  '00000000-0000-4000-8000-000000000001&or=(status.eq.active)',
  '../escape',
]

const storage: ObjectStorage = {
  putStream: async () => ({ byteSize: 1n, checksum: 'c' }),
  head: async () => ({ byteSize: 1 }),
  getStream: async () => ({ stream: new Response('x').body!, byteSize: 1 }),
  delete: async () => undefined,
}

function authDeps() {
  return {
    getSession: vi.fn(async () => null),
    getWorkspaceForUser: vi.fn(async () => null),
    mintToken: vi.fn(async () => 'token'),
  }
}

describe('file route fileRecordId validation', () => {
  it.each(BAD_IDS)('rejects %s before touching auth', async (id) => {
    const deps = authDeps()
    const put = () => new Request('http://x/f', { method: 'PUT', body: 'x' })

    const responses = [
      await handleUpload(put(), id, deps, storage),
      await handleUploadVersion(put(), id, deps, storage),
      await handleDownload(new Request('http://x/f'), id, deps, storage),
    ]

    for (const res of responses) {
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('invalid_file_id')
    }

    expect(deps.getSession).not.toHaveBeenCalled()
  })
})
