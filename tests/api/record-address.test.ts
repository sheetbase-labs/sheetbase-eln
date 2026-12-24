import { config } from 'dotenv'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { mintPostgrestToken } from '#/lib/postgrest-token'
import { answerRecordAddress } from '#/lib/record-address-handler'
import type { RecordAddressDeps } from '#/lib/record-address-handler'
import {
  postgrestRpc,
  postgrestSelect,
  resolvePersonalAuth,
} from '#/lib/request-auth'
import type { SessionAuthDeps } from '#/lib/request-auth'

config({ path: ['.env.local', '.env'] })

const WS_A = '0d030000-0000-4000-8000-00000000210a'
const WS_B = '0d030000-0000-4000-8000-00000000210b'
const PROJ_A = '0d030000-0000-4000-8000-00000000211a'
const PROJ_PRIVATE = '0d030000-0000-4000-8000-00000000211b'
const OWNER_A = 'addr-api-owner-a'
const OWNER_B = 'addr-api-owner-b'
const MEMBER_A = 'addr-api-member-a'
const SECRET = process.env.PGRST_JWT_SECRET ?? ''
const LIVE = crypto.randomUUID()
const OTHER = crypto.randomUUID()
const ARCHIVED = crypto.randomUUID()
const DELETED = crypto.randomUUID()
const PRIVATE = crypto.randomUUID()
const NEVER = crypto.randomUUID()

let admin: Client

function sessionDeps(userId: string, workspaceId: string): SessionAuthDeps {
  return {
    getSession: async () => ({
      user: { id: userId },
      session: { id: 'addr-session' },
    }),
    getWorkspaceForUser: async () => ({ id: workspaceId }),
    mintToken: (input) => mintPostgrestToken(SECRET, input),
  }
}

function depsFor(auth: SessionAuthDeps): RecordAddressDeps {
  return {
    publicUrl: 'https://lab.example',
    authenticate: (headers) =>
      resolvePersonalAuth(headers, 'projects:read', auth),
    select: postgrestSelect,
    rpc: postgrestRpc,
  }
}

async function ask(auth: SessionAuthDeps, id: string) {
  const response = await answerRecordAddress(
    new Request(`https://lab.example/records/${id}`, {
      headers: { accept: 'application/ld+json' },
    }),
    id,
    'jsonld',
    depsFor(auth),
  )

  return { status: response.status, body: await response.text() }
}

beforeAll(async () => {
  if (!SECRET) throw new Error('PGRST_JWT_SECRET is required.')

  admin = new Client({
    connectionString:
      process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL,
  })
  await admin.connect()

  await admin.query(`
    insert into internal."user"(id,name,email,"emailVerified") values
      ('${OWNER_A}','A','addr-a@test.invalid',true),
      ('${OWNER_B}','B','addr-b@test.invalid',true),
      ('${MEMBER_A}','M','addr-m@test.invalid',true)
    on conflict (id) do nothing;
    insert into api.workspaces(id,slug,name) values
      ('${WS_A}','addr-api-a','Address A'),
      ('${WS_B}','addr-api-b','Address B')
    on conflict (id) do nothing;
    insert into api.workspace_memberships(workspace_id,user_id,role) values
      ('${WS_A}','${OWNER_A}','owner'),
      ('${WS_A}','${MEMBER_A}','scientist'),
      ('${WS_B}','${OWNER_B}','owner')
    on conflict do nothing;
    insert into api.projects(id,workspace_id,key,title) values
      ('${PROJ_A}','${WS_A}','adr','Shared'),
      ('${PROJ_PRIVATE}','${WS_A}','prv','Private')
    on conflict (id) do nothing;
    insert into api.project_access
      (workspace_id,project_id,user_id,can_view,can_edit,can_manage,granted_by_user_id)
    values
      ('${WS_A}','${PROJ_A}','${OWNER_A}',true,true,true,'${OWNER_A}'),
      ('${WS_A}','${PROJ_PRIVATE}','${OWNER_A}',true,true,true,'${OWNER_A}'),
      ('${WS_A}','${PROJ_A}','${MEMBER_A}',true,false,false,'${OWNER_A}')
    on conflict (workspace_id,project_id,user_id) do nothing;
  `)

  const add = (id: string, project: string, ident: string, extra = '') =>
    admin.query(
      `insert into api.records(id,workspace_id,project_id,kind,identifier,title,created_by_user_id ${extra ? ',' + extra.split('=')[0] : ''})
       values ($1,$2,$3,'experiment',$4,'Address host','${OWNER_A}' ${extra ? ',' + extra.split('=')[1] : ''})`,
      [id, WS_A, project, `${ident}-${id.slice(0, 8)}`],
    )

  await add(LIVE, PROJ_A, 'ADR-L')
  await add(OTHER, PROJ_A, 'ADR-O')
  await add(ARCHIVED, PROJ_A, 'ADR-A', 'archived_at=now()')
  await add(PRIVATE, PROJ_PRIVATE, 'ADR-P')
  await add(DELETED, PROJ_A, 'ADR-D', 'deleted_at=now()')

  await admin.query(
    `insert into api.record_links(source_record_id,target_record_id,target_kind,target_identifier,link_type,created_by_user_id)
     select $1::uuid,id,'experiment',identifier,'general','${OWNER_A}' from api.records where id=$2`,
    [LIVE, OTHER],
  )
})

