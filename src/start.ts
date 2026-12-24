import { randomBytes } from 'node:crypto'

import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from '@tanstack/react-start'

import {
  applySecurityHeaders,
  injectNonceIntoHtml,
} from '#/lib/security-headers'

const pipelineSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startPipelineScheduler } =
      await import('#/lib/pipeline-scheduler.server')

    startPipelineScheduler()

    return next()
  },
)

const pipelineWorkerMiddleware = createMiddleware().server(async ({ next }) => {
  const { startPipelineWorker } = await import('#/lib/pipeline-queue.server')
  startPipelineWorker()

  return next()
})

const emailSchedulerMiddleware = createMiddleware().server(async ({ next }) => {
  const { startEmailScheduler } = await import('#/lib/email-scheduler.server')
  startEmailScheduler()

  return next()
})

const pushSchedulerMiddleware = createMiddleware().server(async ({ next }) => {
  const { startPushScheduler } = await import('#/lib/push-delivery.server')
  startPushScheduler()

  return next()
})

const channelSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startChannelScheduler } =
      await import('#/lib/extensions/channel-delivery.server')

    startChannelScheduler()

    return next()
  },
)

const datasetRetentionSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startDatasetRetentionScheduler } =
      await import('#/lib/dataset-retention-scheduler.server')

    startDatasetRetentionScheduler()

    return next()
  },
)

const pluginDevLinkSweepMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startPluginDevLinkSweep } =
      await import('#/lib/extensions/dev-link-sweep.server')

    startPluginDevLinkSweep()

    return next()
  },
)

const recordFormulaSweepMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startRecordFormulaSweep } =
      await import('#/lib/record-formula-sweep.server')

    startRecordFormulaSweep()

    return next()
  },
)

const labMoveRunnerMiddleware = createMiddleware().server(async ({ next }) => {
  const { startLabMoveRunner } = await import('#/lib/move-in/runner.server')

  startLabMoveRunner()

  return next()
})

const fileTextBackfillMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startFileTextBackfill } =
      await import('#/lib/file-text-backfill.server')

    startFileTextBackfill()

    return next()
  },
)

const embeddingIndexerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startEmbeddingIndexer } =
      await import('#/lib/embedding-index.server')

    startEmbeddingIndexer()

    return next()
  },
)

const sampleHoldSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startSampleHoldScheduler } =
      await import('#/lib/sample-hold.server')

    startSampleHoldScheduler()

    return next()
  },
)

const contractSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startContractScheduler } =
      await import('#/lib/data-contracts/scheduler.server')

    startContractScheduler()

    return next()
  },
)

const reagentExpirySchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startReagentExpiryScheduler } =
      await import('#/lib/reagent-expiry.server')

    startReagentExpiryScheduler()

    return next()
  },
)

const recurringWorkMiddleware = createMiddleware().server(async ({ next }) => {
  const { startRecurringWorkScheduler } =
    await import('#/lib/recurring-work.server')

  startRecurringWorkScheduler()

  return next()
})

const absenceCoverMiddleware = createMiddleware().server(async ({ next }) => {
  const { startAbsenceCoverScheduler } =
    await import('#/lib/absence-cover.server')

  startAbsenceCoverScheduler()

  return next()
})

const labWatcherMiddleware = createMiddleware().server(async ({ next }) => {
  const { startLabWatcherScheduler } =
    await import('#/lib/lab-watcher-scheduler.server')

  startLabWatcherScheduler()

  return next()
})

const stepTimerMiddleware = createMiddleware().server(async ({ next }) => {
  const { startStepTimerScheduler } = await import('#/lib/step-timers.server')
  startStepTimerScheduler()

  return next()
})

const auditVerificationMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startAuditVerificationScheduler } =
      await import('#/lib/audit-verification.server')

    startAuditVerificationScheduler()

    return next()
  },
)

const timestampMiddleware = createMiddleware().server(async ({ next }) => {
  const { startTimestampScheduler } =
    await import('#/lib/timestamps/stamper.server')

  startTimestampScheduler()

  return next()
})

const lineageMiddleware = createMiddleware().server(async ({ next }) => {
  const { startLineageScheduler } =
    await import('#/lib/provenance/lineage-emitter.server')

  startLineageScheduler()

  const { startReproductionScheduler } =
    await import('#/lib/provenance/reproduction-requests.server')

  startReproductionScheduler()

  return next()
})

