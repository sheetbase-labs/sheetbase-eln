import { randomUUID } from 'node:crypto'
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '0f1a0000-0000-4000-8000-000000000001'
const PROJECT = '0f1a0000-0000-4000-8000-0000000000a1'
const OWNER = 'formula-fields-owner'
const KIND = 'culture'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []
let counter = 0

const field = (
  name: string,
  logicalType: string,
  order: number,
  extra: Record<string, unknown> = {},
) => ({
  id: randomUUID(),
  field_name: name,
  label: name,
  logical_type: logicalType,
  nullable: true,
  display_order: order,
  lifecycle: 'active',
  cardinality: 'one',
  validation: {},
  options: [],
  ...extra,
})

async function asOwner(): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, OWNER, WS)

  return client
}

async function publish(
  key: string,
  fields: unknown[],
  version = 1,
): Promise<void> {
  await migrator.query(
    `INSERT INTO api.record_model_versions(workspace_id,model_id,version,revision,lifecycle,definition,published_at)
     SELECT m.workspace_id,m.id,$3,1,'published',$4::jsonb,now()
       FROM api.record_models m WHERE m.workspace_id=$1 AND m.key=$2`,
    [WS, key, version, JSON.stringify({ fields })],
  )
  await migrator.query(
    `UPDATE api.record_models SET lifecycle='published' WHERE workspace_id=$1 AND key=$2`,
    [WS, key],
  )
}

async function newRecord(customFields: Record<string, unknown>) {
  const owner = await asOwner()

  const { rows } = await owner.query(
    `SELECT * FROM api.create_model_record($1,$2,$3,'available','{}'::text[],'{}'::jsonb,$4::jsonb)`,
    [PROJECT, KIND, `Culture ${(counter += 1)}`, JSON.stringify(customFields)],
  )

  return { owner, id: rows[0].id as string }
}

async function hashOf(id: string): Promise<string> {
  const { rows } = await migrator.query<{ h: string }>(
    `SELECT internal.record_formula_inputs_hash(r) AS h FROM api.records r WHERE r.id=$1`,
    [id],
  )

  return rows[0].h
}

async function apply(
  id: string,
  values: Record<string, unknown>,
  hash?: string,
) {
  const { rows } = await migrator.query<{ r: { status: string } }>(
    `SELECT internal.apply_trusted_record_formulas($1,$2,$3,$4::jsonb,$5::jsonb) AS r`,
    [
      OWNER,
      id,
      hash ?? (await hashOf(id)),
      JSON.stringify(values),
      JSON.stringify(
        Object.fromEntries(
          Object.keys(values).map((k) => [k, { status: 'value' }]),
        ),
      ),
    ],
  )

  return rows[0].r
}

async function revisionOf(id: string): Promise<string> {
  const env = await migrator.query<{ e: unknown }>(
    `SELECT internal.build_revision_envelope($1) AS e`,
    [id],
  )

  const canonical = JSON.stringify(env.rows[0].e)

  const digest = await migrator.query<{ d: string }>(
    `SELECT internal.revision_integrity_digest($1::jsonb) AS d`,
    [canonical],
  )

  const revision = await migrator.query<{ id: string }>(
    `INSERT INTO api.revisions(record_id,workspace_id,structure_version,metadata_version,metadata_snapshot,block_snapshot,canonical_snapshot,reason,created_by_user_id,integrity_digest)
     VALUES ($1,$2,1,1,'{}'::jsonb,'[]'::jsonb,$3::jsonb,'submit','${OWNER}',$4) RETURNING id`,
    [id, WS, canonical, digest.rows[0].d],
  )

  return revision.rows[0].id
}

async function lock(id: string): Promise<void> {
  await migrator.query(
    `UPDATE api.records SET locked_at=now(), locked_by_revision_id=$2 WHERE id=$1`,
    [id, await revisionOf(id)],
  )
}

async function submitForReview(id: string): Promise<void> {
  await migrator.query(
    `INSERT INTO api.review_submissions(workspace_id,record_id,revision_id,workflow_definition_key,workflow_definition_version,assigned_reviewer_user_ids,submitted_by_user_id,submitted_session_id,submitted_role,submitted_at,idempotency_key)
     VALUES ($1,$2,$3,'default-scientific-review',1,array['${OWNER}'],'${OWNER}','sess','author',now(),$4)`,
    [WS, id, await revisionOf(id), `ff-${id}`],
  )
}

