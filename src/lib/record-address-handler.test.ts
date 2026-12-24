import { describe, expect, it } from 'vitest'

import { answerRecordAddress } from './record-address-handler'
import type { RecordAddressDeps } from './record-address-handler'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'

interface Row {
  id: string
  workspace_id: string
  identifier: string
  title: string
  kind: string
  status: string
  tags: string[]
  custom_fields: Record<string, string>
  created_at: string | null
  updated_at: string | null
  archived_at: string | null
  deleted_at: string | null
}

const row: Row = {
  id: ID,
  workspace_id: 'w1',
  identifier: 'SMP-0001',
  title: 'Liver lysate',
  kind: 'sample',
  status: 'active',
  tags: [],
  custom_fields: {},
  created_at: null,
  updated_at: null,
  archived_at: null,
  deleted_at: null,
}

function depsFor(
  rows: Row[],
  options: { signedIn?: boolean; status?: number } = {},
): RecordAddressDeps {
  const { signedIn = true, status = 200 } = options

  return {
    publicUrl: 'https://lab.example',
    authenticate: async () =>
      signedIn
        ? {
            ok: true,
            context: {
              userId: 'u1',
              workspaceId: 'w1',
              sessionId: 's1',
              token: 'token',
            },
          }
        : {
            ok: false,
            status: 401,
            code: 'unauthenticated',
            message: 'Sign in.',
          },
    select: async <T>(resource: string) => ({
      status,
      // SAFETY: the test hands back the rows the handler asked this resource for.
      body: (resource === 'records' ? rows : []) as T,
    }),
    // SAFETY: an empty list is a valid answer for any list the handler asks for.
    rpc: async <T>() => ({ status: 200, body: [] as T }),
  }
}

function ask(deps: RecordAddressDeps, format: 'json' | 'jsonld' = 'jsonld') {
  return answerRecordAddress(
    new Request(`https://lab.example/records/${ID}`),
    ID,
    format,
    deps,
  )
}

describe('answerRecordAddress', () => {
  it('answers 401 without a session', async () => {
    const response = await ask(depsFor([row], { signedIn: false }))

    expect(response.status).toBe(401)
  })

  it('answers a missing record and one the caller cannot see alike', async () => {
    const missing = await ask(depsFor([]))
    const hidden = await ask(depsFor([row], { status: 403 }))

    expect(missing.status).toBe(404)
    expect(hidden.status).toBe(404)
    expect(await hidden.text()).toBe(await missing.text())
  })

  it('answers JSON-LD with its own address as the canonical link', async () => {
    const response = await ask(depsFor([row]))
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain(
      'application/ld+json',
    )
    expect(response.headers.get('link')).toContain(`/records/${ID}>`)
    expect(body['@id']).toBe(body.address)
    expect(body.title).toBe('Liver lysate')
  })

  it('answers plain JSON without the JSON-LD keys', async () => {
    const response = await ask(depsFor([row]), 'json')
    const body = await response.json()

    expect(response.headers.get('content-type')).toContain('application/json')
    expect(body).not.toHaveProperty('@id')
  })

  it('still answers an archived record and says it is archived', async () => {
    const response = await ask(
      depsFor([{ ...row, archived_at: '2026-12-03T00:00:00Z' }]),
    )

    expect((await response.json()).archived).toBe(true)
  })

  it('answers 410 with no details for a deleted record', async () => {
    const response = await ask(
      depsFor([{ ...row, deleted_at: '2026-12-04T00:00:00Z' }]),
    )

    expect(response.status).toBe(410)
    expect(await response.json()).toEqual({
      address: `https://lab.example/records/${ID}`,
      id: ID,
      status: 'deleted',
      deletedAt: '2026-12-04T00:00:00Z',
    })
  })
})
