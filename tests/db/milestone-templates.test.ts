import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  expectDenied,
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000000c0600'
const OTHER_WS = '00000000-0000-4000-8000-0000000c0601'
const OWNER = 'mt-owner'
const VIEWER = 'mt-viewer'
const OUTSIDER = 'mt-outsider'
const SOURCE = '00000000-0000-4000-8000-0000000c0610'
const TARGET = '00000000-0000-4000-8000-0000000c0611'
const PHASES = '00000000-0000-4000-8000-0000000c0612'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values
      ($1,'Owner','mt-owner@test.invalid',true),
      ($2,'Viewer','mt-viewer@test.invalid',true),
      ($3,'Outsider','mt-outsider@test.invalid',true)`,
    [OWNER, VIEWER, OUTSIDER],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values
      ($1,'mt-main','Milestone templates'),($2,'mt-other','Other lab')`,
    [WS, OTHER_WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values
      ($1,$3,'owner'),($1,$4,'viewer'),($2,$5,'owner')`,
    [WS, OTHER_WS, OWNER, VIEWER, OUTSIDER],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id) values
      ($1,$4,'MTS','Source plan',$5),
      ($2,$4,'MTT','Target plan',$5),
      ($3,$4,'MTP','Phase work',$5)`,
    [SOURCE, TARGET, PHASES, WS, OWNER],
  )
  await grantProjectAccess(migrator, {
    workspaceId: WS,
    projectId: TARGET,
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

async function addPhase(client: Client, project: string, name: string) {
  const { rows } = await client.query<{ id: string }>(
    `select (api.create_study_workstream(
       p_workspace_id => $1, p_name => $2, p_project_id => $3)).id as id`,
    [WS, name, project],
  )
  return rows[0]!.id
}

async function phasesOf(client: Client, project: string) {
  const { rows } = await client.query<{ name: string }>(
    `select name from api.study_workstreams
      where project_id = $1 order by position, name`,
    [project],
  )
  return rows.map((row) => row.name)
}

describe('project phases', () => {
  it('adds phases at the end, renames, reorders and deletes them', async () => {
    const owner = await actor(OWNER)
    const design = await addPhase(owner, PHASES, 'Design')
    const build = await addPhase(owner, PHASES, 'Build')
    const release = await addPhase(owner, PHASES, 'Release')

    expect(await phasesOf(owner, PHASES)).toEqual([
      'Design',
      'Build',
      'Release',
    ])

    await owner.query(
      `select api.update_study_workstream($1, p_name => 'Plan', p_color => '#2f6fd0')`,
      [design],
    )
    await expectDenied(
      owner.query(`select api.update_study_workstream($1, p_name => 'Plan')`, [
        build,
      ]),
      '23505',
    )

    const { rows: moved } = await owner.query<{ count: number }>(
      `select api.reorder_study_workstreams($1, array[$2,$3]::uuid[]) as count`,
      [PHASES, release, build],
    )
    expect(moved[0]!.count).toBeGreaterThan(0)
    expect(await phasesOf(owner, PHASES)).toEqual(['Release', 'Build', 'Plan'])

    const { rows: task } = await owner.query<{ id: string }>(
      `select (api.create_study_task(
         p_workspace_id => $1, p_title => 'Sign-off', p_task_type => 'milestone',
         p_project_id => $2, p_workstream_id => $3,
         p_due_at => '2027-01-04T00:00:00Z'::timestamptz)).id as id`,
      [WS, PHASES, build],
    )
    const { rows: deleted } = await owner.query<{
      result: { tasksKept: number }
    }>(`select api.delete_study_workstream($1) as result`, [build])
    expect(deleted[0]!.result.tasksKept).toBe(1)
    expect(await phasesOf(owner, PHASES)).toEqual(['Release', 'Plan'])

    const { rows: kept } = await owner.query<{ workstream_id: string | null }>(
      `select workstream_id from api.study_tasks where id = $1`,
      [task[0]!.id],
    )
    expect(kept[0]!.workstream_id).toBeNull()

    await owner.query(
      `select api.edit_study_task(p_task_id => $1, p_workstream_id => $2)`,
      [task[0]!.id, release],
    )
    const { rows: moved2 } = await owner.query<{
      workstream_id: string | null
    }>(`select workstream_id from api.study_tasks where id = $1`, [task[0]!.id])
    expect(moved2[0]!.workstream_id).toBe(release)

    const { rows: events } = await migrator.query<{
      id: string
      operation: string
    }>(
      `select entity_uuid::text as id, operation from api.change_events
        where entity_type = 'study_workstream' and entity_uuid = any($1::uuid[])
        order by sequence`,
      [[design, build]],
    )
    expect(events).toEqual(
      expect.arrayContaining([
        { id: design, operation: 'update' },
        { id: build, operation: 'delete' },
      ]),
    )
  })

  it('refuses phase changes from someone who cannot edit the project', async () => {
    const owner = await actor(OWNER)
    const phase = await addPhase(owner, TARGET, 'Viewer cannot touch')
    const viewer = await actor(VIEWER)

    await expectDenied(
      viewer.query(`select api.update_study_workstream($1, p_name => 'Nope')`, [
        phase,
      ]),
      '42501',
    )
    await expectDenied(
      viewer.query(`select api.delete_study_workstream($1)`, [phase]),
      '42501',
    )
    await owner.query(`select api.delete_study_workstream($1)`, [phase])
  })
})

describe('milestone templates', () => {
  it('saves a project plan as a template, then applies it to another project', async () => {
    const owner = await actor(OWNER)
    const upstream = await addPhase(owner, SOURCE, 'Upstream')
    await addPhase(owner, SOURCE, 'Downstream')

    const { rows: first } = await owner.query<{ id: string }>(
      `select (api.create_study_task(
         p_workspace_id => $1, p_title => 'Kick-off', p_task_type => 'milestone',
         p_project_id => $2, p_workstream_id => $3,
         p_due_at => '2027-01-04T00:00:00Z'::timestamptz)).id as id`,
      [WS, SOURCE, upstream],
    )
    await owner.query(
      `select api.set_study_task_client_visible($1,null,true,null)`,
      [first[0]!.id],
    )
    await owner.query(
      `select api.create_study_deliverable(p_task_id => $1, p_name => 'Scope signed')`,
      [first[0]!.id],
    )
    await owner.query(
      `select api.create_study_task(
         p_workspace_id => $1, p_title => 'Report', p_task_type => 'milestone',
         p_project_id => $2, p_due_at => '2027-02-03T00:00:00Z'::timestamptz)`,
      [WS, SOURCE],
    )

    const { rows: saved } = await owner.query<{
      id: string
      phases: { name: string }[]
      milestones: {
        title: string
        offsetDays: number
        phase: string | null
        clientVisible: boolean
        conditions: string[]
      }[]
    }>(
      `select (t).id, (t).phases, (t).milestones from (
         select api.save_project_plan_as_milestone_template($1, 'Process transfer', 'Tech transfer') as t) s`,
      [SOURCE],
    )
    const template = saved[0]!
    expect(template.phases.map((phase) => phase.name)).toEqual([
      'Upstream',
      'Downstream',
    ])
    expect(template.milestones).toEqual([
      expect.objectContaining({
        title: 'Kick-off',
        offsetDays: 0,
        phase: 'Upstream',
        clientVisible: true,
        conditions: ['Scope signed'],
      }),
      expect.objectContaining({
        title: 'Report',
        offsetDays: 30,
        phase: null,
        clientVisible: false,
      }),
    ])

    await addPhase(owner, TARGET, 'Upstream')
    const { rows: applied } = await owner.query<{
      result: {
        phases: number
        phasesReused: number
        milestones: number
        conditions: number
      }
    }>(
      `select api.apply_milestone_template($1, $2, '2027-03-01'::date) as result`,
      [TARGET, template.id],
    )
    expect(applied[0]!.result).toMatchObject({
      phases: 1,
      phasesReused: 1,
      milestones: 2,
      conditions: 1,
    })

    const { rows: plan } = await owner.query<{
      title: string
      status: string
      due: string
      client_visible: boolean
      phase: string | null
      conditions: string[]
    }>(
      `select t.title, t.status, to_char(t.due_at at time zone 'UTC','YYYY-MM-DD') as due,
              t.client_visible, w.name as phase,
              coalesce(array_agg(d.name) filter (where d.id is not null), '{}') as conditions
         from api.study_tasks t
         left join api.study_workstreams w on w.id = t.workstream_id
         left join api.study_deliverables d on d.task_id = t.id
        where t.project_id = $1 and t.task_type = 'milestone'
        group by t.id, w.name order by t.due_at`,
      [TARGET],
    )
    expect(plan).toEqual([
      {
        title: 'Kick-off',
        status: 'not_started',
        due: '2027-03-01',
        client_visible: true,
        phase: 'Upstream',
        conditions: ['Scope signed'],
      },
      {
        title: 'Report',
        status: 'not_started',
        due: '2027-03-31',
        client_visible: false,
        phase: null,
        conditions: [],
      },
    ])
    expect(await phasesOf(owner, TARGET)).toEqual(['Upstream', 'Downstream'])

    const { rows: events } = await migrator.query<{ operation: string }>(
      `select operation from api.change_events
        where entity_type = 'milestone_template' and entity_uuid = $1
        order by sequence`,
      [template.id],
    )
    expect(events.map((event) => event.operation)).toEqual(['create', 'link'])
  })

  it('edits with a version check and validates phases', async () => {
    const owner = await actor(OWNER)
    const { rows } = await owner.query<{ id: string; version: number }>(
      `select (t).id, (t).version from (
         select api.create_milestone_template($1, 'Assay validation',
           '[{"title":"Plan agreed","offsetDays":0,"phase":"Setup"}]'::jsonb,
           '["Setup"]'::jsonb) as t) s`,
      [WS],
    )
    const { id, version } = rows[0]!

    await expectDenied(
      owner.query(
        `select api.create_milestone_template($1, 'assay validation ',
           '[{"title":"x","offsetDays":0}]'::jsonb)`,
        [WS],
      ),
      '23505',
    )
    await expectDenied(
      owner.query(
        `select api.update_milestone_template($1, $2, p_milestones =>
           '[{"title":"x","offsetDays":3,"phase":"Missing"}]'::jsonb)`,
        [id, version],
      ),
      '22023',
    )

    const { rows: updated } = await owner.query<{
      version: number
      name: string
    }>(
      `select (t).version, (t).name from (
         select api.update_milestone_template($1, $2, p_name => 'Assay validation v2') as t) s`,
      [id, version],
    )
    expect(updated[0]).toEqual({
      version: version + 1,
      name: 'Assay validation v2',
    })

    await expectDenied(
      owner.query(
        `select api.update_milestone_template($1, $2, p_name => 'Stale')`,
        [id, version],
      ),
      'SB001',
    )

    await owner.query(`select api.delete_milestone_template($1)`, [id])
    const { rows: left } = await owner.query(
      `select 1 from api.milestone_templates where id = $1`,
      [id],
    )
    expect(left).toHaveLength(0)
  })

  it('keeps templates to their workspace and to writers', async () => {
    const viewer = await actor(VIEWER)
    await expectDenied(
      viewer.query(
        `select api.create_milestone_template($1, 'Viewer plan',
           '[{"title":"x","offsetDays":0}]'::jsonb)`,
        [WS],
      ),
      '42501',
    )

    const outsider = await actor(OUTSIDER, OTHER_WS)
    const { rows } = await outsider.query(
      `select id from api.milestone_templates where workspace_id = $1`,
      [WS],
    )
    expect(rows).toHaveLength(0)
  })
})
