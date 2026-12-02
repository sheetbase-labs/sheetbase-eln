/**
 * Server functions behind Settings → Backups and export: read the schedule and
 * the recent runs, change the schedule, and make a backup now. The archive
 * itself is downloaded through the byte routes in
 * `src/routes/api/export/workspace*`.
 *
 * Server-only modules are imported inside the handlers: the settings route
 * imports this file in the client bundle.
 */
import { createServerFn } from '@tanstack/react-start'

import { KEEP_COUNT_RANGE } from '#/lib/workspace-export/schedule'
import type {
  BackupFrequency,
  BackupSettings,
} from '#/lib/workspace-export/schedule'
import type { BackupRecord } from '#/lib/workspace-export/backup.server'
import type { BackupTargetView } from '#/lib/workspace-export/backup-target.server'

/** The schedule the backup settings form saves. */
interface SaveBackupSettingsInput {
  workspaceId: string
  enabled: boolean
  frequency: BackupFrequency
  keepCount: number
}

export interface BackupsOverview {
  settings: BackupSettings
  backups: BackupRecord[]
  /** Where backups are written, and whether that is apart from the database. */
  destination: { name: 'database' | 'local' | 's3'; separate: boolean }
  /** The off-site target set on this page, never with its secret. */
  target: BackupTargetView | null
  /** Whether the server's environment names a bucket (the fallback). */
  hostBucket: boolean
}

export const fetchBackupsFn = createServerFn({ method: 'POST' })
  .validator((input: { workspaceId: string }) => input)
  .handler(async ({ data }): Promise<BackupsOverview> => {
    const { requireSettingsArea } = await import('#/lib/admin-platform')
    await requireSettingsArea(data.workspaceId, 'backups')

    const [
      { getPool },
      { env },
      { listBackups, readBackupSettings, resolveWorkspaceDestination },
      { readBackupTarget },
    ] = await Promise.all([
      import('#/db/pool.server'),
      import('#/env.server'),
      import('#/lib/workspace-export/backup.server'),
      import('#/lib/workspace-export/backup-target.server'),
    ])

    const pool = getPool(env.DATABASE_URL)

    const destination = await resolveWorkspaceDestination(
      pool,
      data.workspaceId,
    )

    return {
      settings: await readBackupSettings(pool, data.workspaceId),
      backups: await listBackups(pool, data.workspaceId),
      destination: { name: destination.name, separate: destination.separate },
      target: await readBackupTarget(pool, data.workspaceId),
      hostBucket: Boolean(env.SHEETBASE_BACKUP_S3_BUCKET),
    }
  })

export const saveBackupSettingsFn = createServerFn({ method: 'POST' })
  .validator(
    (input: {
      workspaceId: string
      enabled: boolean
      frequency: string
      keepCount: number
    }): SaveBackupSettingsInput => {
      if (input.frequency !== 'daily' && input.frequency !== 'weekly') {
        throw new Error('invalid frequency')
      }

      if (
        !Number.isInteger(input.keepCount) ||
        input.keepCount < KEEP_COUNT_RANGE.min ||
        input.keepCount > KEEP_COUNT_RANGE.max
      ) {
        throw new Error('invalid number of backups to keep')
      }

      return {
        workspaceId: input.workspaceId,
        enabled: input.enabled,
        frequency: input.frequency,
        keepCount: input.keepCount,
      }
    },
  )
  .handler(async ({ data }): Promise<void> => {
    const { requireSettingsArea } = await import('#/lib/admin-platform')

    const { userId } = await requireSettingsArea(
      data.workspaceId,
      'backups',
      'manage',
    )

    const [{ getPool }, { env }, { saveBackupSettings }] = await Promise.all([
      import('#/db/pool.server'),
      import('#/env.server'),
      import('#/lib/workspace-export/backup.server'),
    ])

    await saveBackupSettings(
      getPool(env.DATABASE_URL),
      data.workspaceId,
      {
        enabled: data.enabled,
        frequency: data.frequency,
        keepCount: data.keepCount,
      },
      userId,
    )
  })

export type RunBackupNowResult =
  | { ok: true; backup: BackupRecord | null }
  | { ok: false; reason: 'already_running' }
  | { ok: false; reason: 'failed'; message: string }

