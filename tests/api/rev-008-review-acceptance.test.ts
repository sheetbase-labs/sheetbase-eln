import { createHmac } from 'node:crypto'
import { config } from 'dotenv'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import * as dbSchema from '#/db/schema'
import { createAuth } from '#/lib/auth'
import { handleProxyRequest } from '#/lib/postgrest-proxy'
import { mintPostgrestToken } from '#/lib/postgrest-token'
import { toCanonicalEnvelope } from '#/lib/review-workspace'
import { diffRevisionEnvelopes } from '#/lib/revision-diff'
import type { RevisionWire } from '#/lib/notebook-data'
import { sheetEvidenceFromRevisionRows } from '#/lib/sheet-evidence'
import { fetchComposedSheetRows } from '#/lib/sheet-composition-data'
import { calculateSheetSnapshot } from '#/lib/sheet-calculation.server'
import { sheetInstanceFromWire } from '#/lib/sheet-instance-data'
import { reviewWorkspaceDataClient } from '#/lib/review-workspace'
import { handleSignatureStepUp } from '#/lib/signature-step-up.server'

config({ path: ['.env.local', '.env'] })

const WS = '6d000000-0000-4000-8000-0000000008aa'
const PROJECT = '6d000000-0000-4000-8000-0000000008ab'
const OWNER = 'rev-008-owner'
const REVIEWER = 'rev-008-reviewer'
const REVIEWER_NAME = 'Review Eight'
const OWNER_SESSION = 'rev-008-owner-session'
const REVIEWER_SESSION = 'rev-008-reviewer-session'
const REVIEWER_PASSWORD = 'rev-008-fixture-signing-password'
const SECRET = process.env.PGRST_JWT_SECRET ?? ''
const UPSTREAM = process.env.POSTGREST_URL ?? 'http://localhost:3001'

let admin: Client
let signingDatabase: ReturnType<typeof drizzle<typeof dbSchema>>
let authentication: ReturnType<typeof createAuth>

let sample: { id: string }
let protocol: { id: string; structure_version: number }
let experiment: { id: string; structure_version: number; identifier: string }
let richBlock: { id: string; version: number }
let dataset: { id: string; revision: number }
let sheetInstance: ReturnType<typeof sheetInstanceFromWire>
let sheetBlockId: string
let cols: { time: string; titer: string; condition: string }
let r1: {
  revisionId: string
  submissionId: string
  digest: string
  snapshot: unknown
}
let r2: { revisionId: string; submissionId: string; digest: string }
let commentId: string
let signatureId: string

function proxy(
  path: string,
  userId: string,
  sessionId: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers)
  return handleProxyRequest(
    new Request(`http://sheetbase.test/api/db/${path}`, { ...init, headers }),
    path.split('?')[0],
    {
      getSession: async () => ({
        user: { id: userId },
        session: { id: sessionId },
      }),
      getWorkspaceForUser: async () => ({ id: WS }),
      mintToken: (input: any) => mintPostgrestToken(SECRET, input),
      resolveExternalToken: () => Promise.resolve(null),
      upstreamBaseUrl: UPSTREAM,
    },
  )
}

async function rpc(name: string, user: string, session: string, body: unknown) {
  return proxy(`rpc/${name}`, user, session, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function asOwner(name: string, body: unknown) {
  return rpc(name, OWNER, OWNER_SESSION, body)
}
async function asReviewer(name: string, body: unknown) {
  return rpc(name, REVIEWER, REVIEWER_SESSION, body)
}

function reviewerSessionHeaders(): Headers {
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
    .update(REVIEWER_SESSION, 'utf8')
    .digest('base64')
  return new Headers({
    cookie: `__Secure-better-auth.session_token=${encodeURIComponent(`${REVIEWER_SESSION}.${signature}`)}`,
    'content-type': 'application/json',
    origin: new URL(process.env.BETTER_AUTH_URL!).origin,
  })
}

const signingGrantSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.iso.datetime({ offset: true }),
  authMethod: z.literal('password'),
})

async function signingGrant(purpose: 'certify' | 'practice' | 'sign') {
  const startedAt = Date.now()
  const response = await handleSignatureStepUp(
    new Request(`${process.env.BETTER_AUTH_URL}/api/signatures/step-up`, {
      method: 'POST',
      headers: reviewerSessionHeaders(),
      body: JSON.stringify({
        purpose,
        workspaceId: WS,
        password: REVIEWER_PASSWORD,
        ...(purpose === 'sign'
          ? {
              submissionId: r2.submissionId,
              revisionDigest: r2.digest,
              signatureMeaning: 'reviewed-and-approved',
            }
          : {}),
      }),
    }),
    { database: signingDatabase, authentication },
  )
  expect(response.status, await response.clone().text()).toBe(200)
  const result = signingGrantSchema.parse(await response.json())
  expect(Date.parse(result.expiresAt)).toBeGreaterThan(startedAt + 240_000)
  expect(Date.parse(result.expiresAt)).toBeLessThanOrEqual(Date.now() + 300_000)
  return result
}

