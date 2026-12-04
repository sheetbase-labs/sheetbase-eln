export type MetricsEnvironment =
  'development' | 'test' | 'staging' | 'production'

export const HTTP_ROUTES = [
  'db_proxy',
  'files_upload',
  'files_download',
  'files_upload_authorize',
  'health',
  'metrics',
] as const

export type HttpRoute = (typeof HTTP_ROUTES)[number]

export const CONNECTOR_ERROR_CODES = [
  'unexpected_error',
  'parse_failed',
  'mapping_failed',
  'validation_failed',
  'commit_failed',
  'connection_failed',
  'authentication_failed',
  'source_not_found',
  'download_failed',
  'query_failed',
  'row_limit_exceeded',
  'stale_run_reconciled',
] as const

export const CONNECTOR_TYPES = [
  'instrument',
  'storage',
  'webhook',
  'database',
  'custom',
] as const

export type ConnectorType = (typeof CONNECTOR_TYPES)[number]

export const HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const

export const FILE_OPERATIONS = ['upload', 'download'] as const

export type FileOperation = (typeof FILE_OPERATIONS)[number]

export const DATASET_RPC_OPERATIONS = [
  'query_dataset_rows',
  'query_dataset_version_rows',
  'commit_dataset_row_batch',
  'snapshot_dataset',
  'search',
] as const

export type DatasetRpcOperation = (typeof DATASET_RPC_OPERATIONS)[number]

export const PIPELINE_STAGES = [
  'materialize_inputs',
  'transform',
  'output_commit',
  'dataset_commit',
  'dataset_snapshot',
  'total',
] as const

export type PipelineStage = (typeof PIPELINE_STAGES)[number]

export const PIPELINE_OUTCOMES = ['succeeded', 'failed', 'cancelled'] as const

export const PIPELINE_TRIGGER_KINDS = ['manual', 'scheduled', 'event'] as const

export const MODEL_NAMES = [
  'sheetbase-assist-1',
  'sheetbase-summarise-1',
] as const

export type ModelName = (typeof MODEL_NAMES)[number]

export const MODEL_OUTCOMES = ['ok', 'rejected', 'error'] as const

export type ModelOutcome = (typeof MODEL_OUTCOMES)[number]

export const MODEL_ERROR_CODES = [
  'model_not_allowed',
  'tool_not_allowed',
  'actor_mismatch',
  'budget_exhausted',
  'provider_error',
] as const

export type ModelErrorCode = (typeof MODEL_ERROR_CODES)[number]

export const SIZE_BUCKETS = ['small', 'medium', 'large', 'xlarge'] as const

export type SizeBucket = (typeof SIZE_BUCKETS)[number]

export function sizeBucketFor(rows: number): SizeBucket {
  if (rows < 1_000) return 'small'

  if (rows < 10_000) return 'medium'

  if (rows < 50_000) return 'large'

  return 'xlarge'
}

export const FILE_OUTCOMES = [
  'ok',
  'oversize',
  'checksum_mismatch',
  'conflict',
  'not_found',
  'not_uploadable',
  'missing',
  'rate_limited',
  'error',
] as const

export type FileOutcome = (typeof FILE_OUTCOMES)[number]

interface Labels {
  [key: string]: string
}

function foldBounded(allowed: readonly string[], value: string): string {
  return allowed.includes(value) ? value : 'other'
}

function labelValue(values: Labels, name: string): string | undefined {
  return Object.hasOwn(values, name) ? values[name] : undefined
}

function labelKey(names: readonly string[], values: Labels): string | null {
  if (names.length === 0) return ''
  const parts: string[] = []

  for (const name of names) {
    const value = labelValue(values, name)

    if (value === undefined) return null
    parts.push(`${name}="${escapeLabel(value)}"`)
  }

  return parts.join(',')
}

function bounderFor(
  bounders: Record<string, readonly string[]>,
  name: string,
): readonly string[] | undefined {
  return Object.hasOwn(bounders, name) ? bounders[name] : undefined
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
}

export class Counter {
  readonly values = new Map<string, number>()
  readonly labelNames: readonly string[]