async function customFields(id: string): Promise<Record<string, unknown>> {
  const { rows } = await migrator.query(
    `SELECT custom_fields FROM api.records WHERE id=$1`,
    [id],
  )

  return rows[0].custom_fields
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified") VALUES ('${OWNER}','Owner','formula-fields@test.invalid',true);
     INSERT INTO api.workspaces(id,slug,name) VALUES ('${WS}','formula-fields','Formula fields');
     INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ('${WS}','${OWNER}','owner');
     INSERT INTO api.projects(id,workspace_id,key,title,lead_user_id) VALUES ('${PROJECT}','${WS}','ff','Formula fields','${OWNER}')`,
  )

  const owner = await asOwner()

  await owner.query(
    `SELECT * FROM api.create_workspace_model($1,$2,$3,$4,$5)`,
    [WS, KIND, 'Culture', 'CU', null],
  )

  await publish(KIND, [
    field('cells', 'decimal', 1),
    field('wells', 'decimal', 2),
    field('per_well', 'decimal', 3, {
      validation: { formula: '=[cells]/[wells]' },
    }),
  ])
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator?.end()
})

describe('formula fields on records', () => {
  it('refuses a formula on a field that is not a number or text, or that reads another formula', async () => {
    const owner = await asOwner()

    await owner.query(
      `SELECT * FROM api.create_workspace_model($1,'bad_model','Bad','BD',null)`,
      [WS],
    )

    const reject = (fields: unknown[]) =>
      expect(publish('bad_model', fields)).rejects.toMatchObject({
        code: 'SB071',
      })

    await reject([
      field('when', 'date', 1, { validation: { formula: '=[a]' } }),
    ])
    await reject([
      field('a', 'decimal', 1),
      field('required_one', 'decimal', 2, {
        nullable: false,
        validation: { formula: '=[a]*2' },
      }),
    ])
    await reject([
      field('a', 'decimal', 1),
      field('b', 'decimal', 2, { validation: { formula: '=[a]*2' } }),
      field('c', 'decimal', 3, { validation: { formula: '=[b]+1' } }),
    ])
    await reject([
      field('a', 'decimal', 1),
      field('b', 'decimal', 2, { validation: { formula: 'no equals sign' } }),
    ])
  })

  it('does not let anyone type a calculated value', async () => {
    const owner = await asOwner()

    await expect(
      owner.query(
        `SELECT * FROM api.create_model_record($1,$2,'Typed','available','{}'::text[],'{}'::jsonb,$3::jsonb)`,
        [PROJECT, KIND, JSON.stringify({ cells: 10, wells: 2, per_well: 5 })],
      ),
    ).rejects.toMatchObject({ code: 'SB071' })

    const { id } = await newRecord({ cells: 10, wells: 2 })

    await expect(
      owner.query(
        `UPDATE api.records SET custom_fields = custom_fields || '{"per_well": 99}'::jsonb WHERE id=$1`,
        [id],
      ),
    ).rejects.toMatchObject({
      code: 'SB071',
      message: expect.stringContaining('calculated from a formula'),
    })

    // The fields it reads can still be changed.
    await owner.query(
      `UPDATE api.records SET custom_fields = custom_fields || '{"cells": 12}'::jsonb WHERE id=$1`,
      [id],
    )
    expect(await customFields(id)).toMatchObject({ cells: 12, wells: 2 })
  })

  it('stores a worked-out value, which then reads like any other field', async () => {
    const { owner, id } = await newRecord({ cells: 10, wells: 4 })

    const due = await migrator.query(
      `SELECT record_id FROM internal.records_needing_formulas(1000) WHERE record_id=$1`,
      [id],
    )
    expect(due.rows).toHaveLength(1)

    expect(await apply(id, { per_well: 2.5 })).toEqual({ status: 'applied' })
    expect((await customFields(id)).per_well).toBe(2.5)

    const read = await owner.query(
      `SELECT custom_fields->'per_well' AS v FROM api.records WHERE id=$1 AND (custom_fields->>'per_well')::numeric > 2 ORDER BY (custom_fields->>'per_well')::numeric`,
      [id],
    )
    expect(read.rows).toHaveLength(1)

    const results = await owner.query(
      `SELECT results FROM api.record_formula_results WHERE record_id=$1`,
      [id],
    )
    expect(results.rows[0].results).toEqual({ per_well: { status: 'value' } })

    const after = await migrator.query(
      `SELECT record_id FROM internal.records_needing_formulas(1000) WHERE record_id=$1`,
      [id],
    )
    expect(after.rows).toHaveLength(0)
  })

  it('appears as a column of the model view that the lake and reports read', async () => {
    const view = await migrator.query<{ view_name: string }>(
      `SELECT view_name FROM internal.reporting_views WHERE workspace_id=$1 AND model_key=$2`,
      [WS, KIND],
    )

    expect(view.rows).toHaveLength(1)

    const columns = await migrator.query<{ attname: string }>(
      `SELECT attname FROM pg_attribute WHERE attrelid = format('data.%I', $1::text)::regclass AND attnum > 0`,
      [view.rows[0].view_name],
    )

    expect(columns.rows.map((c) => c.attname)).toContain('per_well')
  })

  it('refuses values worked out from fields that have since changed', async () => {
    const { owner, id } = await newRecord({ cells: 10, wells: 5 })
    const before = await hashOf(id)

    await owner.query(
      `UPDATE api.records SET custom_fields = custom_fields || '{"wells": 10}'::jsonb WHERE id=$1`,
      [id],
    )

    expect(await apply(id, { per_well: 2 }, before)).toEqual({
      status: 'stale',
    })
    expect((await customFields(id)).per_well).toBeUndefined()
  })

  it('does not store a value for a field that is not calculated', async () => {
    const { id } = await newRecord({ cells: 1, wells: 1 })

    await expect(apply(id, { cells: 99 })).rejects.toMatchObject({
      code: '22023',
    })
  })

  it('keeps the value of a record waiting for review', async () => {
    const { owner, id } = await newRecord({ cells: 8, wells: 2 })

    expect(await apply(id, { per_well: 4 })).toEqual({ status: 'applied' })
    await submitForReview(id)

    // The fields it reads may still change while it waits; its answer does not.
    await owner.query(
      `UPDATE api.records SET custom_fields = custom_fields || '{"cells": 80}'::jsonb WHERE id=$1`,
      [id],
    )
    expect(await apply(id, { per_well: 40 })).toEqual({
      status: 'kept',
      reason: 'in_review',
    })
    expect((await customFields(id)).per_well).toBe(4)

    const due = await migrator.query(
      `SELECT record_id FROM internal.records_needing_formulas(1000) WHERE record_id=$1`,
      [id],
    )
    expect(due.rows).toHaveLength(0)

    // It cannot be signed until the answer matches the fields.
    await expect(lock(id)).rejects.toMatchObject({ code: 'SB097' })

    await migrator.query(
      `UPDATE api.review_submissions SET state='withdrawn' WHERE record_id=$1`,
      [id],
    )
    expect(await apply(id, { per_well: 40 })).toEqual({ status: 'applied' })
    await lock(id)
  })

  it('keeps the value of a signed (locked) record, and will not lock one that is behind', async () => {
    const { owner, id } = await newRecord({ cells: 9, wells: 3 })

    // Behind its fields: cannot be locked yet.
    await expect(lock(id)).rejects.toMatchObject({ code: 'SB097' })

    expect(await apply(id, { per_well: 3 })).toEqual({ status: 'applied' })
    await lock(id)

    // A later write by the app changes nothing.
    expect(await apply(id, { per_well: 100 })).toEqual({
      status: 'kept',
      reason: 'locked',
    })
    expect((await customFields(id)).per_well).toBe(3)

    // Nor does a formula in a newer model version reach it.
    await publish(
      KIND,
      [
        field('cells', 'decimal', 1),
        field('wells', 'decimal', 2),
        field('per_well', 'decimal', 3, {
          validation: { formula: '=[cells]*[wells]' },
        }),
      ],
      2,
    )
    expect((await customFields(id)).per_well).toBe(3)

    const due = await migrator.query(
      `SELECT record_id FROM internal.records_needing_formulas(1000) WHERE record_id=$1`,
      [id],
    )
    expect(due.rows).toHaveLength(0)

    // A person cannot change what it reads either: a signed record is closed.
    const edit = await owner
      .query(
        `UPDATE api.records SET custom_fields = custom_fields || '{"cells": 1}'::jsonb WHERE id=$1`,
        [id],
      )
      .then(
        (result) => result.rowCount,
        (error: { code: string }) => error.code,
      )

    expect([0, 'SB011']).toContain(edit)
    expect((await customFields(id)).cells).toBe(9)
  })
})
