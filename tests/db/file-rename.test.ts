import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-00000000cf00'
const PROJECT = '00000000-0000-4000-8000-00000000cf02'
const RECORD = '00000000-0000-4000-8000-00000000cf03'
const LOCKED_RECORD = '00000000-0000-4000-8000-00000000cf05'
const FILE = '00000000-0000-4000-8000-00000000cf04'
const LOCKED_FILE = '00000000-0000-4000-8000-00000000cf06'
const OWNER = 'rename-owner'
const VIEWER = 'rename-viewer'
const KEY = (record: string) =>
  `00000000-0000-4000-8000-00000000cf00/${record}/0123456789abcdef0123456789abcdef`

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const user of [OWNER, VIEWER]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,true)`,
      [user, `${user}@test.invalid`],
    )
  }
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values($1,'rename','File rename')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values($1,$2,'owner'),($1,$3,'viewer')`,
    [WS, OWNER, VIEWER],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values($1,$2,'RN','Rename',$3)`,
    [PROJECT, WS, OWNER],
  )
  await migrator.query(
    `insert into api.records(id,workspace_id,project_id,kind,identifier,title,status,created_by_user_id)
     values($1,$2,$3,'file','FIL-0001','plate.csv','active',$4),
           ($5,$2,$3,'file','FIL-0002','archived.csv','active',$4)`,
    [RECORD, WS, PROJECT, OWNER, LOCKED_RECORD],
  )
  await migrator.query(
    `update api.records set archived_at = now() where id = $1`,
    [LOCKED_RECORD],
  )
  await migrator.query(
    `insert into api.file_objects(id,workspace_id,record_id,storage_key,display_name,media_type,byte_size,checksum,checksum_algorithm,status,storage_backend,version,created_by_user_id)
     values($1,$2,$3,$4,'plate.csv','text/csv',10,'aaa','sha256','active','local',1,$5),
           ($6,$2,$7,$8,'archived.csv','text/csv',10,'bbb','sha256','active','local',1,$5)`,
    [
      FILE,
      WS,
      RECORD,
      KEY(RECORD),
      OWNER,
      LOCKED_FILE,
      LOCKED_RECORD,
      KEY(LOCKED_RECORD),
    ],
  )
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

async function actor(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, userId, WS)
  return client
}

describe('rename_file', () => {
  it('renames the file and its record, keeping content and version', async () => {
    const owner = await actor(OWNER)

    const { rows } = await owner.query<{
      display_name: string
      version: number
      checksum: string
    }>('select * from api.rename_file($1,1,$2)', [FILE, '  Plate 1 raw.csv '])

    expect(rows[0]).toMatchObject({
      display_name: 'Plate 1 raw.csv',
      version: 1,
      checksum: 'aaa',
    })

    const record = await migrator.query<{ title: string }>(
      'select title from api.records where id = $1',
      [RECORD],
    )

    expect(record.rows[0]!.title).toBe('Plate 1 raw.csv')
  })

  it('tells a rename apart from a new version in the change event', async () => {
    const seen = await migrator.query<{
      operation: string
      payload: { effect?: string; changes?: { displayName?: { to: string } } }
    }>(
      `select operation,payload from api.change_events
        where workspace_id=$1 and entity_type='file' and entity_uuid=$2 order by sequence`,
      [WS, FILE],
    )

    const renamed = seen.rows.at(-1)!

    expect(renamed.operation).toBe('update')
    expect(renamed.payload.effect).toBe('renamed')
    expect(renamed.payload.changes?.displayName?.to).toBe('Plate 1 raw.csv')
  })

  it('refuses a stale version, a bad name, a viewer and an archived record', async () => {
    const owner = await actor(OWNER)

    await expect(
      owner.query('select * from api.rename_file($1,9,$2)', [FILE, 'x.csv']),
    ).rejects.toMatchObject({ code: 'SB001' })

    for (const bad of ['', 'a/b.csv', 'a\\b.csv', 'x'.repeat(256)])
      await expect(
        owner.query('select * from api.rename_file($1,1,$2)', [FILE, bad]),
      ).rejects.toMatchObject({ code: '22023' })

    await expect(
      owner.query('select * from api.rename_file($1,1,$2)', [
        LOCKED_FILE,
        'y.csv',
      ]),
    ).rejects.toMatchObject({ code: 'SB011' })

    const viewer = await actor(VIEWER)

    await expect(
      viewer.query('select * from api.rename_file($1,1,$2)', [FILE, 'v.csv']),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('can start a pipeline and reach a webhook', async () => {
    const { rows } = await migrator.query<{ a: number; b: number }>(
      `select (select count(*)::int from internal.pipeline_trigger_events where name='file.renamed') a,
              (select count(*)::int from internal.webhook_event_names where name='file.renamed') b`,
    )

    expect(rows[0]).toEqual({ a: 1, b: 1 })
  })
})
