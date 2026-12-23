import { z } from 'zod'
import {
  CURVE_MIN_POINTS,
  CURVE_MODELS,
  curveEc50,
  curveInverse,
  curveIsLogistic,
  curveKeyLabel,
  fitCurve,
} from './curve-fit'
import type { CurveFit, CurveModel, CurveParameterEstimate } from './curve-fit'
import {
  kaplanMeier,
  logRankTest,
  mannWhitneyU,
  pairedTTest,
  postHocComparisons,
  studentTTest,
  welchTTest,
} from './stats-tests'
import type {
  KaplanMeierCurve,
  LogRankResult,
  PostHocMethod,
  SurvivalObservation,
  TTestResult,
} from './stats-tests'
import {
  breuschPaganTest,
  brownForsytheTest,
  jarqueBeraTest,
  olsFitWithInference,
  oneWayAnova,
  polyEval,
  summaryStats,
  tCritical95,
  tTwoSidedP,
} from './stats'
import type { LinearModelFit, OneWayAnovaResult, SummaryStats } from './stats'
import { buildFlagIndex, isValueFlagged } from './dataset-flags'
import type { DatasetValueFlag } from './dataset-flags'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'

import type { ChartColumn, ChartSpec, DatasetRef } from './chart-spec'
import type { DatasetRowInput } from './dataset-product'
import { t } from '#/copy'

export const ANALYSIS_DEFINITION_VERSION = 1 as const

export const ANALYSIS_KINDS = [
  'descriptive',
  'regression',
  'curve',
  'comparison',
  'survival',
] as const

export const ANALYSIS_BLOCK_KINDS = [...ANALYSIS_KINDS, 'chart'] as const

export const COLUMN_TRANSFORMS = ['none', 'log10', 'ln'] as const

export type ColumnTransform = (typeof COLUMN_TRANSFORMS)[number]

export const MAX_DEGREE = 4 as const

export const ANALYSIS_METHOD_VERSION = 1 as const

export const ANALYSIS_RUNNER = 'sheetbase-analysis-kernel@1' as const

export const ANALYSIS_METHOD_IDS = [
  'descriptive',
  'linear_model',
  'one_way_anova',
  'logistic_curve',
  'michaelis_menten',
  'exp_decay',
  'exp_growth',
  'two_group_t_test',
  'paired_t_test',
  'rank_sum_test',
  'anova_post_hoc',
  'kaplan_meier',
] as const

export type AnalysisMethodId = (typeof ANALYSIS_METHOD_IDS)[number]

export type AssumptionCheckStatus = 'pass' | 'warn' | 'fail' | 'not_checked'

export interface AssumptionCheck {
  id: string
  label: string
  status: AssumptionCheckStatus

  group?: string

  statistic?: number

  pValue?: number
  detail: string

  remedy?: string
}

export interface AnalysisMethod {
  id: AnalysisMethodId

  version: number
  label: string

  statement: string

  runner: string
}

export function analysisMethodFor(
  definition: AnalysisDefinition,
): AnalysisMethod {
  const base = { version: ANALYSIS_METHOD_VERSION, runner: ANALYSIS_RUNNER }

  if (definition.kind === 'descriptive') {
    if (definition.group)
      return {
        ...base,
        id: 'one_way_anova',
        label: t('data.analysisDefinition.oneWayAnova'),
        statement: t('data.analysisDefinition.oneWayFixedEffects'),
      }

    return {
      ...base,
      id: 'descriptive',
      label: t('data.analysisDefinition.descriptiveStatistics'),
      statement: t('data.analysisDefinition.groupedSummaryStatisticsModel'),
    }
  }

  if (definition.kind === 'survival')
    return {
      ...base,
      id: 'kaplan_meier',
      label: t('data.analysisDefinition.kaplanMeier'),
      statement: t('data.analysisDefinition.kaplanMeierStatement'),
    }

  if (definition.kind === 'comparison') {
    const test = definition.test ?? 'welch'

    if (test === 'paired')
      return {
        ...base,
        id: 'paired_t_test',
        label: t('data.analysisDefinition.pairedTTest'),
        statement: t('data.analysisDefinition.pairedTTestStatement'),
      }

    if (test === 'mann_whitney')
      return {
        ...base,
        id: 'rank_sum_test',
        label: t('data.analysisDefinition.mannWhitney'),
        statement: t('data.analysisDefinition.mannWhitneyStatement'),
      }

    if (test === 'anova')
      return {
        ...base,
        id: 'anova_post_hoc',
        label: t('data.analysisDefinition.anovaPostHoc'),
        statement: t('data.analysisDefinition.anovaPostHocStatement'),
      }

    return {
      ...base,
      id: 'two_group_t_test',
      label:
        test === 'student'
          ? t('data.analysisDefinition.studentTTest')
          : t('data.analysisDefinition.welchTTest'),
      statement:
        test === 'student'
          ? t('data.analysisDefinition.studentTTestStatement')
          : t('data.analysisDefinition.welchTTestStatement'),
    }
  }

  if (definition.kind === 'curve') {
    const model = definition.model ?? '4pl'

    if (!curveIsLogistic(model))
      return {
        ...base,
        id: model,
        label: t(`data.analysisDefinition.curveFit.${model}`),
        statement: t(`data.analysisDefinition.curveStatement.${model}`),
      }

    return {
      ...base,
      id: 'logistic_curve',
      label:
        model === '5pl'
          ? t('data.analysisDefinition.fiveParameterLogisticFit')
          : t('data.analysisDefinition.fourParameterLogisticFit'),
      statement: t('data.analysisDefinition.logisticCurveStatement', {
        model: model === '5pl' ? '5PL' : '4PL',
      }),
    }
  }

  const degree = definition.degree ?? 1

  return {
    ...base,
    id: 'linear_model',
    label:
      degree === 1
        ? t('data.analysisDefinition.linearModelOrdinaryLeast')
        : t('data.analysisDefinition.polynomialLinearModelDegree', { degree }),
    statement: t('data.analysisDefinition.ordinaryLeastSquaresFit', { degree }),
  }
}

export interface AnalysisFieldBinding {
  fieldId: string
}

interface AnalysisDefinitionBase {
  definitionVersion: typeof ANALYSIS_DEFINITION_VERSION

  datasets: DatasetRef[]

  chart?: ChartSpec | null
}

export interface DescriptiveDefinition extends AnalysisDefinitionBase {
  kind: 'descriptive'

  value: AnalysisFieldBinding

  group?: AnalysisFieldBinding | null
}

export interface RegressionDefinition extends AnalysisDefinitionBase {
  kind: 'regression'
  outcome: AnalysisFieldBinding
  predictor: AnalysisFieldBinding

  degree?: number

  outcomeTransform?: ColumnTransform
  predictorTransform?: ColumnTransform

  group?: AnalysisFieldBinding | null
}

export interface CurveDefinition extends AnalysisDefinitionBase {
  kind: 'curve'

  dose: AnalysisFieldBinding

  response: AnalysisFieldBinding

  model?: CurveModel

  label?: AnalysisFieldBinding | null

  group?: AnalysisFieldBinding | null
}

export const COMPARISON_TESTS = [
  'welch',
  'student',
  'paired',
  'mann_whitney',
  'anova',
] as const

export type ComparisonTest = (typeof COMPARISON_TESTS)[number]

export const COMPARISON_POST_HOCS = [
  'tukey',
  'dunnett',
  'bonferroni',
  'holm',
  'none',
] as const

export type ComparisonPostHoc = (typeof COMPARISON_POST_HOCS)[number]

export interface ComparisonDefinition extends AnalysisDefinitionBase {
  kind: 'comparison'

  value: AnalysisFieldBinding

  group: AnalysisFieldBinding

  test?: ComparisonTest

  postHoc?: ComparisonPostHoc

  control?: string | null

  pair?: AnalysisFieldBinding | null

  alpha?: number
}

export interface SurvivalDefinition extends AnalysisDefinitionBase {
  kind: 'survival'

  time: AnalysisFieldBinding

  event: AnalysisFieldBinding
  group?: AnalysisFieldBinding | null
}

export type AnalysisDefinition =
  | DescriptiveDefinition
  | RegressionDefinition
  | CurveDefinition
  | ComparisonDefinition
  | SurvivalDefinition

export interface ChartDefinition {
  definitionVersion: typeof ANALYSIS_DEFINITION_VERSION
  datasets: DatasetRef[]
  kind: 'chart'
  chart: ChartSpec
}

export type AnalysisBlockDefinition = AnalysisDefinition | ChartDefinition

const boundField = z.object({ fieldId: z.string() })

/** The columns an analysis reads: every field it binds, groups included. */
export function analysisFieldIds(definition: AnalysisDefinition): Set<string> {
  const ids = new Set<string>()

  for (const [key, value] of Object.entries(definition)) {
    const bound = key === 'datasets' ? null : boundField.safeParse(value)

    if (bound?.success) ids.add(bound.data.fieldId)
  }

  return ids
}

