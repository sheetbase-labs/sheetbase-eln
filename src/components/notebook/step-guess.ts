import type { QueryClient, QueryKey } from '@tanstack/react-query'

import type { NotebookBlock } from '#/lib/notebook-data'
import type { ExperimentPart } from '#/lib/experiment-parts'

// What the notebook shows the moment someone ticks a step or part done, before
// the server answers. The query cache holds the rows the screen draws from, so
// the guess goes in there and `undo` puts the old rows back if the save is
// refused (unless a newer fetch has already replaced them).
export interface Guess {
  undo: () => void
}

function guess<T>(
  queryClient: QueryClient,
  key: QueryKey,
  change: (rows: T[]) => T[],
): Guess {
  const before = queryClient.getQueryData<T[]>(key)

  if (!before) return { undo: () => undefined }

  queryClient.setQueryData<T[]>(key, change(before))

  // The cache shares unchanged parts of rows, so keep what it holds now.
  const after = queryClient.getQueryData<T[]>(key)

  return {
    undo: () => {
      if (queryClient.getQueryData(key) === after)
        queryClient.setQueryData(key, before)
      else void queryClient.invalidateQueries({ queryKey: key })
    },
  }
}

// Mirrors api.set_step_done: it merges `completed` and, when finishing, the
// server stamps completedAt and the person.
export function guessStepDone(
  queryClient: QueryClient,
  blocksKey: QueryKey,
  blockId: string,
  done: boolean,
  now: () => string = () => new Date().toISOString(),
): Guess {
  return guess<NotebookBlock>(queryClient, blocksKey, (blocks) =>
    blocks.map((block) => {
      if (block.id !== blockId) return block

      const payload: NotebookBlock['payload'] = {
        ...block.payload,
        completed: done,
      }

      if (done) payload.completedAt = now()

      return { ...block, payload }
    }),
  )
}

// A part counts as done when its steps are done, or, with no steps, when it is
// marked complete. A part that needs a sign-off stays "waiting for signature"
// until the server confirms the signature, so this only sets completedAt.
export function guessPartDone(
  queryClient: QueryClient,
  partsKey: QueryKey,
  partId: string,
  done: boolean,
  now: () => string = () => new Date().toISOString(),
): Guess {
  return guess<ExperimentPart>(queryClient, partsKey, (parts) =>
    parts.map((part) =>
      part.id === partId ? { ...part, completedAt: done ? now() : null } : part,
    ),
  )
}
