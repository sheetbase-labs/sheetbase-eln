import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Banner, Notice } from '#/components/ui/alert'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
  ConfirmDialogTrigger,
} from '#/components/ui/confirm-dialog'
import {
  DescriptionList,
  InspectorSection,
  Muted,
  PageHeader,
} from '#/components/ui/layout'
import { RecordPage } from '#/components/record-page/record-page'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { toast } from '#/components/ui/sonner'
import { NotFoundNotice } from '#/components/ui/not-found-notice'
import { ProjectListFailure } from '#/components/projects/project-list'
import { useRunLauncher } from '#/components/pipelines/use-run-launcher'
import { RunPromptPanel } from '#/components/pipelines/run-prompt'
import {
  RemoteJobPanel,
  useRunRemoteJobs,
} from '#/components/pipelines/remote-job-panel'
import { openRemoteJob } from '#/lib/pipelines/remote/client'
import { AddRunToNotebook } from '#/components/pipelines/add-run-to-notebook'
import { RunDeliveriesPanel } from '#/components/pipelines/run-deliveries'
import { RunLog } from '#/components/pipelines/run-log'
import { RunStepsRail } from '#/components/pipelines/run-steps-rail'
import { RunResult } from '#/components/pipelines/run-result'
import { RunReproductions } from '#/components/pipelines/run-reproduction'
import { RunAiFix } from '#/components/pipelines/run-ai-fix'
import { hasCapability } from '#/lib/capability'
import { explainRunError } from '#/lib/pipelines/run-errors'
import {
  answerPipelineRunPrompt,
  cancelPipelineRun,
} from '#/lib/pipelines/data'
import type { PipelineRunPromptAnswer } from '#/lib/pipelines/data'
import { formatNotebookDateTime, notebookDataClient } from '#/lib/notebook-data'
import { triggerLabel } from '#/lib/pipeline-schedule-form'
import { runCitation } from '#/lib/pipelines/run-notebook'
import { runSteps } from '#/lib/pipelines/run-steps'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import type { PipelineRunWire } from '#/lib/pipelines/types'
import {
  draftVersion,
  pipelineDataQueryKeys,
  readDeliveryIds,
  useDatasetNames,
  useRunInputs,
  runDuration,
  runStatus,
  usePipelineDefinition,
  usePipelineVersions,
  usePipelineRun,
  useRunDeliveries,
  useRunNumbers,
  useRunLogs,
  useRunOutputs,
  useRunPrompts,
  useWorkspaceMemberNames,
} from '#/components/pipelines/pipelines-data'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/pipelines/$pipelineId/runs/$runId')({
  component: RunPage,
})

function parameterLabel(value: PipelineRunWire['parameters'][string]): string {
  const primitive = z
    .union([z.string(), z.number(), z.boolean(), z.null()])
    .safeParse(value)

  return primitive.success ? String(primitive.data) : JSON.stringify(value)
}

