import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-00000000cb00'
const OTHER_WS = '00000000-0000-4000-8000-00000000cb01'
const PROJECT = '00000000-0000-4000-8000-00000000cb02'
const RECORD = '00000000-0000-4000-8000-00000000cb03'
const FILE_V1 = '00000000-0000-4000-8000-00000000cb04'
const OWNER = 'proj043-owner'
const OUTSIDER = 'proj043-outsider'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

const key = (suffix: string) =>
  `00000000-0000-4000-8000-00000000c${suffix}/00000000-0000-4000-8000-00000000c${suffix}/0123456789abcdef0123456789abcdef`

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const user of [OWNER, OUTSIDER]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,true)`,
      [user, `${user}@test.invalid`],
    )
  }
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values($1,'proj043','PROJ-04.3'),($2,'proj043-other','Other')`,
    [WS, OTHER_WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values
     ($1,$2,'owner'),($3,$4,'owner')`,
    [WS, OWNER, OTHER_WS, OUTSIDER],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values($1,$2,'P43','Files',$3)`,
    [PROJECT, WS, OWNER],
  )
  await migrator.query(
    `insert into api.records(id,workspace_id,project_id,kind,identifier,title,status,created_by_user_id)
     values($1,$2,$3,'experiment','EXP-P43','Uploaded data','draft',$4)`,
    [RECORD, WS, PROJECT, OWNER],
  )
  await migrator.query(
    `insert into api.file_objects(id,workspace_id,record_id,storage_key,display_name,media_type,byte_size,checksum,checksum_algorithm,status,storage_backend,version,created_by_user_id)
     values($1,$2,$3,$4,'plate-export.csv','text/csv',128,'aaa','sha256','active','local',1,$5)`,
    [FILE_V1, WS, RECORD, key('b04'), OWNER],
  )
  await migrator.query(
    `insert into api.workspace_settings(workspace_id,audit_retention_days,created_by_user_id) values($1,365,$2)
     on conflict (workspace_id) do update set audit_retention_days=365`,
    [WS, OWNER],
  )
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

async function actor(userId: string, workspaceId = WS): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, userId, workspaceId)
  return client
}

async function chain(client: Client, fileId = FILE_V1) {
  return (
    await client.query<{
      version: number
      checksum: string
      current: boolean
      retention_until: Date | null
    }>(
      'select version,checksum,current,retention_until from api.file_version_chain($1)',
      [fileId],
    )
  ).rows
}

