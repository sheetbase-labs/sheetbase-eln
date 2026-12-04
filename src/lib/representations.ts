import { z } from 'zod'
import {
  ANALYSIS_DEFINITION_VERSION,
  runAnalysis,
  validateAnalysisDefinition,
} from './analysis-definition'
import type {
  AnalysisBlockDefinition,
  AnalysisDefinition,
  AnalysisError,
  AnalysisResult,
} from './analysis-definition'
import type { FrozenAnalysis } from './analysis-block'
import { frozenAnalysisMethodMismatch } from './analysis-block'
import {
  materialiseFrozenChart,
  materialiseFrozenFacets,
  reconstructFrozenVisualisation,
} from './chart-data'
import type {
  ChartColumn,
  ChartSpec,
  FacetedChart,
  FrozenChart,
  MaterialisedChart,
} from './chart-spec'
import {
  CHART_SPEC_VERSION,
  materialiseChart,
  validateChartSpec,
} from './chart-spec'
import { PLATE_MAP_SPEC_VERSION, validatePlateMapSpec } from './plate-map'
import type { PlateMapSpec, PlateMapSpecError } from './plate-map'
import { sampleSeriesForRender } from './visualisation-pipeline'
import { filterRowsByFlags } from './dataset-flags'
import type { DatasetValueFlag } from './dataset-flags'

import type { FigureProvenanceStamp } from './visualisation-export'
import {
  promoteToChartSpec,
  validateComparativeViewConfig,
} from './comparative-view'
import type { ComparativeViewConfig } from './comparative-view'

export const REPRESENTATION_KINDS = [
  'chart',
  'plate_map',
  'analysis',
  'sheet',
] as const

export type RepresentationKind = (typeof REPRESENTATION_KINDS)[number]

export interface RepresentationSource {
  datasetId: string | null
  versionId: string | null
  recordId?: string
}

export interface SheetRepresentationConfig {
  instanceId: string
}

export const SHEET_REPRESENTATION_CONFIG_VERSION = 1 as const

export type RepresentationConfig =
  | {
      kind: 'chart'
      configVersion: typeof CHART_SPEC_VERSION
      config: ChartSpec
    }
  | {
      kind: 'plate_map'
      configVersion: typeof PLATE_MAP_SPEC_VERSION
      config: PlateMapSpec
    }
  | {
      kind: 'analysis'
      configVersion: typeof ANALYSIS_DEFINITION_VERSION
      config: AnalysisBlockDefinition
    }
  | {
      kind: 'sheet'
      configVersion: typeof SHEET_REPRESENTATION_CONFIG_VERSION
      config: SheetRepresentationConfig
    }

export interface RepresentationProvenance {
  datasetId: string | null
  versionId: string | null
  recordId?: string
  frozen: boolean
  summary: string
}

export interface RepresentationHandle {
  source: RepresentationSource
  config: RepresentationConfig
  readOnly: boolean
  provenance: RepresentationProvenance
  title?: string
}

export function representationConfigVersion(kind: RepresentationKind): number {
  switch (kind) {
    case 'chart':
      return CHART_SPEC_VERSION
    case 'plate_map':
      return PLATE_MAP_SPEC_VERSION
    case 'analysis':
      return ANALYSIS_DEFINITION_VERSION
    case 'sheet':
      return SHEET_REPRESENTATION_CONFIG_VERSION
  }
}

export function representationReadOnly(kind: RepresentationKind): boolean {
  return kind !== 'sheet'
}

function shortId(id: string): string {
  return id.slice(0, 8)
}

function describeProvenance(
  kind: RepresentationKind,
  source: RepresentationSource,
  config: RepresentationConfig,
  frozen: boolean,
): string {
  const parts: string[] = []

  if (source.datasetId) parts.push(`Dataset ${shortId(source.datasetId)}`)

  if (source.versionId) parts.push(`Version ${shortId(source.versionId)}`)
  else if (source.datasetId) parts.push(frozen ? 'snapshot' : 'live')

  if (source.recordId) parts.push(`Record ${shortId(source.recordId)}`)

  if (parts.length > 0) return parts.join(' · ')

  if (kind === 'sheet' && config.kind === 'sheet')
    return `Sheet instance ${shortId(config.config.instanceId)}`

  if (kind === 'plate_map') return 'Plate map'

  return kind
}

