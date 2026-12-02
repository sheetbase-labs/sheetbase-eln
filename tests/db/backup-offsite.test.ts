/**
 * Real PostgreSQL: the backup schedule and "back up now" through their RPCs,
 * the off-site target (sealed secret, never read back), the verified copy, and
 * the alerts for a failed, late or good backup (notification to owners and
 * admins, webhook event, no repeat within a day).
 */
// @requirement VAL-EXP-02
import { createHash } from 'node:crypto'
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { getPool } from '#/db/pool.server'
import { MissingStorageObjectError } from '#/lib/file-storage/types'
import type { ObjectStorage } from '#/lib/file-storage/types'
import {
  readBackupTarget,
  saveBackupTarget,
  testBackupTarget,
} from '#/lib/workspace-export/backup-target.server'
import {
  resolveWorkspaceDestination,
  runBackup,
  runRequestedBackups,
  sweepBackups,
} from '#/lib/workspace-export/backup.server'
import type { BackupDeps } from '#/lib/workspace-export/backup.server'
import {
  expectDenied,
  migratorUrl,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-00000000f100'
const OWNER = 'offsite-owner'
const ADMIN = 'offsite-admin'
const MEMBER = 'offsite-member'
const SECRET = 'super-secret-access-key-123'
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex')

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

function memoryStorage(
  options: { failPut?: boolean; shortHead?: boolean } = {},
) {
  const objects = new Map<string, Buffer>()
  const storage: ObjectStorage = {
    async putStream(key, body) {
      if (options.failPut) throw new Error('AccessDenied: bucket refused')
      const parts: Buffer[] = []
      const reader = body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        parts.push(Buffer.from(value))
      }
      const data = Buffer.concat(parts)
      objects.set(key, data)
      return { byteSize: BigInt(data.length), checksum: sha(data) }
    },
    async getStream(key) {
      const found = objects.get(key)
      if (!found) throw new MissingStorageObjectError(key)
      return {
        stream: new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(found))
            c.close()
          },
        }),
        byteSize: found.length,
      }
    },
    async head(key) {
      const found = objects.get(key)
      if (!found) return null
      return { byteSize: options.shortHead ? found.length - 1 : found.length }
    },
    async delete(key) {
      objects.delete(key)
    },
  }
  return { storage, objects }
}

let clock = new Date()

function deps(storage: ObjectStorage): BackupDeps {
  return {
    pool: getPool(migratorUrl()),
    archive: {
      connect: async () => {
        const { Client: Pg } = await import('pg')
        const client = new Pg({ connectionString: migratorUrl() })
        await client.connect()
        return client
      },
      storage: memoryStorage().storage,
    },
    destination: { name: 's3', separate: true, storage },
    now: () => clock,
  }
}

async function actor(id: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, id, WS)
  return client
}

const events = async (effect: string) =>
  (
    await migrator.query(
      `select payload from api.change_events
        where workspace_id = $1 and entity_type = 'workspace_settings' and payload->>'effect' = $2`,
      [WS, `backup_${effect}`],
    )
  ).rows