function useRunRecord() {
  const { pipelineId, runId } = Route.useParams()
  const routeContext = Route.useRouteContext()
  const navigate = useNavigate()
  const run = usePipelineRun(runId)
  const logs = useRunLogs(runId)
  const outputs = useRunOutputs(runId)

  const datasetNames = useDatasetNames(
    (outputs.data ?? []).map((o) => o.dataset_id),
  )

  const runInputs = useRunInputs(Object.values(run.data?.input_versions ?? {}))

  useDisplayTimeZone()
  const prompts = useRunPrompts(runId)
  const remoteJobs = useRunRemoteJobs(runId)
  const members = useWorkspaceMemberNames()
  const versions = usePipelineVersions(pipelineId)
  const definition = usePipelineDefinition(pipelineId)
  const numbers = useRunNumbers(versions.data ?? [])
  const deliveryIds = readDeliveryIds(run.data?.result ?? {})
  const deliveries = useRunDeliveries(runId, deliveryIds)
  const queryClient = useQueryClient()

  const answer = useMutation({
    mutationFn: (value: PipelineRunPromptAnswer) =>
      answerPipelineRunPrompt(runId, value),
    onSuccess: (_updated, value) => {
      toast(
        value.decision === 'stop'
          ? t('data.pipelineRun.answerRecordedRunStopped')
          : value.decision === 'skip'
            ? t('data.pipelineRun.answerRecordedRunResuming')
            : t('data.pipelineRun.answerRecordedRunResuming2'),
      )
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.run(runId),
      })
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.runPrompts(runId),
      })
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.runLogs(runId),
      })
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('data.pipelineRun.couldAnswerRun'),
      ),
  })

  const version = (versions.data ?? []).find(
    (v) => v.id === run.data?.definition_version_id,
  )

  const r = run.data

  const currentPublished = (versions.data ?? []).find(
    (v) => v.lifecycle === 'published',
  )

  const canRerunOnCurrent =
    !!r &&
    (r.status === 'failed' || r.status === 'cancelled') &&
    !!currentPublished &&
    currentPublished.id !== r.definition_version_id

  const promptList = prompts.data ?? []

  const prompt = promptList.length
    ? promptList[promptList.length - 1]
    : undefined

  const onRunStarted = (started: PipelineRunWire) => {
    void navigate({
      to: '/pipelines/$pipelineId/runs/$runId',
      params: { pipelineId, runId: started.id },
    })
  }

  const launcher = useRunLauncher(r?.workspace_id ?? '', onRunStarted)

  const nameOf = (userId: string) => members.data?.[userId] ?? userId

  const cancel = useMutation({
    mutationFn: () => {
      if (!r) throw new Error(t('data.pipelineRun.runLoadedYet'))

      return cancelPipelineRun(notebookDataClient, {
        workspaceId: r.workspace_id,
        runId,
      })
    },
    onSuccess: () => {
      toast(t('data.pipelineRun.runCancelled'), {
        description: t('data.pipelineRun.stopsNextSafePoint'),
      })
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.run(runId),
      })
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.runLogs(runId),
      })
      void queryClient.invalidateQueries({
        queryKey: pipelineDataQueryKeys.list,
      })
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('data.pipelineRun.couldCancelRun'),
      ),
  })

  return {
    pipelineId,
    routeContext,
    runId,
    run,
    logs,
    outputs,
    datasetNames,
    runInputs,
    prompts,
    remoteJobs,
    versions,
    definition,
    numbers,
    deliveryIds,
    deliveries,
    answer,
    version,
    r,
    currentPublished,
    canRerunOnCurrent,
    prompt,
    launcher,
    nameOf,
    cancel,
  }
}

type RunRecord = ReturnType<typeof useRunRecord>

type LoadedRunRecord = RunRecord & { r: PipelineRunWire }

function RunPage() {
  const record = useRunRecord()
  const { r, run, pipelineId } = record

  if (!r) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={[
            {
              label: t('data.pipelineRun.pipelines'),
              link: { to: '/pipelines' },
            },
          ]}
          title={
            run.isLoading
              ? t('data.pipelineRun.loadingRun')
              : run.isError
                ? t('data.pipelineRun.runCouldLoaded')
                : t('data.pipelineRun.runFound')
          }
        />
        <div className="px-4 py-4 md:px-6">
          {run.isError ? (
            <ProjectListFailure
              error={run.error}
              what={t('data.pipelineRun.thisRun')}
              onRetry={() => void run.refetch()}
            />
          ) : run.isLoading ? null : (
            <NotFoundNotice
              what="run"
              action={
                <Button
                  size="sm"
                  nativeButton={false}
                  render={
                    <Link
                      to="/pipelines/$pipelineId/starts"
                      params={{ pipelineId }}
                    />
                  }
                >
                  {t('data.pipelineRun.backRuns')}
                </Button>
              }
            />
          )}
        </div>
      </div>
    )
  }

  const loaded = { ...record, r }

  return <RunRecordPage record={loaded} />
}