export function analysisBlockParts(definition: AnalysisBlockDefinition) {
  return {
    statistic: definition.kind === 'chart' ? null : definition,
    chart: definition.chart ?? null,
  }
}

export interface DescriptiveRow {
  group: string

  missing: number
  stats: SummaryStats
}

export interface RegressionFitRow {
  group: string
  n: number
  degree: number
  coefficients: number[]
  r2: number
  rmse: number
  equation: string

  dfResidual: number

  sigma: number | null

  adjR2: number | null

  f: number | null

  fP: number | null

  terms: LinearModelTerm[]
}

export interface LinearModelTerm {
  term: string
  estimate: number

  se: number | null

  ci95: { lo: number; hi: number } | null

  t: number | null

  p: number | null
}

export interface DescriptiveResult {
  kind: 'descriptive'
  method: AnalysisMethod
  checks: AssumptionCheck[]

  rows: DescriptiveRow[]

  anova: OneWayAnovaResult | null
}

export interface RegressionResult {
  kind: 'regression'
  method: AnalysisMethod
  checks: AssumptionCheck[]

  rows: RegressionFitRow[]
}

export interface CurveReadBack {
  role: 'standard' | 'unknown'

  label: string | null

  dose: number | null
  response: number

  concentration: number | null

  recovery: number | null

  status: 'in_range' | 'above_range' | 'below_range' | 'off_curve'
}

export interface CurveFitRow {
  group: string
  model: CurveModel

  n: number
  parameters: CurveParameterEstimate[]
  r2: number
  rmse: number
  dfResidual: number
  sigma: number | null

  ec50: number
  ec50Ci95: { lo: number; hi: number } | null

  ecLabel: string
  falling: boolean

  range: { min: number; max: number }

  equation: string
  readBack: CurveReadBack[]
}

export interface CurveResult {
  kind: 'curve'
  method: AnalysisMethod
  checks: AssumptionCheck[]

  rows: CurveFitRow[]
}

export interface ComparisonPair {
  group1: string
  group2: string

  difference: number | null
  ci95: { lo: number; hi: number } | null

  statistic: number
  statisticLabel: 't' | 'U' | 'q'
  df: number | null

  p: number
  adjusted: boolean
  effectSize: number | null
  effectLabel: 'cohens_d' | 'rank_biserial' | null
  significant: boolean
}

export interface ComparisonResult {
  kind: 'comparison'
  method: AnalysisMethod
  checks: AssumptionCheck[]
  test: ComparisonTest
  alpha: number
  groups: DescriptiveRow[]

  omnibus: OneWayAnovaResult | null
  postHoc: PostHocMethod | null
  control: string | null
  pairs: ComparisonPair[]

  pairedSubjects: number | null

  pMethod: 'exact' | 'normal_approximation' | null
}

export interface SurvivalGroupCurve extends KaplanMeierCurve {
  missing: number
}

export interface SurvivalResult {
  kind: 'survival'
  method: AnalysisMethod
  checks: AssumptionCheck[]
  curves: SurvivalGroupCurve[]
  logRank: LogRankResult | null

  maxTime: number
}

export type AnalysisResult =
  | DescriptiveResult
  | RegressionResult
  | CurveResult
  | ComparisonResult
  | SurvivalResult

export type AnalysisError =
  | { code: 'missing_field'; fields: string[] }
  | { code: 'empty_dataset' }
  | { code: 'no_statistic' }
  | { code: 'insufficient_data'; group: string; needed: number }
  | { code: 'singular_fit'; group: string }
  | { code: 'needs_groups'; needed: number; found: number }
  | { code: 'unknown_control'; control: string }
  | { code: 'no_pairs' }
  | { code: 'curve_not_fitted'; group: string; needed: number }
  | {
      code: 'nonpositive_transform'
      field: 'outcome' | 'predictor'
      count: number
    }
  | { code: 'no_numeric_values'; field: string }
  | { code: 'method_mismatch'; recorded: number; current: number }

export type AnalysisDefinitionError = {
  code:
    | 'invalid_shape'
    | 'missing_field'
    | 'unsupported_dataset_count'
    | 'invalid_value'
    | 'unsupported_kind'
    | 'unsupported_definition_version'
  field?: string
  message: string
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const objectInput = z.custom<object>(
  (value) => Object(value) === value && !Array.isArray(value),
)

const stringInput = z.string()
const numberInput = z.number()
const booleanInput = z.boolean()
const kindInput = z.enum(ANALYSIS_BLOCK_KINDS)
const comparisonTestInput = z.enum(COMPARISON_TESTS)
const postHocInput = z.enum(COMPARISON_POST_HOCS)
const curveModelInput = z.enum(CURVE_MODELS)
const transformInput = z.enum(COLUMN_TRANSFORMS)

function isInput<Schema extends z.ZodType, Value>(
  schema: Schema,
  value: Value,
): value is Value & z.infer<Schema> {
  return schema.safeParse(value).success
}

const definitionInput = z.custom<{
  definitionVersion?: unknown
  datasets?: unknown
  kind?: unknown
  chart?: unknown
  value?: unknown
  group?: unknown
  pair?: unknown
  test?: unknown
  postHoc?: unknown
  alpha?: unknown
  control?: unknown
  time?: unknown
  event?: unknown
  dose?: unknown
  response?: unknown
  label?: unknown
  model?: unknown
  outcome?: unknown
  predictor?: unknown
  degree?: unknown
  outcomeTransform?: unknown
  predictorTransform?: unknown
}>((value) => isInput(objectInput, value))

const bindingInput = z.custom<{ fieldId?: unknown }>((value) =>
  isInput(objectInput, value),
)

const datasetRefInput = z.custom<{ datasetId?: unknown }>((value) =>
  isInput(objectInput, value),
)

const chartInput = z.custom<{ datasets?: unknown; fields?: unknown }>((value) =>
  isInput(objectInput, value),
)

const chartFieldsInput = z.custom<{ y?: unknown }>((value) =>
  isInput(objectInput, value),
)

function isUuid<Value>(v: Value): v is Value & string {
  return isInput(stringInput, v) && UUID_RE.test(v)
}

function validateBinding<Value>(
  v: Value,
  field: string,
  required: boolean,
): AnalysisDefinitionError[] {
  if (v === null || v === undefined) {
    return required
      ? [{ code: 'missing_field', field, message: `${field} is required` }]
      : []
  }

  if (!isInput(bindingInput, v))
    return [
      { code: 'invalid_shape', field, message: `${field} must be an object` },
    ]
  const errors: AnalysisDefinitionError[] = []

  if (!isUuid(v.fieldId))
    errors.push({
      code: 'invalid_value',
      field: `${field}.fieldId`,
      message: `${field}.fieldId must be a UUID`,
    })

  return errors
}

function validateCompanionChart(
  v: z.infer<typeof definitionInput>,
  required: boolean,
): AnalysisDefinitionError[] {
  const chart = v.chart

  if (chart === undefined || chart === null) {
    return required
      ? [
          {
            code: 'missing_field',
            field: 'chart',
            message: t('data.analysisDefinition.chartRequired'),
          },
        ]
      : []
  }

  if (!isInput(chartInput, chart))
    return [
      {
        code: 'invalid_shape',
        field: 'chart',
        message: t('data.analysisDefinition.chartMustObject'),
      },
    ]
  const errors: AnalysisDefinitionError[] = []
  const datasets = chart.datasets
  const own = Array.isArray(v.datasets) ? v.datasets[0] : undefined

  if (
    !Array.isArray(datasets) ||
    datasets.length !== 1 ||
    !isInput(datasetRefInput, datasets[0]) ||
    !isInput(datasetRefInput, own) ||
    datasets[0].datasetId !== own.datasetId
  )
    errors.push({
      code: 'unsupported_dataset_count',
      field: 'chart.datasets',
      message: t('data.analysisDefinition.chartMustReadSame'),
    })
  const fields = isInput(chartFieldsInput, chart.fields) ? chart.fields : null
  errors.push(...validateBinding(fields?.y, 'chart.fields.y', true))

  return errors
}

export function validateAnalysisDefinition<Value>(
  v: Value,
): AnalysisDefinitionError[] {
  if (!isInput(definitionInput, v))
    return [
      {
        code: 'invalid_shape',
        field: 'definition',
        message: t('data.analysisDefinition.definitionMustObject'),
      },
    ]
  const errors: AnalysisDefinitionError[] = []

  if (v.definitionVersion !== ANALYSIS_DEFINITION_VERSION)
    errors.push({
      code: 'unsupported_definition_version',
      field: 'definitionVersion',
      message: `definitionVersion must be ${ANALYSIS_DEFINITION_VERSION}`,
    })

  if (!Array.isArray(v.datasets) || v.datasets.length !== 1)
    errors.push({
      code: 'unsupported_dataset_count',
      field: 'datasets',
      message: 'datasets must contain exactly one dataset',
    })
  else if (
    !isInput(datasetRefInput, v.datasets[0]) ||
    !isUuid(v.datasets[0].datasetId)
  )
    errors.push({
      code: 'invalid_value',
      field: 'datasets[0].datasetId',
      message: 'datasets[0].datasetId must be a UUID',
    })

  const kind = v.kind

  if (!isInput(kindInput, kind)) {
    errors.push({
      code: 'unsupported_kind',
      field: 'kind',
      message: `kind must be one of ${ANALYSIS_BLOCK_KINDS.join(', ')}`,
    })

    return errors
  }

  errors.push(...validateCompanionChart(v, kind === 'chart'))

  if (kind === 'chart') {
    // Nothing to bind: the chart is the whole analysis.
  } else if (kind === 'descriptive') {
    errors.push(...validateBinding(v.value, 'value', true))
    errors.push(...validateBinding(v.group ?? null, 'group', false))
  } else if (kind === 'comparison') {
    errors.push(...validateBinding(v.value, 'value', true))
    errors.push(...validateBinding(v.group, 'group', true))
    errors.push(...validateBinding(v.pair ?? null, 'pair', v.test === 'paired'))

    if (v.test !== undefined && !isInput(comparisonTestInput, v.test))
      errors.push({
        code: 'invalid_value',
        field: 'test',
        message: `test must be one of ${COMPARISON_TESTS.join(', ')}`,
      })

    if (v.postHoc !== undefined && !isInput(postHocInput, v.postHoc))
      errors.push({
        code: 'invalid_value',
        field: 'postHoc',
        message: `postHoc must be one of ${COMPARISON_POST_HOCS.join(', ')}`,
      })

    if (
      v.alpha !== undefined &&
      (!isInput(numberInput, v.alpha) || !(v.alpha > 0 && v.alpha < 1))
    )
      errors.push({
        code: 'invalid_value',
        field: 'alpha',
        message: 'alpha must be between 0 and 1',
      })

    if (
      v.control !== undefined &&
      v.control !== null &&
      !isInput(stringInput, v.control)
    )
      errors.push({
        code: 'invalid_value',
        field: 'control',
        message: 'control must be text',
      })
  } else if (kind === 'survival') {
    errors.push(...validateBinding(v.time, 'time', true))
    errors.push(...validateBinding(v.event, 'event', true))
    errors.push(...validateBinding(v.group ?? null, 'group', false))
  } else if (kind === 'curve') {
    errors.push(...validateBinding(v.dose, 'dose', true))
    errors.push(...validateBinding(v.response, 'response', true))
    errors.push(...validateBinding(v.label ?? null, 'label', false))
    errors.push(...validateBinding(v.group ?? null, 'group', false))

    if (v.model !== undefined && !isInput(curveModelInput, v.model))
      errors.push({
        code: 'invalid_value',
        field: 'model',
        message: `model must be one of ${CURVE_MODELS.join(', ')}`,
      })
  } else {
    errors.push(...validateBinding(v.outcome, 'outcome', true))
    errors.push(...validateBinding(v.predictor, 'predictor', true))
    errors.push(...validateBinding(v.group ?? null, 'group', false))

    if (
      v.degree !== undefined &&
      (!isInput(numberInput, v.degree) ||
        !Number.isInteger(v.degree) ||
        v.degree < 1 ||
        v.degree > MAX_DEGREE)
    )
      errors.push({
        code: 'invalid_value',
        field: 'degree',
        message: `degree must be an integer between 1 and ${MAX_DEGREE}`,
      })

    for (const key of ['outcomeTransform', 'predictorTransform'] as const) {
      const tv = v[key]

      if (tv !== undefined && tv !== null && !isInput(transformInput, tv))
        errors.push({
          code: 'invalid_value',
          field: key,
          message: `${key} must be one of ${COLUMN_TRANSFORMS.join(', ')}`,
        })
    }
  }

  return errors
}

export function decodeAnalysisBlockDefinition<Value>(
  value: Value,
):
  | { ok: true; definition: AnalysisBlockDefinition }
  | { ok: false; errors: AnalysisDefinitionError[] } {
  const errors: AnalysisDefinitionError[] = []

  const parsed = z
    .custom<AnalysisBlockDefinition>((input) => {
      errors.push(...validateAnalysisDefinition(input))

      return errors.length === 0
    })
    .safeParse(value)

  if (!parsed.success) return { ok: false, errors }

  return { ok: true, definition: parsed.data }
}

type AnalysisRow = DatasetRowInput

function groupRows(rows: AnalysisRow[], fieldId: string | null) {
  const groups = new Map<string, AnalysisRow[]>()

  for (const row of rows) {
    const key = fieldId ? String(row[fieldId] ?? '—') : 'all'

    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }

  return new Map(
    Array.from(groups.entries()).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ),
  )
}

