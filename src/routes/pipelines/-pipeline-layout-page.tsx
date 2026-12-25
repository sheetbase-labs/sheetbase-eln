import {
  Link,
  Outlet,
  getRouteApi,
  useMatchRoute,
  useNavigate,
  useSearch,
} from '@tanstack/react-router'

import { useMemo } from 'react'

import { t } from '#/copy'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import { PageHeader } from '#/components/ui/layout'
import { TitleLoading } from '#/components/ui/title-loading'
import { RecordPage } from '#/components/record-page/record-page'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { PublishButton } from '#/components/pipelines/activity/publish-button'
import { usePublishApproval } from '#/components/pipelines/activity/use-publish-approval'
import { Button } from '#/components/ui/button'
import { RunDialog } from '#/components/pipelines/run-dialog'
import { VersionFileSidebar } from '#/components/pipelines/advanced/version-file-sidebar'
import { StepInspector } from '#/components/pipelines/step-list/inspector'
import { PipelineMenu } from '#/components/pipelines/step-list/pipeline-menu'
import {
  PipelineEditorProvider,
  usePipelineEditorModel,
} from '#/components/pipelines/step-list/use-pipeline-editor'
import { NotFoundNotice } from '#/components/ui/not-found-notice'
import { ProjectListFailure } from '#/components/projects/project-list'
import { useRunLauncher } from '#/components/pipelines/use-run-launcher'
import type { PipelineRunWire } from '#/lib/pipelines/types'
import { useWorkspaceMemberNames } from '#/components/pipelines/pipelines-data'

import {
  pipelineFacts,
  pipelineStatus,
  pipelineTabs,
} from './-pipeline-header-data'

const Route = getRouteApi('/pipelines/$pipelineId')

