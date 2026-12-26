import { useMemo } from 'react'
import { useQueries } from '@tanstack/react-query'

import { datasetVersionFieldsQuery } from '#/components/pipelines/pipelines-data'
import type { PipelineConfig } from '#/lib/pipelines/config'
import { changedColumns, previewsOf } from '#/lib/pipelines/step-previews'
import type { StepPreviews } from '#/lib/pipelines/step-previews'
import type { ResultPreview } from '#/lib/pipelines/result-preview'
import type { PipelineEditor, StepFacts } from './use-pipeline-editor'
import { useStepPreviews } from './use-step-previews'

export interface LiveRows {
  /** The rows on show: after the step, or the ones that reach it. */
  rows: ResultPreview | undefined
  /** Rows the step was given, when they are known. */
  before: ResultPreview | undefined
  /** False for a step that only hands on the rows it gets. */
  own: boolean
  newColumns: string[]
}

const NOTHING: StepPreviews = { steps: {}, failed: null }

/** What each part of the draft gives, without anyone pressing Try. */
export function useLiveSteps(editor: PipelineEditor) {
  const { built, workspaceId, trialResult, configKey } = editor
  const live = useStepPreviews(built, workspaceId)

  // Python, plugins and outside systems only run on Try, so its rows fill in.
  const tried = useMemo(
    () =>
      trialResult?.ranWith === configKey
        ? previewsOf(trialResult.report)
        : NOTHING,
    [trialResult, configKey],
  )

  const previews = useMemo(
    () => ({ ...tried.steps, ...live.previews.steps }),
    [tried, live.previews],
  )

  const steps = useMemo(
    () => (built ? rowsByStep(built, previews) : []),
    [built, previews],
  )

  const facts = useMemo(() => {
    const shown = Object.entries(previews).flatMap(([name, preview]) =>
      preview
        ? [
            [
              name,
              { rows: preview.rowCount, columns: preview.columns },
            ] satisfies [string, StepFacts],
          ]
        : [],
    )

    return {
      ...editor.facts.run,
      ...editor.facts.trial,
      ...Object.fromEntries(shown),
    }
  }, [previews, editor.facts])

  const textColumns = useTextColumns(live.latest)

  return {
    previews,
    steps,
    textColumns,
    facts,
    latest: live.latest,
    updating: live.updating,
    failed: live.previews.failed ?? tried.failed,
    result: steps.at(-1)?.rows,
  }
}

/** Columns of the datasets it reads that don't hold numbers. */
function useTextColumns(
  latest: Partial<Record<string, string>>,
): readonly string[] {
  const versions = Object.values(latest).flatMap((id) => (id ? [id] : []))

  return useQueries({
    queries: versions.map((id) => datasetVersionFieldsQuery(id)),
    combine: (found) =>
      found.flatMap(
        ({ data }) =>
          data?.flatMap((field) =>
            NUMBERS.includes(field.type) ? [] : [field.key],
          ) ?? [],
      ),
  })
}

const NUMBERS = ['integer', 'decimal', 'number']

export type LiveSteps = ReturnType<typeof useLiveSteps>

function rowsByStep(
  config: PipelineConfig,
  previews: StepPreviews['steps'],
): LiveRows[] {
  const first = config.inputs.at(0)
  let last = first ? previews[first.name] : undefined

  return config.steps.map((step) => {
    const before = last

    const passes =
      step.kind === 'ask' || step.kind === 'action' || step.kind === 'notify'

    const after = passes ? before : previews[step.name]

    last = after

    return {
      rows: after,
      before,
      own: !passes,
      newColumns: passes ? [] : changedColumns(before, after),
    }
  })
}