function toNumeric<Value>(rowValues: Value[]) {
  let missing = 0
  const values: number[] = []

  for (const v of rowValues) {
    if (isInput(numberInput, v) && Number.isFinite(v)) values.push(v)
    else if (
      isInput(stringInput, v) &&
      v.trim() !== '' &&
      Number.isFinite(Number(v))
    )
      values.push(Number(v))
    else missing += 1
  }

  return { values, missing }
}

export function runAnalysis(
  definition: AnalysisBlockDefinition,
  columns: ChartColumn[],
  rows: AnalysisRow[],
  flags: readonly DatasetValueFlag[] = [],
): { ok: true; result: AnalysisResult } | { ok: false; error: AnalysisError } {
  if (definition.kind === 'chart')
    return { ok: false, error: { code: 'no_statistic' } }

  let excludedRows = 0

  if (flags.length > 0) {
    const usedFields = (
      definition.kind === 'descriptive'
        ? [definition.value, definition.group]
        : definition.kind === 'comparison'
          ? [definition.value, definition.group, definition.pair]
          : definition.kind === 'survival'
            ? [definition.time, definition.event, definition.group]
            : definition.kind === 'curve'
              ? [
                  definition.dose,
                  definition.response,
                  definition.label,
                  definition.group,
                ]
              : [definition.outcome, definition.predictor, definition.group]
    )
      .map((binding) => binding?.fieldId)
      .filter((fieldId) => isInput(stringInput, fieldId))

    if (usedFields.length > 0) {
      const index = buildFlagIndex(flags)
      rows = rows.filter((row) => {
        const rowId = row[CHART_ROW_ID_KEY]

        if (!isInput(stringInput, rowId)) return true

        const flagged = usedFields.some((fieldId) =>
          isValueFlagged(index, rowId, fieldId),
        )

        if (flagged) excludedRows += 1

        return !flagged
      })
    }
  }

  if (rows.length === 0) return { ok: false, error: { code: 'empty_dataset' } }

  const resolve = (binding: AnalysisFieldBinding | null | undefined) =>
    binding ? (columns.find((c) => c.id === binding.fieldId) ?? null) : null

  if (definition.kind === 'descriptive') {
    const valueCol = resolve(definition.value)

    if (!valueCol)
      return { ok: false, error: { code: 'missing_field', fields: ['value'] } }
    const groupCol = resolve(definition.group ?? null)

    if (definition.group && !groupCol)
      return { ok: false, error: { code: 'missing_field', fields: ['group'] } }

    const outRows: DescriptiveRow[] = []
    const anovaGroups: Array<{ group: string; values: number[] }> = []

    for (const [key, group] of groupRows(rows, groupCol?.id ?? null)) {
      const { values, missing } = toNumeric(group.map((r) => r[valueCol.id]))
      const stats = summaryStats(values)

      if (!stats) continue
      outRows.push({ group: key, missing, stats })
      anovaGroups.push({ group: key, values })
    }

    if (outRows.length === 0)
      return {
        ok: false,
        error: { code: 'no_numeric_values', field: valueCol.id },
      }

    const method = analysisMethodFor(definition)
    const checks: AssumptionCheck[] = []
    let anova: OneWayAnovaResult | null = null

    if (method.id === 'one_way_anova') {
      anova = oneWayAnova(anovaGroups)
      checks.push(
        ...(anova
          ? anovaAssumptionChecks(anova, anovaGroups)
          : [anovaUndefinedCheck(anovaGroups)]),
      )
    }

    pushExcludedRowsCheck(checks, excludedRows)

    return {
      ok: true,
      result: { kind: 'descriptive', method, checks, rows: outRows, anova },
    }
  }

  if (definition.kind === 'curve')
    return runCurve(definition, resolve, rows, excludedRows)

  if (definition.kind === 'comparison')
    return runComparison(definition, resolve, rows, excludedRows)

  if (definition.kind === 'survival')
    return runSurvival(definition, resolve, rows, excludedRows)

  const outcomeCol = resolve(definition.outcome)
  const predictorCol = resolve(definition.predictor)
  const groupCol = resolve(definition.group ?? null)
  const missingCols: string[] = []

  if (!outcomeCol) missingCols.push('outcome')

  if (!predictorCol) missingCols.push('predictor')

  if (definition.group && !groupCol) missingCols.push('group')

  if (missingCols.length > 0)
    return { ok: false, error: { code: 'missing_field', fields: missingCols } }

  const degree = definition.degree ?? 1
  const outcomeTransform = definition.outcomeTransform ?? 'none'
  const predictorTransform = definition.predictorTransform ?? 'none'
  const outRows: RegressionFitRow[] = []
  const checks: AssumptionCheck[] = []

  for (const [key, group] of groupRows(rows, groupCol?.id ?? null)) {
    const pairs: Array<[number, number]> = []

    for (const row of group) {
      const px = toNumeric([row[predictorCol!.id]]).values
      const py = toNumeric([row[outcomeCol!.id]]).values

      if (px.length === 1 && py.length === 1) pairs.push([px[0], py[0]])
    }

    if (pairs.length < degree + 1)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: key, needed: degree + 1 },
      }

    let predictorDropped = 0
    let outcomeDropped = 0
    const xs: number[] = []
    const ys: number[] = []

    for (const [x, y] of pairs) {
      if (predictorTransform !== 'none' && x <= 0) {
        predictorDropped += 1
        continue
      }

      if (outcomeTransform !== 'none' && y <= 0) {
        outcomeDropped += 1
        continue
      }

      xs.push(
        predictorTransform === 'none'
          ? x
          : TRANSFORM_FNS[predictorTransform](x),
      )
      ys.push(
        outcomeTransform === 'none' ? y : TRANSFORM_FNS[outcomeTransform](y),
      )
    }

    if (predictorDropped > 0 || outcomeDropped > 0) {
      const field = predictorDropped > 0 ? 'predictor' : 'outcome'

      return {
        ok: false,
        error: {
          code: 'nonpositive_transform',
          field,
          count: Math.max(predictorDropped, outcomeDropped),
        },
      }
    }

    if (xs.length < degree + 1)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: key, needed: degree + 1 },
      }

    const fit = olsFitWithInference(xs, ys, degree)

    if (!fit) return { ok: false, error: { code: 'singular_fit', group: key } }
    const predictorSpace = spaceLabel('x', predictorTransform)

    const coefficientTerms = fit.coefficients
      .map((c, d) =>
        d === 0
          ? formatCoef(c)
          : `${formatCoef(c)}·${predictorSpace}${d > 1 ? superscript(d) : ''}`,
      )
      .reverse()
      .join(' + ')

    outRows.push({
      group: key,
      n: xs.length,
      degree,
      coefficients: fit.coefficients,
      r2: fit.r2,
      rmse: fit.rmse,
      equation: `${spaceLabel('y', outcomeTransform)} = ${coefficientTerms}`,
      dfResidual: fit.dfResidual,
      sigma: fit.sigma,
      adjR2: fit.adjR2,
      f: fit.f,
      fP: fit.fP,
      terms: linearModelTerms(fit, predictorTransform),
    })
    const fitted = ys.map((y, i) => y - fit.residuals[i])

    checks.push(
      ...linearModelChecks({
        fit,
        xs,
        fitted,
        degree,
        predictorTransform,
        outcomeTransform,
      }).map((check) => (definition.group ? { ...check, group: key } : check)),
    )
  }

  if (outRows.length === 0)
    return {
      ok: false,
      error: { code: 'no_numeric_values', field: outcomeCol!.id },
    }
  pushExcludedRowsCheck(checks, excludedRows)

  return {
    ok: true,
    result: {
      kind: 'regression',
      method: analysisMethodFor(definition),
      checks,
      rows: outRows,
    },
  }
}

