import { useQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import { BoardStatus } from '#/features/pipelines/board/board'
import { formatNotebookDateTime, notebookDataClient } from '#/lib/notebook-data'
import {
  fetchRunRemoteJobs,
  openRemoteJob,
} from '#/lib/pipelines/remote/client'
import type { RunRemoteJob } from '#/lib/pipelines/remote/client'
import { formatLimit } from '#/lib/pipelines/remote/settings'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'
import type { Tone } from '#/components/ui/status'
import { toneOf } from '#/lib/status-tone'

const STATE_WORDS: Record<
  RunRemoteJob['state'],
  { tone: Tone; label: string }
> = {
  submitted: {
    tone: toneOf('submitted'),
    label: t('features.pipelineRemote.runPanel.submittedState'),
  },
  running: {
    tone: toneOf('running'),
    label: t('features.pipelineRemote.runPanel.runningState'),
  },
  succeeded: {
    tone: toneOf('succeeded'),
    label: t('features.pipelineRemote.runPanel.succeededState'),
  },
  failed: {
    tone: toneOf('failed'),
    label: t('features.pipelineRemote.runPanel.failedState'),
  },
  cancelled: {
    tone: toneOf('cancelled'),
    label: t('features.pipelineRemote.runPanel.cancelledState'),
  },
}

export function useRunRemoteJobs(runId: string) {
  return useQuery({
    queryKey: ['ui-port', 'pipelines', 'run-remote-jobs', runId],
    queryFn: () => fetchRunRemoteJobs(notebookDataClient, runId),
    refetchInterval: (query) =>
      openRemoteJob(query.state.data ?? []) ? 15_000 : false,
  })
}

export function RemoteJobPanel({ jobs }: { jobs: RunRemoteJob[] }) {
  const job = openRemoteJob(jobs) ?? jobs.at(-1)

  if (!job) return null
  const words = STATE_WORDS[job.state]

  return (
    <Card
      render={<section />}
      className="flex flex-col gap-2"
      data-testid="remote-job-panel"
    >
      <div className="flex items-center gap-2">
        <SectionHeading>
          {t('features.pipelineRemote.runPanel.title')}
        </SectionHeading>
        <BoardStatus tone={words.tone}>{words.label}</BoardStatus>
      </div>
      <p className="m-0 text-label text-fg-muted">
        {t('features.pipelineRemote.runPanel.cancelNote')}
      </p>
      <DescriptionList
        labelWidth={120}
        className="gap-y-1 [&_dd]:font-normal"
        items={[
          [
            t('features.pipelineRemote.runPanel.queue'),
            <span key="queue" className="mono">
              {job.queue} · {job.connection_key}
            </span>,
          ],
          ...(job.external_job_id
            ? [
                [
                  t('features.pipelineRemote.runPanel.jobId'),
                  <span key="job" className="mono">
                    {job.external_job_id}
                  </span>,
                ] satisfies [React.ReactNode, React.ReactNode],
              ]
            : []),
          [
            t('features.pipelineRemote.runPanel.submitted'),
            `${formatNotebookDateTime(job.submitted_at, { zone: false })} · ${formatLimit(job.limit_minutes)}`,
          ],
          [
            t('features.pipelineRemote.runPanel.deadline'),
            formatNotebookDateTime(job.deadline_at, { zone: false }),
          ],
          ...(job.result_rows !== null
            ? [
                [
                  t('features.pipelineRemote.runPanel.rows'),
                  <span key="rows" className="num">
                    {job.result_rows}
                  </span>,
                ] satisfies [React.ReactNode, React.ReactNode],
              ]
            : []),
        ]}
      />
    </Card>
  )
}