export function createRepresentationHandle(input: {
  source: RepresentationSource
  config: RepresentationConfig
  title?: string
  frozen?: boolean
}): RepresentationHandle {
  const kind = input.config.kind
  const expected = representationConfigVersion(kind)

  if (input.config.configVersion !== expected) {
    throw new Error(
      `${kind} configVersion must be ${expected} (got ${String(input.config.configVersion)})`,
    )
  }

  const readOnly = representationReadOnly(kind)
  const frozen = input.frozen ?? input.source.versionId != null

  return {
    source: { ...input.source },
    config: input.config,
    readOnly,
    provenance: {
      datasetId: input.source.datasetId,
      versionId: input.source.versionId,
      recordId: input.source.recordId,
      frozen,
      summary: describeProvenance(kind, input.source, input.config, frozen),
    },
    title: input.title,
  }
}

export function pinnedVersionId(handle: RepresentationHandle): string | null {
  return handle.source.versionId
}

export function isFrozenRepresentation(handle: RepresentationHandle): boolean {
  return handle.provenance.frozen
}

export function representationSourceIdentity(
  handle: RepresentationHandle,
): RepresentationSource {
  return { ...handle.source }
}

export interface RepresentationTableInput {
  columns: ChartColumn[]
  rows: Parameters<typeof runAnalysis>[2]

  flags?: DatasetValueFlag[]
}

export type RepresentationMaterialised =
  | { kind: 'chart'; materialised: MaterialisedChart }
  | {
      kind: 'analysis'
      outcome:
        | { ok: true; result: AnalysisResult }
        | { ok: false; error: AnalysisError }
    }
  | { kind: 'plate_map'; errors: PlateMapSpecError[]; wellCount: number }
  | { kind: 'sheet'; instanceId: string }

export function materialiseRepresentation(
  handle: RepresentationHandle,
  input: RepresentationTableInput,
): RepresentationMaterialised {
  switch (handle.config.kind) {
    case 'chart': {
      const { config: spec } = handle.config

      const usedFields = Object.values(spec.fields).flatMap((binding) =>
        isInput(stringInput, binding?.fieldId) ? [binding.fieldId] : [],
      )

      const rows = filterRowsByFlags(input.rows, input.flags ?? [], usedFields)

      return {
        kind: 'chart',
        materialised: materialiseChart(spec, input.columns, rows),
      }
    }

    case 'analysis': {
      const { config: definition } = handle.config

      return {
        kind: 'analysis',
        outcome: runAnalysis(
          definition,
          input.columns,
          input.rows,
          input.flags ?? [],
        ),
      }
    }

    case 'plate_map': {
      const { config: spec } = handle.config

      return {
        kind: 'plate_map',
        errors: validatePlateMapSpec(spec),
        wellCount: spec.wells.length,
      }
    }

    case 'sheet': {
      const { config } = handle.config

      return { kind: 'sheet', instanceId: config.instanceId }
    }
  }
}

export type RepresentationFrozenPayload = FrozenChart | FrozenAnalysis | null

export type RepresentationFrozenResult =
  | {
      kind: 'chart'
      materialised: MaterialisedChart
      facets: { panels: FacetedChart[]; total: number } | null
    }
  | {
      kind: 'analysis'
      outcome:
        | { ok: true; result: AnalysisResult }
        | { ok: false; error: AnalysisError }
    }
  | { kind: 'plate_map'; errors: PlateMapSpecError[]; wellCount: number }
  | { kind: 'sheet'; instanceId: string }

function isFrozenChart(v: RepresentationFrozenPayload): v is FrozenChart {
  return (
    isInput(objectInput, v) &&
    'data' in v &&
    isInput(objectInput, v.data) &&
    'series' in v.data &&
    Array.isArray(v.data.series)
  )
}

