import { createFileRoute, Navigate } from '@tanstack/react-router'

import { t } from '#/copy'
import { usePipelineIdForRun } from '#/components/pipelines/pipelines-data'
import { PageHeader } from '#/components/ui/layout'
import { TitleLoading } from '#/components/ui/title-loading'
import { RecordUnavailable } from '#/components/ui/record-unavailable'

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
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('data.pipelineRunRedirect.pipelines'),
            link: { to: '/pipelines' },
          },
        ]}
        title={
          pipelineId.isLoading ? (
            <TitleLoading label={t('data.pipelineRunRedirect.loadingRun')} />
          ) : pipelineId.isError ? (
            t('data.pipelineRunRedirect.runUnavailable')
          ) : (
            t('data.pipelineRunRedirect.runFound')
          )
        }
      />
      <RecordUnavailable
        query={pipelineId}
        what={t('data.pipelineRunRedirect.run')}
        back={{
          to: '/pipelines',
          label: t('data.pipelineRunRedirect.backToPipelines'),
        }}
      />
    </div>
  )
}