afterAll(async () => {
  await admin?.end()
})

describe('record address against the real database', () => {
  const owner = sessionDeps(OWNER_A, WS_A)

  it('gives the record, with its links as addresses', async () => {
    const { status, body } = await ask(owner, LIVE)
    const doc = JSON.parse(body)

    expect(status).toBe(200)
    expect(doc['@id']).toBe(`https://lab.example/records/${LIVE}`)
    expect(doc.links[0].address).toBe(`https://lab.example/records/${OTHER}`)
  })

  it('still answers an archived record and says so', async () => {
    const { status, body } = await ask(owner, ARCHIVED)

    expect(status).toBe(200)
    expect(JSON.parse(body).archived).toBe(true)
  })

  it('tells the owner a deleted record is deleted, with nothing else', async () => {
    const { status, body } = await ask(owner, DELETED)

    expect(status).toBe(410)
    expect(Object.keys(JSON.parse(body)).sort()).toEqual([
      'address',
      'deletedAt',
      'id',
      'status',
    ])
  })

  it('answers someone in another workspace exactly as for a record that never existed', async () => {
    const stranger = sessionDeps(OWNER_B, WS_B)
    const never = await ask(stranger, NEVER)

    for (const id of [LIVE, ARCHIVED, DELETED, PRIVATE]) {
      expect(await ask(stranger, id)).toEqual(never)
    }

    expect(never.status).toBe(404)
  })

  it('shows no more than the normal API shows the same person', async () => {
    const member = sessionDeps(MEMBER_A, WS_A)
    const never = await ask(member, NEVER)

    const session = await resolvePersonalAuth(
      new Headers(),
      'projects:read',
      member,
    )

    if (!session.ok) throw new Error('the member has no session')

    for (const id of [LIVE, OTHER, ARCHIVED, DELETED, PRIVATE]) {
      const normal = await postgrestSelect<{ id: string }[]>(
        'records',
        `id=eq.${id}&select=id`,
        session.context.token,
      )

      const visible = Array.isArray(normal.body) && normal.body.length > 0
      const answer = await ask(member, id)

      if (visible) {
        expect(answer.status).not.toBe(404)
      } else {
        expect(answer).toEqual(never)
      }
    }

    expect(await ask(member, PRIVATE)).toEqual(never)
  })

  it('refuses a token without the records scope, as the normal API does', async () => {
    const narrow: SessionAuthDeps = {
      ...owner,
      verifyBearer: async () => null,
    }

    const response = await answerRecordAddress(
      new Request(`https://lab.example/records/${LIVE}`, {
        headers: {
          authorization: 'Bearer sbk_narrow',
          accept: 'application/json',
        },
      }),
      LIVE,
      'json',
      depsFor(narrow),
    )

    expect(response.status).toBe(401)
  })
})
