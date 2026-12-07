import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '15000000-0000-4000-8000-0000000000a1'
const OWNER = 'vocab-owner'
const MEMBER = 'vocab-member'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(user: string) {
  const client = await asRole('authenticator')

  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, user, WS)

  return client
}

const convert = async (value: number, from: string, to: string) =>
  (
    await migrator.query(
      `select internal.lab_convert_quantity($1,$2,$3)::float8 v`,
      [value, from, to],
    )
  ).rows[0].v as number | null

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const [id, role] of [
    [OWNER, 'owner'],
    [MEMBER, 'viewer'],
  ]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$2,true)`,
      [id, `${id}@test.invalid`],
    )
    if (id === OWNER)
      await migrator.query(
        `insert into api.workspaces(id,slug,name) values ($1,'vocab','Vocab')`,
        [WS],
      )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,$3)`,
      [WS, id, role],
    )
  }
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

describe('units a workspace adds', () => {
  it('converts once added, and stops when deleted', async () => {
    const owner = await actor(OWNER)

    expect(await convert(2, 'box', 'vial')).toBeNull()
    const vial = (
      await owner.query(
        `select * from api.create_workspace_unit('vial','count',1,array['vials'])`,
      )
    ).rows[0]

    const box = (
      await owner.query(
        `select * from api.create_workspace_unit('box','count',24)`,
      )
    ).rows[0]

    await owner.query('begin')
    await setActorJwt(owner, OWNER, WS)
    const inside = (
      await owner.query(
        `select internal.lab_convert_quantity(2,'box','vials')::float8 v`,
      )
    ).rows[0].v

    await owner.query('commit')
    expect(inside).toBe(48)

    await owner.query(`select api.update_workspace_unit($1, p_factor => 12)`, [
      box.id,
    ])
    const changed = (
      await owner.query(
        `select internal.lab_convert_quantity(2,'box','vial')::float8 v`,
      )
    ).rows[0].v

    expect(changed).toBe(24)

    await owner.query(`select api.delete_workspace_unit($1)`, [vial.id])
    await owner.query(`select api.delete_workspace_unit($1)`, [box.id])
    const gone = (
      await owner.query(
        `select internal.lab_convert_quantity(2,'box','vial')::float8 v`,
      )
    ).rows[0].v

    expect(gone).toBeNull()
  })

  it('refuses a built-in spelling, a repeat and a non-editor', async () => {
    const owner = await actor(OWNER)
    const member = await actor(MEMBER)

    await expect(
      owner.query(`select api.create_workspace_unit('mg','count',1)`),
    ).rejects.toThrow(/already a unit/)
    await expect(
      owner.query(`select api.create_workspace_unit('ml','count',1)`),
    ).rejects.toThrow(/already a unit/)
    await owner.query(`select api.create_workspace_unit('tube','count',1)`)
    await expect(
      owner.query(`select api.create_workspace_unit('tube','count',2)`),
    ).rejects.toThrow(/already a unit/)
    await expect(
      member.query(`select api.create_workspace_unit('rack','count',1)`),
    ).rejects.toThrow(/capability required/)
  })

  it('writes the change feed', async () => {
    const { rows } = await migrator.query(
      `select entity_type from api.change_events
        where workspace_id = $1 and entity_type = 'workspace_unit' `,
      [WS],
    )

    expect(rows.length).toBeGreaterThan(0)
  })
})

describe('storage unit types a workspace adds', () => {
  it('lets a storage unit take the new type, and holds it while used', async () => {
    const owner = await actor(OWNER)

    const type = (
      await owner.query(
        `select * from api.create_storage_unit_type('vapour-tank','Vapour tank')`,
      )
    ).rows[0]

    expect(type.label).toBe('Vapour tank')

    const site = (
      await migrator.query(
        `insert into api.storage_sites(workspace_id,name,code) values ($1,'Site','S1') returning id`,
        [WS],
      )
    ).rows[0]

    const room = (
      await migrator.query(
        `insert into api.storage_rooms(workspace_id,site_id,name,code) values ($1,$2,'Room','R1') returning id`,
        [WS, site.id],
      )
    ).rows[0]

    const unit = (
      await migrator.query(
        `insert into api.storage_units(workspace_id,room_id,name,code,unit_type) values ($1,$2,'Tank 1','T1','vapour-tank') returning id`,
        [WS, room.id],
      )
    ).rows[0]

    await expect(
      migrator.query(
        `insert into api.storage_units(workspace_id,room_id,name,code,unit_type) values ($1,$2,'Odd','T2','nonsense')`,
        [WS, room.id],
      ),
    ).rejects.toThrow(/unknown storage unit type/)
    await expect(
      owner.query(`select api.delete_storage_unit_type($1)`, [type.id]),
    ).rejects.toThrow(/storage units use this type/)

    await owner.query(`select api.rename_storage_unit_type($1,'LN2 tank')`, [
      type.id,
    ])
    await migrator.query(`delete from api.storage_units where id = $1`, [
      unit.id,
    ])
    await owner.query(`select api.delete_storage_unit_type($1)`, [type.id])
    const left = await migrator.query(
      `select 1 from api.storage_unit_types where id = $1`,
      [type.id],
    )

    expect(left.rowCount).toBe(0)
  })

  it('refuses a built-in key and a non-editor', async () => {
    const owner = await actor(OWNER)
    const member = await actor(MEMBER)

    await expect(
      owner.query(`select api.create_storage_unit_type('freezer','Freezer')`),
    ).rejects.toThrow(/built-in/)
    await expect(
      member.query(`select api.create_storage_unit_type('tank','Tank')`),
    ).rejects.toThrow(/capability required/)
  })
})