function isFrozenAnalysis(v: RepresentationFrozenPayload): v is FrozenAnalysis {
  return (
    isInput(objectInput, v) &&
    'definition' in v &&
    isInput(objectInput, v.definition)
  )
}

export function reconstructFrozenRepresentation(
  handle: RepresentationHandle,
  frozen: RepresentationFrozenPayload,
  input?: RepresentationTableInput,
): RepresentationFrozenResult {
  switch (handle.config.kind) {
    case 'chart': {
      const { config: spec } = handle.config

      if (!isFrozenChart(frozen)) {
        throw new Error('chart reconstruction requires a FrozenChart payload')
      }

      if (input) {
        const { chart, facets } = reconstructFrozenVisualisation({
          spec,
          frozen,
          rows: input.rows,
        })

        return { kind: 'chart', materialised: chart, facets }
      }

      return {
        kind: 'chart',
        materialised: materialiseFrozenChart(frozen),
        facets: materialiseFrozenFacets(frozen),
      }
    }

    case 'analysis': {
      if (!isFrozenAnalysis(frozen)) {
        throw new Error(
          'analysis reconstruction requires a FrozenAnalysis payload',
        )
      }

      const methodMismatch = frozenAnalysisMethodMismatch(frozen)

      if (methodMismatch) {
        return {
          kind: 'analysis',
          outcome: {
            ok: false,
            error: { code: 'method_mismatch', ...methodMismatch },
          },
        }
      }

      if (!input) {
        return {
          kind: 'analysis',
          outcome: { ok: false, error: { code: 'empty_dataset' } },
        }
      }

      return {
        kind: 'analysis',
        outcome: runAnalysis(
          frozen.definition,
          input.columns,
          input.rows,
          input.flags ?? [],
        ),
      }
    }

    case 'plate_map': {
      const { config: spec } = handle.config

      if (frozen !== null) {
        throw new Error('plate_map has no frozen payload')
      }

      return {
        kind: 'plate_map',
        errors: validatePlateMapSpec(spec),
        wellCount: spec.wells.length,
      }
    }

    case 'sheet': {
      const { config } = handle.config

      return { kind: 'sheet', instanceId: config.instanceId }
    }
  }
}

export function sampleRepresentationDisplay(materialised: MaterialisedChart) {
  return sampleSeriesForRender(materialised.series)
}

export function chartToRepresentationHandle(input: {
  spec: ChartSpec | null
  frozen: FrozenChart | null | undefined
  title?: string
}): RepresentationHandle | null {
  if (!input.spec) return null
  const provenance = input.frozen?.datasetProvenance ?? []
  const primary = provenance.at(0)

  const datasetId =
    (isInput(stringInput, primary?.datasetId) && primary.datasetId.length > 0
      ? primary.datasetId
      : null) ??
    input.spec.datasets.at(0)?.datasetId ??
    null

  const singlePin =
    provenance.length === 1 &&
    isInput(stringInput, primary?.datasetVersionId) &&
    primary.datasetVersionId.length > 0
      ? primary.datasetVersionId
      : null

  return createRepresentationHandle({
    source: { datasetId, versionId: singlePin },
    config: {
      kind: 'chart',
      configVersion: CHART_SPEC_VERSION,
      config: input.spec,
    },
    title: input.title,
    frozen: input.frozen != null,
  })
}

export function plateMapToRepresentationHandle(input: {
  spec: PlateMapSpec | null
  title?: string
  frozen?: boolean
}): RepresentationHandle | null {
  if (!input.spec) return null

  return createRepresentationHandle({
    source: { datasetId: null, versionId: null },
    config: {
      kind: 'plate_map',
      configVersion: PLATE_MAP_SPEC_VERSION,
      config: input.spec,
    },
    title: input.title,
    frozen: input.frozen ?? false,
  })
}

const stringInput = z.string()
const booleanInput = z.boolean()

const uuidInput = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)

const nullableUuidInput = uuidInput.nullable()
const optionalUuidInput = uuidInput.optional()

function isInput<Schema extends z.ZodType, Value>(
  schema: Schema,
  value: Value,
): value is Value & z.infer<Schema> {
  return schema.safeParse(value).success
}