type Resolve = (
  binding: AnalysisFieldBinding | null | undefined,
) => ChartColumn | null

type RunOutcome =
  { ok: true; result: AnalysisResult } | { ok: false; error: AnalysisError }

const TWO_GROUP_TESTS: readonly ComparisonTest[] = [
  'welch',
  'student',
  'paired',
  'mann_whitney',
]

function pairOfTTest(
  group1: string,
  group2: string,
  r: TTestResult,
  alpha: number,
): ComparisonPair {
  return {
    group1,
    group2,
    difference: r.difference,
    ci95: r.ci95,
    statistic: r.t,
    statisticLabel: 't',
    df: r.df,
    p: r.p,
    adjusted: false,
    effectSize: r.effectSize,
    effectLabel: r.effectSize === null ? null : 'cohens_d',
    significant: r.p < alpha,
  }
}

function pairedChecks(
  differences: number[],
  duplicates: number,
): AssumptionCheck[] {
  const checks: AssumptionCheck[] = []
  const normality = jarqueBeraTest(differences)
  checks.push(
    normality
      ? withRemedy(
          {
            id: 'difference_normality',
            label: t('data.analysisDefinition.differencesNormal'),
            status:
              normality.p < 0.01
                ? 'fail'
                : normality.p < 0.05
                  ? 'warn'
                  : 'pass',
            statistic: normality.statistic,
            pValue: normality.p,
            detail: t('data.analysisDefinition.differencesNormalDetail', {
              count: differences.length,
              p: formatPValue(normality.p),
            }),
          },
          normality.p < 0.05
            ? t('data.analysisDefinition.tryRankTest')
            : undefined,
        )
      : {
          id: 'difference_normality',
          label: t('data.analysisDefinition.differencesNormal'),
          status: 'not_checked',
          detail: t('data.analysisDefinition.differencesTooFew', {
            count: differences.length,
          }),
        },
  )

  if (duplicates > 0)
    checks.push({
      id: 'repeated_subjects',
      label: t('data.analysisDefinition.oneValuePerSubject'),
      status: 'warn',
      detail: t('data.analysisDefinition.repeatedSubjects', {
        count: duplicates,
      }),
    })
  checks.push(independentObservationsCheck())

  return checks
}

function withRemedy(check: AssumptionCheck, remedy: string | undefined) {
  if (remedy !== undefined) check.remedy = remedy

  return check
}