async function createRecord(
  user: string,
  session: string,
  kind: string,
  title: string,
  status = 'draft',
  properties: Record<string, unknown> = {},
  customFields: Record<string, unknown> = {},
) {
  const res = await rpc('create_model_record', user, session, {
    p_project_id: PROJECT,
    p_kind: kind,
    p_title: title,
    p_status: status,
    p_tags: [],
    p_properties: properties,
    p_custom_fields: customFields,
  })
  expect(res.status, await res.clone().text()).toBe(200)
  const record = await res.json()
  expect(record.custom_fields).toEqual(customFields)
  expect(record.properties).toEqual(properties)
  return record
}

async function insertBlock(
  user: string,
  session: string,
  record: { id: string; structure_version: number },
  type: string,
  payload: unknown,
) {
  const res = await rpc('insert_block', user, session, {
    p_record_id: record.id,
    p_type: type,
    p_payload: payload,
    p_payload_schema_version: 1,
    p_expected_structure_version: record.structure_version,
  })
  expect(res.status).toBe(200)
  return res.json()
}

async function getRows(time?: number) {
  const res = await proxy(
    `dataset_rows?dataset_id=eq.${dataset.id}`,
    OWNER,
    OWNER_SESSION,
  )
  expect(res.status).toBe(200)
  const rows: Array<{ id: string; revision: number }> = await res.json()
  const valuesRes = await proxy(
    `dataset_row_values?row_id=in.(${rows.map((row) => row.id).join(',')})`,
    OWNER,
    OWNER_SESSION,
  )
  expect(valuesRes.status).toBe(200)
  const values: Array<{
    row_id: string
    field_id: string
    numeric_value: number | string | null
    text_value: string | null
  }> = await valuesRes.json()
  return rows
    .map((row) => ({
      ...row,
      ...Object.fromEntries(
        values
          .filter((value) => value.row_id === row.id)
          .map((value) => [
            value.field_id,
            value.numeric_value !== null
              ? Number(value.numeric_value)
              : value.text_value,
          ]),
      ),
    }))
    .filter((row) => time === undefined || row[cols.time] === time)
}

async function commitRows(rows: Array<Record<string, unknown>>) {
  const read = await proxy(`datasets?id=eq.${dataset.id}`, OWNER, OWNER_SESSION)
  expect(read.status).toBe(200)
  const [current] = await read.json()
  return asOwner('commit_dataset_row_batch', {
    p_dataset_id: dataset.id,
    p_expected_dataset_revision: Number(current.revision),
    p_idempotency_key: crypto.randomUUID(),
    p_rows: rows,
  })
}

async function canonicalRevision(row: RevisionWire) {
  const res = await proxy(
    `revision_sheet_evidence?revision_id=eq.${row.id}`,
    OWNER,
    OWNER_SESSION,
  )
  expect(res.status).toBe(200)
  return toCanonicalEnvelope({
    ...row,
    frozenSheetEvidence: [
      ...sheetEvidenceFromRevisionRows(await res.json()).values(),
    ],
  })
}

function richTextDoc(text: string) {
  return {
    doc: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    },
  }
}

