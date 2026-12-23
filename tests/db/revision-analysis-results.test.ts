import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '0f170000-0000-4000-8000-000000000001'
const RECORD = '0f170000-0000-4000-8000-000000000002'
const REVISION = '0f170000-0000-4000-8000-000000000003'
const BLOCK = '0f170000-0000-4000-8000-000000000004'
const OWNER = 'fit-results-owner'
const OUTSIDER = 'fit-results-outsider'

let migrator: Client

function result(vmax: number, status = 'computed') {
  return JSON.stringify([
    {
      blockId: BLOCK,
      status,
      result: { kind: 'curve', vmax },
      limits: [],
      engineVersion: 'method 1, curve fit 1',
      error: null,
    },
  ])
}

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values
      ($1,'Owner','fit-results-owner@test.invalid',true),
      ($2,'Outsider','fit-results-outsider@test.invalid',true)`,
    [OWNER, OUTSIDER],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'fit-results','Fit results')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner')`,
    [WS, OWNER],
  )
  await migrator.query(
    `insert into api.records(id,workspace_id,kind,identifier,title,created_by_user_id,updated_by_user_id)
     values ($1,$2,'experiment','FIT-1','Fit results','${OWNER}','${OWNER}')`,
    [RECORD, WS],
  )
  await migrator.query(
    `insert into api.revisions(id,record_id,workspace_id,structure_version,metadata_version,
        metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest)
     values ($1,$2,$3,1,1,'{}'::jsonb,'[]'::jsonb,
        jsonb_build_object('formatVersion',1,'record','{}'::jsonb,'blocks', jsonb_build_array(jsonb_build_object('id',$4::text,'type','analysis')),'links','[]'::jsonb,'scientificTables','[]'::jsonb,'formulas','[]'::jsonb,'files','[]'::jsonb),
        'submit','${OWNER}',repeat('a',64))`,
    [REVISION, RECORD, WS, BLOCK],
  )
})

afterAll(async () => {
  await migrator?.end()
})

describe('recorded analysis results', () => {
  it('records the numbers once and keeps the first', async () => {
    const first = await migrator.query<{ n: number }>(
      `select internal.record_revision_analysis_results($1,$2,$3::jsonb) as n`,
      [OWNER, REVISION, result(212.7)],
    )

    expect(first.rows[0].n).toBe(1)

    // Later code gives other numbers; recording again changes nothing.
    const second = await migrator.query<{ n: number }>(
      `select internal.record_revision_analysis_results($1,$2,$3::jsonb) as n`,
      [OWNER, REVISION, result(111.1)],
    )

    expect(second.rows[0].n).toBe(0)

    const stored = await migrator.query<{ vmax: number }>(
      `select (result->>'vmax')::float as vmax from api.revision_analysis_results where revision_id=$1`,
      [REVISION],
    )

    expect(stored.rows).toEqual([{ vmax: 212.7 }])
  })

  it('cannot be edited or removed afterwards', async () => {
    await expect(
      migrator.query(
        `update api.revision_analysis_results set result='{"kind":"curve","vmax":1}'::jsonb`,
      ),
    ).rejects.toMatchObject({ code: 'SB092' })

    await expect(
      migrator.query(`delete from api.revision_analysis_results`),
    ).rejects.toMatchObject({ code: 'SB092' })
  })

  it('refuses someone outside the workspace and a block that is not an analysis', async () => {
    await expect(
      migrator.query(
        `select internal.record_revision_analysis_results($1,$2,$3::jsonb)`,
        [OUTSIDER, REVISION, result(1)],
      ),
    ).rejects.toMatchObject({ code: '42501' })

    await expect(
      migrator.query(
        `select internal.record_revision_analysis_results($1,$2,$3::jsonb)`,
        [
          OWNER,
          REVISION,
          result(1).replace(BLOCK, '0f170000-0000-4000-8000-0000000000ff'),
        ],
      ),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('marks numbers recorded long after submission', async () => {
    const OLD = '0f170000-0000-4000-8000-000000000005'

    await migrator.query(
      `insert into api.revisions(id,record_id,workspace_id,structure_version,metadata_version,
          metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest,created_at)
       select $1,record_id,workspace_id,2,2,metadata_snapshot,block_snapshot,canonical_snapshot,
              'submit',created_by_user_id,repeat('b',64), now() - interval '2 days'
         from api.revisions where id = $2`,
      [OLD, REVISION],
    )

    await migrator.query(
      `select internal.record_revision_analysis_results($1,$2,$3::jsonb)`,
      [OWNER, OLD, result(212.7)],
    )

    const rows = await migrator.query<{ id: string; late: boolean }>(
      `select revision_id as id, added_after_submission as late
         from api.revision_analysis_results where revision_id in ($1,$2)`,
      [REVISION, OLD],
    )

    expect(
      Object.fromEntries(rows.rows.map((row) => [row.id, row.late])),
    ).toEqual({
      [REVISION]: false,
      [OLD]: true,
    })
  })
})
