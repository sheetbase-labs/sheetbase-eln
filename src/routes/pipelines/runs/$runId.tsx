import { createFileRoute, Navigate } from '@tanstack/react-router'

import { t } from '#/copy'
import { usePipelineIdForRun } from '#/components/pipelines/pipelines-data'
import { RecordUnavailablePage } from '#/components/ui/record-unavailable'

export const Route = createFileRoute('/pipelines/runs/$runId')({
  component: RunRedirect,
})

function RunRedirect() {
  const { runId } = Route.useParams()
  const pipelineId = usePipelineIdForRun(runId)

  if (pipelineId.data) {
    return (
      <Navigate
        to="/pipelines/$pipelineId/runs/$runId"
        params={{ runId, pipelineId: pipelineId.data }}
        replace
      />
    )
  }

  return (
    <RecordUnavailablePage
      trail={[
        {
          label: t('data.pipelineRunRedirect.pipelines'),
          link: { to: '/pipelines' },
        },
      ]}
      loading={t('data.pipelineRunRedirect.loadingRun')}
      missing={t('data.pipelineRunRedirect.runFound')}
      query={pipelineId}
      what={t('settings.uiKit.recordUnavailable.run')}
      back={{
        to: '/pipelines',
        label: t('data.pipelineRunRedirect.backToPipelines'),
      }}
    />
  )
}