export const runBackupNowFn = createServerFn({ method: 'POST' })
  .validator((input: { workspaceId: string }) => input)
  .handler(async ({ data }): Promise<RunBackupNowResult> => {
    const { requireSettingsArea } = await import('#/lib/admin-platform')

    const { userId } = await requireSettingsArea(
      data.workspaceId,
      'backups',
      'manage',
    )

    const { defaultBackupDeps, runBackup } =
      await import('#/lib/workspace-export/backup.server')

    const outcome = await runBackup(defaultBackupDeps(), {
      workspaceId: data.workspaceId,
      trigger: 'manual',
      userId,
    })

    if (outcome.ok) return { ok: true, backup: outcome.backup }

    if (outcome.reason === 'already_running') return outcome

    return {
      ok: false,
      reason: 'failed',
      message: outcome.backup?.error ?? '',
    }
  })

export interface SaveBackupTargetInput {
  workspaceId: string
  bucket: string
  endpoint: string | null
  region: string
  accessKeyId: string
  secretAccessKey: string | null
  prefix: string
  pathStyle: boolean
}

export type SaveBackupTargetResult =
  | { ok: true; test: { ok: true } | { ok: false; error: string } }
  | { ok: false; error: string }

/**
 * Saves the off-site target and tests it at once, so a wrong key shows now and
 * not on the night a backup is needed. The secret is sealed and never read back.
 */
export const saveBackupTargetFn = createServerFn({ method: 'POST' })
  .validator((input: SaveBackupTargetInput) => input)
  .handler(async ({ data }): Promise<SaveBackupTargetResult> => {
    const { requireSettingsArea } = await import('#/lib/admin-platform')

    const { userId } = await requireSettingsArea(
      data.workspaceId,
      'backups',
      'manage',
    )

    const [{ getPool }, { env }, target, { raiseAlert }] = await Promise.all([
      import('#/db/pool.server'),
      import('#/env.server'),
      import('#/lib/workspace-export/backup-target.server'),
      import('#/lib/workspace-export/backup.server'),
    ])

    const parsed = target.backupTargetInput.safeParse({
      bucket: data.bucket,
      endpoint: data.endpoint || null,
      region: data.region || 'us-east-1',
      accessKeyId: data.accessKeyId,
      secretAccessKey: data.secretAccessKey || undefined,
      prefix: data.prefix,
      pathStyle: data.pathStyle,
    })

    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Check the details.',
      }
    }

    const pool = getPool(env.DATABASE_URL)

    try {
      await target.saveBackupTarget(pool, data.workspaceId, parsed.data, userId)
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not save.',
      }
    }

    const test = await target.testBackupTarget(pool, data.workspaceId)

    await raiseAlert(pool, {
      workspaceId: data.workspaceId,
      kind: 'target_changed',
      message: `Backups now go to the bucket ${parsed.data.bucket}.`,
      actor: userId,
    })

    return { ok: true, test }
  })

export const testBackupTargetFn = createServerFn({ method: 'POST' })
  .validator((input: { workspaceId: string }) => input)
  .handler(
    async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
      const { requireSettingsArea } = await import('#/lib/admin-platform')
      await requireSettingsArea(data.workspaceId, 'backups', 'manage')

      const [{ getPool }, { env }, target] = await Promise.all([
        import('#/db/pool.server'),
        import('#/env.server'),
        import('#/lib/workspace-export/backup-target.server'),
      ])

      return target.testBackupTarget(
        getPool(env.DATABASE_URL),
        data.workspaceId,
      )
    },
  )

export const removeBackupTargetFn = createServerFn({ method: 'POST' })
  .validator((input: { workspaceId: string }) => input)
  .handler(async ({ data }): Promise<void> => {
    const { requireSettingsArea } = await import('#/lib/admin-platform')

    const { userId } = await requireSettingsArea(
      data.workspaceId,
      'backups',
      'manage',
    )

    const [{ getPool }, { env }, target, { raiseAlert }] = await Promise.all([
      import('#/db/pool.server'),
      import('#/env.server'),
      import('#/lib/workspace-export/backup-target.server'),
      import('#/lib/workspace-export/backup.server'),
    ])

    const pool = getPool(env.DATABASE_URL)
    await target.removeBackupTarget(pool, data.workspaceId)

    await raiseAlert(pool, {
      workspaceId: data.workspaceId,
      kind: 'target_changed',
      message: 'The off-site backup target was removed.',
      actor: userId,
    })
  })
