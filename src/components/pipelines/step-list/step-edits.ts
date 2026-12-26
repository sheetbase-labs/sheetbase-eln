import { z } from 'zod'

import { t } from '#/copy'
import type { OutputDraft } from '#/components/pipelines/output-editor'
import type {
  PipelineConfig,
  PipelineStep,
  PipelineStepKind,
} from '#/lib/pipelines/config'
import { freeStepName, insertStep, newStep } from '#/lib/pipelines/step-list'

function firstEffectIndex(steps: PipelineStep[]): number {
  const at = steps.findIndex((s) => s.kind === 'action' || s.kind === 'notify')

  return at < 0 ? steps.length : at
}

/** Where a new step goes: under the picked one, with effects kept last. */
function placeAfter(
  steps: PipelineStep[],
  kind: PipelineStepKind,
  picked: number,
): number {
  if (kind === 'action' || kind === 'notify') return steps.length - 1
  const lastData = firstEffectIndex(steps) - 1

  return picked >= 0 ? Math.min(picked, lastData) : lastData
}

export function withNewStep(
  config: PipelineConfig,
  kind: PipelineStepKind,
  {
    picked,
    askedUserIds,
  }: {
    /** The step picked in the list, or -1. */
    picked: number
    askedUserIds: string[]
  },
) {
  const after = placeAfter(config.steps, kind, picked)

  const step = newStep(kind, config.steps, {
    inputs: config.inputs,
    parameters: config.parameters,
    hasPrevious: config.steps
      .slice(0, after + 1)
      .some(
        (s) => s.kind !== 'action' && s.kind !== 'notify' && s.kind !== 'ask',
      ),
    askedUserIds,
  })

  return {
    config: { ...config, steps: insertStep(config.steps, step, after) },
    name: step.name,
  }
}

/** A dropped .py, .sql or notebook file as a step, or null for another file. */
export async function stepFromFile(
  file: File,
  steps: PipelineStep[],
): Promise<PipelineStep | null> {
  const text = await file.text()
  const base = file.name.replace(/\.[^.]+$/, '').toLowerCase()
  const lowerName = file.name.toLowerCase()

  const name = freeStepName(
    /^[a-z]/.test(base) ? base.replace(/[^a-z0-9]+/g, '_') : 'step',
    steps,
  )

  if (lowerName.endsWith('.sql'))
    return { name, kind: 'sql', statement: text.trim() }

  if (lowerName.endsWith('.py'))
    return { name, kind: 'python', statement: text }

  if (lowerName.endsWith('.ipynb')) {
    const code = notebookCode(text)

    return code ? { name, kind: 'python', statement: code } : null
  }

  return null
}

export function withFileStep(
  config: PipelineConfig,
  step: PipelineStep,
): PipelineConfig {
  return {
    ...config,
    steps: insertStep(config.steps, step, firstEffectIndex(config.steps) - 1),
  }
}

function notebookCode(json: string): string | null {
  const parsed = z
    .object({
      cells: z.array(
        z.object({
          cell_type: z.string(),
          source: z.union([z.string(), z.array(z.string())]),
        }),
      ),
    })
    .safeParse(safeJson(json))

  if (!parsed.success) return null

  return `${parsed.data.cells
    .filter((cell) => cell.cell_type === 'code')
    .map((cell) =>
      (Array.isArray(cell.source) ? cell.source.join('') : cell.source)
        .split('\n')
        .filter((line) => !/^\s*[%!]/.test(line))
        .join('\n'),
    )
    .join('\n\n')}\n`
}

function safeJson(text: string): z.core.util.JSONType | null {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function outputSummary(output: PipelineConfig['output']): string {
  if (output.mode === 'none') return t('data.stepList.outputNone')

  if (output.mode === 'append')
    return t('data.stepList.outputAppend', { label: output.datasetLabel })

  return t('data.stepList.outputCreate', {
    name: output.datasetName || output.datasetLabel,
  })
}

export function outputDraftOf(output: PipelineConfig['output']): OutputDraft {
  return {
    mode: output.mode,
    datasetName: output.datasetName ?? '',
    schemaVersionId: output.schemaVersionId ?? '',
    datasetId: output.datasetId ?? '',
    datasetLabel: output.datasetLabel,
    fieldMapping: output.fieldMapping ?? null,
  }
}

export function nextOutput(
  config: PipelineConfig,
  patch: Partial<OutputDraft>,
  pipelineName: string,
): PipelineConfig {
  const output = { ...config.output }

  if (patch.mode !== undefined) {
    output.mode = patch.mode

    if (patch.mode !== 'none' && !output.datasetLabel.trim())
      output.datasetLabel = pipelineName

    if (patch.mode === 'create' && !output.datasetName?.trim())
      output.datasetName = pipelineName

    if (patch.mode === 'none') output.fieldMapping = undefined
  }

  if (patch.datasetName !== undefined) output.datasetName = patch.datasetName

  if (patch.schemaVersionId !== undefined)
    output.schemaVersionId = patch.schemaVersionId || undefined

  if (patch.datasetId !== undefined)
    output.datasetId = patch.datasetId || undefined

  if (patch.datasetLabel !== undefined) output.datasetLabel = patch.datasetLabel

  if (patch.fieldMapping !== undefined) output.fieldMapping = patch.fieldMapping

  return { ...config, output }
}

/** The output's problems by field, the first of each. */
export function outputErrorsOf(
  errors: ReadonlyArray<{ field: string; message: string }>,
) {
  return Object.fromEntries(
    errors
      .flatMap(({ field, message }) =>
        field.startsWith('output.')
          ? [[field.slice('output.'.length), message] as const]
          : [],
      )
      .reverse(),
  )
}