function waitingJob(record: LoadedRunRecord) {
  const jobs = record.remoteJobs.data ?? []

  return record.prompt ? undefined : (openRemoteJob(jobs) ?? jobs.at(-1))
}

function RunRecordPage({ record }: { record: LoadedRunRecord }) {
  const { r, definition, pipelineId, version, numbers } = record
  const waitsOnJob = Boolean(waitingJob(record))

  const status =
    r.status === 'waiting' && waitsOnJob
      ? {
          tone: runStatus(r.status).tone,
          label: t('features.pipelineRemote.kinds.waitingJob'),
        }
      : runStatus(r.status)

  const number = numbers.data?.get(r.id)
  const runLabel = number ? `#${number}` : r.id.slice(0, 8)

  return (
    <RecordPage
      recordId={null}
      trail={[
        {
          label: t('data.pipelineRun.pipelines'),
          link: { to: '/pipelines' },
        },
        {
          label:
            definition.data?.display_id ??
            definition.data?.name ??
            t('data.pipelineRun.pipeline'),
          mono: Boolean(definition.data?.display_id),
          link: { to: '/pipelines/$pipelineId/steps', params: { pipelineId } },
        },
        {
          label: t('data.pipelineRun.runs'),
          link: {
            to: '/pipelines/$pipelineId/starts',
            params: { pipelineId },
          },
        },
        { label: runLabel, mono: true },
      ]}
      title={t('data.pipelineRun.run', {
        runLabel,
        value: definition.data?.name ?? 'Pipeline',
      })}
      identifier={runLabel}
      status={status}
      facts={[
        {
          label: t('data.pipelineRun.started'),
          value: triggerLabel(r.trigger_kind).toLowerCase(),
        },
        {
          label: '',
          value: t('data.pipelineRun.started2', {
            value: formatNotebookDateTime(r.started_at, { zone: true }),
          }),
        },
        { label: t('data.pipelineRun.took'), value: runDuration(r) },
      ]}
      actions={<RunActions record={record} />}
      tabs={{
        mode: 'state',
        label: t('data.pipelineRun.ariaRunDetails'),
        value: 'run',
        onValueChange: () => undefined,
        items: [{ key: 'run', label: t('data.pipelineRun.runTab') }],
      }}
      sideLabel={t('data.pipelineRun.ariaRunDetails')}
      side={<RunSide record={record} version={version?.version ?? null} />}
      overlays={record.launcher.dialog}
      flush
      fill
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <RunBanners record={record} />
        <RunBody record={record} />
      </div>
    </RecordPage>
  )
}

function CurrentVersionRetry({ record }: { record: LoadedRunRecord }) {
  const { r, definition, currentPublished, canRerunOnCurrent, launcher } =
    record

  if (!canRerunOnCurrent || !currentPublished) return null

  return (
    <Button
      size="sm"
      icon="play"
      disabled={launcher.pending}
      onClick={() =>
        launcher.launch({
          pipelineName:
            definition.data?.name ?? t('data.pipelineRun.thisPipeline'),
          version: currentPublished,
          rerunOn: r,
        })
      }
    >
      {t('data.pipelineRun.retryCurrentVersionV', {
        version: currentPublished.version,
      })}
    </Button>
  )
}

function PinnedVersionRetry({ record }: { record: LoadedRunRecord }) {
  const { r, definition, version, launcher, canRerunOnCurrent } = record
  const guidance = explainRunError(r.error_code)

  if (!guidance.retryHelps && r.status !== 'cancelled') return null

  return (
    <Button
      size="sm"
      icon="play"
      disabled={!version || launcher.pending}
      onClick={() =>
        version &&
        launcher.launch({
          pipelineName:
            definition.data?.name ?? t('data.pipelineRun.thisPipeline'),
          version,
          retryOf: r,
        })
      }
    >
      {canRerunOnCurrent
        ? t('data.pipelineRun.retryV', { value: version?.version ?? '' })
        : t('data.pipelineRun.retryRun')}
    </Button>
  )
}

