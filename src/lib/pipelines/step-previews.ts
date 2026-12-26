import { PIPELINE_CONFIG_VERSION, validatePipelineConfig } from './config'
import type { PipelineConfig, PipelineDataStep, PipelineStep } from './config'
import { isNoCodeKind } from './no-code/forms'
import type { ResultPreview } from './result-preview'
import type { PipelineTrialWire } from './types'

export interface StepPreviews {
  /** The first rows after each input and step, by its name. */
  steps: Partial<Record<string, ResultPreview>>

  failed: { step: string | null; message: string } | null
}

/** Only steps that stay inside Sheetbase run by themselves while a person edits. */
function runsQuietly(step: PipelineStep): step is PipelineDataStep {
  return step.kind === 'sql' || isNoCodeKind(step.kind)
}

/** Stands in for steps until there is one, so an input can show its rows. */
const NO_STEPS: PipelineStep = {
  name: 'no_steps_yet',
  kind: 'sql',
  statement: 'SELECT 1 AS nothing',
}

export interface PreviewRequest {
  configuration: PipelineConfig
  inputVersions: Record<string, string>
  parameters: Record<string, never>
}

/**
 * The part of a draft that can run as it stands: its inputs with a dataset, and
 * its steps up to the first that is unfinished or reaches another system.
 */
export function previewableConfig(
  config: PipelineConfig,
  latestVersions: Partial<Record<string, string>>,
): PreviewRequest | null {
  const inputVersions: Record<string, string> = {}

  for (const input of config.inputs) {
    const version = input.datasetId && latestVersions[input.datasetId]

    if (!version) return null
    inputVersions[input.name] = version
  }

  if (config.inputs.length === 0) return null

  // A value a run would ask for is not known yet.
  if (config.parameters.some((p) => p.required && p.default === undefined))
    return null

  const base: PipelineConfig = {
    configVersion: PIPELINE_CONFIG_VERSION,
    mode: 'standard',
    parameters: config.parameters,
    inputs: config.inputs,
    steps: [],
    output: { mode: 'none', datasetLabel: '' },
  }

  let steps: PipelineStep[] = []

  for (const step of config.steps) {
    if (step.kind === 'ask' || step.kind === 'action' || step.kind === 'notify')
      continue

    if (!runsQuietly(step)) break
    const next = [...steps, step]

    if (validatePipelineConfig({ ...base, steps: next }).length > 0) break
    steps = next
  }

  const configuration = { ...base, steps: steps.length ? steps : [NO_STEPS] }

  if (validatePipelineConfig(configuration).length > 0) return null

  return { configuration, inputVersions, parameters: {} }
}

export function previewKey(request: PreviewRequest): string {
  return JSON.stringify(request)
}

/** Sheetbase's own row columns say nothing to a person. */
function withoutRowColumns(sample: ResultPreview): ResultPreview {
  const shown = sample.columns.flatMap((column, index) =>
    column.startsWith('_sb_') ? [] : [index],
  )

  return {
    ...sample,
    columns: shown.map((index) => sample.columns[index]),
    rows: sample.rows.map((row) => shown.map((index) => row[index])),
  }
}

export function previewsOf(report: PipelineTrialWire): StepPreviews {
  const steps: StepPreviews['steps'] = {}

  for (const { detail } of report.logs)
    if (detail?.name && detail.sample)
      steps[detail.name] = withoutRowColumns(detail.sample)

  return {
    steps,
    failed: report.ok
      ? null
      : { step: report.step ?? null, message: report.errorMessage },
  }
}

/** Which columns a step added or changed, against the rows it was given. */
export function changedColumns(
  before: ResultPreview | undefined,
  after: ResultPreview | undefined,
): string[] {
  if (!before || !after) return []

  const had = new Set(before.columns)

  return after.columns.filter((column) => !had.has(column))
}