  constructor(
    readonly name: string,
    readonly help: string,
    labelNames: readonly string[] = [],
    private readonly bounders: Record<string, readonly string[]> = {},
  ) {
    this.labelNames = labelNames
  }

  inc(values: Labels = {}, by = 1): void {
    const bounded: Labels = {}

    for (const name of this.labelNames) {
      const raw = labelValue(values, name)

      const allowed = bounderFor(this.bounders, name)
      bounded[name] =
        raw === undefined ? 'other' : allowed ? foldBounded(allowed, raw) : raw
    }

    const key = labelKey(this.labelNames, bounded) ?? ''
    this.values.set(key, (this.values.get(key) ?? 0) + by)
  }

  render(): string {
    const lines = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} counter`,
    ]

    if (this.values.size === 0) {
      if (this.labelNames.length === 0) lines.push(`${this.name} 0`)
    } else {
      for (const [key, value] of this.values) {
        lines.push(`${this.name}${key ? `{${key}}` : ''} ${value}`)
      }
    }

    return lines.join('\n')
  }
}

const DEFAULT_BUCKETS = [
  0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
]

export class Histogram {
  readonly series = new Map<
    string,
    { buckets: number[]; sum: number; count: number }
  >()
  readonly labelNames: readonly string[]

  constructor(
    readonly name: string,
    readonly help: string,
    labelNames: readonly string[] = [],
    private readonly bounders: Record<string, readonly string[]> = {},
    readonly buckets: readonly number[] = DEFAULT_BUCKETS,
  ) {
    this.labelNames = labelNames
  }

  observe(values: Labels, seconds: number): void {
    const bounded: Labels = {}

    for (const name of this.labelNames) {
      const raw = labelValue(values, name)

      const allowed = bounderFor(this.bounders, name)
      bounded[name] =
        raw === undefined ? 'other' : allowed ? foldBounded(allowed, raw) : raw
    }

    const key = labelKey(this.labelNames, bounded) ?? ''
    let series = this.series.get(key)

    if (!series) {
      series = {
        buckets: Array.from({ length: this.buckets.length }, () => 0),
        sum: 0,
        count: 0,
      }
      this.series.set(key, series)
    }

    for (let i = 0; i < this.buckets.length; i += 1) {
      if (seconds <= this.buckets[i]) series.buckets[i] += 1
    }

    series.sum += seconds
    series.count += 1
  }

  render(): string {
    const lines = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} histogram`,
    ]

    for (const [key, series] of this.series) {
      for (let i = 0; i < this.buckets.length; i += 1) {
        const labels = key
          ? `${key},le="${this.buckets[i]}"`
          : `le="${this.buckets[i]}"`

        lines.push(`${this.name}{${labels}} ${series.buckets[i]}`)
      }

      const infLabels = key ? `${key},le="+Inf"` : 'le="+Inf"'
      lines.push(`${this.name}{${infLabels}} ${series.count}`)
      lines.push(`${this.name}_sum${key ? `{${key}}` : ''} ${series.sum}`)
      lines.push(`${this.name}_count${key ? `{${key}}` : ''} ${series.count}`)
    }

    return lines.join('\n')
  }
}

export class Gauge {
  readonly values = new Map<string, number>()
  readonly labelNames: readonly string[]

  constructor(
    readonly name: string,
    readonly help: string,
    labelNames: readonly string[] = [],
    private readonly bounders: Record<string, readonly string[]> = {},
  ) {
    this.labelNames = labelNames
  }

  set(value: number, values: Labels = {}): void {
    const bounded: Labels = {}

    for (const name of this.labelNames) {
      const raw = labelValue(values, name)

      const allowed = bounderFor(this.bounders, name)
      bounded[name] =
        raw === undefined ? 'other' : allowed ? foldBounded(allowed, raw) : raw
    }

    const key = labelKey(this.labelNames, bounded) ?? ''
    this.values.set(key, value)
  }

  inc(values: Labels = {}, by = 1): void {
    const key = labelKey(this.labelNames, values) ?? ''
    this.values.set(key, (this.values.get(key) ?? 0) + by)
  }

  dec(values: Labels = {}, by = 1): void {
    const key = labelKey(this.labelNames, values) ?? ''
    this.values.set(key, (this.values.get(key) ?? 0) - by)
  }

