import type { DataClient } from '../data-client'
import type { ConnectorType } from '#/lib/metrics'
import type { ConnectorRunLogWire, ConnectorRunWire } from './types'
import {
  appendConnectorRunLog,
  completeConnectorRun,
  failConnectorRun,
  startConnectorRun,
} from './client'

export interface ConnectorRunReport<T> {
  status: 'succeeded' | 'failed'
  run: ConnectorRunWire | null
  value?: T
  errorCode?: string
  errorMessage?: string

  alreadyCompleted?: boolean
}

export type RunResultBuilder<T> = (value: T) => ConnectorRunWire['result']

export interface ConnectorRunObservability {
  onStarted: (run: ConnectorRunWire, connectorType: ConnectorType) => void
  onSucceeded: (
    run: ConnectorRunWire,
    connectorType: ConnectorType,
    durationMs: number,
  ) => void
  onFailed: (
    run: ConnectorRunWire,
    connectorType: ConnectorType,
    errorCode: string,
    durationMs: number,
  ) => void

  onStaleReconciled: (
    run: ConnectorRunWire,
    connectorType: ConnectorType,
  ) => void
}

export interface ExecuteConnectorRunOptions<T> {
  workspaceId: string
  connectorId: string

  connectorType?: ConnectorType
  triggerKind?: 'manual' | 'scheduled' | 'event'
  requestDigest?: string | null
  retryOfRunId?: string | null

  selectorDigest?: string | null

  startedMessage?: string

  buildResult?: RunResultBuilder<T>

  observability?: ConnectorRunObservability
}

export class ConnectorStepError extends Error {
  readonly code: string
  readonly detail: ConnectorRunLogWire['detail']

  constructor(
    code: string,
    message: string,
    detail: ConnectorRunLogWire['detail'] = {},
  ) {
    super(message)
    this.name = 'ConnectorStepError'
    this.code = code
    this.detail = detail
  }
}

export async function executeConnectorRun<T>(
  client: DataClient,
  options: ExecuteConnectorRunOptions<T>,
  work: (context: {
    run: ConnectorRunWire
    log: (
      stage: string,
      message: string,
      detail?: ConnectorRunLogWire['detail'],
      level?: 'info' | 'warning' | 'error',
    ) => Promise<void>
  }) => Promise<T>,
): Promise<ConnectorRunReport<T>> {
  const observability = options.observability
  const connectorType = options.connectorType ?? 'custom'
  let runStartedAt = 0
  let run: ConnectorRunWire | null = null

  try {
    run = await startConnectorRun(client, {
      ...options,
      selectorDigest: options.selectorDigest ?? null,
    })

    if (run.status !== 'running') {
      return {
        status: run.status === 'succeeded' ? 'succeeded' : 'failed',
        run,
        alreadyCompleted: true,
        errorCode: run.error_code ?? undefined,
        errorMessage: run.error_message ?? undefined,
      }
    }

    if (run.attempt > 1 && !options.retryOfRunId) {
      observability?.onStaleReconciled(run, connectorType)
    }

    runStartedAt = Date.now()
    observability?.onStarted(run, connectorType)

    if (options.startedMessage) {
      await appendConnectorRunLog(client, {
        workspaceId: options.workspaceId,
        runId: run.id,
        stage: 'start',
        message: options.startedMessage,
        detail: { attempt: run.attempt },
      })
    }

    const log = async (
      stage: string,
      message: string,
      detail: ConnectorRunLogWire['detail'] = {},
      level: 'info' | 'warning' | 'error' = 'info',
    ) => {
      await appendConnectorRunLog(client, {
        workspaceId: options.workspaceId,
        runId: run!.id,
        level,
        stage,
        message,
        detail,
      })
    }

    const value = await work({ run, log })

    const finished = await completeConnectorRun(client, {
      workspaceId: options.workspaceId,
      runId: run.id,
      result: options.buildResult?.(value) ?? {},
    })

    run = finished
    observability?.onSucceeded(run, connectorType, Date.now() - runStartedAt)

    return { status: 'succeeded', run, value }
  } catch (error) {
    const step = error instanceof ConnectorStepError ? error : null
    const errorCode = step?.code ?? 'unexpected_error'
    const errorMessage = error instanceof Error ? error.message : String(error)

    if (run && run.status === 'running') {
      try {
        await failConnectorRun(client, {
          workspaceId: options.workspaceId,
          runId: run.id,
          errorCode,
          errorMessage,
        })
        observability?.onFailed(
          run,
          connectorType,
          errorCode,
          runStartedAt > 0 ? Date.now() - runStartedAt : 0,
        )
      } catch {
        // The run stays 'running' server-side; the next attempt reconciles it
        // as stale once the staleness threshold passes.
      }
    }

    return { status: 'failed', run, errorCode, errorMessage }
  }
}
