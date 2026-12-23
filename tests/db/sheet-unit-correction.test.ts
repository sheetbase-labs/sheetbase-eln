import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-0000000014a1'
const OWNER = 'sheet-unit-owner'
const FIELD = '00000000-0000-4000-8000-0000000014a2'
const ROW = '00000000-0000-4000-8000-0000000014a3'

let migrator: Client
let owner: Client
let asRole: (role: 'authenticator') => Promise<Client>

const unit = (symbol: string | null) =>
  symbol ? { kind: 'quantity', dimension: symbol, storageUnit: symbol } : null

const field = (logicalType: string, symbol: string | null) => ({
  fieldId: FIELD,
  key: 'titre',
  label: 'Titre',
  description: null,
  logicalType,
  nullable: true,
  defaultValue: null,
  cardinality: 'one',
  quantity: unit(symbol),
  validation: {},
  category: null,
  relationship: null,
  computation: { mode: 'stored' },
  lifecycle: 'active',
})

const state = () => ({
  bindings: [],
  localFields: [field('decimal', 'mg/mL')],
  localValues: { [ROW]: { [FIELD]: '1.0' } },
  calculationOverrides: {},
  presentation: {
    columnOrder: [],
    hiddenColumnIds: [],
    columnWidths: {},
    frozenColumnCount: 0,
    density: 'standard',
  },
  provenance: { createdFrom: 'blank' },
})

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into internal."user"(id,name,email,"emailVerified") values ($1,'Owner','sheet-unit@test.invalid',true)`,
    [OWNER],
  )
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values ($1,'sheet-unit-ws','Sheet unit')`,
    [WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner')`,
    [WS, OWNER],
  )
  owner = await asRole('authenticator')
  await owner.query('set role authenticated')
  await owner.query(`select set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({ sub: OWNER, workspace_id: WS, role: 'authenticated' }),
  ])
})

afterAll(async () => {
  await owner?.end()
  await migrator?.end()
})

async function sheet() {
  const { rows } = await owner.query<{ id: string; revision: string }>(
    `select (api.create_sheet_instance($1,'Titre',null,null,null,null,$2::jsonb)).id,
            (select 1) as revision`,
    [WS, JSON.stringify(state())],
  )

  return rows[0]!.id
}

async function edit(id: string, next: unknown) {
  const current = await owner.query<{ revision: string }>(
    `select revision from api.sheet_instances where id=$1`,
    [id],
  )

  return owner.query(
    `select api.mutate_sheet_instance_local_state($1,$2,$3,$4::jsonb,'[]'::jsonb,'[]'::jsonb)`,
    [
      id,
      current.rows[0]!.revision,
      crypto.randomUUID(),
      JSON.stringify([{ operation: 'edit', field: next }]),
    ],
  )
}

describe('correcting the unit of a column that has values', () => {
  it('relabels the numbers without converting them, and records who did it', async () => {
    const id = await sheet()

    await edit(id, field('decimal', 'IU/mL'))

    const stored = await owner.query<{
      state: {
        localFields: Array<{ quantity: { storageUnit: string } }>
        localValues: Record<string, Record<string, unknown>>
      }
    }>(`select state from api.sheet_instances where id=$1`, [id])
    const state = stored.rows[0]!.state

    expect(state.localFields[0]!.quantity.storageUnit).toBe('IU/mL')
    expect(state.localValues[ROW]![FIELD]).toBe('1.0')

    const log = await migrator.query<{
      actor_user_id: string
      affected: { fieldIds: string[] }
    }>(
      `select actor_user_id, affected from api.sheet_instance_local_mutations
        where instance_id=$1 order by result_revision desc limit 1`,
      [id],
    )

    expect(log.rows[0]).toMatchObject({
      actor_user_id: OWNER,
      affected: { fieldIds: [FIELD] },
    })
  })

  it('can take the unit off again', async () => {
    const id = await sheet()

    await edit(id, field('decimal', null))

    const stored = await owner.query<{ unit: string | null }>(
      `select state->'localFields'->0->'quantity'->>'storageUnit' as unit from api.sheet_instances where id=$1`,
      [id],
    )

    expect(stored.rows[0]!.unit).toBeNull()
  })

  it('still refuses to change the type of a column that has values', async () => {
    const id = await sheet()

    await expect(edit(id, field('text', null))).rejects.toMatchObject({
      code: 'SB073',
    })
  })
})

describe('the unit change in Show changes', () => {
  it('is listed with the unit before and after, who and when', async () => {
    const id = await sheet()

    await edit(id, field('decimal', 'IU/mL'))
    await edit(id, field('decimal', null))

    const { rows } = await owner.query<{
      history: Array<Record<string, unknown>>
    }>(`select api.sheet_cell_history($1) as history`, [id])

    const units = rows[0]!.history.filter((item) => item.source === 'unit')

    // Newest first. The oldest write on record has nothing before it, so only
    // the unit it left is listed.
    expect(units).toMatchObject([
      {
        fieldId: FIELD,
        actorUserId: OWNER,
        before: 'IU/mL',
        after: null,
        beforeKnown: true,
      },
      {
        fieldId: FIELD,
        actorUserId: OWNER,
        after: 'IU/mL',
        beforeKnown: false,
      },
    ])
    expect(typeof units[0]!.at).toBe('string')
  })
})