function runComparison(
  definition: ComparisonDefinition,
  resolve: Resolve,
  rows: AnalysisRow[],
  excludedRows: number,
): RunOutcome {
  const valueCol = resolve(definition.value)
  const groupCol = resolve(definition.group)
  const pairCol = resolve(definition.pair ?? null)
  const test = definition.test ?? 'welch'
  const alpha = definition.alpha ?? 0.05
  const missingCols: string[] = []

  if (!valueCol) missingCols.push('value')

  if (!groupCol) missingCols.push('group')

  if (test === 'paired' && !pairCol) missingCols.push('pair')

  if (missingCols.length > 0 || !valueCol || !groupCol)
    return { ok: false, error: { code: 'missing_field', fields: missingCols } }

  const grouped = groupRows(rows, groupCol.id)
  const outRows: DescriptiveRow[] = []
  const data: Array<{ group: string; values: number[] }> = []

  for (const [key, group] of grouped) {
    const { values, missing } = toNumeric(group.map((r) => r[valueCol.id]))
    const stats = summaryStats(values)

    if (!stats) continue
    outRows.push({ group: key, missing, stats })
    data.push({ group: key, values })
  }

  if (outRows.length === 0)
    return {
      ok: false,
      error: { code: 'no_numeric_values', field: valueCol.id },
    }

  if (TWO_GROUP_TESTS.includes(test) && data.length !== 2)
    return {
      ok: false,
      error: { code: 'needs_groups', needed: 2, found: data.length },
    }

  if (test === 'anova' && data.length < 2)
    return {
      ok: false,
      error: { code: 'needs_groups', needed: 2, found: data.length },
    }

  const method = analysisMethodFor(definition)
  const checks: AssumptionCheck[] = []

  const base = {
    kind: 'comparison' as const,
    method,
    test,
    alpha,
    groups: outRows,
  }

  if (test === 'paired') {
    const [g1, g2] = data
    const bySubject = new Map<string, { a?: number; b?: number }>()
    let duplicates = 0

    for (const [key, group] of grouped) {
      if (key !== g1.group && key !== g2.group) continue

      for (const row of group) {
        const num = toNumeric([row[valueCol.id]]).values

        if (num.length !== 1) continue
        const id = String(row[pairCol!.id] ?? '')

        if (id === '') continue
        const slot = bySubject.get(id) ?? {}
        const field = key === g1.group ? 'a' : 'b'

        if (slot[field] !== undefined) duplicates += 1
        else slot[field] = num[0]
        bySubject.set(id, slot)
      }
    }

    const a: number[] = []
    const b: number[] = []

    for (const slot of bySubject.values())
      if (slot.a !== undefined && slot.b !== undefined) {
        a.push(slot.a)
        b.push(slot.b)
      }

    if (a.length === 0) return { ok: false, error: { code: 'no_pairs' } }
    const r = pairedTTest(a, b)

    if (!r)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: g1.group, needed: 2 },
      }
    checks.push(
      ...pairedChecks(
        a.map((v, i) => v - b[i]),
        duplicates,
      ),
    )
    pushExcludedRowsCheck(checks, excludedRows)

    return {
      ok: true,
      result: {
        ...base,
        checks,
        omnibus: null,
        postHoc: null,
        control: null,
        pairs: [pairOfTTest(g1.group, g2.group, r, alpha)],
        pairedSubjects: a.length,
        pMethod: null,
      },
    }
  }

  if (test === 'mann_whitney') {
    const [g1, g2] = data
    const r = mannWhitneyU(g1.values, g2.values)

    if (!r)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: g1.group, needed: 1 },
      }
    const smallest = Math.min(r.n1, r.n2)
    checks.push({
      id: 'group_sizes',
      label: t('data.analysisDefinition.everyGroupHasReplicate'),
      status: smallest < 3 ? 'warn' : 'pass',
      detail: t('data.analysisDefinition.everyGroupHasLeast', { smallest }),
    })
    checks.push({
      id: 'p_value_method',
      label: t('data.analysisDefinition.rankPValue'),
      status: 'pass',
      detail:
        r.method === 'exact'
          ? t('data.analysisDefinition.rankPValueExact')
          : t('data.analysisDefinition.rankPValueApproximate'),
    })
    checks.push(independentObservationsCheck())
    pushExcludedRowsCheck(checks, excludedRows)

    return {
      ok: true,
      result: {
        ...base,
        checks,
        omnibus: null,
        postHoc: null,
        control: null,
        pairs: [
          {
            group1: g1.group,
            group2: g2.group,
            difference: null,
            ci95: null,
            statistic: r.u,
            statisticLabel: 'U',
            df: null,
            p: r.p,
            adjusted: false,
            effectSize: r.effectSize,
            effectLabel: 'rank_biserial',
            significant: r.p < alpha,
          },
        ],
        pairedSubjects: null,
        pMethod: r.method,
      },
    }
  }

  const omnibus = oneWayAnova(data)
  checks.push(
    ...(omnibus
      ? anovaAssumptionChecks(omnibus, data)
      : [anovaUndefinedCheck(data)]),
  )
  pushExcludedRowsCheck(checks, excludedRows)

  if (test === 'welch' || test === 'student') {
    const [g1, g2] = data

    const r =
      test === 'student'
        ? studentTTest(g1.values, g2.values)
        : welchTTest(g1.values, g2.values)

    if (!r)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: g1.group, needed: 2 },
      }

    return {
      ok: true,
      result: {
        ...base,
        checks,
        omnibus: null,
        postHoc: null,
        control: null,
        pairs: [pairOfTTest(g1.group, g2.group, r, alpha)],
        pairedSubjects: null,
        pMethod: null,
      },
    }
  }

  const choice = definition.postHoc ?? 'tukey'
  let postHoc: PostHocMethod | null = choice === 'none' ? null : choice
  let control: string | null = null
  let pairs: ComparisonPair[] = []

  if (omnibus && postHoc) {
    if (postHoc === 'dunnett') {
      control = definition.control ?? data[0].group

      if (!data.some((g) => g.group === control))
        return { ok: false, error: { code: 'unknown_control', control } }
    }

    const options: Parameters<typeof postHocComparisons>[2] = { alpha }

    if (control) options.control = control
    const ph = postHocComparisons(data, postHoc, options)

    if (ph)
      pairs = ph.comparisons.map((c) => ({
        group1: c.group1,
        group2: c.group2,
        difference: c.difference,
        ci95: c.ci95,
        statistic: c.q ?? c.t,
        statisticLabel: c.q === null ? ('t' as const) : ('q' as const),
        df: ph.dfWithin,
        p: c.pAdjusted,
        adjusted: true,
        effectSize: null,
        effectLabel: null,
        significant: c.significant,
      }))
    else postHoc = null
  }

  return {
    ok: true,
    result: {
      ...base,
      checks,
      omnibus,
      postHoc,
      control,
      pairs,
      pairedSubjects: null,
      pMethod: null,
    },
  }
}

const EVENT_YES = new Set([
  '1',
  'true',
  'yes',
  'y',
  'event',
  'dead',
  'death',
  'died',
  'relapse',
])

const EVENT_NO = new Set([
  '0',
  'false',
  'no',
  'n',
  'censored',
  'alive',
  'none',
  'lost',
])

function parseEvent<Value>(value: Value): boolean | null {
  if (isInput(booleanInput, value)) return value

  if (isInput(numberInput, value))
    return value === 1 ? true : value === 0 ? false : null

  if (!isInput(stringInput, value)) return null
  const v = value.trim().toLowerCase()

  if (EVENT_YES.has(v)) return true

  if (EVENT_NO.has(v)) return false

  return null
}

function runSurvival(
  definition: SurvivalDefinition,
  resolve: Resolve,
  rows: AnalysisRow[],
  excludedRows: number,
): RunOutcome {
  const timeCol = resolve(definition.time)
  const eventCol = resolve(definition.event)
  const groupCol = resolve(definition.group ?? null)
  const missingCols: string[] = []

  if (!timeCol) missingCols.push('time')

  if (!eventCol) missingCols.push('event')

  if (definition.group && !groupCol) missingCols.push('group')

  if (missingCols.length > 0 || !timeCol || !eventCol)
    return { ok: false, error: { code: 'missing_field', fields: missingCols } }

  const curves: SurvivalGroupCurve[] = []
  const all: SurvivalObservation[] = []

  for (const [key, group] of groupRows(rows, groupCol?.id ?? null)) {
    const obs: SurvivalObservation[] = []
    let missing = 0

    for (const row of group) {
      const time = toNumeric([row[timeCol.id]]).values
      const event = parseEvent(row[eventCol.id])

      if (time.length !== 1 || time[0] < 0 || event === null) missing += 1
      else obs.push({ time: time[0], event, group: key })
    }

    const curve = kaplanMeier(obs, key)

    if (!curve) continue
    curves.push({ ...curve, missing })
    all.push(...obs)
  }

  if (curves.length === 0)
    return {
      ok: false,
      error: { code: 'no_numeric_values', field: timeCol.id },
    }

  const checks: AssumptionCheck[] = []
  const noEvents = curves.filter((c) => c.events === 0)
  checks.push({
    id: 'events_observed',
    label: t('data.analysisDefinition.eventsObserved'),
    status: noEvents.length > 0 ? 'warn' : 'pass',
    detail:
      noEvents.length > 0
        ? t('data.analysisDefinition.noEventsIn', {
            groups: noEvents.map((c) => c.group).join(', '),
          })
        : t('data.analysisDefinition.eventsPerGroup', {
            groups: curves.map((c) => `${c.group} ${c.events}`).join('; '),
          }),
  })
  checks.push({
    id: 'non_informative_censoring',
    label: t('data.analysisDefinition.censoringUnrelated'),
    status: 'not_checked',
    detail: t('data.analysisDefinition.censoringUnrelatedDetail'),
  })
  checks.push(independentObservationsCheck())
  pushExcludedRowsCheck(checks, excludedRows)

  return {
    ok: true,
    result: {
      kind: 'survival',
      method: analysisMethodFor(definition),
      checks,
      curves,
      logRank: curves.length >= 2 ? logRankTest(all) : null,
      maxTime: Math.max(...all.map((o) => o.time)),
    },
  }
}

const RECOVERY_BAND = { lo: 80, hi: 120 } as const

/** The model's headline value as the reader names it: EC50, Km, half-life... */
function curveKeyText(fit: Pick<CurveFit, 'model' | 'falling'>): string {
  return t(
    `data.analysisDefinition.curveKey.${curveKeyLabel(fit.model, fit.falling)}`,
  )
}

function curveEquation(fit: CurveFit): string {
  if (fit.model === 'michaelis_menten')
    return `y = ${formatCoef(fit.params.Vmax)}·x / (${formatCoef(fit.params.Km)} + x)`

  if (fit.model === 'exp_decay')
    return `y = ${formatCoef(fit.params.plateau)} + (${formatCoef(fit.params.y0)} − ${formatCoef(fit.params.plateau)})·e^(−${formatCoef(fit.params.k)}·x)`

  if (fit.model === 'exp_growth')
    return `y = ${formatCoef(fit.params.y0)}·e^(${formatCoef(fit.params.k)}·x)`
  const { A, B, C, D, G } = fit.params
  const base = `1 + (x / ${formatCoef(C)})^${formatCoef(B)}`

  return fit.model === '5pl'
    ? `y = ${formatCoef(D)} + (${formatCoef(A)} − ${formatCoef(D)}) / (${base})^${formatCoef(G)}`
    : `y = ${formatCoef(D)} + (${formatCoef(A)} − ${formatCoef(D)}) / (${base})`
}

function readBackStatus(
  concentration: number | null,
  range: { min: number; max: number },
): CurveReadBack['status'] {
  if (concentration === null) return 'off_curve'

  if (concentration < range.min) return 'below_range'

  if (concentration > range.max) return 'above_range'

  return 'in_range'
}

