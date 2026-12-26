import type { Client } from 'pg'
import { expect } from 'vitest'

import { DESIGN_USER_IDS, DESIGN_WORKSPACE_IDS } from '#/db/seed/design'

const WORKSPACE = DESIGN_WORKSPACE_IDS.processDevelopment
const GARETH = DESIGN_USER_IDS.gareth

interface Action {
  name: string
  /** One row for each time the action is tried: its label, who acts, and the values. */
  over: string
  run: string
  /** Refusals that a real rule of the lab makes, not a fault in the data. */
  allow?: RegExp
}

/** What a person visiting the demo does first. Each is tried and rolled back. */
const ACTIONS: readonly Action[] = [
  {
    name: 'receive a shipment',
    over: `select counterparty as label, null as actor, array[id::text] as args
             from api.shipments where status = 'in_transit'`,
    run: `select api.receive_shipment($1::uuid,'[]'::jsonb,'Arrived cold')`,
  },
  {
    name: 'approve a proposal',
    over: `select display_id as label, null as actor, array[id::text, revision::text] as args
             from api.agent_operation_proposals where status = 'pending'`,
    run: `select api.decide_agent_operation($1::uuid,$2::integer,'approve','Agreed')`,
    allow: /electronic signature/,
  },
  {
    name: 'use a sample',
    over: `select identifier as label, null as actor, array[id::text, metadata_version::text] as args
             from api.records where kind = 'sample' and status = 'available'`,
    run: `select api.consume_sample($1::uuid,0.1,$2::integer)`,
  },
  {
    name: 'approve a review',
    over: `select r.identifier as label, s.assigned_reviewer_user_ids[1] as actor,
                  array[s.id::text, s.state, v.integrity_digest] as args
             from api.review_submissions s
             join api.records r on r.id = s.record_id
             join api.revisions v on v.id = s.revision_id
             join api.projects p on p.id = r.project_id
            where s.state in ('submitted', 'in_review') and p.archived_at is null`,
    // The live demo signs off what is left in archived projects as it loads.
    run: `select api.approve_review($1::uuid,'Reads well',$2,$3)`,
  },
  {
    name: 'make a report',
    over: `select title as label, null as actor, array[workspace_id::text, id::text] as args
             from api.report_definitions`,
    run: `select api.generate_report($1::uuid,$2::uuid,'html')`,
    // Reports of a project Gareth can only read.
    allow: /Object access denied/,
  },
  {
    name: 'finish a stocktake',
    over: `select scope_name as label, null as actor, array[id::text] as args
             from api.stocktakes where status = 'open'`,
    run: `select api.complete_stocktake($1::uuid)`,
  },
  {
    name: 'decide a request',
    over: `select identifier as label, null as actor, array[id::text] as args
             from api.records where kind = 'analysis_request' and status in ('requested', 'accepted')`,
    run: `select api.decide_request($1::uuid,'completed','Done')`,
  },
]

/** Rows that would make the demo contradict itself. Each query must find none. */
const CONTRADICTIONS: ReadonlyArray<readonly [string, string]> = [
  [
    'an available sample with nothing left',
    `select identifier from api.records
      where kind = 'sample' and status = 'available' and properties->>'quantity' = '0'`,
  ],
  [
    'an imported file without its contents',
    `select f.filename from api.dataset_import_files f
      left join internal.file_blobs b
        on b.storage_key = f.storage_key and b.checksum = f.checksum and b.byte_size = f.byte_size
      where b.storage_key is null`,
  ],
  [
    'a record made in the future',
    `select identifier from api.records where created_at > now()`,
  ],
  [
    'a part finished before it opened',
    `select title from api.experiment_parts where completed_at < opened_at`,
  ],
  [
    'a milestone condition met by a record nobody approved',
    `select d.name from api.study_deliverables d
       join api.records r on d.name = r.identifier || ' approved'
      where (d.status = 'delivered') is distinct from
            (r.status = 'approved' or exists (
              select 1 from api.review_submissions s
               where s.record_id = r.id and s.state = 'approved'))`,
  ],
  [
    'a finished milestone with an open condition',
    `select t.title || ': ' || d.name from api.study_tasks t
       join api.study_deliverables d on d.task_id = t.id
      where t.status = 'completed' and d.status <> 'delivered'`,
  ],
  [
    'a complete project with an open milestone',
    `select p.display_id || ': ' || t.title from api.projects p
       join api.study_tasks t on t.project_id = p.id
      where p.status = 'complete' and t.task_type = 'milestone' and t.status <> 'completed'`,
  ],
  [
    'two snapshots of a dataset made at once, so neither is the latest',
    `select d.display_id from api.dataset_versions v
       join api.datasets d on d.id = v.dataset_id
      group by d.id, d.display_id, v.created_at having count(*) > 1`,
  ],
  [
    'an email the load would send',
    `select id::text from internal.email_deliveries where status = 'pending'`,
  ],
]

