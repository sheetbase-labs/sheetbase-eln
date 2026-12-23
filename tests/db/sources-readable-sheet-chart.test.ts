import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-0000000013a1'
const OTHER_WS = '00000000-0000-4000-8000-0000000013a2'
const OWNER = 'src-sheet-owner'
const OUTSIDER = 'src-sheet-outsider'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

const state = () => ({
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
  provenance: { createdFrom: 'blank' },
})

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

async function sheetId(client: Client, workspace: string) {
  const { rows } = await client.query<{ id: string }>(
    `select (api.create_sheet_instance($1,'Chart source',null,null,null,null,$2::jsonb)).id`,
    [workspace, JSON.stringify(state())],
  )
  return rows[0]!.id
}

async function readable(user: string, workspace: string, payload: unknown) {
  await migrator.query('begin')
  try {
    await migrator.query(`select set_config('request.jwt.claims',$1,true)`, [
      JSON.stringify({
        sub: user,
        workspace_id: workspace,
        role: 'authenticated',
      }),
    ])
    const { rows } = await migrator.query<{ ok: boolean }>(
      `select internal.sources_readable($1::jsonb) as ok`,
      [JSON.stringify(payload)],
    )
    return rows[0]!.ok
  } finally {
    await migrator.query('rollback')
  }
}

const chart = (id: string, sourceKind?: string) => ({
  charts: [{ id: 'c1', datasetId: id, ...(sourceKind ? { sourceKind } : {}) }],
})

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const [id, email] of [
    [OWNER, 'src-sheet-owner@test.invalid'],
    [OUTSIDER, 'src-sheet-outsider@test.invalid'],
  ] as const) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$2,true)`,
      [id, email],
    )
  }
  for (const [id, slug, owner] of [
    [WS, 'src-sheet-ws', OWNER],
    [OTHER_WS, 'src-sheet-other', OUTSIDER],
  ] as const) {
    await migrator.query(
      `insert into api.workspaces(id,slug,name) values ($1,$2,$2)`,
      [id, slug],
    )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner')`,
      [id, owner],
    )
  }
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

describe('a chart that reads a sheet', () => {
  it('is readable by someone who can see that sheet', async () => {
    const client = await actor(OWNER, WS)
    const id = await sheetId(client, WS)

    expect(await readable(OWNER, WS, chart(id, 'sheet'))).toBe(true)
  })

  it('is not readable when the sheet belongs to a workspace the reader is not in', async () => {
    const outsider = await actor(OUTSIDER, OTHER_WS)
    const owner = await actor(OWNER, WS)
    const id = await sheetId(owner, WS)

    expect(await readable(OUTSIDER, OTHER_WS, chart(id, 'sheet'))).toBe(false)
  })

  it('is not readable when the sheet does not exist', async () => {
    const client = await actor(OWNER, WS)

    expect(
      await readable(
        OWNER,
        WS,
        chart('00000000-0000-4000-8000-0000000099ff', 'sheet'),
      ),
    ).toBe(false)
  })

  it('still treats an unmarked id as a dataset', async () => {
    const client = await actor(OWNER, WS)
    const id = await sheetId(client, WS)

    expect(await readable(OWNER, WS, chart(id))).toBe(false)
  })
})
