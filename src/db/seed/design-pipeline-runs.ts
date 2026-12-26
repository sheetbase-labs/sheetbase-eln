import { and, eq, sql } from 'drizzle-orm'

import * as schema from '../schema'
import { PIPELINE_CONFIG_VERSION } from '#/lib/pipelines/config'
import { configFromView } from '#/lib/pipelines/config-view'
import { DESIGN_CLOCK, DESIGN_USER_IDS } from './design'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const PROCESS = '00000000-0000-4000-8000-000000000300'

const RUN = (n: number) =>
  `00000000-0000-4000-8000-0000000${(5000 + n).toString(16).padStart(5, '0')}`

async function versionOf(db: Db, displayId: string) {
  const rows = await db.execute<{ id: string }>(
    sql`select v.id from api.pipeline_definition_versions v
          join api.pipeline_definitions d on d.id = v.definition_id
         where d.workspace_id = ${PROCESS} and d.display_id = ${displayId}
         order by v.version desc limit 1`,
  )

  return rows.rows.at(0)?.id
}

async function history(
  db: Db,
  versionId: string,
  base: number,
  count: number,
  spacingMinutes: number,
  endsAt: Date,
) {
  for (let i = 0; i < count; i++) {
    const started = new Date(
      endsAt.getTime() - (count - i) * spacingMinutes * 60_000,
    )

    await db
      .insert(schema.pipelineRuns)
      .values({
        id: RUN(base + i),
        workspaceId: PROCESS,
        definitionVersionId: versionId,
        status: 'succeeded',
        actorUserId: DESIGN_USER_IDS.gareth,
        startedAt: started,
        finishedAt: new Date(started.getTime() + 40_000),
      })
      .onConflictDoNothing()
  }
}

export async function seedDesignPipelineRuns(db: Db) {
  await db.execute(
    sql`alter table api.pipeline_runs disable trigger prevent_pipeline_run_evidence_mutation`,
  )

  try {
    await writeRuns(db)
  } finally {
    await db.execute(
      sql`alter table api.pipeline_runs enable trigger prevent_pipeline_run_evidence_mutation`,
    )
  }
}