function curveChecks(input: {
  fit: CurveFit
  range: { min: number; max: number }
  responses: number[]
  readBack: CurveReadBack[]
  zeroDose: number
}): AssumptionCheck[] {
  const { fit, range, responses, readBack, zeroDose } = input
  const checks: AssumptionCheck[] = []

  checks.push(
    withRemedy(
      {
        id: 'curve_converged',
        label: t('data.analysisDefinition.curveConverged'),
        status: fit.converged ? 'pass' : 'fail',
        detail: t('data.analysisDefinition.curveConvergedDetail', {
          iterations: fit.iterations,
        }),
      },
      fit.converged
        ? undefined
        : t('data.analysisDefinition.curveConvergedRemedy'),
    ),
  )

  if (fit.dfResidual === 0)
    checks.push({
      id: 'curve_uncertainty',
      label: t('data.analysisDefinition.curveUncertainty'),
      status: 'warn',
      detail: t('data.analysisDefinition.curveUncertaintyDetail', {
        n: fit.n,
      }),
      remedy: t('data.analysisDefinition.curveUncertaintyRemedy'),
    })

  const inside = fit.ec50 >= range.min && fit.ec50 <= range.max

  if (fit.model !== 'exp_growth')
    checks.push(
      withRemedy(
        {
          id: 'curve_midpoint_inside',
          label: t('data.analysisDefinition.curveMidpointInside', {
            ecLabel: curveKeyText(fit),
          }),
          status: inside ? 'pass' : 'warn',
          detail: t('data.analysisDefinition.curveMidpointDetail', {
            ec50: formatQuantity(fit.ec50),
            min: formatQuantity(range.min),
            max: formatQuantity(range.max),
          }),
        },
        inside ? undefined : t('data.analysisDefinition.curveMidpointRemedy'),
      ),
    )

  const low = Math.min(...responses)
  const high = Math.max(...responses)
  const span = Math.max(high - low, 1e-12)

  const unsupported = [fit.params.A, fit.params.D].filter(
    (value) => value < low - 0.25 * span || value > high + 0.25 * span,
  ).length

  if (curveIsLogistic(fit.model))
    checks.push(
      withRemedy(
        {
          id: 'curve_plateaus',
          label: t('data.analysisDefinition.curvePlateaus'),
          status: unsupported === 0 ? 'pass' : 'warn',
          detail:
            unsupported === 0
              ? t('data.analysisDefinition.curvePlateausDetail')
              : t('data.analysisDefinition.curvePlateausMissing', {
                  count: unsupported,
                }),
        },
        unsupported === 0
          ? undefined
          : t('data.analysisDefinition.curvePlateausRemedy'),
      ),
    )

  const standards = readBack.filter(
    (r) => r.role === 'standard' && r.recovery !== null,
  )

  if (standards.length > 0) {
    const off = standards.filter(
      (r) => r.recovery! < RECOVERY_BAND.lo || r.recovery! > RECOVERY_BAND.hi,
    ).length

    checks.push(
      withRemedy(
        {
          id: 'curve_standard_recovery',
          label: t('data.analysisDefinition.curveRecovery'),
          status: off === 0 ? 'pass' : 'warn',
          detail: t('data.analysisDefinition.curveRecoveryDetail', {
            off,
            total: standards.length,
            lo: RECOVERY_BAND.lo,
            hi: RECOVERY_BAND.hi,
          }),
        },
        off === 0
          ? undefined
          : t('data.analysisDefinition.curveRecoveryRemedy'),
      ),
    )
  }

  const unknowns = readBack.filter((r) => r.role === 'unknown')

  if (unknowns.length > 0) {
    const outside = unknowns.filter((r) => r.status !== 'in_range').length
    checks.push(
      withRemedy(
        {
          id: 'curve_unknowns_inside',
          label: t('data.analysisDefinition.curveUnknownsInside'),
          status: outside === 0 ? 'pass' : 'warn',
          detail: t('data.analysisDefinition.curveUnknownsDetail', {
            outside,
            total: unknowns.length,
          }),
        },
        outside === 0
          ? undefined
          : t('data.analysisDefinition.curveUnknownsRemedy'),
      ),
    )
  }

  if (zeroDose > 0)
    checks.push({
      id: 'curve_zero_dose',
      label: t('data.analysisDefinition.curveZeroDose'),
      status: 'pass',
      detail: t('data.analysisDefinition.curveZeroDoseDetail', {
        count: zeroDose,
      }),
    })

  return checks
}

function runCurve(
  definition: CurveDefinition,
  resolve: (
    binding: AnalysisFieldBinding | null | undefined,
  ) => ChartColumn | null,
  rows: AnalysisRow[],
  excludedRows: number,
): { ok: true; result: AnalysisResult } | { ok: false; error: AnalysisError } {
  const doseCol = resolve(definition.dose)
  const responseCol = resolve(definition.response)
  const labelCol = resolve(definition.label ?? null)
  const groupCol = resolve(definition.group ?? null)
  const missingCols: string[] = []

  if (!doseCol) missingCols.push('dose')

  if (!responseCol) missingCols.push('response')

  if (definition.label && !labelCol) missingCols.push('label')

  if (definition.group && !groupCol) missingCols.push('group')

  if (missingCols.length > 0)
    return { ok: false, error: { code: 'missing_field', fields: missingCols } }

  const model = definition.model ?? '4pl'
  const needed = CURVE_MIN_POINTS[model]
  const logistic = curveIsLogistic(model)
  const outRows: CurveFitRow[] = []
  const checks: AssumptionCheck[] = []

  for (const [key, group] of groupRows(rows, groupCol?.id ?? null)) {
    const standards: Array<{
      label: string | null
      dose: number
      response: number
    }> = []

    const unknowns: Array<{ label: string | null; response: number }> = []
    let zeroDose = 0

    for (const row of group) {
      const response = toNumeric([row[responseCol!.id]]).values

      if (response.length !== 1) continue
      const labelCell = labelCol ? row[labelCol.id] : null

      const label =
        labelCell === null || labelCell === undefined || labelCell === ''
          ? null
          : z.coerce.string().parse(labelCell)

      const dose = toNumeric([row[doseCol!.id]]).values

      if (dose.length === 1 && (dose[0] > 0 || (!logistic && dose[0] >= 0)))
        standards.push({ label, dose: dose[0], response: response[0] })
      else if (dose.length === 1) zeroDose += 1
      else unknowns.push({ label, response: response[0] })
    }

    standards.sort((a, b) => a.dose - b.dose)

    if (standards.length < needed)
      return {
        ok: false,
        error: { code: 'insufficient_data', group: key, needed },
      }

    const fit = fitCurve(
      standards.map((s) => s.dose),
      standards.map((s) => s.response),
      model,
    )

    if (!fit)
      return {
        ok: false,
        error: { code: 'curve_not_fitted', group: key, needed },
      }

    const range = {
      min: Math.min(...standards.map((s) => s.dose)),
      max: Math.max(...standards.map((s) => s.dose)),
    }

    const readBack: CurveReadBack[] = [
      ...standards.map((s) => {
        const concentration = curveInverse(fit.params, s.response, model)

        return {
          role: 'standard' as const,
          label: s.label,
          dose: s.dose,
          response: s.response,
          concentration,
          recovery:
            concentration === null ? null : (concentration / s.dose) * 100,
          status: readBackStatus(concentration, range),
        }
      }),
      ...unknowns.map((u) => {
        const concentration = curveInverse(fit.params, u.response, model)

        return {
          role: 'unknown' as const,
          label: u.label,
          dose: null,
          response: u.response,
          concentration,
          recovery: null,
          status: readBackStatus(concentration, range),
        }
      }),
    ]

    outRows.push({
      group: key,
      model,
      n: fit.n,
      parameters: fit.estimates,
      r2: fit.r2,
      rmse: fit.rmse,
      dfResidual: fit.dfResidual,
      sigma: fit.sigma,
      ec50: curveEc50(fit.params, model),
      ec50Ci95: fit.ec50Ci95,
      ecLabel: curveKeyText(fit),
      falling: fit.falling,
      range,
      equation: curveEquation(fit),
      readBack,
    })
    checks.push(
      ...curveChecks({
        fit,
        range,
        responses: standards.map((s) => s.response),
        readBack,
        zeroDose,
      }).map((check) => (definition.group ? { ...check, group: key } : check)),
    )
  }

  if (outRows.length === 0)
    return {
      ok: false,
      error: { code: 'no_numeric_values', field: responseCol!.id },
    }
  pushExcludedRowsCheck(checks, excludedRows)

  return {
    ok: true,
    result: {
      kind: 'curve',
      method: analysisMethodFor(definition),
      checks,
      rows: outRows,
    },
  }
}

const TRANSFORM_LABEL: Record<Exclude<ColumnTransform, 'none'>, string> = {
  log10: 'log10',
  ln: 'ln',
}

function spaceLabel(base: string, transform: ColumnTransform): string {
  return transform === 'none' ? base : `${TRANSFORM_LABEL[transform]}(${base})`
}

function termLabel(power: number, predictorTransform: ColumnTransform): string {
  if (power === 0) return t('data.analysisDefinition.intercept')
  const base = spaceLabel('x', predictorTransform)

  return power === 1 ? base : `${base}${superscript(power)}`
}

