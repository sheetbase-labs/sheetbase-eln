import {
  getRouteApi,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useState } from 'react'

import {
  RecordModelDetails,
  RecordModelProperties,
  useRecordHeaderFacts,
} from '#/components/models/record-model-record'
import { useWorkspaceRecordModel } from '#/components/models/models-data'
import { recordHome } from '#/components/models/record-home'
import {
  RecordActionItems,
  RecordActionsProvider,
  RecordMainActionsSlot,
  useOfferedRecordActions,
} from '#/components/notebook/record-actions'
import { useRegistryEntryControls } from '#/components/registry/registry-entry-controls'
import { shellRecordEntity } from '#/components/models/record-instant'
import { useInstantRow } from '#/lib/instant'
import { useShownTitle } from './-record-title'
import { RecordLockedLine } from '#/components/record-page/record-locked-line'
import { RegistryLinks } from '#/components/registry/registry-lineage'
import { StudyPanel, StudyProperties } from '#/features/studies/study-panel'
import { StudyMilestones } from '#/features/studies/study-milestones'
import { StudyResults } from '#/features/studies/study-results'
import { useStudy, useStudyMilestones } from '#/features/studies/study-data'
import { useStudyResults } from '#/lib/record-results'
import { RecordPage } from '#/components/record-page/record-page'
import { WorkflowStatusControl } from '#/components/record-page/workflow-status-control'
import {
  RecordHistoryTab,
  RecordLinks,
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { RequestReply } from '#/components/requests/request-reply'
import { useRequest } from '#/components/requests/use-request'
import {
  requestStatusWord,
  statusTone as requestStatusTone,
} from '#/components/requests/requests-shared'
import { Status } from '#/components/ui/status'
import { linkifyIdentifiers } from '#/components/ui/linked-ids'
import { hasCapability } from '#/lib/capability'
import { formatDate } from '#/lib/format-date'
import { statusTone, statusWord } from '#/lib/status-words'
import { isCustomStatus, statusIsIn } from '#/lib/workflow-words'
import {
  fetchProject,
  fetchRecord,
  notebookDataClient,
  notebookQueryKeys,
  recordKindLabel,
} from '#/lib/notebook-data'
import type { NotebookLink, NotebookRecord } from '#/lib/notebook-data'
import type { RequestRow } from '#/lib/requests'
import { useUserNames } from '#/lib/user-names'
import { useSideInView } from '#/lib/use-side-in-view'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

import { InspectorButtonContext } from '#/components/ui/inspector-button'
import { RecordBodySkeleton } from '#/components/ui/page-skeleton'

import { useRecordPanelData } from './-record-panel-data'
import {
  recordShellFacts,
  recordShellTabs,
  recordShellTrail,
} from './-record-shell-data'
import type { RecordShellTab } from './-record-shell-data'

// The notebook editor is the heaviest part of a record page and most record
// kinds open on Details, so it loads beside the page instead of before it.
const RecordNotebookPage = lazy(async () => ({
  default: (await import('./-notebook-page')).RecordNotebookPage,
}))

const RecordNotebookPanel = lazy(async () => ({
  default: (await import('./-notebook-page')).RecordNotebookPanel,
}))

function NotebookSkeleton() {
  return (
    <div aria-busy="true">
      <RecordBodySkeleton />
    </div>
  )
}

const Route = getRouteApi('/records/$recordId/notebook')

type RecordRouteContext = ReturnType<typeof Route.useRouteContext>['context']

export function RecordNotebookRoute() {
  const { context } = Route.useRouteContext()
  const { recordId } = Route.useParams()
  const navigate = useNavigate()

  const record = useQuery({
    queryKey: notebookQueryKeys.record(recordId),
    queryFn: () => fetchRecord(notebookDataClient, recordId),
  })

  // With any save in flight (Retire, Restore) drawn over it.
  const shown = useInstantRow(shellRecordEntity, record.data)

  const search = useRouterState({ select: (state) => state.location.search })
  const hash = useRouterState({ select: (state) => state.location.hash })
  const isExperiment = record.data?.kind === 'experiment'
  useEffect(() => {
    if (!isExperiment) return
    void navigate({
      to: '/experiments/$expId/notebook',
      params: { expId: recordId },
      search: true,
      hash: hash || undefined,
      replace: true,
    })
  }, [isExperiment, navigate, recordId, search, hash])

  if (isExperiment) return <NotebookSkeleton />

  if (record.isPending) return <NotebookSkeleton />

  if (!shown)
    return (
      <Suspense fallback={<NotebookSkeleton />}>
        <RecordNotebookPage context={context} recordId={recordId} />
      </Suspense>
    )

  return (
    <RecordActionsProvider submitVariant="secondary">
      <RecordShell context={context} record={shown} />
    </RecordActionsProvider>
  )
}

/** Lets Details load its own data before the notebook's scripts compete for the network. */
function useAfterFirstPaint(delayMs: number): boolean {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), delayMs)

    return () => clearTimeout(timer)
  }, [delayMs])

  return ready
}

