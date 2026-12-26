import { sql } from 'drizzle-orm'

import { rechainAuditLog } from './design-clock-sweep'
import { DESIGN_CLOCK } from './design-dates'
import { PROCESS, daysBefore } from './design-operations'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

/** When the lab was set up: long before the first experiment. */
const LAB_OPENED = '2026-04-01T09:00:00+01:00'

/**
 * Anything later than this was stamped by the database while the seed ran. The
 * clock sweep draws the same line.
 */
const LOADED_AFTER = new Date(DESIGN_CLOCK.getTime() + 12 * 3_600_000)

/** The lab's furniture, which existed before any work was done in it. */
const SET_UP = [
  'calendar_resources',
  'clients',
  'folders',
  'instruments',
  'instrument_qualifications',
  'label_templates',
  'parsers',
  'project_access',
  'projects',
  'record_models',
  'storage_boxes',
  'storage_positions',
  'storage_racks',
  'storage_rooms',
  'storage_shelves',
  'storage_sites',
  'storage_units',
  'workspace_groups',
  'workspace_memberships',
  'workspaces',
] as const

/** Tables whose rows appear with the record that `via` names. */
const BORN_WITH_RECORD = [
  ['record_links', 'source_record_id'],
  ['sheet_instances', 'notebook_record_id'],
  ['file_objects', 'record_id'],
  ['record_aliases', 'record_id'],
] as const

/** Days before the design clock, then hours, for each stage a sample reached. */
const WORKFLOW_TIMES = {
  'SMP-2231': [
    [5, 6.1],
    [5, 6.5],
    [5, 7.6],
    [5, 9.4],
  ],
  'SMP-2235': [
    [9, 1],
    [8, 0],
    [6, 3],
    [5, 1],
  ],
  'SMP-2232': [
    [4, 1],
    [3, 2],
    [1, 5],
  ],
  'SMP-2190': [
    [5, 2],
    [3, 1],
  ],
  'SMP-2211': [[0, -1]],
  'SMP-2251': [
    [4, 1],
    [3, 1],
    [2, 4.7],
  ],
} satisfies Record<string, ReadonlyArray<readonly [number, number]>>

/** Rows each ELISA snapshot held, and when it was taken. */
const ELISA_SNAPSHOTS: ReadonlyArray<readonly [number, number, number]> = [
  [12, 7, 0],
  [24, 7, 2],
  [36, 6, 1],
  [48, 6, 4],
  [60, 5, 0],
  [60, 5, 1],
  [64, 4, 0],
  [64, 4, 2],
  [76, 3, 1],
  [82, 1, 6.4],
  [86, 0, -1.5],
  [90, 0, -1.2],
  [92, 0, -1],
  [94, 0, -0.8],
  [96, 0, -0.5],
]

/**
 * The database stamps `now()` on everything the seed creates, so a sample's
 * whole journey, a comment and its answer, and fifteen snapshots would all
 * carry the minute the demo was loaded. This puts them on the days the story
 * gives them. It runs once, before the sweep moves the lot up to today.
 */
export async function seedDesignEventDates(db: Db): Promise<void> {
  await db.execute(
    sql`create table if not exists internal.demo_event_dates (done_at timestamptz not null)`,
  )

  const done = await db.execute(
    sql`select 1 from internal.demo_event_dates limit 1`,
  )

  if (done.rows.length) return

  await datedSnapshots(db)
  await withoutTriggers(
    db,
    [
      ...SET_UP,
      ...BORN_WITH_RECORD.map(([table]) => table),
      'calendar_bookings',
      'comments',
      'records',
      'sample_events',
      'storage_movements',
    ],
    async () => {
      await setUpDates(db)
      await recordDates(db)
      await sampleDates(db)
      await commentDates(db)
    },
  )
  await auditDates(db)
  await db.execute(sql`insert into internal.demo_event_dates values (now())`)

  // The sweep chains the audit log again, but it does nothing on a pinned clock.
  if (process.env.SHEETBASE_NOW)
    await rechainAuditLog(db, DESIGN_CLOCK.toISOString())
}

async function withoutTriggers(
  db: Db,
  tables: readonly string[],
  run: () => Promise<void>,
): Promise<void> {
  const each = async (state: 'disable' | 'enable') => {
    for (const table of tables)
      await db.execute(
        sql`alter table api.${sql.identifier(table)} ${sql.raw(state)} trigger user`,
      )
  }

  await each('disable')

  try {
    await run()
  } finally {
    await each('enable')
  }
}

const loaded = (column: string) =>
  sql`${sql.raw(column)} > ${LOADED_AFTER.toISOString()}::timestamptz`

