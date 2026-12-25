import * as React from 'react'

import { notebookBlockPayloadSchema } from '#/lib/notebook-data'
import { stepProgress } from '#/lib/step-status'
import type { StepBlockLike } from '#/lib/step-status'
import { useStepTimers } from './step-timer'
import { useRecordPartsProgress } from './use-record-parts'

/** A record's steps and parts, with where each stands. */
export function useRecordSteps(
  recordId: string,
  blocks: readonly StepBlockLike[],
) {
  const timers = useStepTimers()

  const timerBlockIds = React.useMemo(
    () =>
      new Set(
        (timers.data ?? [])
          .filter((timer) => timer.itemId === null)
          .map((timer) => timer.blockId),
      ),
    [timers.data],
  )

  const partBlocks = React.useMemo(
    () =>
      blocks.map((block) => ({
        id: block.id,
        type: block.type,
        partId: block.partId,
        payload: notebookBlockPayloadSchema.safeParse(block.payload).data ?? {},
      })),
    [blocks],
  )

  const { parts } = useRecordPartsProgress(recordId, partBlocks)

  const steps = React.useMemo(
    () => stepProgress(blocks, timerBlockIds, parts),
    [blocks, timerBlockIds, parts],
  )

  return { steps, parts, timerBlockIds }
}
