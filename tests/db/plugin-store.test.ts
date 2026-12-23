import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { JsonValue } from '#/lib/workspace-admin'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '15000000-0000-4000-8000-0000000000e1'
const OWNER = 'store-owner'
const VIEWER = 'store-viewer'
const OTHER_WS = '15000000-0000-4000-8000-0000000000e2'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(user: string, workspace = WS) {
  const client = await asRole('authenticator')

  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, user, workspace, { session_id: 's' })

  return client
}

interface SetRow {
  version: number
  size_bytes: number
  value: JsonValue
}

const set = async (
  client: Client,
  plugin: string,
  key: string,
  value: JsonValue,
  expected: number | null = null,
) =>
  // SAFETY: to_jsonb of the returned entry has these columns.
  (
    await client.query(
      `select to_jsonb(api.set_plugin_store_value($1,$2,$3::jsonb,$4)) r`,
      [plugin, key, JSON.stringify(value), expected],
    )
  ).rows[0].r as SetRow

async function install(key: string, workspace = WS, status = 'enabled') {
  await migrator.query(
    `insert into api.extensions(workspace_id,key,name,version,source,status)
     values ($1,$2,$2,'1.0.0','test',$3)`,
    [workspace, key, status],
  )
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())

  for (const user of [OWNER, VIEWER])
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$2,true)`,
      [user, `${user}@test.invalid`],
    )

  for (const [id, slug] of [
    [WS, 'store'],
    [OTHER_WS, 'store-other'],
  ])
    await migrator.query(
      `insert into api.workspaces(id,slug,name) values ($1,$2,$2)`,
      [id, slug],
    )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner'),($1,$3,'viewer'),($4,$2,'owner')`,
    [WS, OWNER, VIEWER, OTHER_WS],
  )
  await install('plate-tools')
  await install('other-tool')
  await install('sleeper', WS, 'disabled')
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