async function setUpDates(db: Db): Promise<void> {
  for (const table of SET_UP) {
    const columns = await db.execute<{ column_name: string }>(sql`
      select column_name from information_schema.columns
       where table_schema = 'api' and table_name = ${table}
         and column_name in ('created_at', 'updated_at')`)

    for (const { column_name: column } of columns.rows)
      await db.execute(sql`
        update api.${sql.identifier(table)}
           set ${sql.identifier(column)} = ${LAB_OPENED}::timestamptz
         where ${loaded(column)}`)
  }
}

async function recordDates(db: Db): Promise<void> {
  // A sample can't be older than its record.
  await db.execute(sql`
    update api.records r
       set created_at = coalesce(
             (select min(e.created_at) from api.sample_events e
               where e.record_id = r.id and not ${loaded('e.created_at')}),
             case when ${loaded('r.created_at')}
                  then ${daysBefore(6)}::timestamptz else r.created_at end)
     where r.workspace_id = ${PROCESS} and r.kind = 'sample'
       and (${loaded('r.created_at')}
            or exists (select 1 from api.sample_events e
                        where e.record_id = r.id and e.created_at < r.created_at))`)

  // Last touched some time in the past three days, not all in one minute.
  await db.execute(sql`
    update api.records r
       set updated_at = greatest(
             r.created_at,
             ${DESIGN_CLOCK.toISOString()}::timestamptz
               - make_interval(mins => abs(hashtext(r.identifier)) % 4320))
     where ${loaded('r.updated_at')}`)

  for (const [table, via] of BORN_WITH_RECORD)
    await db.execute(sql`
      update api.${sql.identifier(table)} t
         set created_at = r.created_at, updated_at = greatest(r.created_at, r.updated_at)
        from api.records r
       where r.id = t.${sql.identifier(via)} and ${loaded('t.created_at')}`)

  await db.execute(sql`
    update api.calendar_bookings
       set created_at = least(starts_at, ${DESIGN_CLOCK.toISOString()}::timestamptz) - interval '4 days',
           updated_at = least(starts_at, ${DESIGN_CLOCK.toISOString()}::timestamptz) - interval '4 days'
     where ${loaded('created_at')}`)
}

async function sampleDates(db: Db): Promise<void> {
  for (const table of ['sample_events', 'storage_movements'])
    await db.execute(sql`
      update api.${sql.identifier(table)} t
         set created_at = r.created_at + interval '20 minutes'
        from api.records r
       where r.id = t.record_id and ${loaded('t.created_at')}`)

  for (const [identifier, times] of Object.entries(WORKFLOW_TIMES)) {
    const at = times.map(([days, hours]) => daysBefore(days, hours))

    await db.execute(sql`
      with stamped as (
        select e.id, (${`{${at.join(',')}}`}::timestamptz[])[row_number() over (order by e.created_at, e.from_stage_name nulls first)] as at
          from api.sample_workflow_events e
          join api.records r on r.id = e.record_id
         where r.workspace_id = ${PROCESS} and r.identifier = ${identifier}
      )
      update api.sample_workflow_events e set created_at = s.at
        from stamped s where s.id = e.id and s.at is not null`)

    const last = at.at(-1)

    await db.execute(sql`
      update api.sample_workflow_runs w
         set due_at = w.due_at - (w.entered_at - ${last}::timestamptz),
             completed_at = case when w.completed_at is not null then ${last}::timestamptz end,
             entered_at = ${last}::timestamptz
        from api.records r
       where r.id = w.record_id and r.workspace_id = ${PROCESS}
         and r.identifier = ${identifier}`)
  }
}

async function commentDates(db: Db): Promise<void> {
  await db.execute(sql`
    with threads as (
      select c.id, c.record_id,
             ${DESIGN_CLOCK.toISOString()}::timestamptz
               - make_interval(days => 1 + 2 * (row_number() over (order by c.created_at desc))::int) as at
        from api.comments c
       where c.workspace_id = ${PROCESS} and c.parent_id is null and ${loaded('c.created_at')}
    )
    update api.comments c
       set created_at = t.at + case when c.id = t.id then interval '0' else interval '3 hours' end,
           updated_at = t.at + case when c.id = t.id then interval '0' else interval '3 hours' end,
           resolved_at = case when c.resolved_at is not null then t.at + interval '1 day' end
      from threads t
     where c.id = t.id or c.root_id = t.id`)
}

/** Takes rows out of a snapshot that were not recorded yet when it was made. */
async function leaveOut(
  db: Db,
  snapshot: string,
  rows: ReadonlyArray<{ row_id: string }>,
): Promise<void> {
  for (const table of [
    'dataset_version_flags',
    'dataset_cell_search',
    'dataset_version_values',
    'dataset_version_rows',
  ])
    await db.execute(sql`
      delete from api.${sql.identifier(table)}
       where dataset_version_id = ${snapshot}
         and row_id = any(${`{${rows.map((row) => row.row_id).join(',')}}`}::uuid[])`)
}

