import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { createAdHocTextField } from '#/lib/sheet-local-data'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-00000000c710'
const OTHER_WS = '00000000-0000-4000-8000-00000000c711'
const PROJECT = '00000000-0000-4000-8000-00000000c712'
const FIELD = '00000000-0000-4000-8000-00000000c713'
const ROW = '00000000-0000-4000-8000-00000000c714'
const SECOND_ROW = '00000000-0000-4000-8000-00000000c715'
const OWNER = 'history-owner'
const NOBODY = 'history-nobody'
const OUTSIDER = 'history-outsider'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
let instanceId = ''
const clients: Client[] = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const user of [OWNER, NOBODY, OUTSIDER]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,true)`,
      [user, `${user}@test.invalid`],
    )
  }
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values($1,'history','History'),($2,'history-other','Other')`,
    [WS, OTHER_WS],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values
     ($1,$2,'owner'),($1,$3,'member'),($4,$5,'owner')`,
    [WS, OWNER, NOBODY, OTHER_WS, OUTSIDER],
  )
  await migrator.query(
    `insert into api.projects(id,workspace_id,key,title,lead_user_id)
     values($1,$2,'HIST','Clarification',$3)`,
    [PROJECT, WS, OWNER],
  )
  await setActorJwt(migrator, OWNER, WS)
  const created = await migrator.query<{ id: string }>(
    `select (api.create_sheet_instance($1,'Clarification runs',null,null,$2,null,$3::jsonb)).id`,
    [
      WS,
      PROJECT,
      JSON.stringify({
        bindings: [],
        localFields: [{ ...createAdHocTextField('Load'), fieldId: FIELD }],
        localValues: { [ROW]: { [FIELD]: '150' } },
        calculationOverrides: {},
        presentation: {
          columnOrder: [FIELD],
          hiddenColumnIds: [],
          columnWidths: {},
          frozenColumnCount: 0,
          density: 'standard',
          filters: [],
          sorts: [],
        },
        provenance: { createdFrom: 'ad_hoc' },
      }),
    ],
  )
  instanceId = created.rows[0]!.id
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

async function actor(userId: string, workspaceId = WS): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, userId, workspaceId)
  return client
}

async function setCell(value: string) {
  const owner = await actor(OWNER)
  const revision = (
    await migrator.query<{ revision: string }>(
      'select revision from api.sheet_instances where id=$1',
      [instanceId],
    )
  ).rows[0]!.revision
  await owner.query(
    `select api.mutate_sheet_instance_local_state($1,$2,$3,'[]'::jsonb,$4::jsonb,$5::jsonb)`,
    [
      instanceId,
      revision,
      crypto.randomUUID(),
      JSON.stringify([{ kind: 'local', rowKey: ROW }]),
      JSON.stringify([{ rowKey: ROW, fieldId: FIELD, value }]),
    ],
  )
}

async function change(
  client: Client,
  rows: unknown[],
  cells: unknown[] = [],
  token: string = crypto.randomUUID(),
  revision?: string,
) {
  const current = await migrator.query<{ revision: string }>(
    'select revision from api.sheet_instances where id=$1',
    [instanceId],
  )

  return (
    await client.query<{
      result: { revision: number; state: { localValues: object } }
    }>(
      `select to_jsonb(api.mutate_sheet_instance_local_state($1,$2,$3,'[]'::jsonb,$4::jsonb,$5::jsonb)) as result`,
      [
        instanceId,
        revision ?? current.rows[0]!.revision,
        token,
        JSON.stringify(rows),
        JSON.stringify(cells),
      ],
    )
  ).rows[0]!.result
}

const remove = (rowKey: string) => ({ kind: 'local', rowKey, remove: true })

async function history(client: Client, limit?: number) {
  return (
    await client.query<{ history: Array<Record<string, unknown>> }>(
      'select api.sheet_cell_history($1,$2) as history',
      [instanceId, limit ?? null],
    )
  ).rows[0]!.history
}

describe('sheet cell history', () => {
  it('lists each change with the value before and after, newest first', async () => {
    await setCell('146')
    await setCell('148')
    const owner = await actor(OWNER)
    const changes = await history(owner)

    expect(
      changes.map(
        ({ before, after, beforeKnown, rowKey, fieldId, source }) => ({
          before,
          after,
          beforeKnown,
          rowKey,
          fieldId,
          source,
        }),
      ),
    ).toEqual([
      {
        before: '146',
        after: '148',
        beforeKnown: true,
        rowKey: ROW,
        fieldId: FIELD,
        source: 'sheet',
      },

      {
        before: null,
        after: '146',
        beforeKnown: false,
        rowKey: ROW,
        fieldId: FIELD,
        source: 'sheet',
      },
    ])
    expect(changes[0]?.actorUserId).toBe(OWNER)
  })

  it('keeps the value before the oldest change it returns', async () => {
    const owner = await actor(OWNER)
    const [only] = await history(owner, 1)

    expect(only).toMatchObject({ before: '146', after: '148' })
  })

  it('returns nothing to people who cannot open the sheet', async () => {
    expect(await history(await actor(NOBODY))).toEqual([])
    expect(await history(await actor(OUTSIDER, OTHER_WS))).toEqual([])
  })

  it('refuses a delete it cannot do, and changes nothing', async () => {
    const owner = await actor(OWNER)

    await expect(change(owner, [remove(SECOND_ROW)])).rejects.toThrow(
      'not in this sheet',
    )
    await expect(
      change(
        owner,
        [remove(ROW)],
        [{ rowKey: ROW, fieldId: FIELD, value: '1' }],
      ),
    ).rejects.toThrow('removed row cannot take a value')
    await expect(
      change(owner, [{ kind: 'local', rowKey: ROW, remove: false }]),
    ).rejects.toThrow()
    await expect(
      change(owner, [{ kind: 'composed', rowKey: ROW, remove: true }]),
    ).rejects.toThrow()
    await expect(change(await actor(NOBODY), [remove(ROW)])).rejects.toThrow()

    const [latest] = await history(owner, 1)
    expect(latest).toMatchObject({ after: '148' })
  })

  it('deletes several rows at once, and keeps what they held in the history', async () => {
    const owner = await actor(OWNER)
    await change(
      owner,
      [{ kind: 'local', rowKey: SECOND_ROW }],
      [{ rowKey: SECOND_ROW, fieldId: FIELD, value: '152' }],
    )
    const { rows } = await migrator.query<{ revision: string }>(
      'select revision from api.sheet_instances where id=$1',
      [instanceId],
    )
    const token = crypto.randomUUID()
    const send = () =>
      change(
        owner,
        [remove(ROW), remove(SECOND_ROW)],
        [],
        token,
        rows[0]!.revision,
      )
    const removed = await send()

    expect(removed.state.localValues).toEqual({})
    // The same save sent twice, as after a lost reply, is one delete.
    expect(await send()).toEqual(removed)

    const [first, second] = await history(owner, 2)
    expect([first, second]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ rowKey: ROW, before: '148', after: null }),
        expect.objectContaining({
          rowKey: SECOND_ROW,
          before: '152',
          after: null,
        }),
      ]),
    )
  })

  it('adds, changes and deletes rows with the calls agents use', async () => {
    const owner = await actor(OWNER)
    const sheet = async () =>
      (
        await migrator.query<{ revision: string; rows: object }>(
          `select revision, state->'localValues' as rows from api.sheet_instances where id=$1`,
          [instanceId],
        )
      ).rows[0]!
    const save = (client: Client, revision: string, cells: unknown) =>
      client.query(`select api.save_sheet_rows($1,$2,$3::jsonb)`, [
        instanceId,
        revision,
        JSON.stringify(cells),
      ])
    const remove = (
      client: Client,
      revision: string,
      keys: string[],
      token: string | null = null,
    ) =>
      client.query(`select api.delete_sheet_rows($1,$2,$3::uuid[],$4)`, [
        instanceId,
        revision,
        keys,
        token,
      ])

    const cells = [
      { rowKey: ROW, fieldId: FIELD, value: '10' },
      { rowKey: SECOND_ROW, fieldId: FIELD, value: '20' },
    ]
    await save(owner, (await sheet()).revision, cells)
    await save(owner, (await sheet()).revision, [
      { rowKey: ROW, fieldId: FIELD, value: '11' },
    ])
    expect((await sheet()).rows).toEqual({
      [ROW]: { [FIELD]: '11' },
      [SECOND_ROW]: { [FIELD]: '20' },
    })

    const { revision } = await sheet()
    await expect(remove(await actor(NOBODY), revision, [ROW])).rejects.toThrow()
    await expect(save(await actor(NOBODY), revision, cells)).rejects.toThrow()
    await expect(remove(owner, revision, [])).rejects.toThrow('at least one')
    await expect(save(owner, revision, [])).rejects.toThrow('at least one')

    const token = crypto.randomUUID()
    await remove(owner, revision, [ROW, SECOND_ROW], token)
    await remove(owner, revision, [ROW, SECOND_ROW], token)
    expect((await sheet()).rows).toEqual({})

    const [latest] = await history(owner, 1)
    expect(latest).toMatchObject({ after: null })

    // One event for the delete, which webhooks send as sheet.updated.
    const { rows: events } = await migrator.query<{ operation: string }>(
      `select operation from api.change_events
        where entity_type='sheet_instance' and entity_uuid=$1
        order by sequence desc limit 1`,
      [instanceId],
    )
    expect(events).toEqual([{ operation: 'update' }])
  })

  it('lets an agent ask to delete sheet rows, and asks a person by default', async () => {
    const owner = await actor(OWNER)
    const { rows } = await owner.query<{ level: string }>(
      `select api.resolve_agent_action_level($1,'delete_sheet_rows') as level`,
      [WS],
    )

    expect(rows[0]!.level).toBe('ask')
  })
})
