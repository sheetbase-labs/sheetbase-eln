import { logger } from '#/lib/logger'

import {
  defaultBackupDeps,
  runRequestedBackups,
  sweepBackups,
} from './backup.server'
import type { BackupDeps } from './backup.server'
import { queueBackup } from './backup-job.server'

// The checks run where the timers run; each backup itself runs on the worker.
function queuedBackupDeps(): BackupDeps {
  return { ...defaultBackupDeps(), start: queueBackup }
}

declare global {
  var __sheetbaseBackupSchedulerStarted: boolean | undefined
}

export const BACKUP_SWEEP_INTERVAL_MS = 60 * 60 * 1000

export function createBackupTick(
  makeDeps: () => BackupDeps = queuedBackupDeps,
): () => Promise<void> {
  return async () => {
    const startedAt = Date.now()

    try {
      const { checked, ran, failed, queued } = await sweepBackups(makeDeps())

      if (ran > 0 || failed > 0 || queued > 0) {
        logger.info('workspace backups complete', {
          checked,
          ran,
          failed,
          queued,
          durationMs: Date.now() - startedAt,
        })
      }
    } catch (error) {
      logger.warn('workspace backup sweep failed', {
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      })
    }
  }
}

export const BACKUP_REQUEST_INTERVAL_MS = 30 * 1000

export function createRequestTick(
  makeDeps: () => BackupDeps = queuedBackupDeps,
): () => Promise<void> {
  return async () => {
    try {
      const { ran, failed, queued } = await runRequestedBackups(makeDeps())

      if (ran > 0 || failed > 0 || queued > 0) {
        logger.info('requested backups complete', { ran, failed, queued })
      }
    } catch (error) {
      logger.warn('requested backup check failed', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

let requestTimer: ReturnType<typeof setInterval> | null = null
let backupTimer: ReturnType<typeof setInterval> | null = null
let backupBootTimer: ReturnType<typeof setTimeout> | null = null

function schedulerDisabled(): boolean {
  if (process.env.SHEETBASE_SCHEDULER_ENABLED === 'false') return true

  const inTest =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true'

  return inTest && process.env.SHEETBASE_SCHEDULER_ENABLED !== 'true'
}

export interface StartBackupSchedulerOptions {
  makeDeps?: () => BackupDeps
  intervalMs?: number
  requestIntervalMs?: number
  bootDelayMs?: number
}

export function startBackupScheduler(
  options: StartBackupSchedulerOptions = {},
): void {
  if (typeof window !== 'undefined') return

  if (schedulerDisabled()) return

  if (globalThis.__sheetbaseBackupSchedulerStarted) return
  globalThis.__sheetbaseBackupSchedulerStarted = true

  const tick = createBackupTick(options.makeDeps)

  backupBootTimer = setTimeout(() => void tick(), options.bootDelayMs ?? 60_000)
  backupBootTimer.unref()
  backupTimer = setInterval(
    () => void tick(),
    options.intervalMs ?? BACKUP_SWEEP_INTERVAL_MS,
  )
  backupTimer.unref()

  const requestTick = createRequestTick(options.makeDeps)

  requestTimer = setInterval(
    () => void requestTick(),
    options.requestIntervalMs ?? BACKUP_REQUEST_INTERVAL_MS,
  )
  requestTimer.unref()
}

export function stopBackupScheduler(): void {
  if (backupBootTimer) {
    clearTimeout(backupBootTimer)
    backupBootTimer = null
  }

  if (backupTimer) {
    clearInterval(backupTimer)
    backupTimer = null
  }

  if (requestTimer) {
    clearInterval(requestTimer)
    requestTimer = null
  }

  delete globalThis.__sheetbaseBackupSchedulerStarted
}