describe('plugin store', () => {
  it('keeps a value, counts versions, and ignores the same value again', async () => {
    const owner = await actor(OWNER)
    const first = await set(owner, 'plate-tools', 'counter', { n: 1 })

    expect(first).toMatchObject({ version: 1, value: { n: 1 } })

    const again = await set(owner, 'plate-tools', 'counter', { n: 1 })

    expect(again.version).toBe(1)

    const next = await set(owner, 'plate-tools', 'counter', { n: 2 })

    expect(next.version).toBe(2)
  })

  it('sends one event per real change, not for a repeat', async () => {
    const owner = await actor(OWNER)
    await set(owner, 'plate-tools', 'evented', 1)
    await set(owner, 'plate-tools', 'evented', 1)

    const { rows } = await migrator.query(
      `select count(*)::int n from api.change_events
        where workspace_id=$1 and entity_type='plugin_store' and payload->>'key'='evented'`,
      [WS],
    )

    expect(rows[0].n).toBe(1)
  })

  it('compare-and-set refuses a stale version and 0 means only if new', async () => {
    const owner = await actor(OWNER)
    await set(owner, 'plate-tools', 'cas', 'a', 0)
    await expect(set(owner, 'plate-tools', 'cas', 'b', 0)).rejects.toThrow(
      /changed since/,
    )
    await expect(set(owner, 'plate-tools', 'cas', 'b', 5)).rejects.toThrow(
      /changed since/,
    )
    expect((await set(owner, 'plate-tools', 'cas', 'b', 1)).version).toBe(2)
  })

  it('keeps plugins apart in the table the app reads', async () => {
    const owner = await actor(OWNER)
    await set(owner, 'plate-tools', 'shared-name', 'mine')
    await set(owner, 'other-tool', 'shared-name', 'theirs')

    const { rows } = await owner.query(
      `select extension_key, value from api.plugin_store where key='shared-name' order by extension_key`,
    )

    expect(rows).toEqual([
      { extension_key: 'other-tool', value: 'theirs' },
      { extension_key: 'plate-tools', value: 'mine' },
    ])
  })

  it('lets everyone in the lab read it, but only writers write, and no other workspace sees it', async () => {
    const owner = await actor(OWNER)
    await set(owner, 'plate-tools', 'readable', 1)

    const viewer = await actor(VIEWER)

    const { rows } = await viewer.query(
      `select key from api.plugin_store where key='readable'`,
    )

    expect(rows).toHaveLength(1)
    await expect(set(viewer, 'plate-tools', 'nope', 1)).rejects.toThrow(
      /write actor/,
    )

    const elsewhere = await actor(OWNER, OTHER_WS)

    const none = await elsewhere.query(
      `select key from api.plugin_store where key='readable'`,
    )

    expect(none.rows).toHaveLength(0)
    await expect(set(elsewhere, 'plate-tools', 'x', 1)).rejects.toThrow(
      /not installed/,
    )
  })

  it('needs the plugin to be installed and switched on', async () => {
    const owner = await actor(OWNER)

    await expect(set(owner, 'ghost', 'k', 1)).rejects.toThrow(/not installed/)
    await expect(set(owner, 'sleeper', 'k', 1)).rejects.toThrow(
      /not installed and switched on/,
    )
  })

  it('holds to the limits: 64 KB a value, 1000 keys, 5 MB', async () => {
    const owner = await actor(OWNER)

    await expect(
      set(owner, 'plate-tools', 'big', 'x'.repeat(65_600)),
    ).rejects.toThrow(/64 KB/)
    await expect(set(owner, 'plate-tools', 'bad key!', 1)).rejects.toThrow()

    await install('crowded')
    await migrator.query(
      `insert into api.plugin_store(workspace_id,extension_key,key,value,size_bytes)
       select $1,'crowded','k'||g,'1'::jsonb,1 from generate_series(1,1000) g`,
      [WS],
    )
    await expect(set(owner, 'crowded', 'one-more', 1)).rejects.toThrow(
      /1000 keys/,
    )

    await install('heavy')
    await migrator.query(
      `insert into api.plugin_store(workspace_id,extension_key,key,value,size_bytes)
       select $1,'heavy','k'||g,'1'::jsonb,65536 from generate_series(1,80) g`,
      [WS],
    )
    await expect(set(owner, 'heavy', 'last', 'x'.repeat(2000))).rejects.toThrow(
      /5 MB/,
    )
  })

  it('removes a value, and removing a missing one is a no-op', async () => {
    const owner = await actor(OWNER)
    await set(owner, 'plate-tools', 'temp', 1)

    const gone = (
      await owner.query(
        `select to_jsonb(api.delete_plugin_store_value($1,$2)) r`,
        ['plate-tools', 'temp'],
      )
    ).rows[0].r

    expect(gone).toMatchObject({ key: 'temp' })

    const again = (
      await owner.query(
        `select to_jsonb(api.delete_plugin_store_value($1,$2)) r`,
        ['plate-tools', 'temp'],
      )
    ).rows[0].r

    expect(again).toBeNull()
  })

  it('goes with the plugin when it is removed, but not when it is upgraded', async () => {
    await install('short-lived')

    const owner = await actor(OWNER)
    await set(owner, 'short-lived', 'a', 1)
    await migrator.query(
      `update api.extensions set version='2.0.0' where workspace_id=$1 and key='short-lived'`,
      [WS],
    )

    const kept = await migrator.query(
      `select 1 from api.plugin_store where workspace_id=$1 and extension_key='short-lived'`,
      [WS],
    )

    expect(kept.rows).toHaveLength(1)
    await migrator.query(
      `delete from api.extensions where workspace_id=$1 and key='short-lived'`,
      [WS],
    )

    const left = await migrator.query(
      `select 1 from api.plugin_store where workspace_id=$1 and extension_key='short-lived'`,
      [WS],
    )

    expect(left.rows).toHaveLength(0)
  })
})