function linearModelTerms(
  fit: LinearModelFit,
  predictorTransform: ColumnTransform,
): LinearModelTerm[] {
  const tCritical = tCritical95(fit.dfResidual)

  return fit.coefficients.map((estimate, power) => {
    const term = termLabel(power, predictorTransform)

    if (fit.sigma === null || fit.sigma === 0) {
      return {
        term,
        estimate,
        se: fit.sigma === 0 ? 0 : null,
        ci95: null,
        t: null,
        p: null,
      }
    }

    const variance = fit.covariance[power]?.[power] ?? Number.NaN

    if (!(variance > 0) || !Number.isFinite(variance))
      return { term, estimate, se: null, ci95: null, t: null, p: null }
    const se = Math.sqrt(variance)
    const tStat = estimate / se

    return {
      term,
      estimate,
      se,
      ci95: { lo: estimate - tCritical * se, hi: estimate + tCritical * se },
      t: tStat,
      p: tTwoSidedP(tStat, fit.dfResidual),
    }
  })
}

interface LinearModelCheckInput {
  fit: LinearModelFit
  xs: number[]

  fitted: number[]
  degree: number
  predictorTransform: ColumnTransform
  outcomeTransform: ColumnTransform
}

function linearModelChecks(input: LinearModelCheckInput): AssumptionCheck[] {
  const { fit, xs, fitted, degree } = input
  const n = fit.residuals.length
  const checks: AssumptionCheck[] = []

  const normality = jarqueBeraTest(fit.residuals)

  if (!normality)
    checks.push({
      id: 'residual_normality',
      label: t('data.analysisDefinition.residualsNormal'),
      status: 'not_checked',
      detail: t('data.analysisDefinition.jarqueBeraNeedsLeast', { n }),
    })
  else
    checks.push(
      withRemedy(
        {
          id: 'residual_normality',
          label: t('data.analysisDefinition.residualsNormal'),
          status:
            normality.p < 0.01 ? 'fail' : normality.p < 0.05 ? 'warn' : 'pass',
          statistic: normality.statistic,
          pValue: normality.p,
          detail: t('data.analysisDefinition.jarqueBeraResidualsSkewness', {
            value: formatQuantity(normality.statistic),
            n,
            value2: formatQuantity(normality.skewness),
            value3: formatQuantity(normality.excessKurtosis),
            value4: formatPValue(normality.p),
          }),
        },
        normality.p < 0.05
          ? t('data.analysisDefinition.inspectResidualsConsiderTransform')
          : undefined,
      ),
    )

  const heteroscedasticity = breuschPaganTest(fitted, fit.residuals)

  if (!heteroscedasticity)
    checks.push({
      id: 'constant_variance',
      label: t('data.analysisDefinition.residualVarianceConstant'),
      status: 'not_checked',
      detail: t('data.analysisDefinition.breuschPaganNeedsLeast'),
    })
  else
    checks.push(
      withRemedy(
        {
          id: 'constant_variance',
          label: t('data.analysisDefinition.residualVarianceConstant'),
          status: heteroscedasticity.p < 0.05 ? 'fail' : 'pass',
          statistic: heteroscedasticity.statistic,
          pValue: heteroscedasticity.p,
          detail: t('data.analysisDefinition.breuschPaganAgainstFitted', {
            value: formatQuantity(heteroscedasticity.statistic),
            df: heteroscedasticity.df,
            value2: formatPValue(heteroscedasticity.p),
          }),
        },
        heteroscedasticity.p < 0.05
          ? t('data.analysisDefinition.residualSpreadChangesFitted')
          : undefined,
      ),
    )

  checks.push(independentObservationsCheck())

  const distinct = new Set(xs).size
  checks.push(
    distinct === n
      ? {
          id: 'replicate_predictor_values',
          label: t('data.analysisDefinition.replicatesSeparateLackFit'),
          status: 'warn',
          detail: t('data.analysisDefinition.allPredictorValuesDistinct', {
            n,
          }),
        }
      : {
          id: 'replicate_predictor_values',
          label: t('data.analysisDefinition.replicatesSeparateLackFit'),
          status: 'pass',
          detail: `${n - distinct} of ${n} predictor values repeat, so pure error is separable from lack of fit.`,
        },
  )

  const cooks = fit.maxCooksDistance
  checks.push(
    cooks === null
      ? {
          id: 'influence',
          label: t('data.analysisDefinition.singleObservationDrivesFit'),
          status: 'not_checked',
          detail: t('data.analysisDefinition.cookSDistanceNeeds'),
        }
      : withRemedy(
          {
            id: 'influence',
            label: t('data.analysisDefinition.singleObservationDrivesFit'),
            status: cooks > 1 ? 'warn' : 'pass',
            statistic: cooks,
            detail: t('data.analysisDefinition.largestCookSDistance', {
              value: formatQuantity(cooks),
              value2:
                cooks > 1 ? ' — above the conventional threshold of 1.' : '.',
            }),
          },
          cooks > 1
            ? t('data.analysisDefinition.checkInfluentialObservationAgainst')
            : undefined,
        ),
  )

  checks.push(
    fit.dfResidual < 5
      ? {
          id: 'residual_df',
          label: t('data.analysisDefinition.enoughResidualDegreesFreedom'),
          status: 'warn',
          detail: `${fit.dfResidual} residual df for ${degree + 1} term(s); treat p-values as a guide.`,
        }
      : {
          id: 'residual_df',
          label: t('data.analysisDefinition.enoughResidualDegreesFreedom'),
          status: 'pass',
          detail: `${fit.dfResidual} residual df for ${degree + 1} term(s).`,
        },
  )

  const transforms = [
    input.predictorTransform === 'none'
      ? null
      : `the predictor transform ${TRANSFORM_LABEL[input.predictorTransform]}`,
    input.outcomeTransform === 'none'
      ? null
      : `the outcome transform ${TRANSFORM_LABEL[input.outcomeTransform]}`,
  ].filter((part): part is string => part !== null)

  if (transforms.length > 0)
    checks.push({
      id: 'transform_scope',
      label: t('data.analysisDefinition.transformAppropriate'),
      status: 'not_checked',
      detail: `${transforms.join(' and ')} ${transforms.length > 1 ? 'are' : 'is'} applied before fitting and never back-transformed. The checks above are computed in that transformed space; none of them verifies that the transform is the right one.`,
    })

  return checks
}

function independentObservationsCheck(): AssumptionCheck {
  return {
    id: 'independent_observations',
    label: t('data.analysisDefinition.observationsIndependent'),
    status: 'not_checked',
    detail: t('data.analysisDefinition.rowsTreatedIndependentObservations'),
  }
}

function anovaUndefinedCheck(
  groups: Array<{ group: string; values: number[] }>,
): AssumptionCheck {
  const used = groups.filter((entry) => entry.values.length > 0)
  const total = used.reduce((acc, entry) => acc + entry.values.length, 0)

  const reason =
    used.length < 2
      ? `only ${used.length} group(s) hold values; the F test needs at least two`
      : total - used.length < 1
        ? `the groups hold ${total} observation(s) in total, leaving no within-group degrees of freedom`
        : 'every group is perfectly constant, so there is no within-group variance'

  return {
    id: 'anova_defined',
    label: t('data.analysisDefinition.oneWayAnovaDefined'),
    status: 'not_checked',
    detail: t('data.analysisDefinition.fTestRun', { reason }),
  }
}

function anovaAssumptionChecks(
  anova: OneWayAnovaResult,
  groups: Array<{ group: string; values: number[] }>,
): AssumptionCheck[] {
  const used = groups.filter((entry) => entry.values.length > 0)

  const residuals = used.flatMap((entry) => {
    const mean =
      entry.values.reduce((acc, v) => acc + v, 0) / entry.values.length

    return entry.values.map((v) => v - mean)
  })

  const checks: AssumptionCheck[] = []

  const normality = jarqueBeraTest(residuals)

  if (!normality)
    checks.push({
      id: 'residual_normality',
      label: t('data.analysisDefinition.residualsNormal'),
      status: 'not_checked',
      detail: t('data.analysisDefinition.jarqueBeraNeedsLeast2', {
        length: residuals.length,
      }),
    })
  else
    checks.push(
      withRemedy(
        {
          id: 'residual_normality',
          label: t('data.analysisDefinition.residualsNormal'),
          status:
            normality.p < 0.01 ? 'fail' : normality.p < 0.05 ? 'warn' : 'pass',
          statistic: normality.statistic,
          pValue: normality.p,
          detail: t('data.analysisDefinition.jarqueBeraWithinGroup', {
            value: formatQuantity(normality.statistic),
            length: residuals.length,
            value2: formatQuantity(normality.skewness),
            value3: formatQuantity(normality.excessKurtosis),
            value4: formatPValue(normality.p),
          }),
        },
        normality.p < 0.05
          ? t('data.analysisDefinition.inspectWithinGroupResiduals')
          : undefined,
      ),
    )

  const variance = brownForsytheTest(used)

  if (!variance)
    checks.push({
      id: 'equal_variance',
      label: t('data.analysisDefinition.equalVarianceEveryGroup'),
      status: 'not_checked',
      detail: t('data.analysisDefinition.brownForsytheNeedsTwo'),
    })
  else
    checks.push(
      withRemedy(
        {
          id: 'equal_variance',
          label: t('data.analysisDefinition.equalVarianceEveryGroup'),
          status: variance.p < 0.05 ? 'fail' : 'pass',
          statistic: variance.f,
          pValue: variance.p,
          detail: t('data.analysisDefinition.brownForsytheMedianCentred', {
            df1: variance.df1,
            df2: variance.df2,
            value: formatQuantity(variance.f),
            value2: formatPValue(variance.p),
          }),
        },
        variance.p < 0.05
          ? t('data.analysisDefinition.groupSpreadsDifferVariance')
          : undefined,
      ),
    )

  checks.push(independentObservationsCheck())

  const smallest = anova.groups.reduce(
    (min, group) => Math.min(min, group.n),
    Number.POSITIVE_INFINITY,
  )

  checks.push(
    smallest < 2
      ? {
          id: 'group_sizes',
          label: t('data.analysisDefinition.everyGroupHasReplicate'),
          status: 'warn',
          detail: t('data.analysisDefinition.smallestGroupHasObservation', {
            count: smallest,
          }),
        }
      : {
          id: 'group_sizes',
          label: t('data.analysisDefinition.everyGroupHasReplicate'),
          status: 'pass',
          detail: t('data.analysisDefinition.everyGroupHasLeast', { smallest }),
        },
  )

  return checks
}