describe('PROJ-04.3 file versions', () => {
  it('creates the next version with its own checksum and keeps the chain', async () => {
    const owner = await actor(OWNER)
    const { rows } = await owner.query<{ id: string; version: number }>(
      'select id,version from api.register_file_version($1,$2,$3,$4,$5,$6)',
      [FILE_V1, 'plate-export.csv', key('b05'), 'text/csv', 256, 'bbb'],
    )
    expect(rows[0]!.version).toBe(2)

    const versions = await chain(owner)
    expect(
      versions.map((row) => [row.version, row.checksum, row.current]),
    ).toEqual([
      [2, 'bbb', true],
      [1, 'aaa', false],
    ])

    const first = versions[0]!
    const days = Math.round(
      (new Date(first.retention_until!).getTime() - Date.now()) / 86_400_000,
    )
    expect(days).toBeGreaterThan(360)
    expect(days).toBeLessThanOrEqual(365)

    const third = await owner.query<{ id: string }>(
      'select id from api.register_file_version($1,$2,$3,$4,$5,$6)',
      [rows[0]!.id, 'plate-export.csv', key('b06'), 'text/csv', 512, 'ccc'],
    )
    expect((await chain(owner)).map((row) => row.version)).toEqual([3, 2, 1])
    expect(third.rows[0]!.id).toBeTruthy()
  })

  it('refuses to delete a raw file', async () => {
    await expectDenied(
      migrator.query('delete from api.file_objects where id=$1', [FILE_V1]),
      'SB118',
    )
    const { rows } = await migrator.query(
      'select 1 from api.file_objects where id=$1',
      [FILE_V1],
    )
    expect(rows).toHaveLength(1)
  })

  it('keeps another workspace out of the chain', async () => {
    const outsider = await actor(OUTSIDER, OTHER_WS)
    expect(await chain(outsider)).toEqual([])
  })

  describe('immutability of locked, archived and deleted records', () => {
    let seq = 0

    async function fixture() {
      seq += 1
      const hex = (n: number) => `${n}`.padStart(2, '0')
      const record = `00000000-0000-4000-8000-00000000cc${hex(seq)}`
      const file = `00000000-0000-4000-8000-00000000cd${hex(seq)}`
      const host = `00000000-0000-4000-8000-00000000ce${hex(seq)}`
      for (const [id, kind, identifier] of [
        [record, 'file', `FILE-IMM-${seq}`],
        [host, 'experiment', `EXP-IMM-H${seq}`],
      ]) {
        await migrator.query(
          `insert into api.records(id,workspace_id,project_id,kind,identifier,title,created_by_user_id)
           values($1,$2,$3,$4,$5,'Immutability',$6)`,
          [id, WS, PROJECT, kind, identifier, OWNER],
        )
      }
      await migrator.query(
        `insert into api.file_objects(id,workspace_id,record_id,storage_key,display_name,media_type,byte_size,checksum,checksum_algorithm,status,storage_backend,version,created_by_user_id)
         values($1,$2,$3,$4,'data.csv','text/csv',8,'aaa','sha256','active','local',1,$5)`,
        [file, WS, record, key(`d${hex(seq)}`), OWNER],
      )
      return { record, file, host }
    }

    async function embedFile(host: string, file: string) {
      await migrator.query(
        `insert into api.blocks(record_id,type,payload,"order",created_by_user_id)
         select $1,'file',jsonb_build_object('fileRecordId',r.id::text,
           'fileIdentifier',r.identifier,'displayName','data.csv',
           'mediaType','text/csv','byteSize',8),1,$3
         from api.file_objects f join api.records r on r.id=f.record_id
         where f.id=$2`,
        [host, file, OWNER],
      )
    }

    async function lock(recordId: string) {
      const revision = await migrator.query<{ id: string }>(
        `insert into api.revisions(record_id,workspace_id,structure_version,metadata_version,
          metadata_snapshot,block_snapshot,reason,created_by_user_id)
         values($1,$2,1,1,'{}'::jsonb,'[]'::jsonb,'manual',$3) returning id`,
        [recordId, WS, OWNER],
      )
      await migrator.query(
        `update api.records set locked_at=now(), locked_by_revision_id=$2 where id=$1`,
        [recordId, revision.rows[0]!.id],
      )
    }

    const archive = (id: string) =>
      migrator.query(`update api.records set archived_at=now() where id=$1`, [
        id,
      ])

    const remove = (id: string) =>
      migrator.query(`update api.records set deleted_at=now() where id=$1`, [
        id,
      ])

    async function register(fileId: string, suffix: string) {
      const owner = await actor(OWNER)
      return owner.query(
        'select id from api.register_file_version($1,$2,$3,$4,$5,$6)',
        [fileId, 'data.csv', key(suffix), 'text/csv', 16, 'bbb'],
      )
    }

    it.each([
      ['locked', lock],
      ['archived', archive],
      ['deleted', remove],
    ] as const)(
      'refuses a new version when the file record is %s',
      async (_n, change) => {
        const { record, file } = await fixture()
        await change(record)
        await expectDenied(register(file, 'e01'), 'SB011')
      },
    )

    it.each([
      ['locked', lock],
      ['archived', archive],
    ] as const)(
      'refuses a new version when a block host is %s',
      async (_n, change) => {
        const { file, host } = await fixture()
        await embedFile(host, file)
        await change(host)
        await expectDenied(register(file, 'e02'), 'SB011')
      },
    )

    it.each([
      ['locked', lock],
      ['archived', archive],
    ] as const)(
      'refuses a new version when a linking record is %s',
      async (_n, change) => {
        const { file, host } = await fixture()
        await migrator.query(
          `insert into api.record_links(source_record_id,target_record_id,target_kind,target_identifier,link_type,created_by_user_id)
         select $1, record_id, 'record', 'EXP-IMM', 'file', $3 from api.file_objects where id=$2`,
          [host, file, OWNER],
        )
        await change(host)
        await expectDenied(register(file, 'e03'), 'SB011')
      },
    )

    it('still registers a version when the file and its hosts are open', async () => {
      const { file, host } = await fixture()
      await embedFile(host, file)
      const { rows } = await register(file, 'e04')
      expect(rows).toHaveLength(1)
    })
  })
})