beforeAll(async () => {
  if (!SECRET) throw new Error('PGRST_JWT_SECRET is required for API tests.')
  admin = new Client({
    connectionString:
      process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL,
  })
  await admin.connect()

  await admin.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified") VALUES
      ($1,$2,'rev-008-owner@test.invalid',true),
      ($3,$4,'rev-008-reviewer@test.invalid',true)`,
    [OWNER, 'Owner Eight', REVIEWER, REVIEWER_NAME],
  )
  await admin.query(
    `INSERT INTO internal."session"(id,"expiresAt",token,"userId") VALUES
      ($1, now() + interval '30 days', $1, $2),
      ($3, now() + interval '30 days', $3, $4)`,
    [OWNER_SESSION, OWNER, REVIEWER_SESSION, REVIEWER],
  )
  await admin.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'rev-008','REV 008')`,
    [WS],
  )
  await admin.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES
      ($1,$2,'owner'),($1,$3,'member')`,
    [WS, OWNER, REVIEWER],
  )
  signingDatabase = drizzle(process.env.DATABASE_URL!, { schema: dbSchema })
  authentication = createAuth(signingDatabase)

  await authentication.api.setPassword({
    headers: reviewerSessionHeaders(),
    body: { newPassword: REVIEWER_PASSWORD },
  })
  await admin.query(
    `INSERT INTO api.projects(id,workspace_id,key,title) VALUES
      ($1,$2,'rev008','Virus Stability Acceptance')`,
    [PROJECT, WS],
  )
  await admin.query(
    `INSERT INTO api.project_access
     (workspace_id,project_id,user_id,can_view,can_edit,can_review,can_manage,granted_by_user_id)
     VALUES ($1,$2,$3,true,true,true,true,$3),($1,$2,$4,true,false,true,false,$3)`,
    [WS, PROJECT, OWNER, REVIEWER],
  )

  for (const [model, key, type] of [
    ['sample', 'construct', 'text'],
    ['sample', 'batch', 'text'],
    ['experiment', 'conditions', 'text'],
    ['experiment', 'window_days', 'integer'],
  ]) {
    const definition = await asOwner('create_and_activate_model_field', {
      p_workspace_id: WS,
      p_model_key: model,
      p_field_name: key,
      p_label: key,
      p_logical_type: type,
      p_nullable: true,
      p_default_value: null,
      p_validation: {},
    })
    expect(definition.status, await definition.clone().text()).toBe(200)
  }

  sample = await createRecord(
    OWNER,
    OWNER_SESSION,
    'sample',
    'LVV-CAR-T drug substance',
    'available',
    { storageLocation: '4 °C' },
    {
      construct: 'LVV-CAR-T',
      batch: 'LVV-250601',
    },
  )
  protocol = await createRecord(
    OWNER,
    OWNER_SESSION,
    'protocol_template',
    'Titration Assay',
    'active',
    {
      version: '1.2',
    },
  )
  let pres = await insertBlock(
    OWNER,
    OWNER_SESSION,
    protocol,
    'procedure_step',
    {
      text: 'Prepare a serial dilution and measure qPCR log titer.',
      stepNumber: 1,
    },
  )
  protocol.structure_version = pres.structure_version

  experiment = await createRecord(
    OWNER,
    OWNER_SESSION,
    'experiment',
    'Virus Stability at 4 °C',
    'draft',
    {},
    { conditions: '4 °C', window_days: 28 },
  )

  const textJson = await insertBlock(
    OWNER,
    OWNER_SESSION,
    experiment,
    'rich_text',
    {
      doc: richTextDoc(
        'Evaluate LVV-CAR-T vector stability at 4 °C across a 28-day window.',
      ).doc,
    },
  )
  richBlock = textJson.block
  experiment.structure_version = textJson.structure_version

  const linkRes = await asOwner('create_record_link', {
    p_source_record_id: experiment.id,
    p_target_kind: 'protocol_template',
    p_target_identifier: protocol.identifier ?? protocol.id,
    p_link_type: 'protocol',
    p_target_record_id: protocol.id,
  })
  expect(linkRes.status).toBe(200)
  const link2 = await asOwner('create_record_link', {
    p_source_record_id: experiment.id,
    p_target_kind: 'sample',
    p_target_identifier: sample.identifier ?? sample.id,
    p_link_type: 'sample',
    p_target_record_id: sample.id,
  })
  expect(link2.status).toBe(200)

  cols = {
    time: crypto.randomUUID(),
    titer: crypto.randomUUID(),
    condition: crypto.randomUUID(),
  }
  const fields = [
    {
      fieldId: cols.time,
      key: 'time',
      label: 'Time (days)',
      logicalType: 'decimal',
      quantity: { kind: 'duration', dimension: 'time', storageUnit: 'd' },
    },
    {
      fieldId: cols.titer,
      key: 'titer',
      label: 'Log titer',
      logicalType: 'decimal',
      quantity: {
        kind: 'log_titer',
        dimension: 'dimensionless',
        storageUnit: 'log10',
      },
    },
    {
      fieldId: cols.condition,
      key: 'condition',
      label: 'Condition',
      logicalType: 'text',
      quantity: null,
    },
  ].map((field) => ({
    ...field,
    description: null,
    nullable: true,
    defaultValue: null,
    cardinality: 'one',
    validation: {},
    category: null,
    relationship: null,
    computation: { mode: 'stored' },
    lifecycle: 'active',
  }))
  const schemaRes = await asOwner('create_dataset_schema_definition', {
    p_workspace_id: WS,
    p_key: 'rev_stability',
    p_name: 'Stability readings (qPCR)',
    p_description: null,
    p_fields: fields.map(({ fieldId, key, label, logicalType, quantity }) => ({
      fieldId,
      key,
      label,
      logicalType,
      ...(quantity ? { quantity } : {}),
    })),
  })
  expect(schemaRes.status, await schemaRes.clone().text()).toBe(200)
  const schema = await schemaRes.json()
  const published = await asOwner('publish_dataset_schema_version', {
    p_schema_version_id: schema.schema_version_id,
  })
  expect(published.status, await published.clone().text()).toBe(200)
  const datasetRes = await proxy('datasets', OWNER, OWNER_SESSION, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({
      workspace_id: WS,
      primary_project_id: PROJECT,
      schema_version_id: schema.schema_version_id,
      name: 'Stability readings (qPCR)',
    }),
  })
  expect(datasetRes.status, await datasetRes.clone().text()).toBe(201)
  ;[dataset] = await datasetRes.json()

  const r1Rows = [
    [0, 7.2, '4 °C'],
    [7, 7.0, '4 °C'],
    [14, 6.6, '4 °C'],
    [28, 5.9, '4 °C'],
  ] as const
  const rowsRes = await commitRows(
    r1Rows.map(([time, titer, condition]) => ({
      operation: 'create',
      rowId: crypto.randomUUID(),
      values: {
        [cols.time]: time,
        [cols.titer]: titer,
        [cols.condition]: condition,
      },
    })),
  )
  expect(rowsRes.status, await rowsRes.clone().text()).toBe(200)
  const parameterId = crypto.randomUUID()
  const bindingId = crypto.randomUUID()
  const definitionRes = await asOwner('create_sheet_definition', {
    p_workspace_id: WS,
    p_key: 'rev_stability_sheet',
    p_name: 'Stability readings',
    p_description: null,
    p_configuration: {
      formatVersion: 1,
      parameters: [
        {
          id: parameterId,
          key: 'readings',
          label: 'Readings',
          required: true,
          type: {
            kind: 'dataset',
            contract: {
              mode: 'exact',
              schemaVersionId: schema.schema_version_id,
            },
          },
          constraints: {},
        },
      ],
      bindings: [{ id: bindingId, key: 'readings', parameterId }],
      rowIdentity: { kind: 'source', columnIds: [cols.time] },
      joins: [],
      columns: fields.map((field) => ({
        id: field.fieldId,
        field,
        source: { kind: 'bound', bindingId, sourceFieldId: field.fieldId },
      })),
      calculations: [],
      writeBackRules: [],
      actions: [],
      presentation: {
        columnOrder: Object.values(cols),
        hiddenColumnIds: [],
        columnWidths: {},
        frozenColumnCount: 0,
        density: 'standard',
      },
    },
  })
  expect(definitionRes.status, await definitionRes.clone().text()).toBe(200)
  const definition = await definitionRes.json()
  const publishedDefinition = await asOwner(
    'publish_sheet_definition_version',
    {
      p_version_id: definition.version.id,
      p_expected_revision: definition.version.revision,
    },
  )
  expect(
    publishedDefinition.status,
    await publishedDefinition.clone().text(),
  ).toBe(200)
  const instanceRes = await asOwner('create_sheet_instance_from_definition', {
    p_workspace_id: WS,
    p_name: 'Stability readings',
    p_description: null,
    p_source_definition_version_id: definition.version.id,
    p_project_id: PROJECT,
    p_notebook_record_id: experiment.id,
    p_state: {
      bindings: [],
      localFields: [],
      localValues: {},
      calculationOverrides: {},
      presentation: {
        columnOrder: [],
        hiddenColumnIds: [],
        columnWidths: {},
        frozenColumnCount: 0,
        density: 'standard',
      },
      provenance: { createdFrom: 'definition_version' },
    },
    p_parameter_inputs: [
      { parameterId, kind: 'dataset', datasetId: dataset.id },
    ],
  })
  expect(instanceRes.status, await instanceRes.clone().text()).toBe(200)
  sheetInstance = sheetInstanceFromWire(await instanceRes.json())
  const resolved = await asOwner('resolve_sheet_instance_row_identity', {
    p_instance_id: sheetInstance.id,
    p_expected_revision: sheetInstance.revision,
  })
  expect(resolved.status, await resolved.clone().text()).toBe(200)
  sheetInstance = sheetInstanceFromWire(await resolved.json())
  const embedded = await asOwner('insert_sheet_instance_block', {
    p_record_id: experiment.id,
    p_instance_id: sheetInstance.id,
    p_expected_structure_version: experiment.structure_version,
    p_after_block_id: null,
  })
  expect(embedded.status, await embedded.clone().text()).toBe(200)
  const sheetJson = await embedded.json()
  experiment.structure_version = sheetJson.structure_version
  sheetBlockId = sheetJson.block.id

  const preview1 = await asOwner('preview_submission_digest', {
    p_record_id: experiment.id,
  })
  expect(preview1.status).toBe(200)
  const digest1 = (await preview1.json()).sourceDigest

  const submit1 = await asOwner('submit_record_revision', {
    p_record_id: experiment.id,
    p_expected_source_digest: digest1,
    p_workflow_definition_key: 'default-scientific-review',
    p_workflow_definition_version: 1,
    p_reviewer_user_ids: [REVIEWER],
    p_confirmed: true,
    p_idempotency_key: 'rev-008-r1',
  })
  expect(submit1.status).toBe(200)
  const submit1Body = await submit1.json()
  r1 = {
    revisionId: submit1Body.revision.id,
    submissionId: submit1Body.submission.id,
    digest: submit1Body.revision.integrityDigest,
    snapshot: undefined as unknown,
  }
  expect(r1.digest).toBe(digest1)
  expect(submit1Body.idempotent).toBe(false)
  expect(submit1Body.submission.state).toBe('submitted')

  const r1RevRes = await proxy(
    `revisions?id=eq.${r1.revisionId}&limit=1`,
    OWNER,
    OWNER_SESSION,
  )
  expect(r1RevRes.status).toBe(200)
  const r1RevRows = await r1RevRes.json()
  r1.snapshot = r1RevRows[0].canonical_snapshot

  // A notebook waiting for review is held still, so the author takes it back
  // before amending the endpoints, then submits the amended version as R2.
  const withdrawRes = await asOwner('withdraw_review', {
    p_submission_id: r1.submissionId,
    p_note: 'Taking it back to amend the endpoints.',
    p_expected_revision_digest: r1.digest,
  })
  expect(withdrawRes.status, await withdrawRes.clone().text()).toBe(200)

  const updateRes = await asOwner('update_block_payload', {
    p_block_id: richBlock.id,
    p_payload: richTextDoc(
      'Evaluate LVV-CAR-T vector stability at 4 °C across a 35-day window with amended endpoints.',
    ),
    p_expected_version: richBlock.version,
    p_payload_schema_version: 1,
  })
  expect(updateRes.status).toBe(200)

  const [day28] = await getRows(28)
  const patchRes = await commitRows([
    {
      operation: 'update',
      rowId: day28.id,
      expectedRevision: day28.revision,
      values: { [cols.titer]: 5.7 },
    },
  ])
  expect(patchRes.status, await patchRes.clone().text()).toBe(200)
  const addRowRes = await commitRows([
    {
      operation: 'create',
      rowId: crypto.randomUUID(),
      values: { [cols.time]: 42, [cols.titer]: 5.4, [cols.condition]: '4 °C' },
    },
  ])
  expect(addRowRes.status, await addRowRes.clone().text()).toBe(200)

  const formulaId = '6d000000-0000-4000-8000-0000000008f1'
  const calculationRes = await asOwner('mutate_sheet_instance_calculations', {
    p_instance_id: sheetInstance.id,
    p_expected_revision: sheetInstance.revision,
    p_retry_token: crypto.randomUUID(),
    p_changes: [
      {
        operation: 'add',
        calculation: {
          id: formulaId,
          key: 'normalised_titer',
          label: 'Normalised log titer',
          lifecycle: 'active',
          outputField: {
            ...fields[1],
            fieldId: formulaId,
            key: 'normalised_titer',
            label: 'Normalised log titer',
            computation: { mode: 'computed', expressionId: formulaId },
          },
          dependencies: [{ kind: 'column', id: cols.titer }],
          expression: {
            language: 'sheetbase-formula-v1',

            source: '=A1 * 1.000',
          },
        },
      },
    ],
  })
  expect(calculationRes.status, await calculationRes.clone().text()).toBe(200)
  sheetInstance = sheetInstanceFromWire(await calculationRes.json())
  const composition = await fetchComposedSheetRows(
    sheetInstance.id,
    { limit: 200, offset: 0 },
    {
      ...reviewWorkspaceDataClient,
      rpc: async (name, args) => {
        const response = await asOwner(name, args)
        expect(response.status, await response.clone().text()).toBe(200)
        return response.json()
      },
    },
  )
  const results = calculateSheetSnapshot({
    instanceId: sheetInstance.id,
    workspaceId: WS,
    definitionVersionId: sheetInstance.sourceDefinitionVersionId,
    revision: sheetInstance.revision,
    state: sheetInstance.state,
    composition,
  })
  expect(results).toHaveLength(5)
  expect(
    results.every((result) => result.resultKind === 'value'),
    JSON.stringify(
      results.map(({ errorCode, diagnostic }) => ({ errorCode, diagnostic })),
    ),
  ).toBe(true)
  expect(results.map((result) => result.value)).toEqual(
    expect.arrayContaining([7.2, 7, 6.6, 5.7, 5.4]),
  )
  await admin.query('BEGIN')
  try {
    await admin.query('SET LOCAL ROLE formula_writer')
    await admin.query(
      `select internal.apply_trusted_sheet_calculation($1,$2,$3,$4,$5::jsonb)`,
      [
        OWNER,
        sheetInstance.id,
        sheetInstance.revision,
        crypto.randomUUID(),
        JSON.stringify(results),
      ],
    )
    await admin.query('COMMIT')
  } catch (error) {
    await admin.query('ROLLBACK')
    throw error
  }

  const preview2 = await asOwner('preview_submission_digest', {
    p_record_id: experiment.id,
  })
  expect(preview2.status).toBe(200)
  const digest2 = (await preview2.json()).sourceDigest
  expect(digest2).not.toBe(digest1)

  const submit2 = await asOwner('submit_record_revision', {
    p_record_id: experiment.id,
    p_expected_source_digest: digest2,
    p_workflow_definition_key: 'default-scientific-review',
    p_workflow_definition_version: 1,
    p_reviewer_user_ids: [REVIEWER],
    p_confirmed: true,
    p_idempotency_key: 'rev-008-r2',
  })
  expect(submit2.status).toBe(200)
  const submit2Body = await submit2.json()
  r2 = {
    revisionId: submit2Body.revision.id,
    submissionId: submit2Body.submission.id,
    digest: submit2Body.revision.integrityDigest,
  }
  expect(r2.digest).toBe(digest2)
  expect(submit2Body.submission.state).toBe('submitted')
}, 120_000)

afterAll(async () => {
  await signingDatabase?.$client.end()
  if (admin) {
    await admin.end()
  }
})

describe('REV-008 review acceptance', () => {
  it('freezes the submitted R1 evidence against later live draft changes', async () => {
    const res = await proxy(
      `revisions?id=eq.${r1.revisionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    expect(res.status).toBe(200)
    const rows = await res.json()
    const refetched = rows[0]
    expect(refetched.integrity_digest).toBe(r1.digest)
    expect(refetched.canonical_snapshot).toEqual(r1.snapshot)

    const envelope = await canonicalRevision(refetched)

    expect(envelope.sheetEvidence?.[0].composedGrid?.calculations).toEqual([])

    expect(envelope.blocks.length).toBeGreaterThanOrEqual(1)
    expect(envelope.sheetEvidence?.[0].composedGrid?.rows).toHaveLength(4)
  })

  it('reports text, scientific-table cell and formula differences between R1 and R2', async () => {
    const r1Res = await proxy(
      `revisions?id=eq.${r1.revisionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const r2Res = await proxy(
      `revisions?id=eq.${r2.revisionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const r1Row = (await r1Res.json())[0]
    const r2Row = (await r2Res.json())[0]

    const diff = diffRevisionEnvelopes(
      await canonicalRevision(r1Row),
      await canonicalRevision(r2Row),
    )

    const textChange = diff.changes.find(
      (c) => c.area === 'text' && c.kind === 'modified',
    )
    expect(textChange).toBeDefined()

    const tableSummary = diff.tableSummaries.find(
      (s) => s.tableId === sheetBlockId,
    )
    expect(tableSummary).toBeDefined()
    expect(tableSummary!.addedRows).toBe(1)
    expect(tableSummary!.modifiedCells).toBeGreaterThanOrEqual(1)
    const cellChange = tableSummary!.changes.find(
      (c) => c.kind === 'modified' && c.rowId && c.columnId === cols.titer,
    )
    expect(cellChange).toBeDefined()
    expect(cellChange!.before).toBe(5.9)
    expect(cellChange!.after).toBe(5.7)

    const formulaChange = diff.changes.find(
      (c) => c.area === 'formulas' && c.kind === 'added',
    )
    expect(formulaChange).toBeDefined()
  })

  it('creates and resolves an anchored review comment against frozen R2 evidence', async () => {
    const createRes = await asReviewer('create_comment', {
      p_revision_id: r2.revisionId,
      p_target_kind: 'block',
      p_target: { blockId: richBlock.id },
      p_body: 'Please confirm the 35-day endpoint is within stability specs.',
    })
    expect(createRes.status).toBe(200)
    const created = await createRes.json()
    commentId = created.commentId ?? created.id
    expect(commentId).toBeDefined()

    const listRes = await proxy(
      `comments?revision_id=eq.${r2.revisionId}&limit=5`,
      OWNER,
      OWNER_SESSION,
    )
    expect(listRes.status).toBe(200)
    const comments = await listRes.json()
    expect(comments).toHaveLength(1)
    expect(comments[0].target_kind).toBe('block')
    expect(comments[0].state).toBe('open')

    const resolveRes = await asReviewer('resolve_comment_thread', {
      p_comment_id: commentId,
    })
    expect(resolveRes.status).toBe(200)

    const resolvedList = await proxy(
      `comments?revision_id=eq.${r2.revisionId}&limit=5`,
      OWNER,
      OWNER_SESSION,
    )
    const resolved = (await resolvedList.json())[0]
    expect(resolved.state).toBe('resolved')
  })

  it('runs reviewer checks against the submitted R2 evidence with no blocking failures', async () => {
    const runRes = await asReviewer('run_revision_checks', {
      p_revision_id: r2.revisionId,
      p_check_definition_key: 'default-scientific-checks',
      p_check_definition_version: 1,
      p_confirmed: true,
      p_idempotency_key: 'rev-008-checks-r2',
    })
    expect(runRes.status).toBe(200)
    const result = await runRes.json()
    expect(result.overallStatus).toBe('pass')
    expect(result.blockingFailureCount).toBe(0)

    const formulaSupported = result.results.find(
      (r: any) => r.key === 'formula-supported',
    )
    expect(formulaSupported.status).toBe('pass')
    const formulaStale = result.results.find(
      (r: any) => r.key === 'formula-no-stale-results',
    )
    expect(formulaStale.status).toBe('pass')

    const checkRes = await proxy(
      `review_check_results?revision_id=eq.${r2.revisionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const checkRow = (await checkRes.json())[0]
    expect(checkRow.revision_integrity_digest).toBe(r2.digest)
  })

  it('approves R2 as the assigned reviewer', async () => {
    const res = await asReviewer('approve_review', {
      p_submission_id: r2.submissionId,
      p_note: 'Evidence and calculations approved.',
      p_expected_state: 'submitted',
      p_expected_revision_digest: r2.digest,
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.state).toBe('approved')
    expect(body.decision).toBe('approve')

    const subRes = await proxy(
      `review_submissions?id=eq.${r2.submissionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const sub = (await subRes.json())[0]
    expect(sub.state).toBe('approved')
  })

  it('requires independent verification and password certification before signing, and practices without a real signature', async () => {
    const sessionOnly = await asReviewer('sign_revision', {
      p_submission_id: r2.submissionId,
      p_signature_meaning: 'reviewed-and-approved',
      p_confirmation_phrase: REVIEWER_NAME,
      p_expected_revision_digest: r2.digest,
    })
    expect(sessionOnly.status, await sessionOnly.clone().text()).toBe(403)
    expect(await sessionOnly.json()).toMatchObject({
      error: { message: 'independent identity verification required' },
    })

    const requested = await asReviewer(
      'request_signature_identity_verification',
      {},
    )
    expect(requested.status, await requested.clone().text()).toBe(200)
    const selfVerified = await asReviewer('verify_signature_identity', {
      p_user_id: REVIEWER,
      p_email: 'rev-008-reviewer@test.invalid',
    })
    expect(selfVerified.status).toBe(403)
    const verified = await asOwner('verify_signature_identity', {
      p_user_id: REVIEWER,
      p_email: 'rev-008-reviewer@test.invalid',
    })
    expect(verified.status, await verified.clone().text()).toBe(200)

    const certificationGrant = await signingGrant('certify')
    const certified = await asReviewer('certify_signature', {
      p_workspace_id: WS,
      p_statement_version: 1,
      p_signing_token: certificationGrant.token,
    })
    expect(certified.status, await certified.clone().text()).toBe(200)

    const withoutPasswordProof = await asReviewer('sign_revision', {
      p_submission_id: r2.submissionId,
      p_signature_meaning: 'reviewed-and-approved',
      p_confirmation_phrase: REVIEWER_NAME,
      p_expected_revision_digest: r2.digest,
    })
    expect(
      withoutPasswordProof.status,
      await withoutPasswordProof.clone().text(),
    ).toBe(422)
    expect(await withoutPasswordProof.json()).toMatchObject({
      error: { message: 'fresh password token required' },
    })

    const practiceGrant = await signingGrant('practice')
    const practiced = await asReviewer('practice_signature', {
      p_signing_token: practiceGrant.token,
    })
    expect(practiced.status, await practiced.clone().text()).toBe(200)
    const replayed = await asReviewer('practice_signature', {
      p_signing_token: practiceGrant.token,
    })
    expect(replayed.status).toBe(422)
    expect(await replayed.json()).toMatchObject({
      error: { message: 'fresh password token required' },
    })
    const signatures = await proxy(
      `signatures?submission_id=eq.${r2.submissionId}`,
      OWNER,
      OWNER_SESSION,
    )
    expect(signatures.status).toBe(200)
    expect(await signatures.json()).toEqual([])
  })

  it('signs the approved revision with password step-up and locks the record', async () => {
    const grant = await signingGrant('sign')
    const res = await asReviewer('sign_revision', {
      p_submission_id: r2.submissionId,
      p_signature_meaning: 'reviewed-and-approved',
      p_confirmation_phrase: REVIEWER_NAME,
      p_expected_revision_digest: r2.digest,
      p_signing_token: grant.token,
    })
    expect(res.status).toBe(200)
    const body = await res.json()
    signatureId = body.signatureId
    expect(body.signatureMeaning).toBe('reviewed-and-approved')
    expect(body.assuranceLevel).toBe('standard')

    const sigRes = await proxy(
      `signatures?id=eq.${signatureId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const sig = (await sigRes.json())[0]
    expect(sig.revision_integrity_digest).toBe(r2.digest)
    expect(sig.signer_user_id).toBe(REVIEWER)
    expect(sig.signer_session_id).toBe(REVIEWER_SESSION)
    expect(sig.auth_method).toBe('password')

    const recRes = await proxy(
      `records?id=eq.${experiment.id}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const rec = (await recRes.json())[0]
    expect(rec.locked_at).not.toBeNull()
    expect(rec.locked_by_revision_id).toBe(r2.revisionId)
  })

  it('reconstructs the complete record timeline', async () => {
    const res = await asOwner('record_timeline', { p_record_id: experiment.id })
    expect(res.status).toBe(200)
    const timeline = await res.json()
    const types = timeline.map((e: any) => e.type)

    expect(types.filter((t: string) => t === 'revision').length).toBe(2)
    expect(types.filter((t: string) => t === 'submission').length).toBe(2)
    expect(types).toContain('decision')
    expect(types).toContain('check')
    expect(types).toContain('signature')
    expect(types).toContain('change_event')

    const lockEvent = timeline.find(
      (e: any) =>
        e.type === 'change_event' &&
        e.eventType === 'record' &&
        e.operation === 'lock',
    )
    expect(lockEvent).toBeDefined()
  })

  it('exports the complete revision evidence bundle for R2', async () => {
    const res = await asOwner('revision_evidence_package', {
      p_revision_id: r2.revisionId,
    })
    expect(res.status).toBe(200)
    const evidence = await res.json()
    expect(evidence.canonicalSnapshot.formatVersion).toBe(1)
    expect(evidence.revision.integrityDigest).toBe(r2.digest)
    expect(evidence.revision.supersededByRevisionId).toBeNull()

    expect(evidence.sheetEvidence[0].composedGrid.calculations).toHaveLength(1)
    expect(evidence.sheetEvidence[0].composedGrid.rows).toHaveLength(5)

    expect(evidence.submission.state).toBe('approved')
    expect(evidence.decisions.length).toBe(1)
    expect(evidence.checkResults.length).toBe(1)
    expect(evidence.signatures.length).toBe(1)
    expect(evidence.signatures[0].signature_meaning).toBe(
      'reviewed-and-approved',
    )
    expect(evidence.comments.length).toBe(1)
  })

  it('rejects live mutations of the locked record through the REST proxy', async () => {
    const recBefore = await proxy(
      `records?id=eq.${experiment.id}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const recRow = (await recBefore.json())[0]
    const currentSv = recRow.structure_version
    const blockBefore = await proxy(
      `blocks?id=eq.${richBlock.id}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const blockRow = (await blockBefore.json())[0]
    const currentBlockVersion = blockRow.version

    const insertRes = await asOwner('insert_block', {
      p_record_id: experiment.id,
      p_type: 'rich_text',
      p_payload: richTextDoc('tampered').doc,
      p_payload_schema_version: 1,
      p_expected_structure_version: currentSv,
    })
    expect(insertRes.status).toBeGreaterThanOrEqual(400)

    const updateRes = await asOwner('update_block_payload', {
      p_block_id: richBlock.id,
      p_payload: richTextDoc('tampered').doc,
      p_expected_version: currentBlockVersion,
      p_payload_schema_version: 1,
    })
    expect(updateRes.status).toBeGreaterThanOrEqual(400)

    const patchRec = await proxy(
      `records?id=eq.${experiment.id}`,
      OWNER,
      OWNER_SESSION,
      {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          prefer: 'return=representation',
        },
        body: JSON.stringify({ title: 'tampered' }),
      },
    )
    if (patchRec.status < 400) {
      const patchBody = await patchRec.json()
      expect(Array.isArray(patchBody) ? patchBody.length : 0).toBe(0)
    }

    const original = await asOwner('revision_evidence_package', {
      p_revision_id: r2.revisionId,
    })
    expect(original.status).toBe(200)
    const frozen = await original.json()
    const [day0] = await getRows(0)
    const rowPatch = await commitRows([
      {
        operation: 'update',
        rowId: day0.id,
        expectedRevision: day0.revision,
        values: { [cols.titer]: 0 },
      },
    ])
    expect(rowPatch.status, await rowPatch.clone().text()).toBe(200)
    const calculation = sheetInstance.state.instanceCalculations![0]
    const amendedCalculation = await asOwner(
      'mutate_sheet_instance_calculations',
      {
        p_instance_id: sheetInstance.id,
        p_expected_revision: sheetInstance.revision,
        p_retry_token: crypto.randomUUID(),
        p_changes: [
          {
            operation: 'edit',
            calculation: {
              ...calculation,
              expression: {
                ...calculation.expression,
                source: '=A1 * 1.250',
              },
            },
          },
        ],
      },
    )
    expect(
      amendedCalculation.status,
      await amendedCalculation.clone().text(),
    ).toBe(200)
    const retainedRes = await asOwner('revision_evidence_package', {
      p_revision_id: r2.revisionId,
    })
    expect(retainedRes.status).toBe(200)
    const retained = await retainedRes.json()
    expect(retained.sheetEvidence).toEqual(frozen.sheetEvidence)
    expect(retained.canonicalSnapshot).toEqual(frozen.canonicalSnapshot)
    expect(retained.revision.integrityDigest).toBe(r2.digest)
    expect(
      retained.sheetEvidence[0].composedGrid.calculations[0].expression.source,
    ).toBe('=A1 * 1.000')
    expect(
      retained.sheetEvidence[0].composedGrid.calculations[0].results.map(
        (result: { value: number }) => result.value,
      ),
    ).toEqual(expect.arrayContaining([7.2, 7, 6.6, 5.7, 5.4]))

    const recRes = await proxy(
      `records?id=eq.${experiment.id}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const rec = (await recRes.json())[0]
    expect(rec.title).toBe('Virus Stability at 4 °C')

    expect(Number((await getRows(0))[0][cols.titer])).toBe(0)
  })

  it('rejects audit-evidence mutations (signatures / decisions / revisions) through the REST proxy', async () => {
    const sigPatch = await proxy(
      `signatures?id=eq.${signatureId}`,
      OWNER,
      OWNER_SESSION,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirmation_phrase: 'forged' }),
      },
    )
    expect(sigPatch.status).toBeGreaterThanOrEqual(400)
    const body = await sigPatch.json()
    expect(body.error.category).toBe('permission_denied')

    const sigDelete = await proxy(
      `signatures?id=eq.${signatureId}`,
      OWNER,
      OWNER_SESSION,
      { method: 'DELETE' },
    )
    expect(sigDelete.status).toBeGreaterThanOrEqual(400)

    const revPatch = await proxy(
      `revisions?id=eq.${r2.revisionId}`,
      OWNER,
      OWNER_SESSION,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          integrity_digest: 'forged'.repeat(8).slice(0, 64),
        }),
      },
    )
    expect(revPatch.status).toBeGreaterThanOrEqual(400)
    const revBody = await revPatch.json()
    expect(revBody.error.category).toBe('permission_denied')

    const refetch = await proxy(
      `revisions?id=eq.${r2.revisionId}&limit=1`,
      OWNER,
      OWNER_SESSION,
    )
    const rev = (await refetch.json())[0]
    expect(rev.integrity_digest).toBe(r2.digest)
  })

  it('rejects prohibited mutations at the database boundary with SB011 / permission codes', async () => {
    const auth = new Client({
      connectionString: process.env.DATABASE_URL,
    })
    await auth.connect()
    try {
      await auth.query(`SET ROLE authenticated`)
      await auth.query(`SELECT set_config('request.jwt.claims', $1, false)`, [
        JSON.stringify({
          sub: OWNER,
          workspace_id: WS,
          session_id: OWNER_SESSION,
          role: 'authenticated',
        }),
      ])

      await expect(
        auth.query(
          `INSERT INTO api.blocks (record_id, type, payload, payload_schema_version, "order", version)
           VALUES ($1, 'rich_text', '{}'::jsonb, 1, 500, 1)`,
          [experiment.id],
        ),
      ).rejects.toMatchObject({ code: 'SB011' })

      const preview = await auth.query(
        `SELECT api.preview_submission_digest($1) AS result`,
        [experiment.id],
      )
      const digest = (preview.rows[0].result as { sourceDigest: string })
        .sourceDigest
      await expect(
        auth.query(
          `SELECT api.submit_record_revision($1, $2, 'default-scientific-review', 1, ARRAY[$3], true, 'locked-submit') AS result`,
          [experiment.id, digest, REVIEWER],
        ),
      ).rejects.toMatchObject({ code: 'SB011' })

      await expect(
        auth.query(
          `UPDATE api.signatures SET confirmation_phrase = 'forged' WHERE id = $1`,
          [signatureId],
        ),
      ).rejects.toMatchObject({ code: '42501' })
    } finally {
      await auth.query(`RESET ROLE`)
      await auth.end()
    }
  })
})