function pushExcludedRowsCheck(
  checks: AssumptionCheck[],
  excludedRows: number,
): void {
  if (excludedRows === 0) return
  checks.push({
    id: 'excluded_rows',
    label: t('data.analysisDefinition.flaggedRowsExcluded'),
    status: 'warn',
    detail: `${excludedRows} row(s) were excluded because a value this analysis uses is flagged. Exclusions stay excluded — nothing is re-included or corrected automatically.`,
  })
}

function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return t('data.analysisDefinition.notEstimable')

  return Number(value.toPrecision(4)).toString()
}

function formatPValue(value: number): string {
  if (!Number.isFinite(value)) return t('data.analysisDefinition.notEstimable')

  return value < 0.001 ? '< 0.001' : Number(value.toPrecision(3)).toString()
}

export function analysisMethodsText(result: AnalysisResult): string {
  const { method } = result

  const parts: string[] = [
    `${method.label} (${method.runner}, method v${method.version}).`,
  ]

  if (result.kind === 'descriptive') {
    const observations = result.rows.reduce((acc, row) => acc + row.stats.n, 0)
    parts.push(`n = ${observations} across ${result.rows.length} group(s).`)
    const anova = result.anova

    if (anova) {
      parts.push(
        t('data.analysisDefinition.oneWayAnovaF', {
          dfBetween: anova.dfBetween,
          dfWithin: anova.dfWithin,
          value: formatQuantity(anova.f),
          value2: formatPValue(anova.p),
          value3: formatQuantity(anova.etaSquared),
        }),
      )
      parts.push(
        t('data.analysisDefinition.groupMeans', {
          join: anova.groups
            .map(
              (group) =>
                `${group.group} ${formatQuantity(group.mean)} (n = ${group.n}${group.ci95 ? `, 95% CI ${formatQuantity(group.ci95.lo)}–${formatQuantity(group.ci95.hi)}` : ''})`,
            )
            .join('; '),
        }),
      )
    } else {
      parts.push(t('data.analysisDefinition.modelFittedSoP'))
    }
  } else if (result.kind === 'comparison') {
    parts.push(
      t('data.analysisDefinition.comparisonGroups', {
        join: result.groups
          .map(
            (g) =>
              `${g.group} ${formatQuantity(g.stats.mean)} (n = ${g.stats.n})`,
          )
          .join('; '),
      }),
    )

    if (result.omnibus)
      parts.push(
        t('data.analysisDefinition.oneWayAnovaF', {
          dfBetween: result.omnibus.dfBetween,
          dfWithin: result.omnibus.dfWithin,
          value: formatQuantity(result.omnibus.f),
          value2: formatPValue(result.omnibus.p),
          value3: formatQuantity(result.omnibus.etaSquared),
        }),
      )

    for (const pair of result.pairs)
      parts.push(
        t('data.analysisDefinition.comparisonPair', {
          group1: pair.group1,
          group2: pair.group2,
          difference:
            pair.difference === null
              ? ''
              : `difference ${formatQuantity(pair.difference)}${pair.ci95 ? ` (95% CI ${formatQuantity(pair.ci95.lo)} to ${formatQuantity(pair.ci95.hi)})` : ''}, `,
          statistic: `${pair.statisticLabel} = ${formatQuantity(pair.statistic)}`,
          p: formatPValue(pair.p),
          adjusted: pair.adjusted ? ' (adjusted)' : '',
        }),
      )
  } else if (result.kind === 'survival') {
    for (const c of result.curves)
      parts.push(
        t('data.analysisDefinition.survivalCurve', {
          group: c.group,
          n: c.n,
          events: c.events,
          censored: c.censored,
          median:
            c.medianSurvival === null
              ? t('data.analysisDefinition.medianNotReached')
              : formatQuantity(c.medianSurvival),
        }),
      )

    if (result.logRank)
      parts.push(
        t('data.analysisDefinition.logRank', {
          chi: formatQuantity(result.logRank.chiSquare),
          df: result.logRank.df,
          p: formatPValue(result.logRank.p),
        }),
      )
  } else if (result.kind === 'curve') {
    for (const row of result.rows) {
      const scope = row.group === 'all' ? '' : `group ${row.group}: `
      const unknowns = row.readBack.filter((r) => r.role === 'unknown')
      parts.push(
        t('data.analysisDefinition.curveMethodsFit', {
          scope,
          n: row.n,
          model: t(`data.analysisDefinition.curveName.${row.model}`),
          r2: formatQuantity(row.r2),
          ecLabel: row.ecLabel,
          ec50: formatQuantity(row.ec50),
          ci: row.ec50Ci95
            ? ` [${formatQuantity(row.ec50Ci95.lo)}, ${formatQuantity(row.ec50Ci95.hi)}]`
            : '',
          parameters: row.parameters
            .map((p) => `${p.name} ${formatQuantity(p.estimate)}`)
            .join(', '),
          unknowns: unknowns.length,
          inRange: unknowns.filter((r) => r.status === 'in_range').length,
        }),
      )
    }
  } else {
    for (const row of result.rows) {
      const scope = row.group === 'all' ? '' : `group ${row.group}: `
      parts.push(
        `${scope}n = ${row.n}; R² = ${formatQuantity(row.r2)}` +
          (row.adjR2 === null
            ? ''
            : t('data.analysisDefinition.adjusted', {
                value: formatQuantity(row.adjR2),
              })) +
          `; residual σ = ${formatQuantity(row.sigma ?? Number.NaN)} on ${row.dfResidual} df` +
          (row.f === null || row.fP === null
            ? ''
            : `; overall F(${row.degree}, ${row.dfResidual}) = ${formatQuantity(row.f)}, p = ${formatPValue(row.fP)}`) +
          '.',
      )
      parts.push(
        `${scope}Terms (estimate, 95% CI): ${row.terms
          .map(
            (term) =>
              `${term.term} ${formatQuantity(term.estimate)}${
                term.ci95
                  ? ` [${formatQuantity(term.ci95.lo)}, ${formatQuantity(term.ci95.hi)}]`
                  : ''
              }${term.p === null ? '' : `, p = ${formatPValue(term.p)}`}`,
          )
          .join('; ')}.`,
      )
    }
  }

  if (result.checks.length > 0)
    parts.push(
      t('data.analysisDefinition.checks', {
        join: result.checks
          .map(
            (check) =>
              `${check.group ? `Group ${check.group} ` : ''}${check.label} — ${check.status.replace('_', ' ')}${
                check.pValue === undefined
                  ? ''
                  : ` (p = ${formatPValue(check.pValue)})`
              }`,
          )
          .join('; '),
      }),
    )

  return parts.join(' ')
}

export const TRANSFORM_FNS: Record<
  Exclude<ColumnTransform, 'none'>,
  (v: number) => number
> = {
  log10: Math.log10,
  ln: Math.log,
}

export function regressionFitCurve(
  coefficients: number[],
  xRange: { min: number; max: number },
  samples = 50,
): Array<{ x: number; y: number }> {
  if (coefficients.length === 0 || samples < 2) return []
  const { min, max } = xRange
  const span = max - min || 1

  return Array.from({ length: samples }, (_, i) => {
    const x = min + (span * i) / (samples - 1)

    return { x, y: polyEval(coefficients, x) }
  })
}

function formatCoef(c: number): string {
  return Number(c.toPrecision(6)).toString()
}

function superscript(n: number): string {
  const sup = ['⁰', '¹', '²', '³', '⁴']

  return sup[n] ?? `^${n}`
}

export { summaryStats }