/** Areas of the app the demo has to show something in. Add new ones here. */
const SHOWN: ReadonlyArray<readonly [string, string]> = [
  [
    'calculated fields',
    `select 1 from api.record_field_definitions where validation ? 'formula'`,
  ],
  ['charts in notebooks', `select 1 from api.blocks where type = 'chart'`],
  ['code cells', `select 1 from api.blocks where type = 'code_cell'`],
  [
    'comparisons in reports',
    `select 1 from api.report_sections where source_type = 'comparison'`,
  ],
  ['custom roles', `select 1 from api.custom_roles`],
  ['data checks', `select 1 from api.data_contract_runs`],
  [
    'experiment parts',
    `select 1 from api.experiment_parts where opens_when is not null`,
  ],
  ['milestone templates', `select 1 from api.milestone_templates`],
  ['plate plans', `select 1 from api.plate_designs`],
  ['plate worklists', `select 1 from api.plate_worklists`],
  [
    'protocol changes with a reason',
    `select 1 from api.protocol_deviations where reason is not null`,
  ],
  [
    'repeating work',
    `select 1 from api.recurring_schedules where status = 'active'`,
  ],
  [
    'samples not put away',
    `select 1 from api.records
      where kind = 'sample' and status = 'available'
        and coalesce(properties->>'storageLocation', '') = ''`,
  ],
  ['shared term lists', `select 1 from api.term_lists`],
]

async function refusals(actor: Client, migrator: Client, action: Action) {
  const { rows } = await migrator.query<{
    label: string
    actor: string | null
    args: string[]
  }>(`select * from (${action.over}) tried order by label`)

  expect(rows.length, `nothing to try: ${action.name}`).toBeGreaterThan(0)

  const refused: string[] = []

  for (const row of rows) {
    await actor.query('begin')

    try {
      await actor.query(`select set_config('request.jwt.claims',$1,true)`, [
        JSON.stringify({
          sub: row.actor ?? GARETH,
          workspace_id: WORKSPACE,
          role: 'authenticated',
          session_id: 'demo-check',
        }),
      ])
      await actor.query(action.run, row.args)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)

      if (!action.allow?.test(reason))
        refused.push(`${action.name}, ${row.label}: ${reason}`)
    } finally {
      await actor.query('rollback')
    }
  }

  return refused
}

/**
 * The demo is only up to date while its data can be used. When the app gains a
 * rule or a column, a seeded record that no longer fits it fails here rather
 * than in front of a visitor.
 */
export async function expectDemoWorks(
  actor: Client,
  migrator: Client,
): Promise<void> {
  const wrong: string[] = []

  for (const action of ACTIONS)
    wrong.push(...(await refusals(actor, migrator, action)))

  for (const [what, query] of CONTRADICTIONS) {
    const { rows } = await migrator.query({ text: query, rowMode: 'array' })
    wrong.push(...rows.map(([found]) => `${what}: ${found}`))
  }

  for (const [what, query] of SHOWN) {
    const { rowCount } = await migrator.query(`${query} limit 1`)

    if (!rowCount) wrong.push(`the demo shows no ${what}`)
  }

  expect(wrong).toEqual([])
}