function RunActions({ record }: { record: LoadedRunRecord }) {
  const {
    r,
    definition,
    pipelineId,
    version,
    runInputs,
    outputs,
    datasetNames,
    cancel,
  } = record

  const guidance = explainRunError(r.error_code)

  if (r.status === 'failed' || r.status === 'cancelled')
    return (
      <>
        <CurrentVersionRetry record={record} />
        {guidance.fix ? (
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link to="/pipelines/$pipelineId/steps" params={{ pipelineId }} />
            }
          >
            {t('data.pipelineRun.editPipeline')}
          </Button>
        ) : null}
        <PinnedVersionRetry record={record} />
      </>
    )

  if (r.status === 'succeeded')
    return (
      <AddRunToNotebook
        paragraphs={runCitation(r, {
          pipeline: {
            id: pipelineId,
            name: definition.data?.name ?? 'pipeline',
          },
          versionNumber: version?.version ?? null,
          inputs: Object.entries(r.input_versions).map(([name, versionId]) => ({
            name,
            datasetVersionId: versionId,
            datasetId: runInputs.data?.[versionId]?.datasetId,
            datasetName: runInputs.data?.[versionId]?.datasetName,
            versionLabel: runInputs.data?.[versionId]?.versionLabel,
          })),
          outputs: (outputs.data ?? []).map((output) => ({
            label: output.label,
            datasetVersionId: output.dataset_version_id,
            datasetId: output.dataset_id,
            datasetName: datasetNames.data?.[output.dataset_id],
          })),
        })}
      />
    )

  if (r.status === 'running' || openRemoteJob(record.remoteJobs.data ?? []))
    return (
      <ConfirmDialog>
        <ConfirmDialogTrigger>
          <Button size="sm" variant="quiet" disabled={cancel.isPending}>
            {t('data.pipelineRun.cancelRun')}
          </Button>
        </ConfirmDialogTrigger>
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('data.pipelineRun.cancelRun2')}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('data.pipelineRun.stopsNextSafePoint2')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel />
            <ConfirmDialogAction
              variant="danger-fill"
              onClick={() => cancel.mutate()}
            >
              {t('data.pipelineRun.cancelRun')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    )

  return null
}

function RunBanners({ record }: { record: LoadedRunRecord }) {
  const { r, currentPublished, canRerunOnCurrent, prompt } = record
  const job = waitingJob(record)
  const guidance = explainRunError(r.error_code)

  return (
    <>
      {r.status === 'failed' ? (
        <Banner tone="bad" icon="warn" title={guidance.title}>
          {r.error_message
            ? `${r.error_message.replace(/[.\s]+$/, '')}.`
            : t('data.pipelineRun.errorMessageRecordedRun')}{' '}
          {guidance.hint}{' '}
          <a href="#run-log" className="underline">
            {t('data.pipelineRun.seeLog')}
          </a>
          .
          {canRerunOnCurrent && currentPublished ? (
            <>
              {' '}
              {t('data.pipelineRun.retryCurrentVersionRuns', {
                version: String(currentPublished.version),
              })}
            </>
          ) : null}
        </Banner>
      ) : null}

      {r.status === 'waiting' ? (
        <Banner
          tone="warn"
          icon="pause"
          title={
            job
              ? t('features.pipelineRemote.kinds.waitingJob')
              : t('data.pipelineRun.runWaiting')
          }
        >
          {job
            ? t('features.pipelineRemote.runPanel.waitingNote', {
                step: job.step_name,
              })
            : (withoutLead(
                z.string().safeParse(prompt?.form_schema.description).data,
                t('data.pipelineRun.runWaiting'),
              ) ?? t('data.pipelineRun.pausedConfirmStepChange'))}
        </Banner>
      ) : null}
    </>
  )
}

