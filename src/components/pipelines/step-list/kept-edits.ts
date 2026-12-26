import { useState } from 'react'
import { z } from 'zod'

import { readStoredConfig } from '#/lib/pipelines/step-list'
import type { PipelineConfig } from '#/lib/pipelines/config'
import { pipelineJsonValueSchema } from '#/lib/pipelines/types'

interface KeptEdits {
  /** The saved version and revision the edits started from. */
  key: string
  config: PipelineConfig
}

const keptSchema = z.object({
  key: z.string(),
  config: pipelineJsonValueSchema,
})

const storageKey = (pipelineId: string) =>
  `sheetbase.pipeline-edits.${pipelineId}`

function read(pipelineId: string): KeptEdits | null {
  try {
    const raw = window.localStorage.getItem(storageKey(pipelineId))
    const kept = raw ? keptSchema.safeParse(JSON.parse(raw)) : null
    const config = kept?.success ? readStoredConfig(kept.data.config) : null

    return kept?.success && config ? { key: kept.data.key, config } : null
  } catch {
    // No storage, or text this page did not write: nothing was kept.
    return null
  }
}

function write(pipelineId: string, kept: KeptEdits | null) {
  try {
    if (kept)
      window.localStorage.setItem(storageKey(pipelineId), JSON.stringify(kept))
    else window.localStorage.removeItem(storageKey(pipelineId))
  } catch {
    // Storage is full or off; the edits still live on the page.
  }
}

/**
 * Unsaved changes to a pipeline, kept in this browser so an unfinished step
 * survives a reload. They belong to the version they started from: once that
 * is saved over, they are left behind.
 */
export function useKeptEdits(pipelineId: string, sourceKey: string) {
  const [state, setState] = useState(() => ({
    pipelineId,
    kept: read(pipelineId),
  }))

  if (state.pipelineId !== pipelineId)
    setState({ pipelineId, kept: read(pipelineId) })

  const put = (kept: KeptEdits | null) => {
    write(pipelineId, kept)
    setState({ pipelineId, kept })
  }

  return {
    edited: state.kept?.key === sourceKey ? state.kept.config : null,
    keep: (config: PipelineConfig) => put({ key: sourceKey, config }),
    discard: () => put(null),
  }
}
