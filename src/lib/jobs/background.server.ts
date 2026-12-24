import { logger } from '#/lib/logger'
import { backgroundRunsHere, processRole } from './process-role.server'

declare global {
  // Set by scripts/serve-production.mjs and scripts/start-worker.mjs when an
  // install pauses background work while nobody uses it.
  var __sheetbaseIdleListeners: Set<(idle: boolean) => void> | undefined

  var __sheetbaseBackgroundStarted: boolean | undefined

  // Called by scripts/start-worker.mjs on shutdown: running jobs finish first.
  var __sheetbaseStopBackground: (() => Promise<void>) | undefined
}

function jobsDisabled(): boolean {
  if (process.env.SHEETBASE_SCHEDULER_ENABLED === 'false') return true

  const inTest =
    process.env.NODE_ENV === 'test' || process.env.VITEST === 'true'

  return inTest && process.env.SHEETBASE_SCHEDULER_ENABLED !== 'true'
}

/**
 * Starts every sweep, scheduler and the job queue worker in this process,
 * once. Does nothing in a `web` process: there a separate worker process
 * runs them, so they never take what page loads and saves need.
 */
export async function startBackgroundWork(): Promise<void> {
  if (typeof window !== 'undefined') return

  if (!backgroundRunsHere() || globalThis.__sheetbaseBackgroundStarted) return
  globalThis.__sheetbaseBackgroundStarted = true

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

  if (jobsDisabled()) return

  const [{ jobCatalogue }, { startJobRunner, stopJobRunner, resumeJobRunner }] =
    await Promise.all([import('./catalogue.server'), import('./queue.server')])

  globalThis.__sheetbaseStopBackground = async () => {
    const { stopPipelineWorker } = await import('#/lib/pipeline-queue.server')
    stopPipelineWorker()
    await stopJobRunner()
  }

  await startJobRunner(jobCatalogue())
  logger.info('background work started', { role: processRole() })

  globalThis.__sheetbaseIdleListeners ??= new Set()
  globalThis.__sheetbaseIdleListeners.add((idle) => {
    void (idle ? stopJobRunner() : resumeJobRunner())
  })
}
