import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '0f1a0000-0000-4000-8000-000000000001'
const PROJECT = '0f1a0000-0000-4000-8000-0000000000aa'
const AUTHOR = 'indep-author'
const OTHER = 'indep-other'
let migrator: Client
let counter = 0

async function submit(reviewers: string[]) {
  counter += 1
  const n = String(counter).padStart(2, '0')
  const record = `0f1a0000-0000-4000-8000-0000000001${n}`
  await migrator.query(
    `insert into api.records(id,workspace_id,project_id,kind,identifier,title,created_by_user_id,updated_by_user_id)
     values ($1,$2,$3,'experiment',$4,'Indep','${AUTHOR}','${AUTHOR}')`,
    [record, WS, PROJECT, `IND-${n}`],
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
     values ($1,$2,1,1,'{}'::jsonb,'[]'::jsonb,$3::jsonb,'submit','${AUTHOR}',$4) returning id`,
    [record, WS, canonical, d.rows[0].d],
  )

  return migrator.query(
    `insert into api.review_submissions(workspace_id,record_id,revision_id,workflow_definition_key,workflow_definition_version,assigned_reviewer_user_ids,submitted_by_user_id,submitted_session_id,submitted_role,submitted_at,idempotency_key)
     values($1,$2,$3,'default-scientific-review',1,$4::text[],'${AUTHOR}','sess','author',now(),$5)`,
    [WS, record, rev.rows[0].id, reviewers, `indep-${n}`],
  )
}

const setProject = (required: boolean) =>
  migrator.query(
    `update api.projects set require_independent_reviewer=$2 where id=$1`,
    [PROJECT, required],
  )

const setRegulated = (regulated: boolean) =>
  migrator.query(
    `update api.workspace_settings set regulated_lab=$2 where workspace_id=$1`,
    [WS, regulated],
  )

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  for (const id of [AUTHOR, OTHER])
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$1||'@test.invalid',true)`,
      [id],
    )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'indep','Indep')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,'${AUTHOR}','owner')`,
    [WS],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values ($1,$2,'ind','P','${AUTHOR}')`,
    [PROJECT, WS],
  )
  await migrator.query(
    `insert into api.workspace_settings(workspace_id,regulated_lab,created_by_user_id) values ($1,false,'${AUTHOR}') on conflict (workspace_id) do update set regulated_lab=false`,
    [WS],
  )
})

afterAll(async () => {
  await migrator?.end()
})

describe('a notebook the author alone would review', () => {
  it('is accepted when neither the lab nor the project asks for an independent reviewer', async () => {
    await setProject(false)
    await setRegulated(false)
    await expect(submit([AUTHOR])).resolves.toBeTruthy()
  })

  it('is refused at submit, with what to do next, when the project asks for an independent reviewer', async () => {
    await setProject(true)
    await expect(submit([AUTHOR])).rejects.toMatchObject({
      code: 'SB008',
      message: expect.stringContaining('Add someone else as reviewer'),
    })
    await expect(submit([AUTHOR, OTHER])).resolves.toBeTruthy()
    await expect(submit([OTHER])).resolves.toBeTruthy()
  })

  it('is refused in a regulated lab too', async () => {
    await setProject(false)
    await setRegulated(true)
    await expect(submit([AUTHOR])).rejects.toMatchObject({ code: 'SB008' })
    await expect(submit([OTHER])).resolves.toBeTruthy()
  })
})
