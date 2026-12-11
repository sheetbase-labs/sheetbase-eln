import { createFileRoute } from '@tanstack/react-router'

import { t } from '#/copy'
import { Muted } from '#/components/ui/layout'
import { useDatasetSummaries } from '#/components/datasets/datasets-data'
import type { DatasetListRow } from '#/components/datasets/datasets-data'
import { RelationshipPanel } from '#/components/knowledge/relationship-panel'
import { RecordLineageSection } from '#/components/knowledge/record-lineage-section'
import { SimilarWorkPanel } from '#/components/search/similar-work-panel'

import { DatasetIntendedUse } from '#/components/datasets/dataset-intended-use'
import { hasCapability } from '#/lib/capability'
import { DatasetChecks, DatasetFirstRows } from './-overview-parts'

export const Route = createFileRoute('/datasets/$datasetId/')({
  component: DatasetOverview,
})

function DatasetOverview() {
  const { datasetId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const summaries = useDatasetSummaries()
  const dataset = summaries.data?.find((d) => d.uuid === datasetId)

  if (!dataset) {
    return (
      <div className="px-4 py-4 md:px-6">
        <Muted>
          {summaries.isLoading
            ? t('data.datasetOverview.loadingDataset')
            : summaries.isError
              ? t('data.datasetOverview.datasetCouldLoaded')
              : t('data.datasetOverview.datasetFound')}
        </Muted>
      </div>
    )
  }

  return (
    <DatasetOverviewPanel
      dataset={dataset}
      workspaceId={context.workspace?.id ?? ''}
      canChangeUse={hasCapability(context.workspace?.role, 'schema.publish')}
    />
  )
}

function DatasetOverviewPanel({
  dataset,
  workspaceId,
  canChangeUse,
}: {
  dataset: DatasetListRow
  workspaceId: string
  canChangeUse: boolean
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 px-4 py-5 md:px-6">
      <DatasetFirstRows dataset={dataset} />
      <DatasetChecks dataset={dataset} />
      <DatasetIntendedUse datasetId={dataset.uuid} canChange={canChangeUse} />
      <RelationshipPanel recordId={dataset.uuid} />
      <RecordLineageSection recordId={dataset.uuid} />
      <SimilarWorkPanel
        workspaceId={workspaceId}
        objectType="dataset"
        objectId={dataset.uuid}
        identifier={dataset.id}
        title={dataset.name}
      />
    </div>
  )
}
