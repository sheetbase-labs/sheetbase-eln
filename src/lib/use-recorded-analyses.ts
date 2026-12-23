import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { blocksNeedingNumbers } from './frozen-sheet-analysis'
import type { RecordedAnalyses } from './recorded-analysis-context'
import {
  fetchRevisionRow,
  reviewWorkspaceDataClient,
  reviewWorkspaceQueryKeys,
  snapshotBlocks,
} from './review-workspace'

/**
 * The numbers stored for the revision a notebook page is showing, so the page
 * and the review read the same figures. Asking also records any that are
 * missing, such as for a notebook submitted before they were stored.
 */
export function useRecordedAnalyses(
  revisionId: string | undefined,
): RecordedAnalyses {
  const query = useQuery({
    queryKey: reviewWorkspaceQueryKeys.revision(revisionId ?? ''),
    queryFn: () =>
      fetchRevisionRow(reviewWorkspaceDataClient, revisionId ?? ''),
    enabled: Boolean(revisionId),
  })

  const revision = query.data
  const isError = query.isError

  return useMemo(
    () => ({
      results: new Map(
        (revision?.analysisResults ?? []).map((row) => [row.block_id, row]),
      ),
      failed: revision?.analysisRecordingFailed === true || isError,
      covers: revision
        ? new Set(
            blocksNeedingNumbers(
              snapshotBlocks(revision.canonical_snapshot),
              new Set(),
            ),
          )
        : undefined,
    }),
    [revision, isError],
  )
}