function EmbeddedNotebook({
  context,
  recordId,
  show,
}: {
  context: RecordRouteContext
  recordId: string
  show: boolean
}) {
  const afterFirstPaint = useAfterFirstPaint(1200)

  if (!afterFirstPaint && !show) return null

  return (
    <Suspense fallback={null}>
      <InspectorButtonContext value={show}>
        <RecordNotebookPage context={context} recordId={recordId} embedded />
      </InspectorButtonContext>
    </Suspense>
  )
}

function useOpeningTab(kind: string): RecordShellTab {
  const search = useRouterState({ select: (state) => state.location.search })
  const hash = useRouterState({ select: (state) => state.location.hash })

  const revision = 'revision' in search

  if (kind === 'study' && (hash === 'milestones' || hash === 'results'))
    return hash

  return revision || hash ? 'notebook' : 'details'
}

function lockedLine(record: NotebookRecord, canWrite: boolean) {
  return record.lockedAt ? (
    <RecordLockedLine
      recordId={record.id}
      lockedAt={record.lockedAt}
      canAmend={canWrite && !record.archivedAt}
    />
  ) : null
}

/** A registry entry's lineage has its own section on Details, not Links. */
function shellLinks(links: NotebookLink[] | undefined, isRegistry: boolean) {
  return (links ?? []).filter(
    (link) => !isRegistry || link.linkType !== 'upstream',
  )
}

function useShellFacts(
  record: NotebookRecord,
  isRequest: boolean,
  registryName: string | null,
) {
  const { userLabel } = useUserNames([record.createdByUserId])
  const modelFacts = useRecordHeaderFacts(record.kind, record.id)

  const project = useQuery({
    queryKey: notebookQueryKeys.project(record.projectId ?? 'none'),
    queryFn: () => fetchProject(notebookDataClient, record.projectId!),
    enabled: Boolean(record.projectId),
  })

  return recordShellFacts({
    record,
    projectTitle: project.data?.title ?? null,
    ownerName: userLabel(record.createdByUserId),
    modelFacts,
    isRequest,
    registryName,
  })
}

function panelCounts({
  sequences,
  revisions,
  signatures,
}: ReturnType<typeof useRecordPanelData>) {
  return {
    sequences: sequences.data?.length ?? 0,
    revisions: revisions.data?.length ?? 0,
    signatures: signatures.data?.length ?? 0,
  }
}

