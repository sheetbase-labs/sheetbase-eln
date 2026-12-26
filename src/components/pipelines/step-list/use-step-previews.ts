import { useMemo } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import { useDebouncedValue } from '#/lib/use-debounced-value'
import { tryPipelineDraft } from '#/lib/pipelines/data'
import {
  previewKey,
  previewableConfig,
  previewsOf,
} from '#/lib/pipelines/step-previews'
import type { StepPreviews } from '#/lib/pipelines/step-previews'
import type { PipelineConfig } from '#/lib/pipelines/config'

const NONE: StepPreviews = { steps: {}, failed: null }

/** Long enough that typing a number asks once, short enough to feel live. */
const SETTLE_MS = 600

/** The newest version of each dataset, by dataset id. */
export async function fetchLatestVersions(
  datasetIds: readonly string[],
): Promise<Partial<Record<string, string>>> {
  const found = await Promise.all(
    [...new Set(datasetIds)].map((id) =>
      notebookDataClient.list<{ id: string; dataset_id: string }>(
        'dataset_versions',
        `?select=id,dataset_id&dataset_id=eq.${encodeURIComponent(id)}&order=created_at.desc,id.desc&limit=1`,
      ),
    ),
  )

  return Object.fromEntries(
    found.flatMap((rows) => rows.map((row) => [row.dataset_id, row.id])),
  )
}

export function useLatestVersions(datasetIds: readonly string[]) {
  const ids = [...new Set(datasetIds)].sort()

  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'latest-versions', ids],
    queryFn: () => fetchLatestVersions(ids),
    enabled: ids.length > 0,
    staleTime: 30_000,
  })
}

/**
 * The rows after every step, kept up with the draft as it changes. It runs the
 * draft the way Try does, up to the first step that would reach another system,
 * and writes nothing.
 */
export function useStepPreviews(
  config: PipelineConfig | null,
  workspaceId: string,
) {
  const datasetIds = useMemo(
    () =>
      (config?.inputs ?? []).flatMap((input) =>
        input.datasetId ? [input.datasetId] : [],
      ),
    [config?.inputs],
  )

  const latest = useLatestVersions(datasetIds)

  const wanted = useMemo(
    () => (config ? previewableConfig(config, latest.data ?? {}) : null),
    [config, latest.data],
  )

  const settled = useDebouncedValue(wanted, SETTLE_MS)
  const key = settled ? previewKey(settled) : ''

  const query = useQuery({
    queryKey: ['ui-port', 'pipelines-preview', workspaceId, key],
    queryFn: async (): Promise<StepPreviews> => {
      if (!settled) return NONE

      return previewsOf(await tryPipelineDraft({ workspaceId, ...settled }))
    },
    enabled: key !== '' && workspaceId !== '',
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  })

  return {
    previews: wanted ? (query.data ?? NONE) : NONE,
    /** Rows on screen are from before the last change. */
    updating:
      Boolean(wanted) &&
      (query.isFetching || key !== (wanted ? previewKey(wanted) : '')),
    error: query.error,
    latest: latest.data ?? {},
  }
}
