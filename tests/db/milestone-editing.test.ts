import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  expectDenied,
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000000c0700'
const OTHER_WS = '00000000-0000-4000-8000-0000000c0701'
const OWNER = 'me-owner'
const MEMBER = 'me-member'
const VIEWER = 'me-viewer'
const OUTSIDER = 'me-outsider'
const CLIENT_CONTACT = 'me-client'
const CLIENT = '00000000-0000-4000-8000-0000000c0730'
const PROJECT = '00000000-0000-4000-8000-0000000c0710'
const ROOM = '00000000-0000-4000-8000-0000000c0720'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values
      ($1,'Owner','me-owner@test.invalid',true),
      ($2,'Mina Member','me-member@test.invalid',true),
      ($3,'Viewer','me-viewer@test.invalid',true),
      ($4,'Outsider','me-outsider@test.invalid',true),
      ($5,'Cleo Client','me-client@test.invalid',true)`,
    [OWNER, MEMBER, VIEWER, OUTSIDER, CLIENT_CONTACT],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values
      ($1,'me-main','Milestone editing'),($2,'me-other','Other lab')`,
    [WS, OTHER_WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values
      ($1,$3,'owner'),($1,$4,'member'),($1,$5,'viewer'),($2,$6,'owner')`,
    [WS, OTHER_WS, OWNER, MEMBER, VIEWER, OUTSIDER],
  )
  await migrator.query(
    `insert into api.clients(id,workspace_id,code,name) values ($1,$2,'CL-930','Client Co')`,
    [CLIENT, WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role,client_id)
     values ($1,$2,'client_viewer',$3)`,
    [WS, CLIENT_CONTACT, CLIENT],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values
      ($1,$2,'MED','Editing plan',$3)`,
    [PROJECT, WS, OWNER],
  )
  await migrator.query(
    `insert into api.calendar_resources(id,workspace_id,name,code,resource_type,location)
     values ($1,$2,'Clean room 2','CR-2','room','Lab 3')`,
    [ROOM, WS],
  )
  await grantProjectAccess(migrator, {
    workspaceId: WS,
    projectId: PROJECT,
    userId: VIEWER,
    canView: true,
    canEdit: false,
  })
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

async function actor(user: string, workspace = WS): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, user, workspace)
  return client
}

async function milestone(client: Client, title: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `select (api.create_study_task(
       p_workspace_id => $1, p_title => $2, p_task_type => 'milestone',
       p_project_id => $3, p_due_at => '2027-02-01T00:00:00Z'::timestamptz)).id as id`,
    [WS, title, PROJECT],
  )
  return rows[0]!.id
}

describe('milestone editing writes', () => {
  it('removes a condition and leaves the others in order', async () => {
    const owner = await actor(OWNER)
    const task = await milestone(owner, 'Batch released')
    const ids: string[] = []
    for (const name of ['CoA signed', 'Stability read', 'QA review']) {
      const { rows } = await owner.query<{ id: string }>(
        `select api.create_study_deliverable(p_task_id => $1, p_name => $2)->>'id' as id`,
        [task, name],
      )
      ids.push(rows[0]!.id)
    }

    const viewer = await actor(VIEWER)
    await expectDenied(
      viewer.query('select api.delete_study_deliverable($1)', [ids[1]]),
      '42501',
    )
    const outsider = await actor(OUTSIDER, OTHER_WS)
    await expectDenied(
      outsider.query('select api.delete_study_deliverable($1)', [ids[1]]),
      'SB036',
    )

    const { rows: removed } = await owner.query<{ r: { name: string } }>(
      'select api.delete_study_deliverable($1) as r',
      [ids[1]],
    )
    expect(removed[0]!.r.name).toBe('Stability read')

    await owner.query(
      'select api.reorder_study_deliverables(p_task_id => $1, p_ids => $2)',
      [task, [ids[2], ids[0]]],
    )
    await owner.query(
      `select api.update_study_deliverable(p_id => $1, p_name => 'CoA signed by QP')`,
      [ids[0]],
    )
    const { rows: left } = await migrator.query<{ name: string }>(
      'select name from api.study_deliverables where task_id = $1 order by position',
      [task],
    )
    expect(left.map((row) => row.name)).toEqual([
      'QA review',
      'CoA signed by QP',
    ])
  })

  it('sets, replaces and clears one owner', async () => {
    const owner = await actor(OWNER)
    const task = await milestone(owner, 'Report sent')

    const { rows: set } = await owner.query<{
      r: { userId: string; name: string; changed: boolean }
    }>('select api.set_study_task_owner($1, $2) as r', [task, MEMBER])
    expect(set[0]!.r).toMatchObject({
      userId: MEMBER,
      name: 'Mina Member',
      changed: true,
    })

    const { rows: again } = await owner.query<{ r: { changed: boolean } }>(
      'select api.set_study_task_owner($1, $2) as r',
      [task, MEMBER],
    )
    expect(again[0]!.r.changed).toBe(false)

    await owner.query('select api.set_study_task_owner($1, $2)', [task, OWNER])
    const { rows: owners } = await migrator.query<{ user_id: string }>(
      `select user_id from api.study_task_assignments
        where task_id = $1 and role = 'assignee'`,
      [task],
    )
    expect(owners.map((row) => row.user_id)).toEqual([OWNER])

    await expectDenied(
      owner.query('select api.set_study_task_owner($1, $2)', [task, OUTSIDER]),
      '22023',
    )
    await expectDenied(
      owner.query('select api.set_study_task_owner($1, $2)', [
        task,
        CLIENT_CONTACT,
      ]),
      '22023',
    )
    const viewer = await actor(VIEWER)
    await expectDenied(
      viewer.query('select api.set_study_task_owner($1, $2)', [task, VIEWER]),
      '42501',
    )

    await owner.query('select api.set_study_task_owner($1)', [task])
    const { rows: none } = await migrator.query(
      `select 1 from api.study_task_assignments
        where task_id = $1 and role = 'assignee'`,
      [task],
    )
    expect(none).toHaveLength(0)
  })

  it('books and unbooks a resource', async () => {
    const owner = await actor(OWNER)
    const task = await milestone(owner, 'Assay run')

    const { rows: booked } = await owner.query<{ id: string }>(
      `select (api.assign_task_resource(
         p_workspace_id => $1, p_task_id => $2, p_calendar_resource_id => $3,
         p_starts_at => '2027-01-10T09:00:00Z'::timestamptz,
         p_ends_at => '2027-01-10T17:00:00Z'::timestamptz)).id as id`,
      [WS, task, ROOM],
    )
    const booking = booked[0]!.id

    const viewer = await actor(VIEWER)
    await expectDenied(
      viewer.query('select api.unassign_task_resource($1)', [booking]),
      '42501',
    )

    await owner.query('select api.unassign_task_resource($1)', [booking])
    const { rows } = await migrator.query(
      'select 1 from api.study_task_resources where id = $1',
      [booking],
    )
    expect(rows).toHaveLength(0)
  })
})