function RecordShell({
  context,
  record,
}: {
  context: RecordRouteContext
  record: NotebookRecord
}) {
  const shownTitle = useShownTitle(record)
  const opening = useOpeningTab(record.kind)
  const [tab, setTab] = useState<RecordShellTab>(opening)
  const model = useWorkspaceRecordModel(record.kind)
  const isRegistry = Boolean(model.data?.is_registry)
  const panels = useRecordPanelData(record.id)
  const offered = useOfferedRecordActions()
  const canWrite = hasCapability(context.workspace?.role, 'record.create')
  const studyCounts = useStudyCounts(record)

  const asked = useRequest(record.id, record.kind)

  const registry = useRegistryEntryControls({
    record,
    isRegistry,
    canWrite,
    moreItems: offered.length ? <RecordActionItems actions={offered} /> : null,
    otherStateLine: lockedLine(record, canWrite),
  })

  const modelName = model.data?.name ?? recordKindLabel(record.kind)
  const onNotebook = tab === 'notebook'
  const isRequest = asked.form !== null
  const sideInView = useSideInView()
  const facts = useShellFacts(record, isRequest, isRegistry ? modelName : null)

  const properties = (
    <ShellProperties
      record={record}
      role={context.workspace?.role ?? null}
      canWrite={canWrite && !record.lockedAt}
      isRequest={isRequest}
      isRegistry={isRegistry}
    />
  )

  // Without room for the side panel, Details starts with the properties, so
  // what a record is never takes a tap to see. A request has its own Details.
  const propertiesInBody = tab === 'details' && !sideInView.inView && !isRequest

  const links = shellLinks(panels.links.data, isRegistry)

  return (
    <>
      <RecordPage
        recordId={record.id}
        aliasRecordId={record.id}
        trail={recordShellTrail(
          record,
          modelName,
          recordHome({ kind: record.kind, isRegistry, isRequest }),
        )}
        title={shownTitle}
        identifier={record.identifier}
        status={recordShellStatus(record)}
        statusSlot={
          <ShellStatus
            record={record}
            request={asked.request}
            canWrite={canWrite}
          />
        }
        facts={facts}
        actions={<RecordMainActionsSlot />}
        favourite={{ kind: 'record', objectId: record.id }}
        moreLabel={t('notebook.recordPage.moreRecordActions')}
        more={registry.more}
        stateLine={registry.stateLine}
        tabs={recordShellTabs({
          tab,
          onTab: setTab,
          ...panelCounts(panels),
          links: links.length,
          study: studyCounts,
        })}
        side={
          onNotebook ? null : (
            <ShellSide
              record={record}
              isRegistry={isRegistry}
              properties={propertiesInBody ? null : properties}
              onShowHistory={() => setTab('history')}
            />
          )
        }
        flush={!onNotebook}
        fill={onNotebook}
      >
        {/* The notebook is kept, hidden, on the other tabs: it owns the
          header's Submit, Sign and ⋯ actions and the dialogs they open. */}
        <div
          ref={sideInView.ref}
          className={cn('flex min-h-0 min-w-0 flex-1', !onNotebook && 'hidden')}
        >
          <EmbeddedNotebook
            context={context}
            recordId={record.id}
            show={onNotebook}
          />
        </div>
        {onNotebook ? null : (
          <div className="flex min-w-0 flex-1 flex-col">
            <RecordShellBody
              tab={tab}
              record={record}
              role={context.workspace?.role ?? null}
              userId={context.user.id}
              canWrite={canWrite}
              panels={panels}
              links={links}
              asked={asked}
              properties={propertiesInBody ? properties : null}
              onOpenNotebook={() => setTab('notebook')}
            />
          </div>
        )}
      </RecordPage>
      {registry.dialog}
    </>
  )
}

function ShellSide({
  record,
  isRegistry,
  properties,
  onShowHistory,
}: {
  record: NotebookRecord
  isRegistry: boolean
  properties: React.ReactNode
  onShowHistory: () => void
}) {
  return (
    <RecordSide
      properties={properties}
      activity={{ recordId: record.id, onShowHistory }}
      extra={
        isRegistry ? (
          <RegistryLinks entryId={record.id} />
        ) : (
          <RecordLinks id={record.id} />
        )
      }
    />
  )
}

/** What a record is, in the side panel: its model's fields, or a study's dates. */
function ShellProperties({
  record,
  role,
  canWrite,
  isRequest,
  isRegistry,
}: {
  record: NotebookRecord
  role: string | null
  canWrite: boolean
  isRequest: boolean
  isRegistry: boolean
}) {
  const more = [
    {
      label: t('notebook.recordPage.createdField'),
      value: formatDate(record.createdAt, { time: true }),
    },
    // The header has no room for it beside an entry's registry.
    ...(isRegistry
      ? [
          {
            label: t('notebook.recordPage.updatedFact'),
            value: formatDate(record.updatedAt, { time: true }),
          },
        ]
      : []),
  ]

  if (isRequest) return <RecordProperties items={more} />

  if (record.kind === 'study')
    return (
      <StudyProperties recordId={record.id} canWrite={canWrite} more={more} />
    )

  return (
    <RecordModelProperties
      modelKey={record.kind}
      recordId={record.id}
      role={role}
      more={more}
    />
  )
}

/**
 * A request is moved by the lab's reply, which tells whoever asked. Its status
 * is a menu only in a lab that gave requests a workflow of their own.
 */
function ShellStatus({
  record,
  request,
  canWrite,
}: {
  record: NotebookRecord
  request: RequestRow | null
  canWrite: boolean
}) {
  if (request && !isCustomStatus(request.kind, request.status))
    return (
      <Status tone={requestStatusTone(request.status, request.kind)}>
        {requestStatusWord(request.status, request.kind)}
      </Status>
    )

  return <WorkflowStatusControl record={record} canWrite={canWrite} />
}