const objectInput = z.custom<object>(
  (value) =>
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Legacy frozen discriminators and source diagnostics recognize native objects and arrays, not only Zod's plain-object representation.
    typeof value === 'object' && value !== null,
)

const embedInput = z.custom<{
  kind?: unknown
  configVersion?: unknown
  config?: unknown
  source?: unknown
  title?: unknown
  frozen?: unknown
}>((value) => isInput(objectInput, value) && !Array.isArray(value))

const sourceFieldsInput = z.custom<{
  datasetId?: unknown
  versionId?: unknown
  recordId?: unknown
}>((value) => isInput(objectInput, value))

const sourceIdentityInput = z.custom<RepresentationSource>(
  (value) =>
    isInput(sourceFieldsInput, value) &&
    isInput(nullableUuidInput, value.datasetId) &&
    isInput(nullableUuidInput, value.versionId) &&
    isInput(optionalUuidInput, value.recordId),
)

const sheetConfigInput = z.custom<SheetRepresentationConfig>(
  (value) =>
    (isInput(objectInput, value) || isInput(z.function(), value)) &&
    'instanceId' in value &&
    isInput(uuidInput, value.instanceId),
)

const representationConfigInput = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('chart'),
    configVersion: z.literal(CHART_SPEC_VERSION),
    config: z.custom<ChartSpec>(
      (value) => validateChartSpec(value).length === 0,
    ),
  }),
  z.object({
    kind: z.literal('plate_map'),
    configVersion: z.literal(PLATE_MAP_SPEC_VERSION),
    config: z.custom<PlateMapSpec>(
      (value) => validatePlateMapSpec(value).length === 0,
    ),
  }),
  z.object({
    kind: z.literal('analysis'),
    configVersion: z.literal(ANALYSIS_DEFINITION_VERSION),
    config: z.custom<AnalysisBlockDefinition>(
      (value) => validateAnalysisDefinition(value).length === 0,
    ),
  }),
  z.object({
    kind: z.literal('sheet'),
    configVersion: z.literal(SHEET_REPRESENTATION_CONFIG_VERSION),
    config: sheetConfigInput,
  }),
])

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Public raw embed boundary immediately inspects the envelope, then validates identity and the canonical per-kind configuration in diagnostic order.
export function validateRepresentationEmbed(input: unknown) {
  if (!isInput(embedInput, input)) {
    return { ok: false, errors: ['embed must be an object'] }
  }

  const candidate = input
  const kind = candidate.kind

  if (
    kind !== 'chart' &&
    kind !== 'plate_map' &&
    kind !== 'analysis' &&
    kind !== 'sheet'
  ) {
    return {
      ok: false,
      errors: [`unknown representation kind: ${String(kind)}`],
    }
  }

  if (candidate.configVersion !== representationConfigVersion(kind)) {
    return {
      ok: false,
      errors: [
        `${kind} configVersion must be ${representationConfigVersion(kind)} (got ${String(candidate.configVersion)})`,
      ],
    }
  }

  const source = candidate.source
  const sourceErrors: string[] = []

  if (!isInput(sourceFieldsInput, source)) {
    sourceErrors.push('source must be an object')
  } else {
    if (!isInput(nullableUuidInput, source.datasetId)) {
      sourceErrors.push('source.datasetId must be a UUID or null')
    }

    if (!isInput(nullableUuidInput, source.versionId)) {
      sourceErrors.push('source.versionId must be a UUID or null')
    }

    if (!isInput(optionalUuidInput, source.recordId)) {
      sourceErrors.push('source.recordId must be a UUID when present')
    }
  }

  if (sourceErrors.length > 0) return { ok: false, errors: sourceErrors }

  const config = representationConfigInput.safeParse({
    kind,
    configVersion: candidate.configVersion,
    config: candidate.config,
  })

  if (!config.success) {
    const messages = {
      chart: 'chart config failed the ChartSpec validator',
      plate_map: 'plate_map config failed the PlateMapSpec validator',
      analysis: 'analysis config failed the analysis definition validator',
      sheet: 'sheet config.instanceId must be a UUID',
    }

    return { ok: false, errors: [messages[kind]] }
  }

  const identity = sourceIdentityInput.parse(source)

  const typedSource: RepresentationSource = {
    datasetId: identity.datasetId,
    versionId: identity.versionId,
  }

  if (identity.recordId !== undefined) typedSource.recordId = identity.recordId

  const handle = createRepresentationHandle({
    source: typedSource,
    config: config.data,
    title: isInput(stringInput, candidate.title) ? candidate.title : undefined,
    frozen: isInput(booleanInput, candidate.frozen)
      ? candidate.frozen
      : undefined,
  })

  return { ok: true, handle, errors: [] }
}