function withoutLead(text: string | undefined, lead: string) {
  if (!text?.startsWith(lead)) return text

  return text.slice(lead.length).replace(/^[.\s]+/, '') || undefined
}

function RunBody({ record }: { record: LoadedRunRecord }) {
  const {
    r,
    version,
    logs,
    prompt,
    nameOf,
    pipelineId,
    outputs,
    datasetNames,
    routeContext,
    deliveries,
    deliveryIds,
  } = record

  const steps = runSteps(
    version?.configuration ?? {},
    r,
    logs.data ?? [],
    prompt,
    waitingJob(record),
  )

  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-auto">
      <RunStepsRail steps={steps} />
      <div className="flex min-w-0 flex-1 flex-col gap-4 overflow-auto px-4 py-4 md:px-5">
        <RunDecision record={record} />
        <RunFailure record={record} steps={steps} />

        {r.status === 'succeeded' ? (
          <RunResult
            run={r}
            pipelineId={pipelineId}
            outputs={outputs.data ?? []}
            datasetNames={datasetNames.data ?? {}}
          />
        ) : null}

        {r.status === 'succeeded' ? (
          <RunReproductions
            runId={r.id}
            canReproduce={hasCapability(
              routeContext.context.workspace?.role,
              'record.create',
            )}
            nameOf={nameOf}
          />
        ) : null}

        <RunDeliveriesPanel
          deliveries={deliveries.data ?? []}
          runStatus={r.status}
          queuedCount={deliveryIds.length}
          isLoading={deliveries.isLoading && deliveryIds.length > 0}
        />

        <section
          id="run-log"
          className="flex flex-col gap-2 border-t border-border pt-4"
        >
          <SectionHeading level="small">
            {t('data.pipelineRun.executionLog')}
          </SectionHeading>
          <Muted>
            {t('data.pipelineRun.recordedStagesDiagnosticsAttempt')}
          </Muted>
          <RunLog logs={logs.data ?? []} />
        </section>
      </div>
    </div>
  )
}

function RunDecision({ record }: { record: LoadedRunRecord }) {
  const { prompt, r, nameOf, answer, prompts, remoteJobs } = record
  const jobs = remoteJobs.data ?? []

  if (!prompt && r.status === 'waiting' && jobs.length > 0)
    return <RemoteJobPanel jobs={jobs} />

  return prompt ? (
    <RunPromptPanel
      prompt={prompt}
      canAnswer={r.status === 'waiting'}
      nameOf={nameOf}
      onAnswer={(value) => answer.mutate(value)}
      submitting={answer.isPending}
      error={
        answer.isError
          ? answer.error instanceof Error
            ? answer.error.message
            : t('data.pipelineRun.couldAnswerRun')
          : null
      }
    />
  ) : r.status === 'waiting' ? (
    <Notice tone="info">
      {prompts.isLoading
        ? t('data.pipelineRun.loadingDecisionPrompt')
        : t('data.pipelineRun.runWaitingDecisionBut')}
    </Notice>
  ) : null
}

function RunFailure({
  record,
  steps,
}: {
  record: LoadedRunRecord
  steps: ReturnType<typeof runSteps>
}) {
  const { r, logs, pipelineId, version, versions } = record
  const guidance = explainRunError(r.error_code)

  const failureLine = [...(logs.data ?? [])]
    .reverse()
    .find((entry) => entry.level === 'error')?.message

  const failedStep = steps.find((step) => step.state === 'failed')

  return (
    <>
      {r.status === 'failed' && failureLine ? (
        <div className="grid gap-3 md:grid-cols-2">
          <Card>
            <SectionHeading as="h3" level="small">
              {t('data.pipelineRun.likelyCause')}
            </SectionHeading>
            <p className="m-0 mt-1 text-label text-fg-muted">{failureLine}</p>
          </Card>
          <Card>
            <SectionHeading as="h3" level="small">
              {t('data.pipelineRun.waysFix')}
            </SectionHeading>
            <p className="m-0 mt-1 text-label text-fg-muted">{guidance.hint}</p>
          </Card>
        </div>
      ) : null}

      {r.status === 'failed' ? (
        <RunAiFix
          pipelineId={pipelineId}
          errorCode={r.error_code}
          errorMessage={r.error_message}
          logLines={(logs.data ?? [])
            .filter((entry) => entry.level === 'error')
            .map((entry) => entry.message)}
          failedStep={failedStep?.name ?? null}
          runConfig={version?.configuration ?? {}}
          draft={draftVersion(versions.data ?? [])}
        />
      ) : null}
    </>
  )
}