function useStudyCounts(record: NotebookRecord) {
  const studyId = record.kind === 'study' ? record.id : ''
  const milestones = useStudyMilestones(studyId)
  const results = useStudyResults(studyId || undefined)

  if (!studyId) return undefined

  return {
    milestones: milestones.data?.length ?? 0,
    results: results.data?.total ?? 0,
  }
}

type StudyTab = 'details' | 'milestones' | 'results'

const isStudyTab = (tab: RecordShellTab): tab is StudyTab =>
  tab === 'details' || tab === 'milestones' || tab === 'results'

/** A study's own tabs: its details, its milestones and its experiments' results. */
function StudyShellBody({
  tab,
  record,
  canWrite,
  properties,
}: {
  tab: StudyTab
  record: NotebookRecord
  canWrite: boolean
  properties: React.ReactNode
}) {
  const study = useStudy(record.id)

  if (tab === 'results') return <StudyResults studyId={record.id} />

  if (tab === 'milestones')
    return study.data ? (
      <StudyMilestones
        study={study.data}
        editable={canWrite && !study.data.archivedAt}
      />
    ) : null

  return (
    <StudyPanel
      recordId={record.id}
      canWrite={canWrite}
      properties={properties}
    />
  )
}

function recordShellStatus(
  record: NotebookRecord,
): NonNullable<Parameters<typeof RecordPage>[0]['status']> {
  return {
    tone: statusTone(record.status, record.kind),
    label: statusWord(record.status, record.kind),
  }
}

/** The record's fields; a request also shows its note and the lab's reply. */
function ShellDetails({
  record,
  role,
  userId,
  asked: { form, request },
  properties,
  onOpenNotebook,
}: {
  record: NotebookRecord
  role: string | null
  userId: string
  asked: ReturnType<typeof useRequest>
  properties: React.ReactNode
  onOpenNotebook: () => void
}) {
  return (
    <RecordModelDetails
      modelKey={record.kind}
      recordId={record.id}
      role={role}
      asideFields={form === null}
      properties={properties}
      onOpenNotebook={onOpenNotebook}
      moreDetails={
        request?.note
          ? [[t('requests.columns.note'), linkifyIdentifiers(request.note)]]
          : undefined
      }
      beside={
        request && form ? (
          <RequestReply
            request={request}
            form={form}
            userId={userId}
            locked={Boolean(record.lockedAt || record.archivedAt)}
          />
        ) : undefined
      }
    />
  )
}

function RecordShellBody({
  tab,
  record,
  role,
  userId,
  canWrite,
  panels,
  links,
  asked,
  properties,
  onOpenNotebook,
}: {
  tab: Exclude<RecordShellTab, 'notebook'>
  record: NotebookRecord
  role: string | null
  userId: string
  canWrite: boolean
  panels: ReturnType<typeof useRecordPanelData>
  links: NotebookLink[]
  asked: ReturnType<typeof useRequest>
  properties: React.ReactNode
  onOpenNotebook: () => void
}) {
  if (record.kind === 'study' && isStudyTab(tab))
    return (
      <StudyShellBody
        tab={tab}
        record={record}
        canWrite={canWrite && !record.lockedAt}
        properties={properties}
      />
    )

  if (tab === 'details')
    return (
      <ShellDetails
        record={record}
        role={role}
        userId={userId}
        asked={asked}
        properties={properties}
        onOpenNotebook={onOpenNotebook}
      />
    )

  if (tab === 'history')
    return (
      <div className="px-4 py-5 md:px-6">
        <RecordHistoryTab recordId={record.id} />
      </div>
    )

  // Milestones and Results are tabs of a study only.
  if (tab === 'milestones' || tab === 'results') return null

  return (
    <div className="px-4 md:px-6">
      <Suspense fallback={<NotebookSkeleton />}>
        <RecordNotebookPanel
          tab={tab}
          links={links}
          revisions={panels.revisions.data ?? []}
          signatures={panels.signatures.data ?? []}
          signatureError={panels.signatures.isError}
          signaturesLoading={panels.signatures.isPending}
          recordId={record.id}
          projectId={record.projectId}
          canWrite={
            canWrite &&
            !record.lockedAt &&
            !statusIsIn(record.kind, record.status, 'done', ['approved'])
          }
        />
      </Suspense>
    </div>
  )
}