const notifications = async (user: string) =>
  (
    await migrator.query(
      `select title, body, link from internal.notifications
        where workspace_id = $1 and user_id = $2 and event_type = 'backup_alert'`,
      [WS, user],
    )
  ).rows

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET ??=
    'test-secret-for-sealed-backup-targets-0123456789'
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into api.workspaces(id,slug,name) values($1,'offsite','Offsite')`,
    [WS],
  )
  for (const [id, role] of [
    [OWNER, 'owner'],
    [ADMIN, 'admin'],
    [MEMBER, 'scientist'],
  ] as const) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,true)`,
      [id, `${id}@test.invalid`],
    )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values($1,$2,$3)`,
      [WS, id, role],
    )
  }
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator.end()
})

describe('backup settings and status through the API', () => {
  it('an admin reads the status and a scientist cannot', async () => {
    const admin = await actor(ADMIN)

    const { rows } = await admin.query(
      'select api.get_backup_status($1) as status',
      [WS],
    )

    expect(rows[0].status.settings).toEqual({
      enabled: true,
      frequency: 'daily',
      keepCount: 7,
    })
    expect(rows[0].status.lastSucceededAt).toBeNull()
    expect(rows[0].status.offsiteTarget).toBeNull()

    const member = await actor(MEMBER)

    await expectDenied(
      member.query('select api.get_backup_status($1)', [WS]),
      'SB056',
    )
  })

  it('changes the schedule, rejects nonsense and emits an event', async () => {
    const admin = await actor(ADMIN)

    await admin.query('select api.set_backup_settings($1, true, $2, 14)', [
      WS,
      'weekly',
    ])

    const { rows } = await admin.query(
      'select api.get_backup_status($1) as status',
      [WS],
    )

    expect(rows[0].status.settings).toEqual({
      enabled: true,
      frequency: 'weekly',
      keepCount: 14,
    })
    expect(await events('settings')).toHaveLength(1)

    await expectDenied(
      admin.query('select api.set_backup_settings($1, true, $2, 0)', [
        WS,
        'daily',
      ]),
      'SB057',
    )
    await expectDenied(
      admin.query('select api.set_backup_settings($1, true, $2, 5)', [
        WS,
        'hourly',
      ]),
      'SB057',
    )

    const member = await actor(MEMBER)

    await expectDenied(
      member.query('select api.set_backup_settings($1, true, $2, 5)', [
        WS,
        'daily',
      ]),
      'SB056',
    )
    await admin.query('select api.set_backup_settings($1, true, $2, 7)', [
      WS,
      'daily',
    ])
  })
})

describe('the off-site target', () => {
  it('seals the secret, never reads it back and tests the bucket', async () => {
    const pool = getPool(migratorUrl())

    await saveBackupTarget(
      pool,
      WS,
      {
        bucket: 'lab-backups',
        endpoint: 'https://s3.example.invalid',
        region: 'auto',
        accessKeyId: 'AKIAEXAMPLE',
        secretAccessKey: SECRET,
        prefix: 'prod',
        pathStyle: true,
      },
      OWNER,
    )

    const stored = await migrator.query(
      `select secret_sealed from internal.workspace_backup_targets where workspace_id = $1`,
      [WS],
    )

    expect(stored.rows[0].secret_sealed).not.toContain(SECRET)

    const view = await readBackupTarget(pool, WS)

    expect(view).toMatchObject({ bucket: 'lab-backups', hasSecret: true })
    expect(JSON.stringify(view)).not.toContain(SECRET)

    const admin = await actor(ADMIN)

    const { rows } = await admin.query(
      'select api.get_backup_status($1) as status',
      [WS],
    )

    expect(JSON.stringify(rows[0].status)).not.toContain(SECRET)
    expect(rows[0].status.offsiteTarget.bucket).toBe('lab-backups')

    const destination = await resolveWorkspaceDestination(pool, WS)

    expect(destination).toMatchObject({ name: 's3', separate: true })

    // A key can stay when only other fields change.
    await saveBackupTarget(
      pool,
      WS,
      {
        bucket: 'lab-backups',
        endpoint: 'https://s3.example.invalid',
        region: 'auto',
        accessKeyId: 'AKIAEXAMPLE',
        prefix: 'prod',
        pathStyle: true,
      },
      OWNER,
    )
  })

  it('writes, reads back and deletes a file to prove a bucket, and says why when it cannot', async () => {
    const pool = getPool(migratorUrl())
    const good = memoryStorage()

    expect(await testBackupTarget(pool, WS, good.storage)).toEqual({ ok: true })
    expect(good.objects.size).toBe(0)

    const row = await readBackupTarget(pool, WS)

    expect(row?.lastTestedAt).not.toBeNull()
    expect(row?.lastTestError).toBeNull()

    const bad = await testBackupTarget(
      pool,
      WS,
      memoryStorage({ failPut: true }).storage,
    )

    expect(bad).toMatchObject({ ok: false })
    expect((await readBackupTarget(pool, WS))?.lastTestError).toContain(
      'refused these keys',
    )
  })
})

describe('alerts and the verified copy', () => {
  it('a good backup is checked in storage and sends its event', async () => {
    const target = memoryStorage()
    const outcome = await runBackup(deps(target.storage), {
      workspaceId: WS,
      trigger: 'manual',
      userId: ADMIN,
    })

    expect(outcome.ok).toBe(true)
    expect(target.objects.size).toBe(1)
    expect(await events('succeeded')).toHaveLength(1)
  })

  it('a copy the destination does not hold is a failed backup', async () => {
    const outcome = await runBackup(
      deps(memoryStorage({ shortHead: true }).storage),
      { workspaceId: WS, trigger: 'manual', userId: ADMIN },
    )

    expect(outcome.ok).toBe(false)
    expect(outcome).toMatchObject({
      reason: 'failed',
      backup: { error: expect.stringContaining('does not hold the copy') },
    })
  })

  it('a failure tells the owner and admin once, and a good one clears it', async () => {
    await migrator.query(
      `delete from internal.notifications where workspace_id = $1`,
      [WS],
    )
    await migrator.query(
      `update internal.workspace_backup_settings set last_alert_kind = null, last_alert_at = null where workspace_id = $1`,
      [WS],
    )

    const failing = deps(memoryStorage({ failPut: true }).storage)

    await runBackup(failing, { workspaceId: WS, trigger: 'scheduled' })

    for (const user of [OWNER, ADMIN]) {
      const rows = await notifications(user)

      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        title: 'A backup failed',
        link: '/settings/workspace/backups',
      })
      expect(rows[0].body).toContain('bucket refused')
    }

    expect(await notifications(MEMBER)).toHaveLength(0)

    const failedEvents = (await events('failed')).length

    // The same problem an hour later is not announced again.
    await runBackup(failing, { workspaceId: WS, trigger: 'scheduled' })
    expect(await notifications(OWNER)).toHaveLength(1)
    expect(await events('failed')).toHaveLength(failedEvents)

    const ok = await runBackup(deps(memoryStorage().storage), {
      workspaceId: WS,
      trigger: 'manual',
      userId: ADMIN,
    })

    expect(ok.ok).toBe(true)

    const state = await migrator.query(
      `select last_alert_kind from internal.workspace_backup_settings where workspace_id = $1`,
      [WS],
    )

    expect(state.rows[0].last_alert_kind).toBeNull()
  })

  it('backups that stop arriving raise an overdue alert once', async () => {
    await migrator.query(
      `delete from internal.notifications where workspace_id = $1`,
      [WS],
    )
    clock = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)

    const quiet = deps(memoryStorage({ failPut: true }).storage)

    // Past the schedule: it tries (and fails), and says backups are late.
    await sweepBackups(quiet)

    const titles = (await notifications(OWNER)).map((row) => row.title)

    expect(titles).toContain('Backups are overdue')

    const before = (await notifications(OWNER)).length

    await sweepBackups(quiet)
    expect((await notifications(OWNER)).length).toBe(before)
    clock = new Date()
  })
})

describe('back up now through the API', () => {
  it('queues one request, and the server runs it as the person who asked', async () => {
    const admin = await actor(ADMIN)

    await migrator.query(
      `update internal.workspace_backup_settings set last_alert_kind = null, last_alert_at = null where workspace_id = $1`,
      [WS],
    )

    const first = await admin.query('select api.request_backup($1) as r', [WS])
    const second = await admin.query('select api.request_backup($1) as r', [WS])

    expect(first.rows[0].r).toEqual({ requested: true, alreadyWaiting: false })
    expect(second.rows[0].r).toEqual({ requested: true, alreadyWaiting: true })

    const member = await actor(MEMBER)

    await expectDenied(
      member.query('select api.request_backup($1)', [WS]),
      'SB056',
    )

    const target = memoryStorage()
    const result = await runRequestedBackups(deps(target.storage))

    expect(result).toEqual({ ran: 1, failed: 0 })
    expect(target.objects.size).toBe(1)

    const status = await admin.query(
      'select api.get_backup_status($1) as status',
      [WS],
    )

    expect(status.rows[0].status.requestWaiting).toBe(false)
    expect(status.rows[0].status.recoveryPointAgeSeconds).toBeLessThan(60)
    expect(
      status.rows[0].status.recent.some(
        (run: { trigger: string; status: string }) =>
          run.trigger === 'manual' && run.status === 'succeeded',
      ),
    ).toBe(true)
  })
})
