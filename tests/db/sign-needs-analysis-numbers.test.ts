import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '0f180000-0000-4000-8000-000000000001'
const OWNER = 'sign-numbers-owner'
const BLOCK = '0f180000-0000-4000-8000-0000000000b1'

let migrator: Client
let counter = 0

/** A submitted revision whose one analysis block does, or does not, carry its own sheet settings. */
async function submission(ownSettings: boolean) {
  counter += 1
  const record = `0f180000-0000-4000-8000-0000000001${String(counter).padStart(2, '0')}`
  const revision = `0f180000-0000-4000-8000-0000000002${String(counter).padStart(2, '0')}`
  const block = ownSettings
    ? {
        id: BLOCK,
        type: 'analysis',
        payload: { definitionSnapshot: { kind: 'curve' } },
      }
    : { id: BLOCK, type: 'analysis', payload: {} }

  await migrator.query(
    `insert into api.records(id,workspace_id,kind,identifier,title,created_by_user_id,updated_by_user_id)
     values ($1,$2,'experiment',$3,'Sign numbers','${OWNER}','${OWNER}')`,
    [record, WS, `SGN-${counter}`],
  )
  const canonical = JSON.stringify({
    formatVersion: 1,
    record: {},
    blocks: [block],
    links: [],
    scientificTables: [],
    formulas: [],
    files: [],
  })
  const digest = await migrator.query<{ d: string }>(
    `select internal.revision_integrity_digest($1::jsonb) as d`,
    [canonical],
  )
  await migrator.query(
    `insert into api.revisions(id,record_id,workspace_id,structure_version,metadata_version,
        metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest)
     values ($1,$2,$3,1,1,'{}'::jsonb,'[]'::jsonb,$4::jsonb,'submit','${OWNER}',$5)`,
    [revision, record, WS, canonical, digest.rows[0].d],
  )

  const { rows } = await migrator.query<{ id: string }>(
    `insert into api.review_submissions(workspace_id,record_id,revision_id,workflow_definition_key,
        workflow_definition_version,assigned_reviewer_user_ids,submitted_by_user_id,
        submitted_session_id,submitted_role,submitted_at,idempotency_key)
     values($1,$2,$3,'default-scientific-review',1,array['${OWNER}'],'${OWNER}','sess','author',now(),$4)
     returning id`,
    [WS, record, revision, `sgn-${counter}`],
  )

  return { id: rows[0].id, revision }
}

function sign(id: string, meaning: string) {
  return migrator.query(
    `select internal.record_revision_signature($1,'${OWNER}','sess',$2,'Owner')`,
    [id, meaning],
  )
}

async function record(revision: string, status: 'computed' | 'failed') {
  await migrator.query(
    `select internal.record_revision_analysis_results('${OWNER}',$1,$2::jsonb)`,
    [
      revision,
      JSON.stringify([
        {
          blockId: BLOCK,
          status,
          result: status === 'computed' ? { kind: 'curve' } : null,
          limits: [],
          engineVersion: 'method 1, curve fit 1',
          error:
            status === 'failed'
              ? 'The frozen sheet is not available for this fit.'
              : null,
        },
      ]),
    ],
  )
}

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified")
     values ('${OWNER}','Owner','sign-numbers-owner@test.invalid',true)`,
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'sign-numbers','Sign numbers')`,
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

describe('signing needs the stored numbers of sheet analyses', () => {
  it('refuses a review signature while the numbers are missing, with a way forward', async () => {
    const s = await submission(true)

    await expect(sign(s.id, 'reviewed')).rejects.toMatchObject({
      code: 'SB094',
      message: expect.stringContaining('POST /api/revision-analysis-results'),
    })
  })

  it('lets the author sign at submission, before the numbers can exist', async () => {
    const s = await submission(true)

    await expect(sign(s.id, 'authored')).resolves.toBeTruthy()
  })

  it('signs once the numbers are recorded', async () => {
    const s = await submission(true)
    await record(s.revision, 'computed')

    await expect(sign(s.id, 'reviewed-and-approved')).resolves.toBeTruthy()
  })

  it('does not strand a fit whose computation failed: the failure is recorded and visible, and signing goes ahead', async () => {
    const s = await submission(true)
    await record(s.revision, 'failed')

    await expect(sign(s.id, 'reviewed')).resolves.toBeTruthy()
  })

  it('ignores analyses that carry no sheet settings of their own', async () => {
    const s = await submission(false)

    await expect(sign(s.id, 'reviewed')).resolves.toBeTruthy()
  })
})