  render(): string {
    const lines = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} gauge`,
    ]

    if (this.values.size === 0) {
      if (this.labelNames.length === 0) lines.push(`${this.name} 0`)
    } else {
      for (const [key, value] of this.values) {
        lines.push(`${this.name}${key ? `{${key}}` : ''} ${value}`)
      }
    }

    return lines.join('\n')
  }
}

export function createMetricsRegistry() {
  const httpRequests = new Counter(
    'sheetbase_http_requests_total',
    'HTTP requests handled by the application server.',
    ['route', 'method', 'status'],
    { route: HTTP_ROUTES, method: HTTP_METHODS },
  )

  const httpDuration = new Histogram(
    'sheetbase_http_request_duration_seconds',
    'HTTP request duration by route and method.',
    ['route', 'method'],
    { route: HTTP_ROUTES, method: HTTP_METHODS },
  )

  const dbUpstreamRequests = new Counter(
    'sheetbase_db_upstream_requests_total',
    'PostgREST upstream responses by public error category.',
    ['category'],
    {
      category: [
        'ok',
        'validation_error',
        'unauthenticated',
        'permission_denied',
        'not_found',
        'conflict',
        'rate_limited',
        'service_unavailable',
        'server_error',
      ],
    },
  )

  const dbUpstreamDuration = new Histogram(
    'sheetbase_db_upstream_duration_seconds',
    'PostgREST upstream duration by HTTP method.',
    ['method'],
    { method: HTTP_METHODS },
  )

  const connectorRuns = new Counter(
    'sheetbase_connector_runs_total',
    'Connector run outcomes by connector type.',
    ['connector_type', 'outcome'],
    {
      connector_type: CONNECTOR_TYPES,
      outcome: ['started', 'succeeded', 'failed', 'stale_reconciled'],
    },
  )

  const connectorRunFailures = new Counter(
    'sheetbase_connector_run_failures_total',
    'Connector run failures by bounded error code.',
    ['connector_type', 'error_code'],
    { connector_type: CONNECTOR_TYPES, error_code: CONNECTOR_ERROR_CODES },
  )

  const connectorRunDuration = new Histogram(
    'sheetbase_connector_run_duration_seconds',
    'Connector run duration by connector type and outcome.',
    ['connector_type', 'outcome'],
    { connector_type: CONNECTOR_TYPES, outcome: ['succeeded', 'failed'] },
    [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 15, 60, 300],
  )

  const fileOperations = new Counter(
    'sheetbase_file_operations_total',
    'File upload/download outcomes.',
    ['operation', 'outcome'],
    { operation: FILE_OPERATIONS, outcome: FILE_OUTCOMES },
  )

  const fileBytes = new Counter(
    'sheetbase_file_bytes_total',
    'Bytes transferred through file byte routes.',
    ['operation'],
    { operation: FILE_OPERATIONS },
  )

  const fileDuration = new Histogram(
    'sheetbase_file_operation_duration_seconds',
    'File operation duration.',
    ['operation'],
    { operation: FILE_OPERATIONS },
  )

  const datasetRpcDuration = new Histogram(
    'sheetbase_dataset_rpc_duration_seconds',
    'Dataset/Pipeline RPC duration observed at the same-origin proxy.',
    ['operation'],
    { operation: DATASET_RPC_OPERATIONS },
    [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30],
  )

  const datasetCommitDuration = new Histogram(
    'sheetbase_dataset_commit_duration_seconds',
    'Dataset row-batch commit duration by bounded row-count bucket.',
    ['size_bucket'],
    { size_bucket: SIZE_BUCKETS },
    [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
  )

  const datasetSnapshotDuration = new Histogram(
    'sheetbase_dataset_snapshot_duration_seconds',
    'Dataset Version snapshot duration by bounded row-count bucket.',
    ['size_bucket'],
    { size_bucket: SIZE_BUCKETS },
    [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 120, 300],
  )

  const pipelineStageDuration = new Histogram(
    'sheetbase_pipeline_stage_duration_seconds',
    'Pipeline execution stage duration.',
    ['stage'],
    { stage: PIPELINE_STAGES },
    [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 15, 30, 60, 120],
  )

  const pipelineRuns = new Counter(
    'sheetbase_pipeline_runs_total',
    'Pipeline run outcomes by trigger kind.',
    ['trigger_kind', 'outcome'],
    { trigger_kind: PIPELINE_TRIGGER_KINDS, outcome: PIPELINE_OUTCOMES },
  )

  const pipelineActiveRuns = new Gauge(
    'sheetbase_pipeline_active_runs',
    'Pipeline runs currently executing in this process.',
  )

  const schedulerSweepDuration = new Histogram(
    'sheetbase_scheduler_sweep_duration_seconds',
    'Pipeline scheduler sweep duration.',
    [],
    {},
    [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 15, 60],
  )

  const schedulerDueOccurrences = new Counter(
    'sheetbase_scheduler_due_occurrences_total',
    'Due occurrences started by the pipeline scheduler sweep.',
  )

  const schedulerRecoveredOccurrences = new Counter(
    'sheetbase_scheduler_recovered_occurrences_total',
    'Stale crashed occurrences recovered by the pipeline scheduler sweep.',
  )

  const schedulerEventsProcessed = new Counter(
    'sheetbase_scheduler_events_processed_total',
    'Change events consumed by event-trigger pipeline schedules.',
  )

  const searchDuration = new Histogram(
    'sheetbase_search_duration_seconds',
    'Global search RPC duration observed at the same-origin proxy.',
    [],
    {},
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  )

  const modelCalls = new Counter(
    'sheetbase_model_calls_total',
    'Governed model calls by model and outcome.',
    ['model', 'outcome'],
    { model: MODEL_NAMES, outcome: MODEL_OUTCOMES },
  )

  const modelCost = new Counter(
    'sheetbase_model_cost_microusd_total',
    'Estimated model cost in micro-USD by model.',
    ['model'],
    { model: MODEL_NAMES },
  )

  const modelErrors = new Counter(
    'sheetbase_model_errors_total',
    'Governed model-call failures by model and bounded error code.',
    ['model', 'code'],
    { model: MODEL_NAMES, code: MODEL_ERROR_CODES },
  )

  const modelDuration = new Histogram(
    'sheetbase_model_duration_seconds',
    'Governed model-call provider latency by model.',
    ['model'],
    { model: MODEL_NAMES },
    [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  )

  const metrics = [
    httpRequests,
    dbUpstreamRequests,
    connectorRuns,
    connectorRunFailures,
    fileOperations,
    fileBytes,
    pipelineRuns,
    schedulerDueOccurrences,
    schedulerRecoveredOccurrences,
    schedulerEventsProcessed,
    modelCalls,
    modelCost,
    modelErrors,
  ]

  const histograms = [
    httpDuration,
    dbUpstreamDuration,
    connectorRunDuration,
    fileDuration,
    datasetRpcDuration,
    datasetCommitDuration,
    datasetSnapshotDuration,
    pipelineStageDuration,
    schedulerSweepDuration,
    searchDuration,
    modelDuration,
  ]

  const gauges = [pipelineActiveRuns]

  return {
    httpRequests,
    httpDuration,
    dbUpstreamRequests,
    dbUpstreamDuration,
    connectorRuns,
    connectorRunFailures,
    connectorRunDuration,
    fileOperations,
    fileBytes,
    fileDuration,
    datasetRpcDuration,
    datasetCommitDuration,
    datasetSnapshotDuration,
    pipelineStageDuration,
    pipelineRuns,
    pipelineActiveRuns,
    schedulerSweepDuration,
    schedulerDueOccurrences,
    schedulerRecoveredOccurrences,
    schedulerEventsProcessed,
    searchDuration,
    modelCalls,
    modelCost,
    modelErrors,
    modelDuration,

    render(): string {
      const all = [...metrics, ...histograms, ...gauges]

      return all.map((m) => m.render()).join('\n\n') + '\n'
    },
  }
}

export type MetricsRegistry = ReturnType<typeof createMetricsRegistry>

export const metrics: MetricsRegistry = createMetricsRegistry()

export function boundedConnectorErrorCode(
  code: string | null | undefined,
): string {
  if (!code) return 'unexpected_error'

  return foldBounded(CONNECTOR_ERROR_CODES, code)
}
