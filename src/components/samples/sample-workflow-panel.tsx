import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'

import { LoadingBlock } from '#/components/ui/page-skeleton'
import { Button } from '#/components/ui/button'
import { Muted } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import type { DataClient } from '#/lib/data-client'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import { sampleQueryKeys } from '#/lib/samples'
import {
  advanceRun,
  enrolSample,
  fetchSampleRuns,
  fetchSampleWorkflowEvents,
  fetchStartableWorkflows,
  leaveRun,
} from '#/lib/sample-workflows'
import type { WorkflowEvent, WorkflowRun } from '#/lib/sample-workflows'
import { useState } from 'react'
import { t } from '#/copy'
import { dueSummary } from './sample-workflow-due'

function errorMessage(error: Error): string {
  return error instanceof Error
    ? error.message
    : t('settings.sampleWorkflows.databaseRefused')
}

export function SampleWorkflowPanel({
  sampleId,
  sampleType,
  canMove,
  client = notebookDataClient,
}: {
  sampleId: string
  sampleType: string | null

  canMove: boolean
  client?: DataClient
}) {
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState('')

  const runs = useQuery({
    queryKey: ['sample-workflow-runs', sampleId],
    queryFn: () => fetchSampleRuns(client, sampleId),
  })

  const events = useQuery({
    queryKey: ['sample-workflow-events', sampleId],
    queryFn: () => fetchSampleWorkflowEvents(client, sampleId),
  })

  const open = (runs.data ?? []).filter((run) => !run.completedAt)
  const done = (runs.data ?? []).filter((run) => run.completedAt)

  const startable = useQuery({
    queryKey: ['sample-workflows-startable', sampleType],
    queryFn: () => fetchStartableWorkflows(client, sampleType),
    enabled: canMove,
  })

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['sample-workflow-runs', sampleId],
      }),
      queryClient.invalidateQueries({
        queryKey: ['sample-workflow-events', sampleId],
      }),

      queryClient.invalidateQueries({
        queryKey: sampleQueryKeys.detail(sampleId),
      }),
    ])
  }

  const move = useMutation({
    mutationFn: (args: { run: WorkflowRun; to: string; name: string }) =>
      advanceRun(client, args.run.id, args.to),
    onSuccess: async (result, args) => {
      const failed = result.automation.filter((a) => a.outcome === 'failed')

      if (failed.length)
        toast.error(
          t('settings.sampleWorkflows.onSample.automationFailed', {
            step: args.name,
            reason: failed[0].message,
          }),
        )
      else
        toast(t('settings.sampleWorkflows.onSample.moved', { step: args.name }))
      await refresh()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const leave = useMutation({
    mutationFn: (run: WorkflowRun) => leaveRun(client, run.id),
    onSuccess: refresh,
    onError: (error) => toast.error(errorMessage(error)),
  })

  const start = useMutation({
    mutationFn: (workflowId: string) =>
      enrolSample(client, sampleId, workflowId),
    onSuccess: async () => {
      setChoice('')
      await refresh()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  if (runs.isLoading)
    return <LoadingBlock label={t('settings.sampleWorkflows.loading')} />

  const options = (startable.data ?? []).filter(
    (w) => !open.some((run) => run.workflowId === w.id),
  )

  if (
    open.length === 0 &&
    done.length === 0 &&
    options.length === 0 &&
    !events.data?.length
  )
    return <Muted>{t('settings.sampleWorkflows.onSample.none')}</Muted>

  return (
    <div className="flex flex-col gap-3">
      {open.map((run) => {
        const due = dueSummary(run.dueAt)

        return (
          <div key={run.id} className="flex flex-col gap-1.5">
            <span className="text-label text-fg-muted">{run.workflowName}</span>
            <span className="text-body font-medium text-fg">
              {run.stageName}
            </span>
            <Status tone={due.tone}>{due.text}</Status>
            {canMove && run.moves.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {run.moves.map((next) => (
                  <Button
                    key={next.id}
                    size="sm"
                    disabled={move.isPending}
                    onClick={() =>
                      move.mutate({ run, to: next.id, name: next.name })
                    }
                  >
                    {t('settings.sampleWorkflows.onSample.moveTo', {
                      step: next.name,
                    })}
                  </Button>
                ))}
              </div>
            ) : null}
            {canMove ? (
              <div>
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={leave.isPending}
                  onClick={() => leave.mutate(run)}
                >
                  {t('settings.sampleWorkflows.onSample.takeOut')}
                </Button>
              </div>
            ) : null}
          </div>
        )
      })}
      {done.map((run) => (
        <Status key={run.id} tone="ok">
          {t('settings.sampleWorkflows.onSample.finished', {
            workflow: run.workflowName,
            date: formatDate(run.completedAt),
          })}
        </Status>
      ))}
      {canMove ? (
        <StartWorkflow
          options={options}
          choice={choice}
          onChoice={setChoice}
          busy={start.isPending}
          onStart={(id) => start.mutate(id)}
        />
      ) : null}
      {events.data && events.data.length > 0 ? (
        <WorkflowHistory events={events.data} />
      ) : null}
    </div>
  )
}

function StartWorkflow({
  options,
  choice,
  onChoice,
  busy,
  onStart,
}: {
  options: readonly { id: string; name: string }[]
  choice: string
  onChoice: (id: string) => void
  busy: boolean
  onStart: (id: string) => void
}) {
  const [only] = options

  if (options.length === 0 || !only) return null

  if (options.length === 1)
    return (
      <div>
        <Button size="sm" disabled={busy} onClick={() => onStart(only.id)}>
          {t('settings.sampleWorkflows.onSample.startNamed', {
            name: only.name,
          })}
        </Button>
      </div>
    )

  return (
    <div className="flex gap-2">
      <Select
        aria-label={t('settings.sampleWorkflows.onSample.chooseWorkflow')}
        value={choice}
        onChange={(event) => onChoice(event.target.value)}
      >
        <option value="">
          {t('settings.sampleWorkflows.onSample.chooseWorkflow')}
        </option>
        {options.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </Select>
      <Button disabled={!choice || busy} onClick={() => onStart(choice)}>
        {t('settings.sampleWorkflows.onSample.start')}
      </Button>
    </div>
  )
}

function WorkflowHistory({ events }: { events: WorkflowEvent[] }) {
  const columns: RegistryColumn<WorkflowEvent>[] = [
    {
      id: 'step',
      header: t('settings.sampleWorkflows.onSample.stepCol'),
      accessorFn: (event) => event.to ?? '',
      cell: ({ row }) => {
        const event = row.original

        const failed = event.automation.filter((a) => a.outcome === 'failed')

        return (
          <span className="flex flex-col">
            <span title={event.notes ?? undefined}>
              {event.to ?? t('settings.sampleWorkflows.onSample.leftWorkflow')}
            </span>
            {failed.map((a, i) => (
              <span key={i} className="text-label text-danger-text">
                {a.message}
              </span>
            ))}
          </span>
        )
      },
    },
    {
      id: 'when',
      header: t('settings.sampleWorkflows.onSample.whenCol'),
      accessorFn: (event) => event.at,
      cell: ({ row }) => (
        <span className="text-fg-muted">{formatDate(row.original.at)}</span>
      ),
    },
  ]

  return (
    <TableBox>
      <RegistryGrid
        label={t('settings.sampleWorkflows.onSample.history')}
        rows={events}
        columns={columns}
        getRowId={(event) => event.id}
        selectable={false}
      />
    </TableBox>
  )
}