function RunSide({
  record,
  version,
}: {
  record: LoadedRunRecord
  version: number | null
}) {
  const { r, prompt, nameOf, runInputs, outputs } = record

  return (
    <RecordSide
      properties={
        <RecordProperties
          items={[
            {
              label: t('data.pipelineRun.version'),
              value: version === null ? null : String(version),
            },
            { label: t('data.pipelineRun.attempt'), value: String(r.attempt) },
            {
              label: t('data.pipelineRun.inputDigest'),
              value: r.input_digest?.slice(0, 12) ?? null,
              mono: true,
            },
            {
              label: t('data.pipelineRun.retryOf'),
              value: r.retry_of_run_id ? r.retry_of_run_id.slice(0, 8) : null,
              mono: true,
            },
          ]}
        />
      }
      extra={
        <>
          {prompt ? (
            <InspectorSection title={t('data.pipelineRun.asked')}>
              {prompt.asked_user_ids.length ? (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
                  {prompt.asked_user_ids.map((id) => (
                    <li key={id}>{nameOf(id)}</li>
                  ))}
                </ul>
              ) : (
                <Muted>{t('data.pipelineRun.oneNamed')}</Muted>
              )}
              <Muted className="mt-1.5">
                {prompt.answered_at
                  ? t('data.pipelineRun.answered', {
                      value: formatNotebookDateTime(prompt.answered_at, {
                        zone: true,
                      }),
                    })
                  : prompt.expires_at
                    ? t('data.pipelineRun.expires', {
                        value: formatNotebookDateTime(prompt.expires_at, {
                          zone: true,
                        }),
                      })
                    : t('data.pipelineRun.expirySet')}
              </Muted>
            </InspectorSection>
          ) : null}
          <InspectorSection title={t('data.pipelineRun.inputsUsed')}>
            {Object.keys(r.input_versions).length ? (
              <DescriptionList
                labelWidth={90}
                items={Object.entries(r.input_versions).map(([k, v]) => {
                  const info = runInputs.data?.[v]

                  return [
                    k,
                    info ? (
                      <Link
                        key={k}
                        to="/datasets/$datasetId/snapshots"
                        params={{ datasetId: info.datasetId }}
                        className="underline"
                      >
                        {info.datasetName} · {info.versionLabel}
                      </Link>
                    ) : (
                      v.slice(0, 8)
                    ),
                  ]
                })}
              />
            ) : (
              <Muted>{t('data.pipelineRun.inputsPinned')}</Muted>
            )}
          </InspectorSection>
          <InspectorSection title={t('data.pipelineRun.kept')}>
            {(outputs.data ?? []).length ? (
              <Muted>
                {t('data.pipelineRun.datasetsSaved', {
                  count: (outputs.data ?? []).length,
                })}
              </Muted>
            ) : (
              <Muted>{t('data.pipelineRun.nothing')}</Muted>
            )}
          </InspectorSection>
          <InspectorSection title={t('data.pipelineRun.parameters')}>
            {Object.keys(r.parameters).length ? (
              <DescriptionList
                labelWidth={90}
                items={Object.entries(r.parameters).map(([k, v]) => [
                  k,
                  parameterLabel(v),
                ])}
              />
            ) : (
              <Muted>{t('data.pipelineRun.noParameters')}</Muted>
            )}
          </InspectorSection>
        </>
      }
    />
  )
}
