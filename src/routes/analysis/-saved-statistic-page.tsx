import { useMemo, useState } from 'react'

import { t } from '#/copy'
import { RecordPage } from '#/components/record-page/record-page'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { toast } from '#/components/ui/sonner'
import { AnalysisPanel } from '#/components/viz/analysis-panel'
import type { AnalysisDefinitionWire } from '#/lib/analysis-definitions-data'
import { toCanonicalDatasetSource } from '#/lib/chart-data'
import { formatDate } from '#/lib/format-date'
import { statisticSummary } from '../-analysis-list-model'
import { analysisTrail, useAnalysisPlace } from './-analysis-trail'
import { useAnalysisStudioReads } from './-analysis-studio-hooks'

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

  const identifier = statistic.display_id ?? `v${statistic.version}`

  return (
    <RecordPage
      recordId={null}
      trail={analysisTrail({ place, label: identifier })}
      title={statistic.name}
      identifier={identifier}
      status={{
        tone: 'analysis',
        label:
          summary.kindLabel.charAt(0).toUpperCase() +
          summary.kindLabel.slice(1),
      }}
      facts={[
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
      moreLabel={t('data.analysisPage.ariaAnalysisDetails')}
      more={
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
      }
      tabs={{
        mode: 'state',
        label: t('data.analysisDocument.analysisDetail'),
        value: 'result',
        onValueChange: () => undefined,
        items: [{ key: 'result', label: t('data.analysisPage.resultTab') }],
      }}
    >
      <AnalysisPanel
        standalone
        datasets={sources}
        workspaceId={workspaceId}
        userId={userId}
        initialDatasetId={datasetId}
        onDatasetChange={setDatasetId}
        initialDefinitionId={statistic.id}
      />
    </RecordPage>
  )
}
