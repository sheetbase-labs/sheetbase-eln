import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '0f1b0000-0000-4000-8000-000000000001'
const PROJECT = '0f1b0000-0000-4000-8000-0000000000aa'
const RECORD = '0f1b0000-0000-4000-8000-000000000101'
const AUTHOR = 'ready-author'
let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>

async function independentReviewer() {
  const c = await asRole('authenticator')
  await c.query('SET ROLE authenticated')
  await setActorJwt(c, AUTHOR, WS)
  const row = await c.query<{ r: { independentReviewer: string | null } }>(
    `select api.experiment_readiness($1) as r`,
    [RECORD],
  )
  await c.end()

  return row.rows[0].r.independentReviewer
}

const set = (project: boolean, regulated: boolean) =>
  Promise.all([
    migrator.query(
      `update api.projects set require_independent_reviewer=$2 where id=$1`,
      [PROJECT, project],
    ),
    migrator.query(
      `update api.workspace_settings set regulated_lab=$2 where workspace_id=$1`,
      [WS, regulated],
    ),
  ])

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$1||'@test.invalid',true)`,
    [AUTHOR],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'ready','Ready')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner')`,
    [WS, AUTHOR],
  )
  await migrator.query(
    `insert into api.workspace_settings(workspace_id,regulated_lab,created_by_user_id) values ($1,false,$2) on conflict (workspace_id) do update set regulated_lab=false`,
    [WS, AUTHOR],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values ($1,$2,'rdy','P',$3)`,
    [PROJECT, WS, AUTHOR],
  )
  await migrator.query(
    `insert into api.records(id,workspace_id,project_id,kind,identifier,title,created_by_user_id,updated_by_user_id)
     values ($1,$2,$3,'experiment','RDY-01','Ready',$4,$4)`,
    [RECORD, WS, PROJECT, AUTHOR],
  )
})

afterAll(async () => {
  await migrator?.end()
})

describe('the readiness read says who has to review', () => {
  it('says nothing when neither the project nor the lab asks for an independent reviewer', async () => {
    await set(false, false)
    expect(await independentReviewer()).toBeNull()
  })

  it('says `regulated` in a regulated lab, where submitting is allowed but someone else signs', async () => {
    await set(false, true)
    expect(await independentReviewer()).toBe('regulated')
  })

  it('says `project` where submitting with only the author is refused', async () => {
    await set(true, true)
    expect(await independentReviewer()).toBe('project')
  })
})