const scheduleMiddleware = createMiddleware().server(async ({ next }) => {
  const { startScheduleScheduler } =
    await import('#/lib/scheduler/plan-requests.server')

  startScheduleScheduler()

  return next()
})

const lakeMiddleware = createMiddleware().server(async ({ next }) => {
  const { startLakeScheduler } =
    await import('#/lib/lake/lake-scheduler.server')

  startLakeScheduler()

  return next()
})

const publisherMiddleware = createMiddleware().server(async ({ next }) => {
  const { startPublisher } = await import('#/lib/publishing/publisher.server')
  startPublisher()

  return next()
})

const backupSchedulerMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startBackupScheduler } =
      await import('#/lib/workspace-export/backup-scheduler.server')

    startBackupScheduler()

    return next()
  },
)

const webhookDeliveryMiddleware = createMiddleware().server(
  async ({ next }) => {
    const { startWebhookDeliveryEngine } =
      await import('#/lib/webhook-delivery')

    startWebhookDeliveryEngine()

    return next()
  },
)

const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
})

const apiCsrfMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    const [{ enforceApiCsrf }, { env }] = await Promise.all([
      import('#/lib/api-csrf.server'),
      import('#/env.server'),
    ])

    const rejection = enforceApiCsrf(request, env.BETTER_AUTH_URL)

    if (rejection) return rejection

    return next()
  },
)

// A record's address is a page for a person and the record as JSON or JSON-LD
// for a tool that asks for data. Same address, chosen by the Accept header.
const recordAddressMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return next()

    const { dataFormatFromAccept, recordIdFromAddressPath } =
      await import('#/lib/record-address')

    const recordId = recordIdFromAddressPath(new URL(request.url).pathname)

    const format = recordId
      ? dataFormatFromAccept(request.headers.get('accept'))
      : null

    if (!recordId || !format) return next()

    const { handleRecordAddress } = await import('#/lib/record-address.server')

    return handleRecordAddress(request, recordId, format)
  },
)

const failureContextMiddleware = createMiddleware().server(
  async ({ request, next }) => {
    const [result, { annotateFailure, annotateSummary }] = await Promise.all([
      next(),
      import('#/lib/failure-context.server'),
    ])

    annotateSummary(request, result.response)
    await annotateFailure(result.response)

    return result
  },
)

const securityHeadersMiddleware = createMiddleware().server(
  async ({ next }) => {
    const result = await next()
    const headers = result.response.headers
    const contentType = headers.get('content-type') ?? ''

    const ownPolicy = headers.get('content-security-policy')

    if (ownPolicy && /(^|;)\s*sandbox\b/.test(ownPolicy)) {
      applySecurityHeaders(headers)
      headers.set('content-security-policy', ownPolicy)

      return result
    }

    if (!contentType.includes('text/html')) {
      applySecurityHeaders(headers)

      return result
    }

    if (headers.get('content-security-policy')?.includes('sandbox'))
      return result

    const nonce = randomBytes(16).toString('base64url')
    applySecurityHeaders(headers, undefined, nonce)
    const html = await result.response.text()
    const nonced = injectNonceIntoHtml(html, nonce)

    return {
      ...result,
      response: new Response(nonced, {
        status: result.response.status,
        statusText: result.response.statusText,
        headers: result.response.headers,
      }),
    }
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [
    securityHeadersMiddleware,
    failureContextMiddleware,
    pipelineSchedulerMiddleware,
    pipelineWorkerMiddleware,
    emailSchedulerMiddleware,
    pushSchedulerMiddleware,
    channelSchedulerMiddleware,
    datasetRetentionSchedulerMiddleware,
    pluginDevLinkSweepMiddleware,
    recordFormulaSweepMiddleware,
    labMoveRunnerMiddleware,
    fileTextBackfillMiddleware,
    embeddingIndexerMiddleware,
    sampleHoldSchedulerMiddleware,
    contractSchedulerMiddleware,
    reagentExpirySchedulerMiddleware,
    recurringWorkMiddleware,
    absenceCoverMiddleware,
    labWatcherMiddleware,
    stepTimerMiddleware,
    auditVerificationMiddleware,
    timestampMiddleware,
    lineageMiddleware,
    scheduleMiddleware,
    lakeMiddleware,
    publisherMiddleware,
    backupSchedulerMiddleware,
    webhookDeliveryMiddleware,
    csrfMiddleware,
    apiCsrfMiddleware,
    recordAddressMiddleware,
  ],
}))
