// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { verifyWopiToken } from './office-editor'
import { handleEditorSession } from './office-editor-routes'

vi.hoisted(() => {
  process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test'
  process.env.FORMULA_DATABASE_URL =
    'postgresql://test:test@localhost:5432/test'
  process.env.BETTER_AUTH_SECRET = 'test-secret-at-least-thirty-two-characters'
  process.env.PGRST_JWT_SECRET = 'test-jwt-secret-at-least-thirty-two-chars'
})

const SECRET = 's'.repeat(40)
const FILE_ID = '00000000-0000-4000-8000-0000000000f1'
const HOST_ID = '00000000-0000-4000-8000-0000000000a1'
const OPEN = { locked_at: null, archived_at: null, deleted_at: null }

const select = vi.fn()

const auth = {
  getSession: async () => ({ user: { id: 'u1' }, session: { id: 's1' } }),
  getWorkspaceForUser: async () => ({ id: 'w1' }),
  mintToken: async () => 'pg-token',
}

const discovery = async () =>
  '<action name="edit" ext="docx" urlsrc="https://editor.example/edit?"/>' +
  '<action name="view" ext="docx" urlsrc="https://editor.example/view?"/>'

const deps = {
  config: {
    editorUrl: 'https://editor.example/hosting/discovery',
    wopiHostUrl: 'https://app.example',
  },
  secret: SECRET,
  discovery,
  select,
}

interface Scenario {
  own?: object
  blocks?: object[]
  links?: object[]
  refs?: object
}

function mock(scenario: Scenario) {
  select.mockImplementation(async (resource: string, query: string) => {
    if (resource === 'file_objects') {
      return {
        status: 200,
        body: [{ display_name: 'Plan.docx', version: 2, status: 'active' }],
      }
    }

    if (resource === 'blocks') {
      return { status: 200, body: scenario.blocks ?? [] }
    }

    if (resource === 'record_links') {
      return { status: 200, body: scenario.links ?? [] }
    }

    if (query.startsWith('id=in.')) {
      return { status: 200, body: [scenario.refs ?? OPEN] }
    }

    return { status: 200, body: [scenario.own ?? OPEN] }
  })
}

async function session() {
  const res = await handleEditorSession(
    new Request('http://x/api/office-editor/session', {
      method: 'POST',
      body: JSON.stringify({ fileRecordId: FILE_ID }),
    }),
    auth,
    deps,
  )

  const body = await res.json()
  const claims = await verifyWopiToken(SECRET, body.accessToken)

  return { res, body, claims }
}

beforeEach(() => {
  select.mockReset()
})

describe('handleEditorSession without a record id', () => {
  it('is read-only when a signed experiment embeds the file', async () => {
    mock({
      blocks: [{ record_id: HOST_ID }],
      refs: { ...OPEN, locked_at: '2026-11-04' },
    })

    const { res, body, claims } = await session()

    expect(res.status).toBe(200)
    expect(body.canEdit).toBe(false)
    expect(body.lockedReason).toBe('signed')
    expect(claims?.canWrite).toBe(false)
  })

  it('is read-only when an archived record links to the file', async () => {
    mock({
      links: [{ source_record_id: HOST_ID }],
      refs: { ...OPEN, archived_at: '2026-11-04' },
    })

    const { body, claims } = await session()

    expect(body.canEdit).toBe(false)
    expect(body.lockedReason).toBe('archived')
    expect(claims?.canWrite).toBe(false)
  })

  it('is read-only when the file record itself is signed', async () => {
    mock({ own: { ...OPEN, locked_at: '2026-11-04' } })

    const { body, claims } = await session()

    expect(body.canEdit).toBe(false)
    expect(body.lockedReason).toBe('signed')
    expect(claims?.canWrite).toBe(false)
  })

  it('is editable when nothing is locked or archived', async () => {
    mock({ blocks: [{ record_id: HOST_ID }] })

    const { res, body, claims } = await session()

    expect(res.status).toBe(200)
    expect(body.canEdit).toBe(true)
    expect(body.lockedReason).toBeNull()
    expect(claims?.canWrite).toBe(true)
  })
})
