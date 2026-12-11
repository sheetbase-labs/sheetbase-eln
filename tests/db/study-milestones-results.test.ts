import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '17000000-0000-4000-8000-000000000001'
const WS_OTHER = '17000000-0000-4000-8000-000000000002'
const OWNER = 'study-ms-owner'
const OUTSIDER = 'study-ms-outsider'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(user: string, workspace: string) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await client.query(`select set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({
      sub: user,
      workspace_id: workspace,
      role: 'authenticated',
    }),
  ])

  return client
}

async function record(kind: string, identifier: string) {
  // SAFETY: the insert returns the one `id` column of the row it created.
  return (
    await migrator.query(
      `insert into api.records(workspace_id,kind,identifier,title,created_by_user_id)
       values ($1,$2,$3,$3,$4) returning id`,
      [WS, kind, identifier, OWNER],
    )
  ).rows[0].id as string
}

async function createStudy(owner: Client, title: string) {
  // SAFETY: create_study returns one row whose `id` column is a uuid string.
  return (
    await owner.query(
      `select id from api.create_study($1,$2,null,'A study','2026-08-01','2026-12-31','{}')`,
      [WS, title],
    )
  ).rows[0].id as string
}

async function experimentDataset(name: string) {
  const key = `sms_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`

  const schema = (
    await migrator.query(
      `insert into api.dataset_schema_definitions(workspace_id,key,name) values($1,$2,$3) returning id`,
      [WS, key, name],
    )
  ).rows[0]

  const version = (
    await migrator.query(
      `insert into api.dataset_schema_versions(schema_id,version) values($1,1) returning id`,
      [schema.id],
    )
  ).rows[0]

  const link = (
    await migrator.query(
      `insert into api.dataset_schema_version_fields(schema_version_id,field_id,key,label,logical_type,nullable,relationship,display_order)
       values ($1,gen_random_uuid(),'experiment','Experiment','reference',true,$2::jsonb,1) returning field_id`,
      [
        version.id,
        JSON.stringify({
          target: { kind: 'model', modelKey: 'experiment' },
          cardinality: 'one',
        }),
      ],
    )
  ).rows[0]

  const value = (
    await migrator.query(
      `insert into api.dataset_schema_version_fields(schema_version_id,field_id,key,label,logical_type,nullable,display_order)
       values ($1,gen_random_uuid(),'titre','Titre','decimal',true,2) returning field_id`,
      [version.id],
    )
  ).rows[0]

  await migrator.query(
    `update api.dataset_schema_versions set lifecycle='active', published_at=now() where id=$1`,
    [version.id],
  )

  const dataset = (
    await migrator.query(
      `insert into api.datasets(workspace_id,schema_version_id,name) values($1,$2,$3) returning id`,
      [WS, version.id, `${name} run`],
    )
  ).rows[0]

  // SAFETY: each id comes from a row this function inserted a few lines up.
  return {
    datasetId: dataset.id as string,
    linkFieldId: link.field_id as string,
    valueFieldId: value.field_id as string,
  }
}

async function addRow(
  owner: Client,
  dataset: Awaited<ReturnType<typeof experimentDataset>>,
  experiment: string,
  titre: number,
) {
  const revision = (
    await migrator.query(`select revision from api.datasets where id=$1`, [
      dataset.datasetId,
    ])
  ).rows[0].revision

  const rowId = crypto.randomUUID()

  await owner.query(`select api.commit_dataset_row_batch($1,$2,$3::jsonb,$4)`, [
    dataset.datasetId,
    revision,
    JSON.stringify([
      {
        operation: 'create',
        rowId,
        values: {
          [dataset.linkFieldId]: experiment,
          [dataset.valueFieldId]: titre,
        },
      },
    ]),
    `study-results-${rowId}`,
  ])
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values
      ($1,'Owner','study-ms-owner@test.invalid',true),
      ($2,'Outsider','study-ms-outsider@test.invalid',true)`,
    [OWNER, OUTSIDER],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'study-ms-a','Study MS A'),($2,'study-ms-b','Study MS B')`,
    [WS, WS_OTHER],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$3,'owner'),($2,$4,'owner')`,
    [WS, WS_OTHER, OWNER, OUTSIDER],
  )
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator.end()
})

