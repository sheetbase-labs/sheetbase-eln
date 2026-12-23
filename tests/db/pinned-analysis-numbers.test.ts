// @vitest-environment node
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { ensureSessions, migratorUrl, prepareTestDatabase } from './helpers'
import { CHART_ROW_ID_KEY } from '#/lib/visualisation-pipeline'
import { analysisResultsToRecord } from '#/lib/frozen-sheet-analysis'
import {
  loadFrozenRevision,
  recordAnalysisResults,
} from '#/lib/revision-analysis-results.server'

const WS = crypto.randomUUID()
const PROJECT = crypto.randomUUID()
const USER = `pin-owner-${crypto.randomUUID().slice(0, 8)}`

let migrator: Client
let experimentId = ''
let revisionId = ''
let submissionId = ''
let blockId = ''
let curveInputs = { datasetId: '', fieldId: '', doseId: '' }
let pinnedBefore: Awaited<ReturnType<typeof loadFrozenRevision>> = null

async function dataset() {
  const schema = await migrator.query(
    `INSERT INTO api.dataset_schema_definitions(workspace_id,key,name,lifecycle)
     VALUES ($1,$2,'Pinned readings','active') RETURNING id`,
    [WS, `pin_${Date.now()}`],
  )
  const version = await migrator.query(
    `INSERT INTO api.dataset_schema_versions(schema_id,"version",lifecycle)
     VALUES ($1,1,'draft') RETURNING id`,
    [schema.rows[0].id],
  )
  const field = await migrator.query(
    `INSERT INTO api.dataset_schema_version_fields
       (schema_version_id,field_id,key,label,logical_type,display_order)
     VALUES ($1,gen_random_uuid(),'recovery','Recovery','decimal',1) RETURNING field_id`,
    [version.rows[0].id],
  )
  const dose = await migrator.query(
    `INSERT INTO api.dataset_schema_version_fields
       (schema_version_id,field_id,key,label,logical_type,display_order)
     VALUES ($1,gen_random_uuid(),'dose','Dose','decimal',2) RETURNING field_id`,
    [version.rows[0].id],
  )
  await migrator.query(
    `UPDATE api.dataset_schema_versions SET lifecycle='active' WHERE id=$1`,
    [version.rows[0].id],
  )
  const ds = await migrator.query(
    `INSERT INTO api.datasets(workspace_id,schema_version_id,name)
     VALUES ($1,$2,'Pinned readings') RETURNING id`,
    [WS, version.rows[0].id],
  )

  for (const [dosage, value] of [
    [0.1, 1],
    [1, 3],
    [10, 5],
  ]) {
    const row = await migrator.query(
      `INSERT INTO api.dataset_rows(dataset_id,workspace_id) VALUES ($1,$2) RETURNING id`,
      [ds.rows[0].id, WS],
    )
    await migrator.query(
      `INSERT INTO api.dataset_row_values(row_id,field_id,numeric_value) VALUES ($1,$2,$3)`,
      [row.rows[0].id, field.rows[0].field_id, value],
    )
    await migrator.query(
      `INSERT INTO api.dataset_row_values(row_id,field_id,numeric_value) VALUES ($1,$2,$3)`,
      [row.rows[0].id, dose.rows[0].field_id, dosage],
    )
  }

  return {
    datasetId: ds.rows[0].id as string,
    fieldId: field.rows[0].field_id as string,
    doseId: dose.rows[0].field_id as string,
  }
}

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified")
     VALUES ('${USER}','Pin Owner','pin-owner@sheetbase.test',true)`,
  )
  await migrator.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ('${WS}','pin-numbers','Pin numbers')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ('${WS}','${USER}','owner')`,
  )
  await ensureSessions(migrator, [USER])
  await migrator.query(
    `INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id)
     VALUES ('${PROJECT}','${WS}','pin-numbers','Pin numbers','${USER}')`,
  )
  await migrator.query(
    `INSERT INTO internal.session(id,token,"userId","expiresAt")
     VALUES ('pin-session','pin-session',$1,now()+interval '1 hour') ON CONFLICT (id) DO NOTHING`,
    [USER],
  )
  await migrator.query(`SELECT set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({
      role: 'authenticated',
      sub: USER,
      workspace_id: WS,
      session_id: 'pin-session',
    }),
  ])

  const record = await migrator.query(
    `SELECT * FROM api.create_record($1::uuid,'experiment','Pinned numbers','draft',ARRAY[]::text[],'{}'::jsonb)`,
    [PROJECT],
  )
  experimentId = record.rows[0].id

  const { datasetId, fieldId, doseId } = await dataset()
  curveInputs = { datasetId, fieldId, doseId }

  const definition = await migrator.query(
    `INSERT INTO api.analysis_definitions(workspace_id,owner_user_id,name,definition,source_revisions)
     VALUES ($1,$2,'Mean recovery',$3::jsonb,'[]'::jsonb) RETURNING id`,
    [
      WS,
      USER,
      JSON.stringify({
        definitionVersion: 1,
        kind: 'descriptive',
        datasets: [{ datasetId }],
        value: { fieldId },
      }),
    ],
  )

  const block = await migrator.query(
    `INSERT INTO api.blocks(record_id,type,payload,"order",created_by_user_id)
     VALUES ($1,'analysis',$2::jsonb,1,$3) RETURNING *`,
    [
      experimentId,
      JSON.stringify({
        title: 'Mean recovery',
        definitionId: definition.rows[0].id,
        frozen: null,
      }),
      USER,
    ],
  )
  blockId = block.rows[0].id

  const frozen = await migrator.query(
    `SELECT * FROM api.freeze_analysis_block($1,$2)`,
    [blockId, block.rows[0].version],
  )

  const canonical = JSON.stringify({
    formatVersion: 1,
    record: {},
    blocks: [
      { id: blockId, type: 'analysis', payload: frozen.rows[0].payload },
    ],
    links: [],
    scientificTables: [],
    formulas: [],
    files: [],
  })

  const digest = await migrator.query(
    `SELECT internal.revision_integrity_digest($1::jsonb) AS d`,
    [canonical],
  )
  revisionId = crypto.randomUUID()
  await migrator.query(
    `INSERT INTO api.revisions(id,record_id,workspace_id,structure_version,metadata_version,
        metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest)
     VALUES ($1,$2,$3,1,1,'{}'::jsonb,'[]'::jsonb,$4::jsonb,'submit','${USER}',$5)`,
    [revisionId, experimentId, WS, canonical, digest.rows[0].d],
  )

  const submission = await migrator.query(
    `INSERT INTO api.review_submissions(workspace_id,record_id,revision_id,workflow_definition_key,
        workflow_definition_version,assigned_reviewer_user_ids,submitted_by_user_id,
        submitted_session_id,submitted_role,submitted_at,idempotency_key)
     VALUES($1,$2,$3,'default-scientific-review',1,array['${USER}'],'${USER}','pin-session','author',now(),'pin-1')
     RETURNING id`,
    [WS, experimentId, revisionId],
  )
  submissionId = submission.rows[0].id
})

afterAll(async () => {
  await migrator?.end()
})

function sign() {
  return migrator.query(
    `SELECT internal.record_revision_signature($1,'${USER}','pin-session','reviewed','Pin Owner')`,
    [submissionId],
  )
}

async function storedMean() {
  const { rows } = await migrator.query<{ result: string }>(
    `SELECT result::text FROM api.revision_analysis_results WHERE revision_id=$1`,
    [revisionId],
  )

  return rows[0]?.result ?? ''
}

describe('numbers of an analysis pinned to a dataset version', () => {
  it('cannot be signed before the numbers are stored', async () => {
    await expect(sign()).rejects.toMatchObject({ code: 'SB094' })
  })

  it('are worked out on the server from the pinned rows, stored, and then signable', async () => {
    const frozen = await loadFrozenRevision(migratorUrl(), USER, revisionId)

    pinnedBefore = frozen

    expect(frozen?.pinned?.get(blockId)).toMatchObject({
      ok: true,
      totalCount: 3,
    })

    const results = analysisResultsToRecord(
      frozen?.blocks ?? [],
      frozen?.evidence ?? [],
      new Set(frozen?.recordedBlockIds),
      frozen?.pinned,
    )

    expect(results).toEqual([
      expect.objectContaining({ blockId, status: 'computed' }),
    ])
    await expect(
      recordAnalysisResults(migratorUrl(), USER, revisionId, results),
    ).resolves.toBe(1)
    expect(await storedMean()).toContain('"mean": 3')
    await expect(sign()).resolves.toBeTruthy()
  })

  it('stay as signed when the code that works them out changes', async () => {
    const before = await storedMean()
    const frozen = pinnedBefore

    // Stand-in for changed fitting code: the same block, a different answer.
    const pinned = frozen?.pinned?.get(blockId)

    const rows = pinned?.ok
      ? pinned.rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              key === CHART_ROW_ID_KEY ? value : 99,
            ]),
          ),
        )
      : []

    const changed = analysisResultsToRecord(
      frozen?.blocks ?? [],
      [],
      new Set(),
      new Map([
        [blockId, { ok: true as const, rows, flags: [], totalCount: 3 }],
      ]),
    )

    expect(JSON.stringify(changed)).toContain('"mean":99')
    expect(JSON.stringify(changed)).not.toEqual(before)
    await expect(
      recordAnalysisResults(migratorUrl(), USER, revisionId, changed),
    ).resolves.toBe(0)
    expect(await storedMean()).toBe(before)
  })
})

describe('freezing a curve analysis', () => {
  it('keeps the dose and response columns, so the curve can be reproduced', async () => {
    const definition = await migrator.query(
      `INSERT INTO api.analysis_definitions(workspace_id,owner_user_id,name,definition,source_revisions)
       VALUES ($1,$2,'Recovery curve',$3::jsonb,'[]'::jsonb) RETURNING id`,
      [
        WS,
        USER,
        JSON.stringify({
          definitionVersion: 1,
          kind: 'curve',
          model: 'michaelis_menten',
          datasets: [{ datasetId: curveInputs.datasetId }],
          dose: { fieldId: curveInputs.doseId },
          response: { fieldId: curveInputs.fieldId },
        }),
      ],
    )

    const block = await migrator.query(
      `INSERT INTO api.blocks(record_id,type,payload,"order",created_by_user_id)
       VALUES ($1,'analysis',$2::jsonb,2,$3) RETURNING *`,
      [
        experimentId,
        JSON.stringify({
          title: 'Recovery curve',
          definitionId: definition.rows[0].id,
          frozen: null,
        }),
        USER,
      ],
    )

    const frozen = await migrator.query(
      `SELECT * FROM api.freeze_analysis_block($1,$2)`,
      [block.rows[0].id, block.rows[0].version],
    )

    const labels = frozen.rows[0].payload.frozen.columns.map(
      (column: { label: string }) => column.label,
    )

    expect(labels.sort()).toEqual(['Dose', 'Recovery'])
  })
})