/** The snapshot made on a day of the Ambr run holds the readings up to that day. */
async function ambrDays(db: Db): Promise<void> {
  const snapshots = await db.execute<{ id: string; day: number }>(sql`
    select v.id, substring(v.label from '_day(\\d+)_')::int as day
      from api.dataset_versions v join api.datasets d on d.id = v.dataset_id
     where d.workspace_id = ${PROCESS} and d.display_id = 'DS-0298'
       and v.label ~ '_day\\d+_'`)

  for (const { id, day } of snapshots.rows) {
    const later = await db.execute<{ row_id: string }>(sql`
      select x.row_id
        from api.dataset_version_values x
        join api.dataset_versions v on v.id = x.dataset_version_id
        join api.dataset_schema_version_fields f
          on f.schema_version_id = v.schema_version_id and f.field_id = x.field_id and f.key = 'day'
       where v.id = ${id} and x.integer_value > ${day}`)

    await leaveOut(db, id, later.rows)
  }
}

async function datedSnapshots(db: Db): Promise<void> {
  const snapshots = await db.execute<{ id: string }>(sql`
    select v.id from api.dataset_versions v
      join api.datasets d on d.id = v.dataset_id
     where d.workspace_id = ${PROCESS} and d.display_id = 'DS-0311'
     order by v.created_at limit ${ELISA_SNAPSHOTS.length}`)

  await withoutTriggers(
    db,
    ['dataset_versions', 'dataset_version_rows', 'dataset_version_values'],
    async () => {
      for (const [index, { id }] of snapshots.rows.entries()) {
        const [rows, days, hours] = ELISA_SNAPSHOTS[index]

        const later = await db.execute<{ row_id: string }>(sql`
          select row_id from (
            select r.row_id, row_number() over (order by p.text_value, w.text_value, r.row_id) as place
              from api.dataset_version_rows r
              join api.datasets d on d.display_id = 'DS-0311' and d.workspace_id = ${PROCESS}
              left join api.dataset_schema_version_fields pf
                on pf.schema_version_id = d.schema_version_id and pf.key = 'plate'
              left join api.dataset_row_values p on p.row_id = r.row_id and p.field_id = pf.field_id
              left join api.dataset_schema_version_fields wf
                on wf.schema_version_id = d.schema_version_id and wf.key = 'well'
              left join api.dataset_row_values w on w.row_id = r.row_id and w.field_id = wf.field_id
             where r.dataset_version_id = ${id}) placed
           where place > ${rows}`)

        await leaveOut(db, id, later.rows)

        await db.execute(sql`
          update api.dataset_versions set created_at = ${daysBefore(days, hours)}::timestamptz
           where id = ${id}`)
      }

      await ambrDays(db)

      // One a day up to the last, so the latest snapshot is never a tie.
      await db.execute(sql`
        update api.dataset_versions v
           set created_at = least(d.updated_at, ${DESIGN_CLOCK.toISOString()}::timestamptz)
                              - later.snapshots * interval '1 day'
          from api.datasets d,
               (select id, row_number() over (partition by dataset_id order by created_at desc, id) - 1 as snapshots
                  from api.dataset_versions x where ${loaded('x.created_at')}) later
         where d.id = v.dataset_id and later.id = v.id`)
    },
  )
}

async function auditDates(db: Db): Promise<void> {
  await db.execute(sql`alter table api.change_events disable trigger user`)

  try {
    await db.execute(sql`
      update api.change_events e
         set created_at = case when e.operation in ('create', 'link')
                               then r.created_at else r.updated_at end
        from api.records r
       where r.id = e.record_id and ${loaded('e.created_at')}
         and e.entity_type not in ('signature', 'review_submission', 'revision')`)
    await db.execute(sql`
      update api.change_events
         set created_at = ${LAB_OPENED}::timestamptz
       where ${loaded('created_at')} and operation = 'create'
         and entity_type in ('storage_position', 'storage_box', 'project', 'project_access',
                             'record_model', 'record_field_definition',
                             'dataset_schema_definition', 'dataset_schema_version')`)
  } finally {
    await db.execute(sql`alter table api.change_events enable trigger user`)
  }
}

/**
 * Building the demo queues an email and a webhook call for every request,
 * review and comment in it. Nobody should be sent the lab's whole history, so
 * the queue starts empty; what happens in the demo from here on is sent.
 */
export async function emptyDesignOutbox(db: Db): Promise<void> {
  await db.execute(sql`
    delete from internal.email_deliveries
     where workspace_id = ${PROCESS} and status = 'pending'`)
  await db.execute(sql`
    delete from api.webhook_deliveries
     where workspace_id = ${PROCESS} and status = 'pending' and attempt = 0
       and ${loaded('created_at')}`)
  await db.execute(sql`
    update api.webhook_subscriptions s
       set reconciled_through_sequence = coalesce(
             (select max(e.sequence) from api.change_events e where e.workspace_id = s.workspace_id), 0)
     where s.workspace_id = ${PROCESS}`)
}