function usePipelineLayout() {
  const { pipelineId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''
  const matchRoute = useMatchRoute()

  const onRun = Boolean(
    matchRoute({ to: '/pipelines/$pipelineId/runs/$runId', fuzzy: true }),
  )

  const onSteps = Boolean(matchRoute({ to: '/pipelines/$pipelineId/steps' }))
  const editor = usePipelineEditorModel(pipelineId, workspaceId)
  const members = useWorkspaceMemberNames()
  const navigate = useNavigate()

  const onRunStarted = (started: PipelineRunWire) => {
    void navigate({
      to: '/pipelines/$pipelineId/runs/$runId',
      params: { pipelineId, runId: started.id },
    })
  }

  const run = useRunLauncher(workspaceId, onRunStarted)

  const versionList = useMemo(
    () => editor.versions.data ?? [],
    [editor.versions.data],
  )

  const approval = usePublishApproval(
    versionList,
    {
      workspaceId,
      role: context.workspace?.role,
      userId: context.user.id,
    },
    editor.ensureDraft,
  )

  return {
    pipelineId,
    editor,
    approval,
    versionList,
    members: members.data ?? {},
    onRun,
    onSteps,
    run,
  }
}

type PipelineLayoutModel = ReturnType<typeof usePipelineLayout>

type PipelineDefinitionData = NonNullable<
  PipelineLayoutModel['editor']['definition']['data']
>

function PipelineActions({
  model,
  definition,
  changed,
  canPublish,
  nextVersion,
}: {
  model: PipelineLayoutModel
  definition: PipelineDefinitionData
  changed: boolean
  canPublish: boolean
  nextVersion: number
}) {
  const { editor, approval, versionList, run } = model

  return (
    <>
      <FavouriteToggle
        kind="pipeline"
        objectId={definition.id}
        className="max-md:hidden"
      />
      <TryDraftButton editor={editor} changed={changed} />
      {changed ? (
        <PublishButton
          pipelineId={definition.id}
          version={nextVersion}
          draftId={editor.draft?.id}
          versions={versionList}
          approval={approval}
          disabled={!canPublish}
          title={
            editor.errors.length
              ? t('data.pipelinePage.finishDraftStepsTab', {
                  message: editor.errors[0].message,
                })
              : undefined
          }
        />
      ) : null}
      <PipelineMenu
        canRun={editor.current?.lifecycle === 'published' && !run.pending}
        onRun={() =>
          editor.current &&
          run.launch({
            pipelineName: definition.name,
            version: editor.current,
          })
        }
      />
    </>
  )
}

function TryDraftButton({
  editor,
  changed,
}: {
  editor: PipelineLayoutModel['editor']
  changed: boolean
}) {
  return (
    <Button
      icon="play"
      // Without its icon it leaves room for Publish, More and Details on the
      // narrowest phone.
      className="max-md:[&>svg]:hidden"
      disabled={editor.tryDraft.isPending || !editor.canSave || !editor.shown}
      onClick={editor.startTrial}
    >
      {editor.tryDraft.isPending
        ? t('data.pipelineSteps.trying')
        : changed
          ? t('data.pipelineHeader.tryDraft')
          : t('data.pipelineHeader.tryIt')}
    </Button>
  )
}

function PipelineSidebarSlot({
  model,
  mode,
}: {
  model: PipelineLayoutModel
  mode: string
}) {
  if (!model.onSteps || mode === 'simple') return null

  return model.editor.advanced ? <VersionFileSidebar /> : <StepInspector />
}

function pipelineViewValues(
  model: PipelineLayoutModel,
  definition: PipelineDefinitionData,
  startingTemplate: string | undefined,
) {
  const { editor, members } = model
  const { current, draft } = editor
  const { simple } = editor

  return {
    nextVersion: draft?.version ?? (current ? current.version + 1 : 1),
    changed: Boolean(draft) || (simple ? simple.dirty : editor.dirty),
    canPublish:
      (Boolean(draft) || (simple ? simple.dirty : editor.dirty)) &&
      (simple ? simple.complete : editor.canSave),
    owner: definition.created_by_user_id
      ? members[definition.created_by_user_id]
      : undefined,
    mode:
      !current && !draft && startingTemplate
        ? 'simple'
        : (editor.config?.mode ?? 'standard'),
  }
}

function PipelineStateLine({ published }: { published: boolean }) {
  if (published) return null

  return (
    <RecordStateLine tone="info">
      {t('data.pipelineHeader.notPublishedLine')}
    </RecordStateLine>
  )
}

function PipelineOverlays({
  editor,
  run,
  definition,
}: {
  editor: PipelineLayoutModel['editor']
  run: PipelineLayoutModel['run']
  definition: PipelineDefinitionData
}) {
  return (
    <>
      {run.dialog}
      {editor.trialDialog ? (
        <RunDialog
          trial
          pipelineName={definition.name}
          version={editor.draftAsVersion}
          initial={editor.trialDetails ?? undefined}
          busy={editor.tryDraft.isPending}
          onClose={() => editor.setTrialDialog(false)}
          onSubmit={editor.submitTrial}
        />
      ) : null}
    </>
  )
}

function PipelineRecordView({
  model,
  definition,
  startingTemplate,
}: {
  model: PipelineLayoutModel
  definition: PipelineDefinitionData
  startingTemplate: string | undefined
}) {
  const { editor } = model
  const { current, draft } = editor

  const { nextVersion, changed, canPublish, owner, mode } = pipelineViewValues(
    model,
    definition,
    startingTemplate,
  )

  return (
    <PipelineEditorProvider value={editor}>
      <div className="flex min-h-0 min-w-0 flex-1">
        <RecordPage
          recordId={null}
          trail={[
            {
              label: t('data.pipelinePage.pipelines'),
              link: { to: '/pipelines' },
            },
            { label: definition.display_id ?? definition.key, mono: true },
          ]}
          title={definition.name}
          identifier={definition.display_id ?? definition.key}
          status={pipelineStatus(current, draft)}
          facts={pipelineFacts({ current, owner, mode })}
          actionsOwnMenu
          actions={
            <PipelineActions
              model={model}
              definition={definition}
              changed={changed}
              canPublish={canPublish}
              nextVersion={nextVersion}
            />
          }
          stateLine={
            <PipelineStateLine published={current?.lifecycle === 'published'} />
          }
          tabs={pipelineTabs({
            params: { pipelineId: definition.id },
            steps: editor.config?.steps.length,
            runs: editor.runs.data?.length,
          })}
          overlays={
            <PipelineOverlays
              editor={editor}
              run={model.run}
              definition={definition}
            />
          }
          fill
        >
          <Outlet />
        </RecordPage>
        <PipelineSidebarSlot model={model} mode={mode} />
      </div>
    </PipelineEditorProvider>
  )
}

export function PipelineLayout() {
  const model = usePipelineLayout()
  const startingTemplate = useSearch({ strict: false }).template
  const { editor, onRun } = model
  const d = editor.definition.data

  if (onRun) return <Outlet />

  if (!d) return <PipelineUnavailable definition={editor.definition} />

  return (
    <PipelineRecordView
      model={model}
      definition={d}
      startingTemplate={startingTemplate}
    />
  )
}

function PipelineUnavailable({
  definition,
}: Pick<ReturnType<typeof usePipelineLayout>['editor'], 'definition'>) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('data.pipelinePage.pipelines'),
            link: { to: '/pipelines' },
          },
        ]}
        title={
          definition.isLoading ? (
            <TitleLoading label={t('data.pipelinePage.loadingPipeline')} />
          ) : definition.isError ? (
            t('data.pipelinePage.pipelineCouldLoaded')
          ) : (
            t('data.pipelinePage.pipelineFound')
          )
        }
      />
      <div className="px-4 py-4 md:px-6">
        {definition.isError ? (
          <ProjectListFailure
            error={definition.error}
            what={t('data.pipelinePage.thisPipeline')}
            onRetry={() => void definition.refetch()}
          />
        ) : definition.isLoading ? null : (
          <NotFoundNotice
            what="pipeline"
            action={
              <Button
                size="sm"
                nativeButton={false}
                render={<Link to="/pipelines" />}
              >
                {t('data.pipelinePage.backPipelines')}
              </Button>
            }
          />
        )}
      </div>
    </div>
  )
}
