import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '0f190000-0000-4000-8000-000000000001'
const OWNER = 'holds-owner'
let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
let counter = 0

/** A notebook with one block, submitted for review (the revision is what the author submitted). */
async function submitted() {
  counter += 1
  const n = String(counter).padStart(2, '0')
  const record = `0f190000-0000-4000-8000-0000000001${n}`
  const block = `0f190000-0000-4000-8000-0000000000${n}`

  await migrator.query(
    `insert into api.records(id,workspace_id,kind,identifier,title,created_by_user_id,updated_by_user_id)
     values ($1,$2,'experiment',$3,'Held','${OWNER}','${OWNER}')`,
    [record, WS, `HLD-${n}`],
  )
  await migrator.query(
    `insert into api.blocks(id,record_id,type,"order",payload,created_by_user_id)
     values ($1,$2,'rich_text',1,'{"text":"submitted words"}'::jsonb,'${OWNER}')`,
    [block, record],
  )
  const env = await migrator.query<{ e: unknown }>(
    `select internal.build_revision_envelope($1) as e`,
    [record],
  )
  const canonical = JSON.stringify(env.rows[0].e)
  const d = await migrator.query<{ d: string }>(
    `select internal.revision_integrity_digest($1::jsonb) as d`,
    [canonical],
  )
  const rev = await migrator.query<{ id: string }>(
    `insert into api.revisions(record_id,workspace_id,structure_version,metadata_version,metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest)
     values ($1,$2,1,1,'{}'::jsonb,'[]'::jsonb,$3::jsonb,'submit','${OWNER}',$4) returning id`,
    [record, WS, canonical, d.rows[0].d],
  )
  const sub = await migrator.query<{ id: string }>(
    `insert into api.review_submissions(workspace_id,record_id,revision_id,workflow_definition_key,workflow_definition_version,assigned_reviewer_user_ids,submitted_by_user_id,submitted_session_id,submitted_role,submitted_at,idempotency_key)
     values($1,$2,$3,'default-scientific-review',1,array['${OWNER}'],'${OWNER}','sess','author',now(),$4) returning id`,
    [WS, record, rev.rows[0].id, `hold-${n}`],
  )

  // What submitting does to the record: it moves to in review.
  await migrator.query(
    `update api.records set status='in_review' where id=$1`,
    [record],
  )

  return { record, block, revision: rev.rows[0].id, submission: sub.rows[0].id }
}

async function asOwner(): Promise<Client> {
  const c = await asRole('authenticator')

  await c.query('SET ROLE authenticated')
  await setActorJwt(c, OWNER, WS)

  return c
}

function sign(submission: string, meaning: string) {
  return migrator.query(
    `select internal.record_revision_signature($1,'${OWNER}','sess',$2,'Owner')`,
    [submission, meaning],
  )
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values ('${OWNER}','Owner','holds@test.invalid',true)`,
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'holds','Holds')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,'${OWNER}','owner')`,
    [WS],
  )
})

afterAll(async () => {
  await migrator?.end()
})

describe('a notebook waiting for review is held still', () => {
  it('refuses a block edit, a new block, a delete, a link and a new title, with a way forward', async () => {
    const s = await submitted()
    const c = await asOwner()

    const refused = (sql: string, args: unknown[]) =>
      expect(c.query(sql, args)).rejects.toMatchObject({
        code: 'SB096',
        message: expect.stringContaining('Withdraw the submission'),
      })

    await refused(
      `update api.blocks set payload='{"text":"edited"}'::jsonb where id=$1`,
      [s.block],
    )
    await refused(
      `insert into api.blocks(record_id,type,"order",payload,created_by_user_id) values ($1,'rich_text',2,'{}'::jsonb,'${OWNER}')`,
      [s.record],
    )
    await refused(`delete from api.blocks where id=$1`, [s.block])
    await refused(
      `insert into api.record_links(source_record_id,target_kind,target_identifier,link_type,created_by_user_id)
       values ($1,'sample','S-1','uses','${OWNER}')`,
      [s.record],
    )
    await refused(`update api.records set title='New title' where id=$1`, [
      s.record,
    ])
    await c.end()
  })

  it('still takes comments, and the live words are untouched', async () => {
    const s = await submitted()
    const c = await asOwner()

    await expect(
      c.query(
        `select api.create_record_comment($1,'block',$2::jsonb,'A question for the author')`,
        [s.record, JSON.stringify({ blockId: s.block })],
      ),
    ).resolves.toBeTruthy()
    const live = await migrator.query(
      `select payload->>'text' as t from api.blocks where id=$1`,
      [s.block],
    )

    expect(live.rows[0].t).toBe('submitted words')
    await c.end()
  })

  it('lets the author edit again once the submission is withdrawn, or changes are requested', async () => {
    for (const next of ['withdrawn', 'returned']) {
      const s = await submitted()
      const c = await asOwner()

      await migrator.query(
        `update api.review_submissions set state=$2 where id=$1`,
        [s.submission, next],
      )
      await expect(
        c.query(
          `update api.blocks set payload='{"text":"after"}'::jsonb where id=$1`,
          [s.block],
        ),
      ).resolves.toBeTruthy()
      await c.end()
    }
  })

  it('signs the version that was submitted, and refuses a signature if the live notebook has moved', async () => {
    const same = await submitted()

    await expect(
      sign(same.submission, 'reviewed-and-approved'),
    ).resolves.toBeTruthy()

    // A notebook that moved by a path the hold misses, or before the hold existed.
    const moved = await submitted()
    await migrator.query(
      `update api.blocks set payload='{"text":"unreviewed"}'::jsonb where id=$1`,
      [moved.block],
    )

    await expect(
      sign(moved.submission, 'reviewed-and-approved'),
    ).rejects.toMatchObject({
      code: 'SB095',
      message: expect.stringContaining(
        'withdraw the submission and submit it again',
      ),
    })
    // The author's own signature at submission is made before anything can have moved.
    await expect(sign(moved.submission, 'authored')).resolves.toBeTruthy()
  })

  it('lists the reviewed records that moved, without changing anything', async () => {
    const moved = await submitted()
    await migrator.query(
      `update api.blocks set payload='{"text":"unreviewed"}'::jsonb where id=$1`,
      [moved.block],
    )

    const found = await migrator.query<{
      record_id: string
      differences: string[]
    }>(
      `select record_id, differences from internal.reviewed_records_that_moved() where record_id=$1`,
      [moved.record],
    )

    expect(found.rows).toEqual([
      { record_id: moved.record, differences: ['notebook blocks'] },
    ])
    const live = await migrator.query(
      `select payload->>'text' as t from api.blocks where id=$1`,
      [moved.block],
    )

    expect(live.rows[0].t).toBe('unreviewed')
  })
})
