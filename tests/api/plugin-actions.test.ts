import { config } from 'dotenv'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { defaultDeps } from '#/lib/extensions/runtime.server'
import {
  defaultEventHookDeps,
  runEventHooks,
} from '#/lib/extensions/event-hooks.server'
import type { HookEvent } from '#/lib/extensions/event-hooks.server'
import { buildPluginPackage } from '#/lib/extensions/package'
import { localPython, readExample } from '#/lib/extensions/testing/local-python'

config({ path: ['.env.local', '.env'] })

// The whole flow of a plugin that reacts to a release: it reads its own
// store, asks for a planner task as the person who released the sample, and
// keeps a count. Real database, real PostgREST, the plugin's real Python.

const WS = '7f000000-0000-4000-8000-0000000000b7'
const OTHER_WS = '7f000000-0000-4000-8000-0000000000b8'
const PERSON = 'plugin-actions-person'
const KEY = 'release-follow-up'

let admin: Client
let eventCount = 0

const files = readExample('release-follow-up')
const pkg = buildPluginPackage(files)

const deps = () => ({
  ...defaultEventHookDeps(),
  runtime: {
    ...defaultDeps(),
    executePython: localPython,
    loadPackage: async () => files,
  },
})

function released(actor: string | null = PERSON): HookEvent {
  eventCount += 1

  return {
    id: `7f000000-0000-4000-8000-${String(eventCount).padStart(12, '0')}`,
    workspaceId: WS,
    actorUserId: actor,
    recordId: null,
    entityType: 'sample',
    entityId: `00000000-0000-4000-8000-${String(eventCount).padStart(12, '0')}`,
    name: 'sample.released',
    occurredAt: '2026-12-23T09:00:00.000Z',
    data: {},
  }
}

async function scalar<T>(sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await admin.query(sql, params)

  return Object.values(rows[0] ?? {})[0] as T
}

const tasks = () =>
  scalar<number>(
    `select count(*)::int from api.study_tasks where workspace_id=$1 and title like 'Log release number%'`,
    [WS],
  )

const storedCount = async () =>
  scalar<string[] | undefined>(
    `select value from api.plugin_store where workspace_id=$1 and extension_key=$2 and key='releases'`,
    [WS, KEY],
  )

const requests = () =>
  admin.query<{
    status: string
    level: string
    provenance: { plugin?: string }
  }>(
    `select status, level, provenance from api.agent_action_requests where workspace_id=$1 order by created_at`,
    [WS],
  )

const setLevel = async (level: 'auto' | 'ask' | 'never') => {
  await admin.query(
    `delete from api.agent_action_policies where workspace_id=$1`,
    [WS],
  )
  await admin.query(
    `insert into api.agent_action_policies(workspace_id,action_key,level) values ($1,'create_study_task',$2)`,
    [WS, level],
  )
}

beforeAll(async () => {
  admin = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL })
  await admin.connect()
  await admin.query(
    `insert into internal."user"(id,name,email,"emailVerified") values ($1,'Releaser','plugin-actions@test.invalid',true)`,
    [PERSON],
  )

  for (const [id, slug] of [
    [WS, 'plugin-actions'],
    [OTHER_WS, 'plugin-actions-other'],
  ])
    await admin.query(
      `insert into api.workspaces(id,slug,name) values ($1,$2,$2)`,
      [id, slug],
    )
  await admin.query(
    `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,'owner'),($3,$2,'owner')`,
    [WS, PERSON, OTHER_WS],
  )
  await admin.query(
    `insert into api.extensions(workspace_id,key,name,version,source,manifest,status)
     values ($1,$2,$3,$4,$5,$6::jsonb,'enabled')`,
    [
      WS,
      KEY,
      pkg.manifest.name,
      pkg.manifest.version,
      pkg.manifest.source,
      JSON.stringify(pkg.manifest),
    ],
  )
  await admin.query(`select pg_notify('pgrst','reload schema')`)
})

afterAll(async () => {
  await admin?.end()
})

describe('a plugin reacting to a release', () => {
  it('does nothing when nobody made the change', async () => {
    expect(await runEventHooks(released(null), deps())).toBe(0)
    expect(await tasks()).toBe(0)
    expect((await requests()).rowCount).toBe(0)
  })

  it('adds the task as the person, counts it, and records who asked', async () => {
    await setLevel('auto')
    const event = released()

    expect(await runEventHooks(event, deps())).toBeGreaterThan(0)
    expect(await tasks()).toBe(1)
    expect(await storedCount()).toHaveLength(1)

    const made = await requests()

    expect(made.rows).toHaveLength(1)
    expect(made.rows[0]).toMatchObject({ status: 'succeeded', level: 'auto' })
    expect(made.rows[0]!.provenance.plugin).toBe(KEY)

    const audited = await scalar<number>(
      `select count(*)::int from api.change_events where workspace_id=$1 and entity_type='extension'`,
      [WS],
    )

    expect(audited).toBeGreaterThan(0)

    // The same event again (a retry) finds the first request.
    await runEventHooks(event, deps())
    expect(await tasks()).toBe(1)
    expect((await requests()).rowCount).toBe(1)
  })

  it('counts on from the stored value for the next release', async () => {
    await runEventHooks(released(), deps())
    expect(await tasks()).toBe(2)
    expect(await storedCount()).toHaveLength(2)
  })

  it('waits in the Inbox under Ask, and changes nothing yet', async () => {
    await setLevel('ask')
    await runEventHooks(released(), deps())
    expect(await tasks()).toBe(2)

    const waiting = (await requests()).rows.filter(
      (row) => row.status === 'pending',
    )

    expect(waiting).toHaveLength(1)
    expect(waiting[0]!.provenance.plugin).toBe(KEY)
  })

  it('is refused under Never', async () => {
    await setLevel('never')
    await runEventHooks(released(), deps())
    expect(await tasks()).toBe(2)

    const refused = (await requests()).rows.filter(
      (row) => row.status === 'refused',
    )

    expect(refused).toHaveLength(1)
  })

  it('is refused when the plugin asked for no write permission', async () => {
    await setLevel('auto')
    await admin.query(
      `update api.extensions set manifest=jsonb_set(manifest,'{scopes}','["projects:read"]') where workspace_id=$1 and key=$2`,
      [WS, KEY],
    )
    const before = (await requests()).rowCount

    await runEventHooks(released(), deps())
    expect(await tasks()).toBe(2)
    expect((await requests()).rowCount).toBe(before)
    await admin.query(
      `update api.extensions set manifest=$3::jsonb where workspace_id=$1 and key=$2`,
      [WS, KEY, JSON.stringify(pkg.manifest)],
    )
  })

  it('keeps the store out of reach of another workspace and removes it with the plugin', async () => {
    expect(
      await scalar<number>(
        `select count(*)::int from api.plugin_store where workspace_id=$1`,
        [OTHER_WS],
      ),
    ).toBe(0)

    await admin.query(
      `delete from api.extensions where workspace_id=$1 and key=$2`,
      [WS, KEY],
    )
    expect(await storedCount()).toBeUndefined()
  })
})
