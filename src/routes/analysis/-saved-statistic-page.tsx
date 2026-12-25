import { useMemo, useState } from 'react'

import { t } from '#/copy'
import { RecordPage } from '#/components/record-page/record-page'
import { AnalysisRows } from '#/components/analysis/analysis-document'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { Button } from '#/components/ui/button'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { InspectorSection } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import {
  AnalysisPanelView,
  useAnalysisSession,
} from '#/components/viz/analysis-panel'
import { RecordSide } from '#/components/record-page/record-side-panel'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import {
  analysisFieldIds,
  decodeAnalysisBlockDefinition,
} from '#/lib/analysis-definition'
import { toCanonicalDatasetSource } from '#/lib/chart-data'
import { stableStringify } from '#/lib/notebook-submission'
import { formatDate } from '#/lib/format-date'
import { statisticSummary } from '../-analysis-list-model'
import { analysisTrail, useAnalysisPlace } from './-analysis-trail'
import { useAnalysisStudioReads } from './-analysis-studio-hooks'

type StatisticTab = 'results' | 'data'

export function SavedStatisticPage({
  statistic,
  workspaceId,
  userId,
}: {
  statistic: AnalysisDefinitionWire
  workspaceId: string
  userId: string
}) {
  const summary = statisticSummary(statistic)
  const [datasetId, setDatasetId] = useState(summary.datasetId ?? null)
  const place = useAnalysisPlace(summary.datasetId ?? null)
  const { datasets } = useAnalysisStudioReads()

  const sources = useMemo(
    () => datasets.map(toCanonicalDatasetSource),
    [datasets],
  )

  const model = useAnalysisSession({
    standalone: true,
    datasets: sources,
    workspaceId,
    userId,
    initialDatasetId: datasetId,
    onDatasetChange: setDatasetId,
    initialDefinitionId: statistic.id,
  })

  const [tab, setTab] = useState<StatisticTab>('results')
  const { draft, rowsQuery, saveMutation, staleDetail } = model
  const saved = decodeAnalysisBlockDefinition(statistic.definition)

  const dirty =
    draft.definition !== null &&
    saved.ok &&
    stableStringify([draft.name.trim(), draft.definition]) !==
      stableStringify([statistic.name, saved.definition])

  const identifier = statistic.display_id ?? `v${statistic.version}`

  return (
    <RecordPage
      recordId={null}
      trail={analysisTrail({ place, label: identifier })}
      title={statistic.name}
      identifier={identifier}
      status={
        staleDetail
          ? { tone: 'warn', label: t('data.analysisPage.sourcesChanged') }
          : { tone: 'ok', label: t('data.analysisPage.upDate') }
      }
      facts={[
        {
          label: '',
          value:
            summary.kindLabel.charAt(0).toUpperCase() +
            summary.kindLabel.slice(1),
        },
        {
          label: t('data.analysisPage.savedVersion'),
          value: statistic.version,
        },
        {
          label: '',
          value: t('data.analysisPage.updated', {
            slice: formatDate(statistic.updated_at),
          }),
        },
      ]}
      stateLine={
        staleDetail ? (
          <RecordStateLine tone="warn">{staleDetail}</RecordStateLine>
        ) : null
      }
      favourite={{ kind: 'analysis_definition', objectId: statistic.id }}
      actions={
        <>
          <Button
            icon="play"
            disabled={!model.runnable}
            onClick={() => {
              void rowsQuery.refetch()
              toast(t('data.analysisPage.reRunningCurrentData'))
            }}
          >
            {t('data.analysisPage.reRun')}
          </Button>
          {dirty ? (
            <Button
              variant="primary"
              disabled={
                model.validation.length > 0 ||
                draft.name.trim() === '' ||
                saveMutation.isPending
              }
              onClick={() => saveMutation.mutate()}
            >
              {t('data.analysisPage.saveV', { value: statistic.version + 1 })}
            </Button>
          ) : null}
        </>
      }
      tabs={{
        mode: 'state',
        label: t('data.analysisPage.statisticViews'),
        value: tab,
        onValueChange: (next) => setTab(next === 'data' ? 'data' : 'results'),
        items: [
          { key: 'results', label: t('data.analysisPage.resultsTab') },
          {
            key: 'data',
            label: t('data.analysisPage.dataTab'),
            count: rowsQuery.data?.rows.length ?? 0,
          },
        ],
      }}
      sideLabel={t('data.analysisPage.setup')}
      side={
        <RecordSide
          extra={
            <InspectorSection title={t('data.analysisPage.setup')}>
              <AnalysisPanelView
                model={model}
                standalone
                part="setup"
                pageActions
              />
            </InspectorSection>
          }
        />
      }
      more={
        <>
          <DropdownMenuItem
            icon="book"
            onClick={() => {
              setTab('results')
              model.setCiteOpen(true)
            }}
          >
            {t('data.analysisPanel.citeNotebook')}
          </DropdownMenuItem>
          <DropdownMenuItem
            icon="link"
            onClick={() => {
              void Promise.resolve()
                .then(() => navigator.clipboard.writeText(window.location.href))
                .then(() => toast(t('data.analysisPage.linkCopied')))
                .catch(() => toast.error(t('data.analysisPage.couldCopyLink')))
            }}
          >
            {t('common.actions.share')}
          </DropdownMenuItem>
        </>
      }
    >
      {tab === 'data' ? (
        <AnalysisRows
          dataset={rowsQuery.data ?? null}
          fieldIds={
            draft.definition ? [...analysisFieldIds(draft.definition)] : []
          }
        />
      ) : (
        <AnalysisPanelView model={model} standalone part="results" />
      )}
    </RecordPage>
  )
}
