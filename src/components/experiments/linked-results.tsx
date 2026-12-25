import { useQuery } from '@tanstack/react-query'

import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ObjectLink } from '#/components/ui/object-link'
import { Muted } from '#/components/ui/layout'
import { SectionHeading } from '#/components/ui/section-heading'
import { analysisStudioDataClient } from '#/lib/analysis-studio-data'
import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import { resolveChartDataset } from '#/lib/chart-data'
import { t } from '#/copy'

import { useLinkedAnalyses, useLinkedDatasets } from './linked-results-data'
import type { LinkedDatasetWire } from './linked-results-data'
import { seriesSummary } from './results-summary'
import { SeriesSummaryTable } from './series-summary-table'

const SHOWN_ANALYSES = 3

/** What the linked analyses and datasets hold: the measured values per series
 *  and the data they came from, each a link. */
export function LinkedResults({
  datasets,
  analyses,
}: {
  datasets: readonly string[]
  analyses: readonly string[]
}) {
  const linkedAnalyses = useLinkedAnalyses(analyses)
  const linkedDatasets = useLinkedDatasets(datasets)

  return (
    <div className="flex flex-col gap-4">
      {(linkedAnalyses.data ?? []).slice(0, SHOWN_ANALYSES).map((view) => (
        <AnalysisValues key={view.id} view={view} />
      ))}
      <LinkedList
        kind="analysis"
        title={t('projects.overview.results.moreAnalyses')}
        rows={(linkedAnalyses.data ?? []).slice(SHOWN_ANALYSES).map((view) => ({
          id: view.id,
          identifier: view.display_id,
          name: view.name,
        }))}
      />
      <LinkedList
        kind="dataset"
        title={t('projects.overview.results.datasets')}
        rows={(linkedDatasets.data ?? []).map(datasetRow)}
      />
    </div>
  )
}

interface LinkedRow {
  id: string
  identifier: string | null | undefined
  name: string
  detail?: string
}

function datasetRow(dataset: LinkedDatasetWire): LinkedRow {
  const count = Number(dataset.row_count)

  return {
    id: dataset.id,
    identifier: dataset.display_id,
    name: dataset.name,
    detail: t(
      count === 1
        ? 'projects.overview.results.rowsOne'
        : 'projects.overview.results.rowsMany',
      { count: count.toLocaleString('en-GB') },
    ),
  }
}

function AnalysisValues({ view }: { view: AnalysisViewWire }) {
  const dataset = useQuery({
    queryKey: ['ui-port', 'results', 'dataset', view.id, view.version],
    queryFn: () =>
      resolveChartDataset(analysisStudioDataClient, view.charts[0]),
    enabled: view.charts.length > 0,
    staleTime: 15_000,
  })

  const summary = dataset.data
    ? seriesSummary(dataset.data, view.charts[0]?.fields)
    : null

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <SectionHeading as="h3" level="group">
        <ObjectLink kind="analysis" id={view.id} mono={false}>
          {view.name}
        </ObjectLink>{' '}
        <span className="mono font-normal text-fg-muted">
          {view.display_id}
        </span>
      </SectionHeading>
      {dataset.isLoading ? (
        <LoadingBlock label={t('projects.resultsWorkspace.loading')} rows={3} />
      ) : summary ? (
        <SeriesSummaryTable label={view.name} summary={summary} />
      ) : (
        <Muted>{t('projects.overview.results.noGroups')}</Muted>
      )}
    </div>
  )
}

function LinkedList({
  kind,
  title,
  rows,
}: {
  kind: 'dataset' | 'analysis'
  title: string
  rows: readonly LinkedRow[]
}) {
  if (rows.length === 0) return null

  return (
    <div className="flex flex-col gap-1">
      <SectionHeading as="h3" level="group">
        {title}
      </SectionHeading>
      <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body">
        {rows.map((row) => (
          <li key={row.id}>
            <ObjectLink kind={kind} id={row.id} identifier={row.identifier} />{' '}
            {row.name}
            {row.detail ? (
              <span className="text-fg-muted"> · {row.detail}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  )
}