async function writeRuns(db: Db) {
  await db.execute(
    sql`with ranked as (
          select id, row_number() over (order by started_at) as n,
                 finished_at - started_at as took
            from api.pipeline_runs
           where workspace_id = ${PROCESS} and started_at > ${DESIGN_CLOCK.toISOString()}::timestamptz
        )
        update api.pipeline_runs r
           set started_at = ${DESIGN_CLOCK.toISOString()}::timestamptz - make_interval(mins => 600 - ranked.n::int * 10),
               finished_at = ${DESIGN_CLOCK.toISOString()}::timestamptz - make_interval(mins => 600 - ranked.n::int * 10) + coalesce(ranked.took, interval '40 seconds')
          from ranked where r.id = ranked.id`,
  )

  const full = await versionOf(db, 'PL-0014')

  if (full) {
    const auc = await db.execute<{ id: string; schema_version_id: string }>(
      sql`select id, schema_version_id from api.datasets
           where workspace_id = ${PROCESS} and display_id = 'DS-0290'`,
    )

    const traces = auc.rows.at(0)

    if (!traces) throw new Error('dataset DS-0290 missing')

    await db.execute(
      sql`update api.pipeline_definition_versions
             set configuration = ${JSON.stringify(
               configFromView({
                 configVersion: PIPELINE_CONFIG_VERSION,
                 mode: 'standard',
                 parameters: [],
                 inputs: [
                   { name: 'traces', required: true, datasetId: traces.id },
                 ],
                 transform: {
                   language: 'sql',
                   statement: 'SELECT sample, ratio FROM traces',
                 },
                 steps: [
                   {
                     name: 'drop_empty_cells',
                     language: 'sql',
                     statement:
                       'SELECT * FROM previous WHERE ratio IS NOT NULL',
                   },
                   {
                     name: 'average_repeat_traces',
                     language: 'sql',
                     statement:
                       'SELECT sample, round(avg(ratio), 1) AS ratio FROM previous GROUP BY sample',
                   },
                   {
                     name: 'sort_by_sample',
                     language: 'sql',
                     statement: 'SELECT * FROM previous ORDER BY sample',
                   },
                 ],
                 output: {
                   mode: 'create',
                   schemaVersionId: traces.schema_version_id,
                   datasetName: 'Full/empty ratio from AUC traces',
                   datasetLabel: 'pipeline output',
                   fieldMapping: null,
                 },
               }),
             )}::jsonb
           where id = ${full}`,
    )
    await history(
      db,
      full,
      0,
      21,
      24 * 60,
      new Date(DESIGN_CLOCK.getTime() - 60 * 60_000),
    )
    await db
      .update(schema.pipelineRuns)
      .set({
        errorCode: 'transform_failed',
        errorMessage:
          'Step 3 ran out of temporary storage (2 GB). Nothing was saved and no ELN actions ran. Temporary data was deleted.',
      })
      .where(eq(schema.pipelineRuns.id, '00000000-0000-4000-8000-000000000404'))
    await db
      .delete(schema.pipelineRunLogs)
      .where(
        eq(
          schema.pipelineRunLogs.runId,
          '00000000-0000-4000-8000-000000000404',
        ),
      )

    const lines: Array<[string, string, { step: string }?]> = [
      ['info', 'step 3: averaging 2,416 traces'],
      ['info', 'temporary storage 1.6 GB'],
      ['warning', 'temporary storage 2.0 GB · limit reached'],
      [
        'error',
        'could not extend temporary file: No space left on device',
        { step: 'average_repeat_traces' },
      ],
      ['info', 'run stopped · step 4 not started · temporary data deleted'],
    ]

    for (const [i, [level, message, detail]] of lines.entries()) {
      await db.insert(schema.pipelineRunLogs).values({
        workspaceId: PROCESS,
        runId: '00000000-0000-4000-8000-000000000404',
        sequence: i + 1,
        level,
        stage: level === 'error' ? 'step' : 'run',
        message,
        detail: detail ?? {},
        at: new Date(DESIGN_CLOCK.getTime() - 50 * 60_000 + i * 60_000),
      })
    }
  }

  const yieldVersion = await versionOf(db, 'PL-0007')

  if (yieldVersion)
    await history(
      db,
      yieldVersion,
      100,
      147,
      60,
      new Date(DESIGN_CLOCK.getTime() - 24 * 3_600_000),
    )

  const ambr = await versionOf(db, 'PL-0003')

  if (ambr) {
    await history(
      db,
      ambr,
      300,
      57,
      24 * 60,
      new Date(DESIGN_CLOCK.getTime() - 24 * 3_600_000),
    )
    const waitingId = RUN(900)
    const started = new Date(DESIGN_CLOCK.getTime() - 30 * 60_000)

    const existing = await db
      .select({ id: schema.pipelineRuns.id })
      .from(schema.pipelineRuns)
      .where(
        and(
          eq(schema.pipelineRuns.id, waitingId),
          eq(schema.pipelineRuns.workspaceId, PROCESS),
        ),
      )

    if (!existing.length) {
      await db.insert(schema.pipelineRuns).values({
        id: waitingId,
        workspaceId: PROCESS,
        definitionVersionId: ambr,
        status: 'waiting',
        actorUserId: DESIGN_USER_IDS.gareth,
        startedAt: started,
      })
      await db.insert(schema.pipelineRunPrompts).values({
        workspaceId: PROCESS,
        runId: waitingId,
        stepId: 'confirm_units',
        formSchema: {
          title: 'Confirm units for DS-0298',
          description:
            'This run is waiting for you. It found values without units and won’t guess them on its own.',
          fields: [
            { key: 'unit', label: 'Unit', type: 'text', required: true },
          ],
          proposal: {
            step: 'Confirm units',
            rows: [
              {
                Column: 'Glucose',
                Rows: 84,
                'Values seen': '2.2–3.4',
                'Suggested unit': 'g/L',
                Why: 'Range matches g/L on AMB-25-112',
              },
              {
                Column: 'Osmolality',
                Rows: 84,
                'Values seen': '278–318',
                'Suggested unit': 'mOsm/kg',
                Why: 'Header in the export: "Osmo (mOsm/kg)"',
              },
            ],
          },
        },
        askedUserIds: [DESIGN_USER_IDS.gareth],
        expiresAt: new Date(started.getTime() + 24 * 3_600_000),
        createdAt: started,
      })
    }
  }
}
