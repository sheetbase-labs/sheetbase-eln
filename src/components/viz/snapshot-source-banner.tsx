import { useQuery } from '@tanstack/react-query'

import { rich, t } from '#/copy'
import { Button } from '#/components/ui/button'
import { sciDataClient } from '#/lib/chart-data'
import { listDatasetVersionSummaries } from '#/lib/dataset-explorer-data'
import { formatDate } from '#/lib/format-date'
import type { DataClient } from '#/lib/data-client'
import { Card } from '#/components/ui/card'

export function SnapshotSourceBanner({
  datasetId,
  datasetVersionId,
  onUseLive,
  client = sciDataClient,
}: {
  datasetId: string
  datasetVersionId: string
  onUseLive: () => void
  client?: DataClient
}) {
  const versions = useQuery({
    queryKey: ['dataset-version-summaries', datasetId],
    queryFn: () => listDatasetVersionSummaries(client, datasetId),
    staleTime: 30_000,
  })

  const version = versions.data?.find((v) => v.id === datasetVersionId)

  return (
    <Card
      padding="sm"
      role="status"
      className="flex flex-wrap items-center gap-2 bg-fg/[0.04] text-prose"
    >
      <span className="text-fg">
        {version
          ? rich('data.snapshotSourceBanner.readingVersion', {
              label: version.label,
              rows: t('common.counts.rows', { count: version.rowCount }),
              date: formatDate(version.createdAt),
              strong: (text) => <strong className="font-medium">{text}</strong>,
            })
          : t('data.snapshotSourceBanner.readingDataset')}
      </span>
      <Button type="button" size="sm" variant="quiet" onClick={onUseLive}>
        {t('data.snapshotSourceBanner.useLiveData')}
      </Button>
    </Card>
  )
}