describe('milestones filed under a study', () => {
  it('files a milestone under the study, with no project', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Milestone study')

    const task = (
      await owner.query(
        `select * from api.create_study_task(p_workspace_id=>$1,p_title=>'Runs finished',
           p_task_type=>'milestone',p_due_at=>'2026-11-01T00:00:00Z',p_study_record_id=>$2)`,
        [WS, study],
      )
    ).rows[0]

    expect(task.study_record_id).toBe(study)
    expect(task.project_id).toBeNull()
    expect(task.task_type).toBe('milestone')

    const listed = await owner.query(
      `select title from api.study_tasks where study_record_id=$1 and task_type='milestone'`,
      [study],
    )

    expect(listed.rows.map((row) => row.title)).toEqual(['Runs finished'])

    const risk = await owner.query(
      `select risk from api.milestone_risks where task_id=$1`,
      [task.id],
    )

    expect(risk.rows[0].risk).toBe('late')
  })

  it('marks it done and moves its date like any planner milestone', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Milestone edits')

    const task = (
      await owner.query(
        `select * from api.create_study_task(p_workspace_id=>$1,p_title=>'Report signed',
           p_task_type=>'milestone',p_due_at=>'2099-01-01T00:00:00Z',p_study_record_id=>$2)`,
        [WS, study],
      )
    ).rows[0]

    const moved = (
      await owner.query(
        `select * from api.move_study_task_due($1,$2,'2099-02-01T00:00:00Z','Waiting on the lab',false)`,
        [task.id, task.metadata_version],
      )
    ).rows[0]

    expect(new Date(moved.due_at).toISOString()).toBe(
      '2099-02-01T00:00:00.000Z',
    )

    const done = (
      await owner.query(
        `select * from api.edit_study_task(p_task_id=>$1,p_status=>'completed',p_expected_metadata_version=>$2)`,
        [task.id, moved.metadata_version],
      )
    ).rows[0]

    expect(done.status).toBe('completed')
    expect(done.study_record_id).toBe(study)
  })

  it('refuses a record that is not a study', async () => {
    const owner = await actor(OWNER, WS)
    const experiment = await record('experiment', 'EXP-MS01')

    await expect(
      owner.query(
        `select * from api.create_study_task(p_workspace_id=>$1,p_title=>'Nope',
           p_task_type=>'milestone',p_due_at=>'2099-01-01T00:00:00Z',p_study_record_id=>$2)`,
        [WS, experiment],
      ),
    ).rejects.toThrow(/study not found/)
  })

  it('refuses a study in another workspace', async () => {
    const outsider = await actor(OUTSIDER, WS_OTHER)
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Not yours')

    await expect(
      outsider.query(
        `select * from api.create_study_task(p_workspace_id=>$1,p_title=>'Nope',
           p_task_type=>'milestone',p_due_at=>'2099-01-01T00:00:00Z',p_study_record_id=>$2)`,
        [WS_OTHER, study],
      ),
    ).rejects.toThrow()
  })

  it('still files a project task without a study', async () => {
    const owner = await actor(OWNER, WS)

    const task = (
      await owner.query(
        `select * from api.create_study_task(p_workspace_id=>$1,p_title=>'Plain',
           p_task_type=>'milestone',p_due_at=>'2099-01-01T00:00:00Z')`,
        [WS],
      )
    ).rows[0]

    expect(task.study_record_id).toBeNull()
  })
})

describe('every result of a study', () => {
  it('rolls up the results of its experiments, with a count for each', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Results study')
    const first = await record('experiment', 'EXP-MS10')
    const second = await record('experiment', 'EXP-MS11')
    const quiet = await record('experiment', 'EXP-MS12')
    const outside = await record('experiment', 'EXP-MS13')
    const titre = await experimentDataset('Titre by experiment')

    for (const experiment of [first, second, quiet])
      await owner.query(`select api.link_study_experiment($1,$2)`, [
        study,
        experiment,
      ])

    await addRow(owner, titre, first, 1.5)
    await addRow(owner, titre, first, 1.7)
    await addRow(owner, titre, second, 2.1)
    await addRow(owner, titre, outside, 9.9)

    const result = (
      await owner.query(`select api.study_results($1) r`, [study])
    ).rows[0].r

    expect(result.total).toBe(3)

    expect(
      result.experiments.map(
        (item: { identifier: string; total: number }) =>
          `${item.identifier}:${item.total}`,
      ),
    ).toEqual(['EXP-MS10:2', 'EXP-MS11:1', 'EXP-MS12:0'])

    expect(
      result.rows
        .map(
          (row: { experimentIdentifier: string }) => row.experimentIdentifier,
        )
        .sort(),
    ).toEqual(['EXP-MS10', 'EXP-MS10', 'EXP-MS11'])

    expect(result.rows[0]).toEqual(
      expect.objectContaining({
        tableName: 'Titre by experiment',
        source: 'live',
        experimentId: expect.any(String),
      }),
    )
  })

  it('returns nothing for a study with no experiments', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Empty study')

    const result = (
      await owner.query(`select api.study_results($1) r`, [study])
    ).rows[0].r

    expect(result).toEqual({ total: 0, experiments: [], rows: [] })
  })

  it('limits the rows but still counts them all', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Limited study')
    const experiment = await record('experiment', 'EXP-MS20')
    const titre = await experimentDataset('Limited titre')

    await owner.query(`select api.link_study_experiment($1,$2)`, [
      study,
      experiment,
    ])

    for (const value of [1, 2, 3]) await addRow(owner, titre, experiment, value)

    const result = (
      await owner.query(`select api.study_results($1,false,2) r`, [study])
    ).rows[0].r

    expect(result.total).toBe(3)
    expect(result.experiments[0].total).toBe(3)
    expect(result.rows).toHaveLength(2)
  })

  it('refuses a window that is out of range and a record that is not a study', async () => {
    const owner = await actor(OWNER, WS)
    const study = await createStudy(owner, 'Window study')
    const experiment = await record('experiment', 'EXP-MS30')

    await expect(
      owner.query(`select api.study_results($1,false,0)`, [study]),
    ).rejects.toThrow(/invalid results window/)

    await expect(
      owner.query(`select api.study_results($1)`, [experiment]),
    ).rejects.toThrow(/study denied/)
  })

  it('refuses someone outside the workspace', async () => {
    const owner = await actor(OWNER, WS)
    const outsider = await actor(OUTSIDER, WS_OTHER)
    const study = await createStudy(owner, 'Private study')

    await expect(
      outsider.query(`select api.study_results($1)`, [study]),
    ).rejects.toThrow()
  })
})