export interface RepresentationMetadata {
  kind: RepresentationKind
  title: string | null
  datasetId: string | null
  versionId: string | null
  recordId: string | null
  configVersion: number
  frozen: boolean
  readOnly: boolean
  provenanceSummary: string
}

export function serializeRepresentationMetadata(
  handle: RepresentationHandle,
): RepresentationMetadata {
  return {
    kind: handle.config.kind,
    title: handle.title ?? null,
    datasetId: handle.source.datasetId,
    versionId: handle.source.versionId,
    recordId: handle.source.recordId ?? null,
    configVersion: handle.config.configVersion,
    frozen: handle.provenance.frozen,
    readOnly: handle.readOnly,
    provenanceSummary: handle.provenance.summary,
  }
}

export function representationExportStamp(
  handle: RepresentationHandle,
  exportedAt: string,
): FigureProvenanceStamp {
  return {
    kind: handle.config.kind,
    datasetId: handle.source.datasetId,
    versionId: handle.source.versionId,
    configVersion: handle.config.configVersion,
    exportedAt,
  }
}

export function analysisExportStamp(
  handle: RepresentationHandle,
  exportedAt: string,
  result: AnalysisResult,
): FigureProvenanceStamp {
  if (handle.config.kind !== 'analysis')
    throw new Error('analysis export stamp requires an analysis handle')

  return {
    ...representationExportStamp(handle, exportedAt),
    method: {
      id: result.method.id,
      version: result.method.version,
      label: result.method.label,
      runner: result.method.runner,
    },
    checks: result.checks.map((check) => ({
      id: check.id,
      status: check.status,
      detail: check.detail,
    })),
  }
}

export function analysisToRepresentationHandle(input: {
  definition: AnalysisDefinition | null
  datasetId: string | null
  versionId?: string | null
  title?: string
  frozen?: boolean
}): RepresentationHandle | null {
  if (!input.definition) return null

  return createRepresentationHandle({
    source: {
      datasetId: input.datasetId,
      versionId: input.versionId ?? null,
    },
    config: {
      kind: 'analysis',
      configVersion: ANALYSIS_DEFINITION_VERSION,
      config: input.definition,
    },
    title: input.title,
    frozen: input.frozen ?? input.versionId != null,
  })
}

export function sheetToRepresentationHandle(input: {
  instanceId: string | null
  title?: string
}): RepresentationHandle | null {
  if (!input.instanceId) return null

  return createRepresentationHandle({
    source: { datasetId: null, versionId: null },
    config: {
      kind: 'sheet',
      configVersion: SHEET_REPRESENTATION_CONFIG_VERSION,
      config: { instanceId: input.instanceId },
    },
    title: input.title,
    frozen: false,
  })
}

export function comparativeViewToRepresentationHandle(
  config: ComparativeViewConfig,
  columns?: ChartColumn[],
  title?: string,
): RepresentationHandle {
  const errors = validateComparativeViewConfig(config)

  if (errors.length > 0) {
    throw new Error(`Invalid comparative view config: ${errors.join('; ')}`)
  }

  const spec = promoteToChartSpec(config, columns)

  return createRepresentationHandle({
    source: {
      datasetId: config.datasetId,
      versionId: config.versionId ?? null,
    },
    config: {
      kind: 'chart',
      configVersion: CHART_SPEC_VERSION,
      config: spec,
    },
    title: title ?? `${config.viewType} compare`,
    frozen: config.versionId != null,
  })
}
