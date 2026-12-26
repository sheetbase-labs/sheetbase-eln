import { z } from 'zod'

import { actionLabel } from '#/components/pipelines/step-list/kinds'
import type { PipelineStep } from '#/lib/pipelines/config'
import { humaniseStepName } from '#/lib/pipelines/step-title'
import type { PipelineRunWire } from '#/lib/pipelines/types'

const actionResultsSchema = z
  .record(z.string(), z.unknown())
  .catch({})
  .transform((results) =>
    Object.entries(results).flatMap(([name, result]) => {
      const count = Array.isArray(result) ? result.length : 1

      return count > 0 ? [{ name, count }] : []
    }),
  )

/** What a run did besides its rows: each action, and how many times. */
export function actionsTaken(
  result: PipelineRunWire['result'],
  steps: readonly PipelineStep[],
): Array<{ action: string; count: number }> {
  return actionResultsSchema.parse(result.actions).map(({ name, count }) => {
    const step = steps.find((candidate) => candidate.name === name)

    return {
      action:
        step?.kind === 'action'
          ? actionLabel(step.action.operation)
          : humaniseStepName(name),
      count,
    }
  })
}
