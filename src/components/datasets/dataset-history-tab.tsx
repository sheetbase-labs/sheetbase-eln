import { useInfiniteQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import { ObjectHistoryTimeline } from '#/components/audit/object-history-timeline'
import { classifyDatasetTabAccess } from '#/components/datasets/dataset-detail-tabs'
import type { DataClient } from '#/lib/data-client'
import {
  auditHistoryDataClient,
  auditHistoryQueryKeys,
  fetchAuditEvents,
} from '#/lib/audit-history'

export function DatasetHistoryTab({
  datasetId,
  client = auditHistoryDataClient,
}: {
  datasetId: string
  client?: DataClient
}) {
  const historyQuery = useInfiniteQuery({
    queryKey: auditHistoryQueryKeys.events({ object: datasetId }),
    initialPageParam: undefined,
    queryFn: ({ pageParam }: { pageParam: number | undefined }) =>
      fetchAuditEvents(client, {
        object: datasetId,
        limit: 50,
        beforeSequence: pageParam,
      }),
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
  })

  const events = historyQuery.data?.pages.flatMap((page) => page.events) ?? []
  const access = classifyDatasetTabAccess(historyQuery.error)

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto px-4 py-5 md:px-6">
      <ObjectHistoryTimeline
        events={events}
        loading={historyQuery.isLoading}
        error={
          access === 'denied'
            ? t('data.datasetHistoryTab.historyAvailableDataset')
            : access === 'error'
              ? t('data.datasetHistoryTab.historyCouldLoaded')
              : null
        }
        hasMore={Boolean(historyQuery.hasNextPage)}
        onLoadMore={() => void historyQuery.fetchNextPage()}
        loadingMore={historyQuery.isFetchingNextPage}
        maxHeight="52vh"
      />
    </div>
  )
}
