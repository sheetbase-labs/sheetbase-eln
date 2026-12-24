import { logger } from '#/lib/logger'
import type { QueueBacklog } from './queue.server'
import { jobsRunHere, processRole, sweepsRunHere } from './process-role.server'

declare global {
  // Set by scripts/serve-production.mjs and scripts/start-worker.mjs when an
  // install pauses background work while nobody uses it.
  var __sheetbaseIdleListeners: Set<(idle: boolean) => void> | undefined

  var __sheetbaseBackgroundStarted: boolean | undefined

  // Called by scripts/start-worker.mjs on shutdown: running jobs finish first.
  var __sheetbaseStopBackground: (() => Promise<void>) | undefined

  // Set by scripts/start-worker.mjs for a worker that only runs when needed:
  // called once the queue has been empty for a while, to stop the process.
  var __sheetbaseWorkerQuiet: (() => void) | undefined
}

const WORK_CHECK_MS = 10_000

function quietAfterMs(): number {
  const parsed = Number(process.env.SHEETBASE_WORKER_QUIET_MS)

  return Number.isFinite(parsed) && parsed > 0 ? parsed : 60_000
}

function jobsDisabled(): boolean {
  if (process.env.SHEETBASE_SCHEDULER_ENABLED === 'false') return true

  const inTest =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true'

  return inTest && process.env.SHEETBASE_SCHEDULER_ENABLED !== 'true'
}

/**
 * Starts this process's share of background work, once: the sweeps and
 * schedulers, and the job queue (running jobs, or only keeping schedules).
 * Does nothing in a `web` process: there a separate worker process runs it,
 * so it never takes what page loads and saves need. See `ProcessRole`.
 */
export async function startBackgroundWork(): Promise<void> {
  if (typeof window !== 'undefined') return

  if (processRole() === 'web' || globalThis.__sheetbaseBackgroundStarted) {
    return
  }

  globalThis.__sheetbaseBackgroundStarted = true

  if (sweepsRunHere()) await startSweeps()

  if (jobsDisabled()) return

  const [
    { jobCatalogue },
    { queueBacklog, startJobRunner, stopJobRunner, resumeJobRunner },
  ] = await Promise.all([
    import('./catalogue.server'),
    import('./queue.server'),
  ])

  globalThis.__sheetbaseStopBackground = async () => {
    const { stopPipelineWorker } = await import('#/lib/pipeline-queue.server')
    stopPipelineWorker()
    await stopJobRunner()
  }

  const catalogue = jobCatalogue()
  const backlog = () => queueBacklog(catalogue.map((job) => job.name))

  await startJobRunner(catalogue, { consume: jobsRunHere() })
  logger.info('background work started', { role: processRole() })

  globalThis.__sheetbaseIdleListeners ??= new Set()
  globalThis.__sheetbaseIdleListeners.add((idle) => {
    void (idle ? stopJobRunner() : resumeJobRunner())
  })

  if (processRole() === 'sweeps') wakeWorkerForWork(backlog)

  if (processRole() === 'jobs') stopWhenQuiet(backlog)
}

/**
 * The web server of an install whose worker only runs when needed: start the
 * worker when the queue holds work that is due, such as a timed job or one
 * another process queued. Jobs queued from this process wake it at once.
 */
function wakeWorkerForWork(backlog: () => Promise<QueueBacklog>): void {
  const timer = setInterval(() => {
    backlog()
      .then(({ due }) => {
        if (due > 0) globalThis.__sheetbaseWakeWorker?.()
      })
      .catch((error) => {
        logger.warn('could not look at the job queue', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
  }, WORK_CHECK_MS)

  timer.unref()
}

/** A worker that only runs when needed: stop once nothing is due or running. */
function stopWhenQuiet(backlog: () => Promise<QueueBacklog>): void {
  let quietSince: number | null = null

  const timer = setInterval(() => {
    backlog()
      .then(({ due, active }) => {
        if (due + active > 0) {
          quietSince = null

          return
        }

        quietSince ??= Date.now()

        if (Date.now() - quietSince < quietAfterMs()) return
        clearInterval(timer)
        logger.info('background worker has no work; stopping')
        globalThis.__sheetbaseWorkerQuiet?.()
      })
      .catch((error) => {
        logger.warn('could not look at the job queue', {
          error: error instanceof Error ? error.message : String(error),
        })
      })
  }, WORK_CHECK_MS)

  timer.unref()
}

async function startSweeps(): Promise<void> {
  const starters: Array<() => Promise<void>> = [
    async () =>
      (
        await import('#/lib/pipeline-scheduler.server')
      ).startPipelineScheduler(),
    async () =>
      (await import('#/lib/pipeline-queue.server')).startPipelineWorker(),
    async () =>
      (await import('#/lib/email-scheduler.server')).startEmailScheduler(),
    async () =>
      (await import('#/lib/push-delivery.server')).startPushScheduler(),
    async () =>
      (
        await import('#/lib/extensions/channel-delivery.server')
      ).startChannelScheduler(),
    async () =>
      (
        await import('#/lib/dataset-retention-scheduler.server')
      ).startDatasetRetentionScheduler(),
    async () =>
      (
        await import('#/lib/extensions/dev-link-sweep.server')
      ).startPluginDevLinkSweep(),
    async () =>
      (
        await import('#/lib/record-formula-sweep.server')
      ).startRecordFormulaSweep(),
    async () =>
      (await import('#/lib/move-in/runner.server')).startLabMoveRunner(),
    async () =>
      (await import('#/lib/file-text-backfill.server')).startFileTextBackfill(),
    async () =>
      (await import('#/lib/embedding-index.server')).startEmbeddingIndexer(),
    async () =>
      (await import('#/lib/sample-hold.server')).startSampleHoldScheduler(),
    async () =>
      (
        await import('#/lib/data-contracts/scheduler.server')
      ).startContractScheduler(),
    async () =>
      (
        await import('#/lib/recurring-work.server')
      ).startRecurringWorkScheduler(),
    async () =>
      (await import('#/lib/absence-cover.server')).startAbsenceCoverScheduler(),
    async () =>
      (
        await import('#/lib/lab-watcher-scheduler.server')
      ).startLabWatcherScheduler(),
    async () =>
      (await import('#/lib/step-timers.server')).startStepTimerScheduler(),
    async () =>
      (
        await import('#/lib/audit-verification.server')
      ).startAuditVerificationScheduler(),
    async () =>
      (
        await import('#/lib/timestamps/stamper.server')
      ).startTimestampScheduler(),
    async () =>
      (
        await import('#/lib/provenance/lineage-emitter.server')
      ).startLineageScheduler(),
    async () =>
      (
        await import('#/lib/provenance/reproduction-requests.server')
      ).startReproductionScheduler(),
    async () =>
      (
        await import('#/lib/scheduler/plan-requests.server')
      ).startScheduleScheduler(),
    async () =>
      (await import('#/lib/lake/lake-scheduler.server')).startLakeScheduler(),
    async () =>
      (await import('#/lib/publishing/publisher.server')).startPublisher(),
    async () =>
      (
        await import('#/lib/workspace-export/backup-scheduler.server')
      ).startBackupScheduler(),
    async () =>
      (
        await import('#/lib/background-tasks/dispatch.server')
      ).startBackgroundTaskDispatcher(),
    async () => {
      const { startWebhookDeliveryEngine } =
        await import('#/lib/webhook-delivery')

      startWebhookDeliveryEngine()
    },
  ]

  const results = await Promise.allSettled(starters.map((start) => start()))

  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('background work could not start', {
        error:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      })
    }
  }
}
