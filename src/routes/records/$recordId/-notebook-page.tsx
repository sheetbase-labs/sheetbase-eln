import { rich, t } from '#/copy'
import { Person } from '#/components/ui/person'
import { useRecordKindNames } from '#/lib/record-kind-names'
import { RecordBodySkeleton } from '#/components/ui/page-skeleton'
import { NOTEBOOK_STRUCTURE_SCOPE } from '#/lib/notebook-structure-scope'
import { ObjectLink } from '#/components/ui/object-link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useInstantSave } from '#/lib/instant'
import { recordTitleEntity, useShownTitle } from './-record-title'
import { useProjectEditable } from '#/lib/use-project-editable'
import type { QueryClient } from '@tanstack/react-query'
import {
  getRouteApi,
  Link,
  useBlocker,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { z } from 'zod'

import { Notice } from '#/components/ui/alert'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import { DraftStepsButton } from '#/components/assist/draft-steps'
import { ObjectTypeName } from '#/components/models/added-fields'
import { Icon } from '#/components/icons'
import { ExtensionObjectActions } from '#/components/extensions/extension-slots'
import { toExtensionPanelTabs } from '#/components/extensions/extension-panel-tabs'
import {
  PluginActionHost,
  usePluginRecordActions,
} from '#/components/extensions/plugin-places'
import { pluginRecordBag } from '#/components/extensions/plugin-record-bag'
import { PluginScreen } from '#/components/extensions/plugin-screen'
import { operationAccess } from '#/components/extensions/use-plugin-points'
import type { useExtensionPoints } from '#/components/extensions/use-extension-points'
import type { ResolvedExtensionContribution } from '#/lib/extensions/registry'
import { SAMPLE_EXTENSION_KEY } from '#/lib/extensions/sample/manifest'
import { SampleExtensionPanel } from '#/lib/extensions/sample/panel'
import { CollaborationRoom } from '#/components/collaboration/collaboration-room'
import { safeBuildRoomId } from '#/components/collaboration/collaboration-room-id'
import { useCollaborationEnabled } from '#/lib/collaboration/collaboration-enabled'
import { PresenceStack } from '#/components/collaboration/presence-avatars'
import { AmendNotebookDialog } from '#/components/notebook/amend-notebook-dialog'
import { DuplicateNotebookDialog } from '#/components/notebook/duplicate-notebook-dialog'
import { PrintLabelsDialog } from '#/components/samples/sample-label-sheet'
import { NotebookHistoryPanel } from '#/components/notebook/notebook-history-panel'
import { NotebookTemplateUpgradeBanner } from '#/components/notebook/notebook-template-upgrade-banner'
import { ProjectNavigationTree } from '#/components/project-navigation-tree'
import { NotebookPrintStyles } from '#/components/notebook/print-notebook'
import { SignNotebookDialog } from '#/components/notebook/sign-notebook-dialog'
import { ShareWithClientDialog } from '#/components/client-sharing/share-with-client-dialog'
import { startExperimentRecord } from '#/lib/experiment-lifecycle'
import { SubmitNotebookDialog } from '#/components/notebook/submit-notebook-dialog'
import { CurrentStepCard } from '#/components/notebook/current-step-card'
import {
  BackToChecklist,
  PhoneChecklist,
} from '#/components/notebook/phone-checklist'
import { usePhoneChecklist } from '#/components/notebook/phone-checklist-place'
import { SeriesBar } from '#/components/experiments/series-bar'
import {
  PartFooter,
  PartsOutline,
  PartsStrip,
  UpNextBanner,
} from '#/components/notebook/parts-strip'
import {
  PartsMenu,
  SplitIntoPartsAction,
} from '#/components/notebook/parts-menu'
import { SignedPartBanner } from '#/components/notebook/part-signoff'
import type { PartProgress } from '#/lib/experiment-parts'
import type { RecordGate } from '#/lib/experiment-gates'
import { setBlockPart } from '#/lib/experiment-parts'
import {
  GatesProvider,
  GateOverridesPanel,
  LockedPartBanner,
} from '#/components/notebook/gates'
import { StepNumbersProvider } from '#/lib/step-numbers'
import { WithdrawReviewDialog } from '#/components/notebook/withdraw-review-dialog'
import { ReturnedReviewBanner } from '#/components/notebook/returned-review-banner'
import { useShortcutScope } from '#/components/shortcuts/shortcut-provider'
import { NotebookDocument } from '#/components/notebook'
import type { NotebookDocumentProps, SaveResult } from '#/components/notebook'
import { NotebookCellProperties } from '#/components/notebook/notebook-inspector'
import { canonicalCellFacts } from '#/components/notebook/inspector-cell-facts'
import { usePersonNames } from '#/components/models/person-names'
import { RecordResults } from '#/components/record/record-results'
import { useRecordResults } from '#/lib/record-results'
import type { NotebookInspectorCellFacts } from '#/components/notebook/notebook-inspector'
import type { SheetCellSelection } from '#/components/sheet/canonical-sheet-workspace'
import { CommentPanel } from '#/components/comments'
import { useLiveStatus } from '#/components/live/live-event-provider'
import { deviceOfflineEditStore } from '#/components/offline/device-store'
import {
  OfflineEditsProvider,
  useOfflineEdits,
} from '#/components/offline/offline-edits'
import {
  blockEditTargetKey,
  canEditBlockOffline,
  overlayQueuedBlocks,
} from '#/components/offline/offline-edit-model'
import { requestBackgroundSync } from '#/lib/offline/service-worker'
import { UnsyncedChangesSection } from '#/components/offline/offline-status'
import { NotebookOfflineSurfaces } from '#/components/offline/notebook-offline-surfaces'
import { ConnectionRequired } from '#/components/offline/connection-required'
import { ActivityList } from '#/components/record-page/record-side-panel'
import { useRecordActivity } from '#/components/record-page/use-record-activity'
import { CONNECTION_REQUIRED_REASONS } from '#/components/offline/connection-reasons'
import {
  ContributorAvatars,
  FileList,
  Inspector,
  InspectorSection,
  LinkToPills,
  TagPills,
  EmptyHint,
} from '#/components/record'
import { formatFileSize } from '#/lib/format-numbers'
import {
  Property,
  PropertyList,
  ScientificRecordLinker,
  StatusBadge,
  experimentStatusVocabulary,
  statusLabel,
} from '#/components/scientific'
import type { InspectorTab } from '#/components/record'
import { SignaturesTable } from '#/components/review/signatures-table'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  RecordActionsMenu,
  RecordMainActions,
  useOfferRecordActions,
  useSubmitInPhoneMenu,
} from '#/components/notebook/record-actions'
import { SubmitLabel } from '#/components/experiments/submit-label'
import type { RecordAction } from '#/components/notebook/record-actions'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Inspector as InspectorPanel, Muted } from '#/components/ui/layout'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  fetchBlocksForRecord,
  fetchChangeEventsForRecord,
  fetchFoldersForProject,
  fetchLatestRevisionForRecord,
  fetchLinksForRecord,
  fetchProject,
  fetchRecord,
  fetchRevisionsForRecord,
  fetchRecordsForProject,
  fetchRevision,
  fetchRevisionSheetEvidence,
  formatDate,
  formatNotebookDateTime,
  notebookDataClient,
  notebookQueryKeys,
  recordKindLabel,
  statusDomainForKind,
} from '#/lib/notebook-data'
import { SequencePanel, useLinkedSequences } from '#/components/sequence'
import { hasCapability } from '#/lib/capability'
import { cn } from '#/lib/utils'
import type {
  NotebookBlock as NotebookBlockDomain,
  NotebookLink,
  NotebookRecord,
  RecordActivityItem,
  RevisionWire,
} from '#/lib/notebook-data'
import { useUserNames } from '#/lib/user-names'
import { fetchSignaturesForRecord, signatureQueryKeys } from '#/lib/signatures'
import type { SignatureWire } from '#/lib/signatures'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  deleteBlock,
  duplicateBlock,
  insertBlock,
  insertSheetInstanceBlock,
  moveBlock,
  restoreRecord,
  updateBlockPayload,
} from '#/lib/notebook-mutations'
import { defaultPayloadFor } from '#/lib/blocks/registry'
import {
  fetchNotebookTemplate,
  fetchNotebookTemplateVersion,
  notebookTemplateDataClient,
} from '#/lib/notebook-template-data'
import {
  fetchSheetInstances,
  sheetInstanceDataClient,
} from '#/lib/sheet-instance-data'
import { freezeChart, unfreezeChart } from '#/lib/chart-data'
import {
  freezeAnalysisBlock,
  unfreezeAnalysisBlock,
} from '#/lib/analysis-definitions-data'
import {
  sheetEvidenceFromEnvelope,
  sheetEvidenceFromRevisionRows,
} from '#/lib/sheet-evidence'
import { toCanonicalEnvelope } from '#/lib/review-workspace'
import { RecordedAnalysesContext } from '#/lib/recorded-analysis-context'
import { useRecordedAnalyses } from '#/lib/use-recorded-analyses'
import { useRecentViewTracking } from '#/lib/recents'
import { PaneHeaderSlot } from '#/components/record-page/pane-header-slot'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import { FollowToggle } from '#/components/follow/follow-toggle'
import { PluginRecordPanel } from '#/components/plugins/plugin-record-panel'
import { RelatedWorkBeyondLinks } from '#/components/related-work/related-work-beyond-links'
import { RecordAliases } from '#/components/record-page/record-aliases'
import { RecordLinksSection } from '#/components/knowledge/record-links-section'
import { requiredSectionChecklist, validateBlock } from '#/lib/blocks'
import type { ActionBlockContext } from '#/lib/notebook-action-blocks'
import type { NotebookTemplateConfiguration } from '#/lib/notebook-template'
import { pinProtocolReference } from '#/lib/protocol-materials'
import { attachFileToBlock, AttachFileError } from '#/lib/file-attach'
import { createSheetFromWorksheet } from '#/lib/office-sheet-create'
import type { MakeSheetRequest } from '#/components/notebook/make-sheet-from-file'
import {
  blocksFromRevision,
  fetchNotebookReviewContext,
  inspectorEvidenceFromRevision,
  notebookLifecycleLabel,
  notebookReviewRevisionId,
  notebookReviewActivity,
  recordFromRevisionSnapshot,
  updateExperimentMetadata,
} from '#/lib/notebook-experience'
import type {
  NotebookReviewActivity,
  NotebookReviewContext,
} from '#/lib/notebook-experience'
import { notebookOutline } from '#/lib/notebook-outline'
import { NotebookOutlinePanel } from '#/components/notebook/notebook-outline-panel'
import type { NotebookOutlineControls } from '#/components/notebook/notebook-outline-panel'
import { RecordPickerDialog } from '#/components/record-picker/record-picker'
import { toast } from '#/components/ui/sonner'

import {
  useFrozenReport,
  useHeaderConnectivity,
  useLinkRecordLinks,
  useRecordHeaderDialogs,
  useRecordHeaderFlags,
  useReopenTask,
} from './-record-header-model'
import { useNotebookExtensions } from './-notebook-page-extensions'
import { useNotebookOutline } from './-notebook-page-outline'
import { useNotebookParts } from './-notebook-page-parts'
import { Chip } from '#/components/ui/chip'
import { isReturnedStatus, statusIsIn } from '#/lib/workflow-words'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'
import { Textarea } from '#/components/ui/textarea'
import { Skeleton } from '#/components/ui/skeleton'

function RouteShell({
  children,
  inspector,
}: {
  children: ReactNode
  inspector?: ReactNode
  context: {
    workspace: { name: string } | null
    user: { name: string; email: string }
  }
  breadcrumbs: ReturnType<typeof loadingBreadcrumbs>
  fullBleed?: boolean
  projectTree?: ReactNode
  inspectorCollapsible?: boolean
  extensionCommands?: ReturnType<typeof useExtensionPoints>['commands']
  onExtensionCommand?: (contribution: ResolvedExtensionContribution) => void
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
      {inspector ? (
        <InspectorPanel
          aria-label={t('notebook.notebookPage.ariaLabel')}
          className="w-[340px] gap-0 p-0"
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {inspector}
          </div>
        </InspectorPanel>
      ) : null}
    </div>
  )
}

const Route = getRouteApi('/records/$recordId/notebook')

type RecordRouteContext = ReturnType<typeof Route.useRouteContext>['context']

function RoutedNotebookDocument(props: NotebookDocumentProps) {
  const hash = useRouterState({ select: (state) => state.location.hash })
  const navigate = useNavigate()

  return (
    <NotebookDocument
      {...props}
      initialBlockHash={hash}
      onBlockHashChange={(nextHash) => {
        void navigate({
          hash: nextHash,
          search: true,
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false,
          ignoreBlocker: true,
        })
      }}
    />
  )
}

function historicalRevisionFromSearch(cause: unknown): string | undefined {
  const text = z.string().safeParse(cause)

  if (text.success) {
    const value = new URLSearchParams(
      text.data.startsWith('?') ? text.data.slice(1) : text.data,
    ).get('revision')

    return value || undefined
  }

  const search = z.object({ revision: z.string().min(1) }).safeParse(cause)

  return search.success ? search.data.revision : undefined
}

export function useNotebookCellFacts(options: { enabled?: boolean } = {}) {
  const { enabled = true } = options
  const [selection, setSelection] = useState<SheetCellSelection | null>(null)

  const onCellSelectionChange = useCallback(
    (next: SheetCellSelection | null) => setSelection(next),
    [],
  )

  const people = usePersonNames(
    selection?.column.field?.logicalType === 'person',
  )

  const cell = useMemo(
    () =>
      enabled && selection
        ? canonicalCellFacts({
            people,
            column: selection.column,
            value: selection.value,
            valueState: selection.valueState,
            rowLabel: t('notebook.notebookPage.rowNumber', {
              n: selection.rowNumber,
            }),
            blockLabel: selection.sheetName,
          })
        : null,
    [enabled, selection, people],
  )

  return { cell, onCellSelectionChange }
}

function useNotebookPageQueries({
  context,
  recordId,
  embedded = false,
  partParam,
}: {
  context: RecordRouteContext
  recordId: string
  embedded?: boolean

  partParam?: string
}) {
  useRecentViewTracking('record', recordId)

  useShortcutScope('notebook')

  const collaborationEnabled = useCollaborationEnabled()

  const collaborationRoomId = collaborationEnabled
    ? safeBuildRoomId(context.workspace?.id, 'record', recordId)
    : null

  const historicalRevisionId = useRouterState({
    select: (state) => historicalRevisionFromSearch(state.location.search),
  })

  const { cell: selectedCell, onCellSelectionChange } = useNotebookCellFacts({
    enabled: !historicalRevisionId,
  })

  const queryClient = useQueryClient()
  useRecordKindNames(notebookDataClient)
  const [tab, setTab] = useState<NotebookTab>('notebook')

  const recordQuery = useQuery({
    queryKey: notebookQueryKeys.record(recordId),
    queryFn: () => fetchRecord(notebookDataClient, recordId),
    enabled: true,
  })

  const projectId = recordQuery.data?.projectId ?? null

  const projectQuery = useQuery({
    queryKey: notebookQueryKeys.project(projectId ?? 'none'),
    queryFn: () => fetchProject(notebookDataClient, projectId!),
    enabled: Boolean(projectId),
  })

  const projectFoldersQuery = useQuery({
    queryKey: notebookQueryKeys.folders(projectId ?? 'none'),
    queryFn: () => fetchFoldersForProject(notebookDataClient, projectId!),
    enabled: Boolean(projectId),
  })

  const projectRecordsQuery = useQuery({
    queryKey: notebookQueryKeys.records(projectId ?? 'none'),
    queryFn: () => fetchRecordsForProject(notebookDataClient, projectId!),
    enabled: Boolean(projectId),
  })

  const blocksQuery = useQuery({
    queryKey: notebookQueryKeys.blocks(recordId),
    queryFn: () => fetchBlocksForRecord(notebookDataClient, recordId),
    enabled: !historicalRevisionId,
  })

  const linksQuery = useQuery({
    queryKey: notebookQueryKeys.links(recordId),
    queryFn: () => fetchLinksForRecord(notebookDataClient, recordId),
    enabled: !historicalRevisionId,
  })

  const revisionsQuery = useQuery({
    queryKey: notebookQueryKeys.revisions(recordId),
    queryFn: () => fetchRevisionsForRecord(notebookDataClient, recordId),
    enabled: !historicalRevisionId,
  })

  const signaturesQuery = useQuery({
    queryKey: signatureQueryKeys.forRecord(recordId),
    queryFn: () => fetchSignaturesForRecord(notebookDataClient, recordId),
    enabled: !historicalRevisionId,
  })

  const templateVersionId = recordQuery.data?.sourceNotebookTemplateVersionId

  const templateConfigurationQuery = useQuery({
    queryKey: ['notebook-template-version', templateVersionId ?? 'none'],
    enabled: Boolean(templateVersionId),
    queryFn: () =>
      fetchNotebookTemplateVersion(
        templateVersionId!,
        notebookTemplateDataClient,
      ),
  })

  const requiredSectionLabels = namedSectionsOfTemplate(
    templateConfigurationQuery.data?.configuration,
  )

  const activityQuery = useQuery({
    queryKey: notebookQueryKeys.activity(recordId),
    queryFn: () => fetchChangeEventsForRecord(notebookDataClient, recordId),
    enabled: !historicalRevisionId,
  })

  const historicalRevisionQuery = useQuery({
    queryKey: notebookQueryKeys.revision(historicalRevisionId ?? 'none'),
    queryFn: () => fetchRevision(notebookDataClient, historicalRevisionId!),
    enabled: Boolean(historicalRevisionId),
  })

  const reviewQuery = useQuery({
    queryKey: notebookQueryKeys.review(recordId),
    queryFn: () => fetchNotebookReviewContext(notebookDataClient, recordId),
    enabled: true,
  })

  return {
    context,
    recordId,
    embedded,
    partParam,
    collaborationRoomId,
    historicalRevisionId,
    selectedCell,
    onCellSelectionChange,
    queryClient,
    tab,
    setTab,
    recordQuery,
    projectId,
    projectQuery,
    projectFoldersQuery,
    projectRecordsQuery,
    blocksQuery,
    linksQuery,
    revisionsQuery,
    signaturesQuery,
    requiredSectionLabels,
    activityQuery,
    historicalRevisionQuery,
    reviewQuery,
  }
}

function useNotebookPageModel(
  props: Parameters<typeof useNotebookPageQueries>[0],
) {
  const queries = useNotebookPageQueries(props)

  const { context, recordId, partParam, historicalRevisionId } = queries
  const workspaceRole = context.workspace?.role ?? null

  const extensions = useNotebookExtensions({
    workspaceId: context.workspace?.id ?? null,
    workspaceRole,
    recordQuery: queries.recordQuery,
    activityQuery: queries.activityQuery,
    linksQuery: queries.linksQuery,
    historicalRevisionId,
    historicalRevisionQuery: queries.historicalRevisionQuery,
  })

  const project = queries.projectQuery.data ?? null
  const record = queries.recordQuery.data ?? null
  const sequences = useLinkedSequences(record?.id ?? null)
  const blocks = queries.blocksQuery.data ?? EMPTY_BLOCKS

  const parts = useNotebookParts({
    recordId,
    record,
    blocks,
    partParam,
    historicalRevisionId,
    workspaceRole,
    currentUserId: context.user.id,
  })

  const outline = useNotebookOutline({
    recordId,
    historicalRevisionId,
    canvasBlocks: parts.canvasBlocks,
  })

  const links = queries.linksQuery.data ?? []
  const revisions = queries.revisionsQuery.data ?? []
  const activity = queries.activityQuery.data ?? []

  const navigate = useNavigate()

  const recordProjectId = record?.projectId ?? null

  // Not editable when the person can't edit the project or it is archived, so
  // Submit, the sheets and the tags aren't offered where the server refuses.
  const projectEditable = useProjectEditable(recordProjectId)

  const shellContext = {
    workspace: context.workspace ? { name: context.workspace.name } : null,
    user: { name: context.user.name, email: context.user.email },
  }

  return {
    ...queries,
    workspaceRole,
    ...extensions,
    ...outline,
    ...parts,
    project,
    record,
    projectEditable,
    sequences,
    blocks,
    links,
    revisions,
    activity,
    shellContext,
    navigate,
  }
}

export function RecordNotebookPage(
  props: Parameters<typeof useNotebookPageModel>[0],
) {
  const model = useNotebookPageModel(props)
  const { recordQuery, project, shellContext, record } = model

  const openNotebookPart = useCallback(
    (number: number) =>
      void model.navigate({
        to: '/experiments/$expId/notebook/$part',
        params: { expId: model.recordId, part: String(number) },
      }),
    [model.navigate, model.recordId],
  )

  if (recordQuery.isLoading) {
    return (
      <RouteShell
        context={shellContext}
        breadcrumbs={loadingBreadcrumbs(project)}
        inspector={
          <Inspector
            recordType={t('notebook.notebookPage.experimentType')}
            title={t('common.states.loading')}
            tabs={[]}
            state="skeleton"
          />
        }
      >
        <NotebookSkeleton />
      </RouteShell>
    )
  }

  if (recordQuery.error) {
    return (
      <RouteShell
        context={shellContext}
        breadcrumbs={[
          { label: t('notebook.notebookPage.homeLabel'), to: '/' },
          { label: t('notebook.notebookPage.projectsLabel'), to: '/projects' },
          { label: t('notebook.notebookPage.errorLabel') },
        ]}
      >
        <NotebookErrorState
          error={recordQuery.error}
          onRetry={() => recordQuery.refetch()}
        />
      </RouteShell>
    )
  }

  if (!record) {
    return (
      <RouteShell
        context={shellContext}
        breadcrumbs={[
          { label: t('notebook.notebookPage.homeLabel'), to: '/' },
          { label: t('notebook.notebookPage.projectsLabel'), to: '/projects' },
          { label: t('notebook.notebookPage.notebookUnavailableLabel') },
        ]}
      >
        <NotebookUnavailableState />
      </RouteShell>
    )
  }

  return (
    <PluginActionHost record={pluginRecordBag(record)}>
      {notebookReadyPage({ ...model, record, openNotebookPart })}
    </PluginActionHost>
  )
}

function notebookReadyPage(
  model: ReturnType<typeof useNotebookPageModel> & {
    record: NotebookRecord
    openNotebookPart: (number: number) => void
  },
) {
  const {
    context,
    embedded,
    collaborationRoomId,
    historicalRevisionId,
    selectedCell,
    onCellSelectionChange,
    queryClient,
    tab,
    setTab,
    projectId,
    projectFoldersQuery,
    projectRecordsQuery,
    blocksQuery,
    linksQuery,
    signaturesQuery,
    requiredSectionLabels,
    historicalRevisionQuery,
    reviewQuery,
    workspaceRole,
    extensionPoints,
    pluginPoints,
    samplePanelOpen,
    setSamplePanelOpen,
    extensionError,
    runExtensionContribution,
    hasUnsavedWork,
    setHasUnsavedWork,
    loadSampleSummary,
    project,
    record,
    projectEditable,
    sequences,
    blocks,
    partsView,
    partsList,
    shownPartNow,
    nowPart,
    lockedPartGate,
    gatesHost,
    shownSignoff,
    partRequests,
    canvasBlocks,
    stepNumbers,
    links,
    revisions,
    activity,
    outlineControls,
    shellContext,
    userLabelForParts,
    openNotebookPart,
  } = model

  const isArchived = record.archivedAt !== null
  const review = reviewQuery.data ?? null
  const reviewActivity = notebookReviewActivity(review)

  if (historicalRevisionId && historicalRevisionQuery.isLoading) {
    return (
      <RouteShell
        context={shellContext}
        breadcrumbs={loadingBreadcrumbs(project)}
        inspector={
          <Inspector
            recordType={t('notebook.notebookPage.experimentType')}
            title={t('common.states.loading')}
            tabs={[]}
            state="skeleton"
          />
        }
      >
        <NotebookSkeleton />
      </RouteShell>
    )
  }

  if (
    historicalRevisionId &&
    (historicalRevisionQuery.error || !historicalRevisionQuery.data)
  ) {
    return (
      <RouteShell
        context={shellContext}
        breadcrumbs={[
          { label: t('notebook.notebookPage.homeLabel'), to: '/' },
          { label: t('notebook.notebookPage.projectsLabel'), to: '/projects' },
          { label: t('notebook.notebookPage.notebookUnavailableLabel') },
        ]}
      >
        <NotebookErrorState
          error={
            historicalRevisionQuery.error ??
            new DataClientError(
              'not_found',
              t('notebook.notebookPage.thatSubmittedRevisionCould'),
              404,
            )
          }
          onRetry={() => historicalRevisionQuery.refetch()}
        />
      </RouteShell>
    )
  }

  const readingForReview =
    statusIsIn(record.kind, record.status, 'in_review', ['in_review']) &&
    record.createdByUserId !== context.user.id &&
    Boolean(
      reviewQuery.data?.submission?.assigned_reviewer_user_ids.includes(
        context.user.id,
      ),
    )

  const canWrite =
    hasCapability(workspaceRole, 'record.create') &&
    !readingForReview &&
    projectEditable

  const viewOnly =
    !canWrite ||
    notebookReviewActivity(review) === 'submitted' ||
    statusIsIn(record.kind, record.status, 'done', ['approved']) ||
    Boolean(shownPartNow?.signed)

  const displayRecord =
    historicalRevisionId && historicalRevisionQuery.data
      ? recordFromRevisionSnapshot(
          record,
          historicalRevisionQuery.data.metadata_snapshot,
        )
      : record

  const historicalEvidence = historicalRevisionQuery.data
    ? inspectorEvidenceFromRevision(historicalRevisionQuery.data)
    : undefined

  const extensionPanelTabs: InspectorTab[] = historicalRevisionId
    ? []
    : toExtensionPanelTabs(extensionPoints.panels, (panel) =>
        panel.extensionKey === SAMPLE_EXTENSION_KEY ? (
          <SampleExtensionPanel loadSummary={loadSampleSummary} />
        ) : null,
      )

  if (!historicalRevisionId)
    for (const panel of pluginPoints.panels) {
      if (
        panel.declaration.models &&
        !panel.declaration.models.includes(record.kind)
      )
        continue
      extensionPanelTabs.push({
        id: `plugin-${panel.extensionKey}-${panel.id}`,
        label: panel.declaration.title,
        content: (
          <PluginScreen
            extensionKey={panel.extensionKey}
            pluginName={panel.extensionName}
            point="panels"
            itemId={panel.id}
            title={panel.declaration.title}
            source={panel.declaration.ui ? 'ui' : 'screen'}
            context={{ recordId: record.id, kind: record.kind }}
            operations={operationAccess(pluginPoints, panel.extensionKey)}
            scopes={pluginPoints.installed.get(panel.extensionKey)?.scopes}
          />
        ),
      })
    }

  const notices = (
    <>
      {historicalRevisionId ? (
        <HistoricalEvidenceBanner recordId={record.id} />
      ) : null}
      {isArchived ? (
        <ArchivedBanner
          projectId={projectId}
          projectArchived={Boolean(project?.archivedAt)}
          onRestore={async () => {
            await restoreRecord(
              notebookDataClient,
              record.id,
              record.metadataVersion,
            )
            await Promise.all([
              queryClient.invalidateQueries({
                queryKey: notebookQueryKeys.record(record.id),
              }),
              queryClient.invalidateQueries({
                queryKey: notebookQueryKeys.blocks(record.id),
              }),
            ])
          }}
        />
      ) : null}
      {/* EXP-04.1: the template-version state of the working notebook.
        Frozen evidence, archived and signed records are read-only, so an
        update banner would only dangle there; the signed banner below
        points at Amend, after which the update is offered. */}
      {!historicalRevisionId && !isArchived && !record.lockedAt ? (
        <NotebookTemplateUpgradeBanner
          recordId={record.id}
          pinnedVersionId={record.sourceNotebookTemplateVersionId}
        />
      ) : null}
      {/* A hosting page says the lock once, in its state line. */}
      {!historicalRevisionId && record.lockedAt && !embedded ? (
        <LockedBanner
          record={record}
          onAmended={() => {
            void queryClient.invalidateQueries({
              queryKey: notebookQueryKeys.record(record.id),
            })
            void queryClient.invalidateQueries({
              queryKey: notebookQueryKeys.blocks(record.id),
            })
          }}
        />
      ) : null}
    </>
  )

  const partsNoticesInHeader =
    embedded &&
    !historicalRevisionId &&
    tab === 'notebook' &&
    partsList.length > 0

  return (
    <OfflineEditsProvider
      store={deviceOfflineEditStore()}
      scope={{ userId: context.user.id, recordId: record.id }}
    >
      {/* COLLAB-02: the whole page (canvas + inspector) lives inside the
          record room; CollaborationRoom renders children unchanged until the
          provider is ready, so SSR markup is unaffected. */}
      <CollaborationRoom roomId={collaborationRoomId}>
        <RouteShell
          fullBleed
          context={shellContext}
          breadcrumbs={[
            { label: t('notebook.notebookPage.homeLabel'), to: '/' },
            {
              label: t('notebook.notebookPage.projectsLabel'),
              to: '/projects',
            },
            ...(project
              ? [{ label: project.title, to: `/projects/${project.id}` }]
              : []),
            { label: displayRecord.title },
          ]}
          projectTree={
            project && projectId ? (
              <ProjectNavigationTree
                project={project}
                folders={projectFoldersQuery.data ?? []}
                records={projectRecordsQuery.data ?? []}
                activeRecordId={record.id}
              />
            ) : undefined
          }
          inspectorCollapsible

          extensionCommands={
            historicalRevisionId ? [] : extensionPoints.commands
          }
          onExtensionCommand={runExtensionContribution}
          inspector={
            <NotebookInspector
              record={displayRecord}
              outlineControls={
                historicalRevisionId || record.lockedAt || record.archivedAt
                  ? undefined
                  : outlineControls
              }
              projectName={project?.title ?? null}
              currentUserId={context.user.id}
              currentUserName={context.user.name}
              workspaceId={context.workspace?.id}
              links={links}
              linksLoading={linksQuery.isLoading}
              blocks={blocks}
              partsAction={
                embedded &&
                record.kind === 'experiment' &&
                canWrite &&
                !record.lockedAt &&
                !record.archivedAt &&
                !partsView.isLoading &&
                partsList.length === 0 &&
                blocks.length > 0 ? (
                  <SplitIntoPartsAction
                    recordId={record.id}
                    expId={record.id}
                    blocks={blocks}
                  />
                ) : undefined
              }
              partsOutline={
                partsList.length > 0 && shownPartNow
                  ? {
                      expId: record.id,
                      parts: partsList,
                      shownPartId: shownPartNow.id,
                      startedAt: record.createdAt,
                    }
                  : undefined
              }

              actionContext={{
                revisionId: historicalRevisionId ?? null,
                supersededByRevisionId:
                  historicalRevisionQuery.data?.superseded_by_revision_id ??
                  null,
                signatures: signaturesQuery.data ?? [],
              }}
              requiredSectionLabels={requiredSectionLabels}
              activity={activity}
              revisionEvidence={historicalEvidence}
              commentsRevisionId={historicalRevisionQuery.data?.id}
              canEditMetadata={
                !record.lockedAt && !record.archivedAt && !historicalRevisionId
              }
              reviewActivity={reviewActivity}
              isHistorical={Boolean(historicalRevisionId)}
              extensionPanels={extensionPanelTabs}

              cell={selectedCell}

              unsynced={<UnsyncedChangesSection />}
              headerSays={embedded}
            />
          }
        >
          <div className="flex-1 overflow-y-auto px-4 pb-16 md:px-6 lg:pl-10">
            {/* EXP-05.2: the offline banner, full-bleed over the column's
              padding, plus the offline-capabilities note below it. */}
            <NotebookOfflineSurfaces
              store={deviceOfflineEditStore()}
              scope={{ userId: context.user.id, recordId: record.id }}
              className="-mx-4 md:-mx-6 lg:-ml-10"
              capabilitiesClassName="my-3"
              replayClassName="my-3"
              onReport={() =>
                void queryClient.invalidateQueries({
                  queryKey: notebookQueryKeys.blocks(record.id),
                })
              }
            />
            <NotebookPrintStyles />
            <StickyRecordHeader
              record={displayRecord}
              projectName={project?.title ?? null}
              projectId={projectId ?? undefined}
              currentUserId={context.user.id}
              currentUserName={context.user.name}
              workspaceId={context.workspace?.id}
              embedded={embedded}
              blocks={historicalEvidence?.blocks ?? blocks}
              hasParts={partsList.length > 0}
              notices={partsNoticesInHeader ? notices : null}
              partsStrip={
                embedded &&
                !historicalRevisionId &&
                tab === 'notebook' &&
                partsList.length > 0 &&
                shownPartNow ? (
                  <PartsStrip
                    expId={record.id}
                    parts={partsList}
                    shown={shownPartNow}
                    startedAt={record.createdAt}
                    actions={
                      canWrite && !record.lockedAt && !record.archivedAt ? (
                        <PartsMenu
                          recordId={record.id}
                          expId={record.id}
                          parts={partsList}
                          shown={shownPartNow}
                          workspaceId={context.workspace?.id}
                          onEditGate={() => {
                            const gate = gatesHost.state?.gates.find(
                              (g) =>
                                g.kind === 'part' &&
                                g.partId === shownPartNow.id,
                            )

                            gatesHost.state?.edit(
                              gate ?? partGateStub(shownPartNow),
                            )
                          }}
                        />
                      ) : undefined
                    }
                  />
                ) : null
              }
              historicalRevisionId={historicalRevisionId}
              review={review}
              hasUnsavedWork={hasUnsavedWork}
              liveLockedAt={record.lockedAt}
              liveLockedByRevisionId={record.lockedByRevisionId}
              canWrite={canWrite}
              extensionActions={
                historicalRevisionId ? [] : extensionPoints.objectActions
              }
              onExtensionAction={runExtensionContribution}
              extensionError={extensionError}
            />
            {/* An approved notebook is closed to edits until it is signed or
              amended, and says so rather than looking merely unresponsive. */}
            {!historicalRevisionId &&
            !record.lockedAt &&
            statusIsIn(record.kind, record.status, 'done', ['approved']) ? (
              <Notice
                tone="info"
                icon={false}
                role="status"
                className="my-3 text-caption text-fg-muted"
              >
                {t('notebook.approvedBanner')}
              </Notice>
            ) : null}
            {/* A review that came back says so here, where the changes are
              made. It lasts until the notebook is submitted again. */}
            {!historicalRevisionId &&
            !record.lockedAt &&
            (review?.submission?.state === 'returned' ||
              review?.submission?.state === 'rejected') ? (
              <ReturnedReviewBanner
                submission={review.submission}
                currentUserId={context.user.id}
                currentUserName={context.user.name}
              />
            ) : null}
            {!historicalRevisionId && !projectEditable ? (
              <Notice icon="lock" data-no-edit-access>
                {t('notebook.notebookPage.noEditAccess')}
              </Notice>
            ) : null}
            {!historicalRevisionId && review?.submission ? (
              <GateOverridesPanel recordId={record.id} />
            ) : null}
            {!historicalRevisionId && !embedded ? (
              <RecordNotebookTabs
                tab={tab}
                onTab={setTab}
                linkCount={links.length}
                sequenceCount={sequences.data?.length ?? 0}
                revisionCount={revisions.length}
                signatureCount={signaturesQuery.data?.length ?? 0}
              />
            ) : null}
            {tab !== 'notebook' && !historicalRevisionId ? (
              <RecordNotebookPanel
                tab={tab}
                links={links}
                revisions={revisions}
                signatures={signaturesQuery.data ?? []}
                signatureError={signaturesQuery.isError}
                signaturesLoading={signaturesQuery.isPending}
                recordId={record.id}
                projectId={projectId}
                canWrite={
                  canWrite &&
                  !record.lockedAt &&
                  !statusIsIn(record.kind, record.status, 'done', ['approved'])
                }
              />
            ) : null}
            {/* EXT-02 sample panel: contributed object-actions and palette
              commands converge here. Rendered through the existing Dialog
              primitive with a labelled title for focus management. */}
            <Dialog open={samplePanelOpen} onOpenChange={setSamplePanelOpen}>
              <DialogContent className="max-w-md">
                <DialogHeader title={t('notebook.notebookPage.title')} />
                <SampleExtensionPanel loadSummary={loadSampleSummary} />
              </DialogContent>
            </Dialog>
            {partsNoticesInHeader ? null : notices}
            {tab !== 'notebook' &&
            !historicalRevisionId ? null : historicalRevisionId ? (
              <HistoricalNotebookCanvas
                record={record}
                revisionId={historicalRevisionId}
                client={notebookDataClient}
              />
            ) : (
              <StepNumbersProvider value={stepNumbers}>
                <GatesProvider value={gatesHost.state}>
                  {lockedPartGate && gatesHost.state ? (
                    <LockedPartBanner
                      gate={lockedPartGate}
                      className="mb-3"
                      onGoOn={
                        lockedPartGate.mode === 'warn' &&
                        gatesHost.state.canEdit
                          ? () => gatesHost.state?.goOn(lockedPartGate)
                          : undefined
                      }
                      goToPart={firstMissingPart(
                        lockedPartGate,
                        partsList,
                        openNotebookPart,
                      )}
                    />
                  ) : null}
                  {shownPartNow &&
                  nowPart &&
                  shownPartNow.state === 'later' &&
                  embedded ? (
                    <UpNextBanner
                      expId={record.id}
                      shown={shownPartNow}
                      current={nowPart}
                    />
                  ) : null}
                  {shownPartNow?.signed && shownSignoff ? (
                    <SignedPartBanner
                      recordId={record.id}
                      workspaceId={context.workspace?.id}
                      part={shownPartNow}
                      status={shownSignoff}
                      canEdit={
                        canWrite && !record.lockedAt && !record.archivedAt
                      }
                      currentUserId={context.user.id}
                      currentUserName={context.user.name}
                      hasCountersignRequest={partRequests.some(
                        (request) =>
                          request.partId === shownPartNow.id &&
                          request.kind === 'countersign',
                      )}
                    />
                  ) : null}
                  <NotebookBody
                    record={record}
                    allBlocks={blocks}
                    blocks={canvasBlocks}
                    part={shownPartNow}
                    isLoading={blocksQuery.isLoading || partsView.isLoading}
                    canEdit={!viewOnly && !record.lockedAt && !isArchived}
                    context={context}
                  >
                    <NotebookCanvas
                      record={record}
                      blocks={canvasBlocks}
                      partId={shownPartNow?.id ?? null}
                      isLoading={blocksQuery.isLoading || partsView.isLoading}
                      error={blocksQuery.error}
                      onRetry={() => blocksQuery.refetch()}
                      client={notebookDataClient}
                      queryClient={queryClient}
                      collaborationWorkspaceId={context.workspace?.id}
                      outline={outlineControls}
                      collaborationRole={context.workspace?.role}

                      submittedRevisionId={notebookReviewRevisionId({
                        lockedByRevisionId: record.lockedByRevisionId,
                        review,
                      })}
                      viewOnly={viewOnly}
                      partLocked={Boolean(shownPartNow?.signed)}
                      onUnsavedWorkChange={setHasUnsavedWork}
                      onCellSelectionChange={onCellSelectionChange}
                    />
                  </NotebookBody>
                  {embedded && shownPartNow ? (
                    <PartFooter
                      expId={record.id}
                      parts={partsList}
                      shown={shownPartNow}
                      startedAt={record.createdAt}
                      nameOf={userLabelForParts}
                    />
                  ) : null}
                  {gatesHost.dialogs}
                </GatesProvider>
              </StepNumbersProvider>
            )}
          </div>
        </RouteShell>
      </CollaborationRoom>
    </OfflineEditsProvider>
  )
}

/** The notebook's text, or on a phone the steps and sections it opens as. */
function NotebookBody({
  record,
  allBlocks,
  blocks,
  part,
  isLoading,
  canEdit,
  context,
  children,
}: {
  record: NotebookRecord
  allBlocks: NotebookBlockDomain[]
  blocks: NotebookBlockDomain[]
  part: PartProgress | null
  isLoading: boolean
  canEdit: boolean
  context: RecordRouteContext
  children: ReactNode
}) {
  const checklist = usePhoneChecklist()
  const { edits } = useOfflineEdits()

  if (!checklist?.open)
    return (
      <>
        <BackToChecklist />
        {children}
      </>
    )

  return (
    <PhoneChecklist
      recordId={record.id}
      allBlocks={overlayQueuedBlocks(allBlocks, edits)}
      blocks={overlayQueuedBlocks(blocks, edits)}
      part={part}
      isLoading={isLoading}
      canEdit={canEdit}
      startedAt={record.createdAt}
      workspaceId={context.workspace?.id}
      currentUserId={context.user.id}
      currentUserName={context.user.name}
    />
  )
}

function loadingBreadcrumbs(project: { id: string; title: string } | null) {
  return [
    { label: t('notebook.notebookPage.homeLabel'), to: '/' },
    { label: t('notebook.notebookPage.projectsLabel'), to: '/projects' },
    ...(project
      ? [
          {
            label: project.title,
            to: `/projects/${project.id}`,
          },
        ]
      : []),
    { label: t('common.states.loading') },
  ]
}

export function RecordTitleInput({
  recordId,
  title,
  tags,
  updatedAt,
  className,
}: {
  recordId: string
  title: string
  tags: string[]
  updatedAt: string
  className?: string
}) {
  const queryClient = useQueryClient()
  const shown = useShownTitle({ id: recordId, title, tags, updatedAt })
  const [titleDraft, setTitleDraft] = useState(shown)
  const [draftTitle, setDraftTitle] = useState(shown)

  if (draftTitle !== shown) {
    setDraftTitle(shown)
    setTitleDraft(shown)
  }

  // The new name shows in the pane title, breadcrumb and heading at once
  // (useShownTitle); a refusal puts the old one back everywhere.
  const saveTitle = useInstantSave(recordTitleEntity, {
    key: () => recordId,
    apply: (draft, next: string) => {
      draft.title = next
    },
    save: (next, confirmed) =>
      updateExperimentMetadata(notebookDataClient, {
        recordId,
        title: next,
        tags: confirmed.tags,
      }),
    row: (patch) => ({
      id: patch.id,
      title: patch.title,
      tags: patch.tags,
      updatedAt: patch.updatedAt,
    }),
    describeError: (error) =>
      `${t('notebook.notebookPage.couldNotRenameThe')} ${error.message}`,
    invalidates: () => [
      notebookQueryKeys.record(recordId),
      ['ui-port', 'experiment', recordId],
    ],
    refetch: () =>
      queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.record(recordId),
      }),
    onFailed: () => setTitleDraft(title),
  })

  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = field.current

    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [titleDraft])

  return (
    <Textarea
      ref={field}
      rows={1}

      className={cn('resize-none overflow-hidden px-2 py-0', className)}
      value={titleDraft}
      aria-label={t('notebook.notebookPage.notebookTitleAriaLabel')}
      onChange={(event) =>
        setTitleDraft(event.target.value.replace(/\s*\n\s*/g, ' '))
      }
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onBlur={() => {
        const next = titleDraft.trim()

        if (!next || next === title) {
          setTitleDraft(title)

          return
        }

        void saveTitle.run(next)
      }}
    />
  )
}

const EMPTY_BLOCKS: NotebookBlockDomain[] = []
const EMPTY_EXTENSION_ACTIONS: ResolvedExtensionContribution[] = []
const EMPTY_ACTIVITY: RecordActivityItem[] = []

export interface RecordHeaderModelProps {
  record: NotebookRecord
  projectName: string | null
  projectId?: string
  currentUserId?: string
  currentUserName?: string
  workspaceId?: string

  embedded?: boolean
  blocks?: NotebookBlockDomain[]

  hasParts?: boolean

  partsStrip?: ReactNode

  notices?: ReactNode
  historicalRevisionId?: string
  review?: NotebookReviewContext | null

  hasUnsavedWork?: boolean
  extensionActions?: ResolvedExtensionContribution[]
  onExtensionAction?: (action: ResolvedExtensionContribution) => void

  extensionError?: string | null

  liveLockedAt?: string | null
  liveLockedByRevisionId?: string | null

  canWrite?: boolean

  signatureToGive?: boolean

  onReopenTask?: (task: 'submit' | 'sign') => void
}

function useRecordHeaderModel({
  record,
  projectName,
  projectId,
  currentUserId,
  currentUserName,
  workspaceId,
  embedded = false,
  blocks = EMPTY_BLOCKS,
  hasParts = false,
  partsStrip = null,
  notices = null,
  historicalRevisionId,
  review = null,

  hasUnsavedWork = false,

  extensionActions = EMPTY_EXTENSION_ACTIONS,
  onExtensionAction,
  extensionError = null,
  liveLockedAt,
  liveLockedByRevisionId,
  canWrite = true,
  signatureToGive,
  onReopenTask,
}: RecordHeaderModelProps) {
  const navigate = useNavigate()

  const { online, submitVariant } = useHeaderConnectivity()

  const dialogs = useRecordHeaderDialogs()

  const flags = useRecordHeaderFlags({
    record,
    projectId,
    currentUserId,
    currentUserName,
    historicalRevisionId,
    review,
    hasParts,
    blocks,
    embedded,
    canWrite,
    liveLockedAt,
    liveLockedByRevisionId,
    signatureToGive,
  })

  useFrozenReport({
    lockedAt: flags.lockedAt,
    reviewActivity: flags.reviewActivity,
    embedded,
  })

  useReopenTask({
    canSubmit: flags.canSubmit,
    canSign: flags.canSign,
    openSubmit: () => dialogs.setSubmitOpen(true),
    openSign: () => dialogs.setSignOpen(true),
    onReopen: onReopenTask,
  })

  const linkRecords = useLinkRecordLinks(record.id)

  return {
    record,
    projectName,
    projectId,
    currentUserId,
    currentUserName,
    workspaceId,
    embedded,
    blocks,
    partsStrip,
    notices,
    historicalRevisionId,
    review,
    hasUnsavedWork,
    extensionActions,
    onExtensionAction,
    extensionError,
    liveLockedAt,
    canWrite,
    navigate,
    online,
    submitVariant,
    linkRecords,
    ...dialogs,
    ...flags,
  }
}

function recordHeaderActions({
  record,
  projectId,
  embedded,
  historicalRevisionId,
  canWrite,
  lockedAt,
  canOpenReview,
  reviewRevisionId,
  evidenceRevisionId,
  canWithdraw,
  setLinkOpen,
  setLabelOpen,
  setDuplicateOpen,
  setShareOpen,
  setWithdrawOpen,
}: ReturnType<typeof useRecordHeaderModel>): RecordAction[] {
  const recordActions: RecordAction[] = [
    ...(canOpenReview && reviewRevisionId
      ? [
          {
            id: 'open-review',
            label: t('notebook.notebookPage.openReview'),
            icon: 'check' as const,
            to: `/review/${reviewRevisionId}`,
          },
        ]
      : []),
    ...(canWrite && !historicalRevisionId && !lockedAt
      ? [
          {
            id: 'link-records',
            label: t('notebook.notebookPage.linkRecords'),
            icon: 'link' as const,
            onSelect: () => setLinkOpen(true),
          },
        ]
      : []),
    {
      id: 'print',
      label: t('notebook.notebookPage.print'),
      icon: 'report',
      onSelect: () => window.print(),
    },
    ...(!historicalRevisionId
      ? [
          {
            id: 'print-label',
            label: t('library.bulk.printLabel'),
            icon: 'tag' as const,
            onSelect: () => setLabelOpen(true),
          },
        ]
      : []),
    ...(evidenceRevisionId
      ? [
          {
            id: 'download-pdf',
            label: t('notebook.notebookPage.downloadPdf'),
            icon: 'report' as const,
            href: `/api/export/revision/${evidenceRevisionId}/pdf`,
          },
          {
            id: 'export-evidence',
            label: t('notebook.notebookPage.exportEvidence'),
            icon: 'download' as const,
            href: `/api/export/revision/${evidenceRevisionId}/package`,
          },
        ]
      : []),
    ...(record.kind === 'experiment'
      ? [
          {
            id: 'export-eln',
            label: t('notebook.notebookPage.exportAsEln'),
            icon: 'archive' as const,
            href: `/api/export/record/${record.id}/eln`,
          },
        ]
      : []),

    ...(!embedded &&
    projectId &&
    !historicalRevisionId &&
    record.kind === 'experiment'
      ? [
          {
            id: 'duplicate',
            label: t('common.actions.duplicate'),
            icon: 'copy' as const,
            onSelect: () => setDuplicateOpen(true),
          },
        ]
      : []),
    ...(!embedded && projectId && !historicalRevisionId
      ? [
          {
            id: 'share-client',
            label: t('projects.clientSharing.action'),
            icon: 'share' as const,
            onSelect: () => setShareOpen(true),
          },
        ]
      : []),
    ...(canWrite && canWithdraw
      ? [
          {
            id: 'withdraw',
            label: t('notebook.notebookPage.withdrawFromReview'),
            icon: 'x' as const,
            onSelect: () => setWithdrawOpen(true),
          },
        ]
      : []),
  ]

  return recordActions
}

function RecordSubmitButton({
  variant,
  online,
  embedded,
  kind,
  status,
  onClick,
}: {
  variant: 'primary' | 'secondary'
  online: boolean
  embedded: boolean
  kind: string
  status: NotebookRecord['status']
  onClick: () => void
}): React.ReactElement {
  const submitInPhoneMenu = useSubmitInPhoneMenu()

  return (
    <ConnectionRequired
      online={online}
      reason={CONNECTION_REQUIRED_REASONS.submit}
      // Beside a Start or Finish button a phone has no room for it, so it is
      // in the actions menu there.
      className={embedded && submitInPhoneMenu ? 'max-md:hidden' : undefined}
    >
      {({ disabled, describedBy }) => (
        <Button
          type="button"
          variant={variant}
          disabled={disabled}
          aria-describedby={describedBy}
          onClick={onClick}
        >
          {embedded ? (
            <SubmitLabel status={status} />
          ) : isReturnedStatus(kind, status) && variant === 'primary' ? (
            t('notebook.currentStep.resubmit')
          ) : (
            t('common.actions.submit')
          )}
        </Button>
      )}
    </ConnectionRequired>
  )
}

function RecordSignButton({
  online,
  onClick,
}: {
  online: boolean
  onClick: () => void
}): React.ReactElement {
  return (
    <ConnectionRequired
      online={online}
      reason={CONNECTION_REQUIRED_REASONS.sign}
    >
      {({ disabled, describedBy }) => (
        <Button
          type="button"
          variant="primary"
          disabled={disabled}
          aria-describedby={describedBy}
          onClick={onClick}
        >
          {t('notebook.notebookPage.sign')}
        </Button>
      )}
    </ConnectionRequired>
  )
}

function RecordHeaderIdentity({
  record,
  embedded,
  canEditTitle,
  lifecycle,
}: {
  record: NotebookRecord
  embedded: boolean
  canEditTitle: boolean
  lifecycle: string
}): React.ReactElement {
  const shownTitle = useShownTitle(record)

  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
      {embedded ? null : canEditTitle ? (
        <>
          {/* The title is editable, so the document heading is kept for
              assistive tech and the page-level h1 contract. */}
          <h1 className="sr-only">{shownTitle}</h1>
          <RecordTitleInput
            recordId={record.id}
            title={record.title}
            tags={record.tags}
            updatedAt={record.updatedAt}
            className="h-auto w-auto min-w-0 flex-1 border-transparent bg-transparent px-0 text-title shadow-none"
          />
        </>
      ) : (
        <h1 className="text-title text-fg">{record.title}</h1>
      )}
      {/* The identifier belongs beside the title: it is how the record is
              named in a conversation, and it was previously buried in a line of
              dates. The status badge sits with them, because the two states the
              header used to show side by side — the experiment's status and the
              notebook's evidence lifecycle — read as a contradiction when
              neither is labelled. The lifecycle lives in the inspector, where
              it is labelled. */}
      {embedded ? null : (
        <span className="font-mono text-caption tabular-nums text-fg-muted">
          {record.identifier}
        </span>
      )}
      {/* The notebook's evidence lifecycle, and only it: Working means you
              are editing a live draft, Submitted or In review means the
              evidence is frozen. The record's own status lives in the
              inspector, where the row is named. */}
      {embedded ? null : (
        <span
          className={
            lifecycle === 'Submitted' || lifecycle === 'In review'
              ? 'inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning/10 px-2 py-0.5 text-caption font-medium text-warning-text max-md:hidden'
              : 'inline-flex items-center gap-1 rounded-full border border-border bg-surface-muted/40 px-2 py-0.5 text-caption font-medium text-fg-muted'
          }
        >
          {lifecycle === 'Submitted' || lifecycle === 'In review' ? (
            <Icon name="lock" className="size-3" aria-hidden />
          ) : null}
          {lifecycle}
        </span>
      )}
    </div>
  )
}

function RecordHeaderControls({
  record,
  embedded,
  offered,
  recordActions,
  online,
  submitVariant,
  showSubmit,
  canSign,
  onSubmit,
  onSign,
  extensionActions,
  onExtensionAction,
}: {
  record: NotebookRecord
  embedded: boolean
  offered: boolean
  recordActions: RecordAction[]
  online: boolean
  submitVariant: 'primary' | 'secondary'
  showSubmit: boolean
  canSign: boolean
  onSubmit: () => void
  onSign: () => void
  extensionActions: ResolvedExtensionContribution[]
  onExtensionAction:
    ((action: ResolvedExtensionContribution) => void) | undefined
}): React.ReactElement {
  return (
    <div
      className={`flex flex-wrap items-center gap-2 pt-1 max-md:flex-nowrap max-md:pt-0 ${embedded ? 'max-md:w-full' : 'max-md:shrink-0'}`}
      data-print-hide
    >
      {/* COLLAB-01: who else is in this record's room. Self-gates on
              room readiness, so SSR and pre-hydration output are stable. */}
      <span className="contents max-md:hidden">
        <PresenceStack />
      </span>
      {/* FIND-02: deliberate pin for fast return; optimistic, never blocking. */}
      {embedded ? null : (
        <span className="contents max-md:hidden">
          <FavouriteToggle kind="record" objectId={record.id} />
        </span>
      )}
      {embedded ? null : (
        <PaneHeaderSlot
          fallback={
            <span className="contents max-md:hidden">
              <FollowToggle kind="record" objectId={record.id} />
            </span>
          }
        >
          <FollowToggle kind="record" objectId={record.id} appearance="pane" />
        </PaneHeaderSlot>
      )}
      {offered ? null : <RecordActionsMenu actions={recordActions} />}
      <RecordMainActions enabled={embedded}>
        {showSubmit ? (
          <RecordSubmitButton
            variant={submitVariant}
            online={online}
            embedded={embedded}
            kind={record.kind}
            status={record.status}
            onClick={onSubmit}
          />
        ) : null}
        {canSign ? <RecordSignButton online={online} onClick={onSign} /> : null}
      </RecordMainActions>
      {/* EXT-02: enabled extensions' object-actions. Ghost buttons match
              the surrounding utility controls; nothing renders while empty
              (the slot hides contributions the caller could never invoke). */}
      {onExtensionAction ? (
        <ExtensionObjectActions
          actions={extensionActions}
          onSelect={onExtensionAction}
        />
      ) : null}
    </div>
  )
}

/**
 * Submit for review from a draft starts the experiment on the way, so the
 * scientist does not have to find Start first.
 */
function useSubmitRecord(record: NotebookRecord, openDialog: () => void) {
  const queryClient = useQueryClient()

  const draft =
    record.kind === 'experiment' &&
    statusIsIn('experiment', record.status, 'not_started', ['draft'])

  return () => {
    if (!draft) {
      openDialog()

      return
    }

    startExperimentRecord(notebookDataClient, { recordId: record.id })
      .then(() =>
        queryClient.invalidateQueries({
          queryKey: notebookQueryKeys.record(record.id),
        }),
      )
      .then(openDialog)
      .catch((error: Error) => toast.error(error.message))
  }
}

export function StickyRecordHeader(
  props: Parameters<typeof useRecordHeaderModel>[0],
) {
  const model = useRecordHeaderModel(props)

  const {
    record,
    projectName,
    currentUserId,
    currentUserName,
    workspaceId,
    embedded,
    blocks,
    partsStrip,
    notices,
    extensionActions,
    onExtensionAction,
    extensionError,
    canWrite,
    online,
    submitVariant,
    setSubmitOpen,
    setSignOpen,
    lockedAt,
    lifecycle,
    canEditTitle,
    showSubmit,
    stepCardOn,
    canSign,
  } = model

  const submitRecord = useSubmitRecord(record, () => setSubmitOpen(true))

  const submitInPhoneMenu = useSubmitInPhoneMenu()
  const checklist = usePhoneChecklist()

  // On a phone the checklist of steps says where the run stands.
  const stepsListed = Boolean(checklist?.open || checklist?.behindText)
  const fromPlugins = usePluginRecordActions()

  const submitInMenu: RecordAction[] =
    embedded && showSubmit && online && submitInPhoneMenu
      ? [
          {
            id: 'submit',
            label: t('projects.lifecycle.submitForReview'),
            icon: 'check',
            onSelect: submitRecord,
            phoneOnly: true,
          },
        ]
      : []

  const recordActions = [
    ...submitInMenu,
    ...recordHeaderActions(model),
    ...fromPlugins,
  ]

  const offered = useOfferRecordActions(recordActions, embedded)

  return (
    <div className="flex flex-col pb-1.5 pt-2 max-md:pt-1">
      {/* The title and the record's own actions share a line. Giving the
          actions a line of their own left a band of empty space above the
          properties and pushed the title down the page. */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 max-md:flex-nowrap max-md:items-center max-md:gap-x-0">
        <RecordHeaderIdentity
          record={record}
          embedded={embedded}
          canEditTitle={canEditTitle}
          lifecycle={lifecycle}
        />
        <RecordHeaderControls
          record={record}
          embedded={embedded}
          offered={offered}
          recordActions={recordActions}
          online={online}
          submitVariant={submitVariant}
          showSubmit={showSubmit}
          canSign={canSign}
          onSubmit={submitRecord}
          onSign={() => setSignOpen(true)}
          extensionActions={extensionActions}
          onExtensionAction={onExtensionAction}
        />
      </div>
      {/* Everything about the record except its title, its identifier and the
          state of its notebook lives in the inspector, where each fact is
          labelled. Print hides the inspector, so the printed page carries the
          whole record itself. */}
      <p
        className="mt-1 hidden text-caption text-fg-muted print:block"
        data-testid="record-provenance"
      >
        {t('notebook.notebookPage.printMeta', {
          kind: recordKindLabel(record.kind),
          status: statusLabel(experimentStatusVocabulary, record.status),
          lifecycle,
          project: projectName
            ? t('notebook.notebookPage.projectProjectname', { projectName })
            : '',
          created: formatDate(record.createdAt),
          updated: formatDate(record.updatedAt),
        })}
      </p>
      {extensionError ? (
        <p role="alert" className="mt-2 text-caption text-danger-text">
          {extensionError}
        </p>
      ) : null}
      {embedded ? (
        <SeriesBar recordId={record.id} placement="notebook" />
      ) : null}
      {notices}
      {partsStrip}
      {stepCardOn && !stepsListed ? (
        <CurrentStepCard
          recordId={record.id}
          startedAt={record.createdAt}
          blocks={blocks}
          canEdit={canWrite && !lockedAt && !record.archivedAt}
          returned={isReturnedStatus(record.kind, record.status)}
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
        />
      ) : null}
      {notebookHeaderDialogs(model)}
    </div>
  )
}

function notebookHeaderDialogs({
  record,
  projectId,
  currentUserId,
  currentUserName,
  workspaceId,
  blocks,
  historicalRevisionId,
  review,
  hasUnsavedWork,
  liveLockedAt,
  navigate,
  submitOpen,
  setSubmitOpen,
  duplicateOpen,
  setDuplicateOpen,
  labelOpen,
  setLabelOpen,
  shareOpen,
  setShareOpen,
  signOpen,
  setSignOpen,
  withdrawOpen,
  setWithdrawOpen,
  linkOpen,
  setLinkOpen,
  activeReview,
  reviewRevisionId,
  canSubmit,
  canWithdraw,
  linkRecords,
}: ReturnType<typeof useRecordHeaderModel>) {
  return (
    <>
      {canSubmit && submitOpen && projectId && currentUserId ? (
        <SubmitNotebookDialog
          open={submitOpen}
          onOpenChange={setSubmitOpen}
          recordId={record.id}
          projectId={projectId}
          reviewerUserId={currentUserId}
          workspaceId={workspaceId}
          record={record}
          blocks={blocks}
          hasUnsavedWork={hasUnsavedWork}
          archivedAt={record.archivedAt}
          lockedAt={liveLockedAt ?? record.lockedAt}
          activeReview={activeReview}
        />
      ) : null}
      {withdrawOpen && canWithdraw && review?.submission ? (
        <WithdrawReviewDialog
          open={withdrawOpen}
          onOpenChange={setWithdrawOpen}
          submission={review.submission}
        />
      ) : null}
      {shareOpen && projectId ? (
        <ShareWithClientDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          recordId={record.id}
        />
      ) : null}
      {labelOpen ? (
        <PrintLabelsDialog
          open
          onOpenChange={setLabelOpen}
          records={[
            {
              id: record.id,
              kind: record.kind,
              identifier: record.identifier,
              title: record.title,
              metadataVersion: record.metadataVersion,
              createdAt: record.createdAt,
              properties: record.properties,
              customFields: record.customFields ?? null,
            },
          ]}
          scope={t('library.bulk.labels.thisRecord')}
        />
      ) : null}
      {duplicateOpen && projectId && !historicalRevisionId ? (
        <DuplicateNotebookDialog
          open={duplicateOpen}
          onOpenChange={setDuplicateOpen}
          source={record}
          blocks={blocks}
          onDuplicated={(copy) => {
            void navigate({
              to: '/experiments/$expId/notebook',
              params: { expId: copy.id },
            })
          }}
        />
      ) : null}
      {linkOpen ? (
        <RecordPickerDialog
          open={linkOpen}
          onOpenChange={setLinkOpen}
          title={t('notebook.notebookPage.linkRecordsTitle')}
          allowed={['Sample', 'Material', 'Experiment']}
          multiple
          confirmLabel={(n) => t('notebook.notebookPage.linkN', { n })}
          onPick={(items) => linkRecords.mutate(items)}
        />
      ) : null}
      {signOpen && reviewRevisionId && currentUserId && currentUserName ? (
        <SignNotebookDialog
          open={signOpen}
          onOpenChange={setSignOpen}
          revisionId={reviewRevisionId}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
        />
      ) : null}
    </>
  )
}

export type NotebookTab =
  'notebook' | 'links' | 'sequences' | 'revisions' | 'signatures'

const NOTEBOOK_TABS: { id: NotebookTab; label: string }[] = [
  { id: 'notebook', label: t('notebook.notebookPage.ariaLabel') },
  { id: 'links', label: t('notebook.notebookPage.linksLabel') },
  { id: 'sequences', label: t('sequences.title') },
  { id: 'revisions', label: t('notebook.notebookPage.revisionsLabel') },
  { id: 'signatures', label: t('notebook.notebookPage.signaturesLabel') },
]

function RecordNotebookTabs({
  tab,
  onTab,
  linkCount,
  sequenceCount,
  revisionCount,
  signatureCount,
}: {
  tab: NotebookTab
  onTab: (t: NotebookTab) => void
  linkCount: number
  sequenceCount: number
  revisionCount: number
  signatureCount: number
}) {
  const counts: Record<NotebookTab, number | undefined> = {
    notebook: undefined,
    links: linkCount,
    sequences: sequenceCount || undefined,
    revisions: revisionCount,
    signatures: signatureCount,
  }

  return (
    <nav
      aria-label={t('notebook.notebookPage.notebookSectionsAriaLabel')}
      className="mt-1.5 flex gap-5 border-b border-border"
      data-print-hide
    >
      {NOTEBOOK_TABS.map((entry) => (
        <button
          key={entry.id}
          type="button"
          aria-current={tab === entry.id ? 'page' : undefined}
          onClick={() => onTab(entry.id)}
          className={
            tab === entry.id
              ? 'inline-flex h-9 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-link bg-transparent px-0.5 text-body font-medium text-fg'
              : 'inline-flex h-9 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 text-body font-medium text-fg-muted hover:text-fg'
          }
        >
          {entry.label}
          {counts[entry.id] != null ? (
            <span className="text-label font-normal text-fg-muted">
              {counts[entry.id]}
            </span>
          ) : null}
        </button>
      ))}
    </nav>
  )
}

export function RecordNotebookPanel({
  tab,
  links,
  revisions,
  signatures,
  signatureError,
  signaturesLoading,
  recordId,
  projectId,
  canWrite,
}: {
  recordId: string
  projectId: string | null
  canWrite: boolean
  tab: Exclude<NotebookTab, 'notebook'>
  links: NotebookLink[]
  revisions: RevisionWire[]
  signatures: SignatureWire[]
  signatureError: boolean
  signaturesLoading: boolean
}) {
  const names = useUserNames(
    [
      ...links.map((l) => l.createdByUserId ?? ''),
      ...revisions.map((r) => r.created_by_user_id),
    ].filter(Boolean),
  )

  const linkColumns = useMemo<RegistryColumn<NotebookLink>[]>(
    () => [
      {
        id: 'kind',
        header: t('notebook.notebookPage.kind'),
        meta: {
          headerClassName: 'pl-3!',
          cellClassName: 'capitalize pl-3!',
        },
        cell: ({ row }) => row.original.targetKind.replace(/_/g, ' '),
      },
      {
        id: 'identifier',
        header: t('notebook.notebookPage.identifier'),
        meta: { cellClassName: 'mono' },
        cell: ({ row }) => row.original.targetIdentifier,
      },
      {
        id: 'relation',
        header: t('notebook.notebookPage.relation'),
        meta: { cellClassName: 'text-fg-muted' },
        cell: ({ row }) => row.original.linkType,
      },
      {
        id: 'linked',
        header: t('notebook.notebookPage.linked'),
        meta: {
          headerClassName: 'pr-3!',
          cellClassName: 'pr-3! text-fg-muted',
        },
        cell: ({ row }) => formatDate(row.original.createdAt),
      },
    ],
    [],
  )

  if (tab === 'sequences') {
    return (
      <SequencePanel
        recordId={recordId}
        projectId={projectId}
        canEdit={canWrite}
      />
    )
  }

  if (tab === 'links') {
    return (
      <section
        aria-label={t('notebook.notebookPage.linksLabel')}
        className="py-4"
      >
        {links.length ? (
          <div className="overflow-hidden rounded-md border border-border">
            <RegistryGrid
              label={t('notebook.notebookPage.linkedRecordsLabel')}
              rows={links}
              columns={linkColumns}
              getRowId={(link) => link.id}
              selectable={false}
            />
          </div>
        ) : (
          <Muted>{t('notebook.notebookPage.nothingIsLinkedTo')}</Muted>
        )}
      </section>
    )
  }

  if (tab === 'signatures') {
    return (
      <SignaturesTable
        signatures={signatures}
        isLoading={signaturesLoading}
        isError={signatureError}
        revisionVersions={Object.fromEntries(
          revisions.map((revision) => [
            revision.id,
            revision.structure_version,
          ]),
        )}
      />
    )
  }

  return <RevisionsTable revisions={revisions} names={names} />
}

export { useRecordPanelData } from './-record-panel-data'

export function RevisionsTable({
  revisions,
  names,
}: {
  revisions: RevisionWire[]
  names: ReturnType<typeof useUserNames>
}) {
  const revisionColumns = useMemo<RegistryColumn<RevisionWire>[]>(
    () => [
      {
        id: 'revision',
        header: t('notebook.notebookPage.revision'),
        meta: { headerClassName: 'pl-3!', cellClassName: 'mono pl-3!' },
        cell: ({ row }) => `v${row.original.structure_version}`,
      },
      {
        id: 'reason',
        header: t('notebook.notebookPage.reason'),
        meta: { cellClassName: 'text-fg-muted' },
        cell: ({ row }) => row.original.reason,
      },
      {
        id: 'by',
        header: 'By',
        cell: ({ row }) => names.userLabel(row.original.created_by_user_id),
      },
      {
        id: 'when',
        header: t('notebook.notebookPage.when'),
        meta: {
          headerClassName: 'pr-3!',
          cellClassName: 'pr-3! text-fg-muted',
        },
        cell: ({ row }) => formatNotebookDateTime(row.original.created_at),
      },
    ],
    [names],
  )

  return (
    <section
      aria-label={t('notebook.notebookPage.revisionsLabel')}
      className="py-4"
    >
      {revisions.length ? (
        <div className="overflow-hidden rounded-md border border-border">
          <RegistryGrid
            label={t('notebook.notebookPage.revisionsLabel')}
            rows={revisions}
            columns={revisionColumns}
            getRowId={(revision) => revision.id}
            selectable={false}
          />
        </div>
      ) : (
        <Muted>{t('notebook.notebookPage.noRevisionsYet')}</Muted>
      )}
    </section>
  )
}

export function HistoricalEvidenceBanner({ recordId }: { recordId: string }) {
  return (
    <Card
      padding="sm"
      role="status"
      className="mb-3 flex flex-wrap items-center gap-2 bg-surface-muted/40 text-caption"
    >
      <span className="text-fg">
        {t('notebook.notebookPage.viewingSubmittedEvidenceThe')}
      </span>
      <Link
        to="/records/$recordId"
        params={{ recordId }}
        className="font-medium text-fg underline-offset-4 hover:underline"
      >
        {t('notebook.notebookPage.returnToWorkingNotebook')}
      </Link>
    </Card>
  )
}

function restoreErrorMessage(message: string): string {
  if (
    /row-level security|permission_denied|permission denied|42501/i.test(
      message,
    )
  )
    return t('notebook.notebookPage.youCanTRestore')

  if (/metadata version mismatch|stale/i.test(message))
    return t('notebook.notebookPage.thisNotebookChangedSince')

  return message || t('notebook.notebookPage.couldNotRestoreThe')
}

export function ArchivedBanner({
  projectId,
  projectArchived = false,
  onRestore,
}: {
  projectId?: string | null

  projectArchived?: boolean

  onRestore?: () => Promise<void>
}) {
  const [restoring, setRestoring] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function restore() {
    if (!onRestore) return
    setRestoring(true)
    setError(null)

    try {
      await onRestore()
    } catch (err) {
      setError(restoreErrorMessage(err instanceof Error ? err.message : ''))
    } finally {
      setRestoring(false)
    }
  }

  return (
    <Notice
      tone="warn"
      icon="archive"
      role="status"
      action={
        projectArchived && projectId ? (
          <Link
            to="/projects/$projectId/settings"
            params={{ projectId }}
            className="underline"
            data-print-hide
          >
            {t('notebook.notebookPage.openProjectSettings')}
          </Link>
        ) : onRestore ? (
          <Button
            type="button"
            variant="secondary"
            data-print-hide
            disabled={restoring}
            onClick={() => void restore()}
          >
            {restoring
              ? t('notebook.notebookPage.restoring')
              : t('notebook.notebookPage.restoreNotebook')}
          </Button>
        ) : undefined
      }
    >
      <span className="text-fg">
        {projectArchived
          ? t('notebook.notebookPage.thisNotebookIsRead')
          : t('notebook.notebookPage.thisNotebookIsArchived')}
      </span>
      {error ? (
        <span role="alert" className="block text-danger-text">
          {error}
        </span>
      ) : null}
    </Notice>
  )
}

export function LockedBanner({
  record,
  onAmended,
}: {
  record: {
    id?: string
    lockedAt: string | null
    lockedByRevisionId?: string | null
  }
  onAmended?: () => void
}) {
  const [amendOpen, setAmendOpen] = useState(false)

  return (
    <>
      <Notice
        role="status"
        icon="lock"
        title={t('notebook.notebookPage.scientificEvidenceIsFrozenTitle')}
        action={
          record.id && onAmended ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-print-hide
              onClick={() => setAmendOpen(true)}
            >
              {t('notebook.notebookPage.amend')}
            </Button>
          ) : null
        }
      >
        <span className="block text-fg-muted">
          {t('notebook.notebookPage.notebookSubmitted', {
            when: record.lockedAt
              ? ` ${formatNotebookDateTime(record.lockedAt)}`
              : '',
          })}
        </span>
      </Notice>
      {record.id && onAmended ? (
        <AmendNotebookDialog
          open={amendOpen}
          onOpenChange={setAmendOpen}
          recordId={record.id}
          onAmended={onAmended}
        />
      ) : null}
    </>
  )
}

export function NotebookCanvas({
  record,
  blocks,
  partId = null,
  isLoading,
  error,
  onRetry,
  client,
  queryClient,
  collaborationWorkspaceId,
  collaborationRole = 'viewer',
  outline,
  viewOnly = false,
  submittedRevisionId,
  partLocked = false,
  onCellSelectionChange,
  onUnsavedWorkChange,
}: {
  record: NotebookRecord
  blocks: NotebookBlockDomain[]

  partId?: string | null
  isLoading: boolean
  error: unknown
  onRetry: () => void

  client?: DataClient
  queryClient?: QueryClient

  collaborationWorkspaceId?: string

  collaborationRole?: string

  outline?: NotebookOutlineControls

  viewOnly?: boolean

  /** The submitted version this page is showing, when there is one. */
  submittedRevisionId?: string

  partLocked?: boolean

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void

  onUnsavedWorkChange?: (hasUnsavedWork: boolean) => void
}) {
  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton
            key={i}
            className="h-24 rounded-card border border-border bg-surface"
          />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <Notice
        role={undefined}
        tone="bad"
        action={
          <Button type="button" variant="secondary" onClick={onRetry}>
            {t('common.actions.tryAgain')}
          </Button>
        }
      >
        <span role="alert">{t('notebook.notebookPage.couldNotLoadThe')}</span>
      </Notice>
    )
  }

  if (
    record.archivedAt ||
    record.lockedAt ||
    !client ||
    !queryClient ||
    viewOnly
  ) {
    if (blocks.length === 0) return <EmptyNotebook record={record} />

    if ((record.archivedAt || record.lockedAt) && client && queryClient) {
      return (
        <LockedNotebook
          record={record}
          blocks={blocks}
          client={client}
          collaborationWorkspaceId={collaborationWorkspaceId}
          collaborationRole={collaborationRole}
          onCellSelectionChange={onCellSelectionChange}
        />
      )
    }

    const readOnlyDocument = (
      <RoutedNotebookDocument
        record={record}
        blocks={blocks}
        readOnly
        partLocked={partLocked}
        collaborationWorkspaceId={collaborationWorkspaceId}
        onSaveBlock={async () => ({ ok: true })}
        onInsertBlock={async () => undefined}
        onDuplicateBlock={async () => undefined}
        onDeleteBlock={async () => undefined}
        collaborationRole={collaborationRole}
        onCellSelectionChange={onCellSelectionChange}
      />
    )

    return submittedRevisionId ? (
      <SubmittedNumbers revisionId={submittedRevisionId}>
        {readOnlyDocument}
      </SubmittedNumbers>
    ) : (
      readOnlyDocument
    )
  }

  return (
    <EditableNotebook
      record={record}
      blocks={blocks}
      partId={partId}
      client={client}
      queryClient={queryClient}
      collaborationWorkspaceId={collaborationWorkspaceId}
      collaborationRole={collaborationRole}
      outline={outline}
      onCellSelectionChange={onCellSelectionChange}
      onUnsavedWorkChange={onUnsavedWorkChange}
    />
  )
}

function useEditableNotebook({
  record,
  blocks,
  partId = null,
  client,
  queryClient,
  collaborationWorkspaceId,
  collaborationRole = 'viewer',
  outline,
  onUnsavedWorkChange,
  onCellSelectionChange,
}: {
  record: NotebookRecord
  blocks: NotebookBlockDomain[]

  partId?: string | null
  client: DataClient
  queryClient: QueryClient

  collaborationWorkspaceId?: string

  collaborationRole?: string

  outline?: NotebookOutlineControls

  onUnsavedWorkChange?: (hasUnsavedWork: boolean) => void

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  const blocksKey = notebookQueryKeys.blocks(record.id)
  const recordKey = notebookQueryKeys.record(record.id)
  const liveStatus = useLiveStatus()
  const offline = liveStatus.status === 'offline'
  const offlineEdits = useOfflineEdits()

  const shownBlocks = useMemo(
    () => overlayQueuedBlocks(blocks, offlineEdits.edits),
    [blocks, offlineEdits.edits],
  )

  const [hasUnsavedWork, setHasUnsavedWork] = useState(false)
  const [embedOpen, setEmbedOpen] = useState(false)

  const [embedAfterBlockId, setEmbedAfterBlockId] = useState<
    string | undefined
  >()

  const [embedInstanceId, setEmbedInstanceId] = useState('')

  const embedCandidates = useQuery({
    queryKey: ['sheet-instances', 'embed-picker', record.id],
    queryFn: () => fetchSheetInstances(sheetInstanceDataClient),
    enabled: embedOpen,
  })

  const blocker = useBlocker({
    shouldBlockFn: () => hasUnsavedWork,
    enableBeforeUnload: false,
    withResolver: true,
  })

  const proceedRef = useRef<(() => void) | null>(null)
  const resetRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (blocker.status === 'blocked') {
      proceedRef.current = blocker.proceed
      resetRef.current = blocker.reset
    } else {
      proceedRef.current = null
      resetRef.current = null
    }
  }, [blocker])

  function setRecordStructureVersion(next: number) {
    queryClient.setQueryData<NotebookRecord | null>(recordKey, (prev) =>
      prev ? { ...prev, structureVersion: next } : prev,
    )
  }

  function upsertBlock(block: NotebookBlockDomain) {
    queryClient.setQueryData<NotebookBlockDomain[]>(blocksKey, (prev) => {
      if (!prev) return [block]
      const without = prev.filter((b) => b.id !== block.id)
      const next = [...without, block]
      next.sort((a, b) => a.order - b.order)

      return next
    })
  }

  function removeBlock(blockId: string) {
    queryClient.setQueryData<NotebookBlockDomain[]>(blocksKey, (prev) =>
      prev ? prev.filter((b) => b.id !== blockId) : prev,
    )
  }

  function reorderBlocks(order: Array<{ id: string; order: number }>) {
    queryClient.setQueryData<NotebookBlockDomain[]>(blocksKey, (prev) => {
      if (!prev) return prev
      const byId = new Map(prev.map((b) => [b.id, b]))
      const next: NotebookBlockDomain[] = []

      for (const entry of order) {
        const block = byId.get(entry.id)

        if (!block) continue
        next.push({ ...block, order: entry.order })
      }

      next.sort((a, b) => a.order - b.order)

      return next
    })
  }

  async function refreshStructure() {
    await Promise.all([
      queryClient.refetchQueries({ queryKey: blocksKey }),
      queryClient.refetchQueries({ queryKey: recordKey }),
    ])
  }

  async function placeInPart<
    T extends { block: NotebookBlockDomain; structureVersion: number },
  >(inserted: T): Promise<T> {
    if (!partId || inserted.block.partId === partId) return inserted
    const placed = await setBlockPart(client, inserted.block.id, partId)

    return {
      ...inserted,
      structureVersion: placed.structure_version ?? inserted.structureVersion,
      block: {
        ...inserted.block,
        partId,
        order: placed.order,
        version: placed.version ?? inserted.block.version,
      },
    }
  }

  const insertMutation = useMutation({
    scope: NOTEBOOK_STRUCTURE_SCOPE,
    mutationFn: async ({
      type,
      afterBlockId,
      options,
    }: {
      type: string
      afterBlockId?: string
      options?: {
        datasetSchemaId?: string
        instanceId?: string
        payload?: NotebookBlockDomain['payload']
      }
    }) => {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)

      if (type === 'sheet' || type === 'sheet_shared') {
        return placeInPart(
          await insertSheetInstanceBlock(client, {
            recordId: record.id,
            afterBlockId,
            expectedStructureVersion:
              current?.structureVersion ?? record.structureVersion,
            instanceId: options?.instanceId,
          }),
        )
      }

      const payload = pipelineJsonObjectSchema.parse(
        options?.payload ?? defaultPayloadFor(type),
      )

      const inserted = await insertBlock(client, {
        recordId: record.id,
        type,
        payload,
        afterBlockId,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })

      return placeInPart(inserted)
    },
    onSuccess: (res) => {
      upsertBlock(res.block)
      setRecordStructureVersion(res.structureVersion)
    },
    onError: async (error) => {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        await refreshStructure()
      }
    },
  })

  const duplicateMutation = useMutation({
    scope: NOTEBOOK_STRUCTURE_SCOPE,
    mutationFn: async (block: NotebookBlockDomain) => {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)

      return duplicateBlock(client, {
        block,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })
    },
    onSuccess: (res) => {
      upsertBlock(res.block)
      setRecordStructureVersion(res.structureVersion)
    },
    onError: async (error) => {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        await refreshStructure()
      }
    },
  })

  const deleteMutation = useMutation({
    scope: NOTEBOOK_STRUCTURE_SCOPE,
    mutationFn: async (block: NotebookBlockDomain) => {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)

      return deleteBlock(client, {
        blockId: block.id,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })
    },
    onSuccess: (res, vars) => {
      removeBlock(vars.id)
      setRecordStructureVersion(res.structureVersion)
    },
    onError: async (error) => {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        await refreshStructure()
      }
    },
  })

  const undoDeleteMutation = useMutation({
    scope: NOTEBOOK_STRUCTURE_SCOPE,
    mutationFn: async ({
      type,
      payload,
      destination,
    }: {
      type: string
      payload: NotebookBlockDomain['payload']
      destination: {
        afterBlockId: string | null
        beforeBlockId: string | null
      }
    }) => {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)

      const inserted = await insertBlock(client, {
        recordId: record.id,
        type,
        payload,
        afterBlockId: destination.afterBlockId ?? undefined,
        beforeBlockId: destination.beforeBlockId ?? undefined,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })

      return { ...inserted, order: inserted.order ?? null }
    },
    onSuccess: (res) => {
      upsertBlock(res.block)

      if (res.order) reorderBlocks(res.order)
      setRecordStructureVersion(res.structureVersion)
    },
    onError: async (error) => {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        await refreshStructure()
      }
    },
  })

  const moveMutation = useMutation({
    scope: NOTEBOOK_STRUCTURE_SCOPE,
    mutationFn: async ({
      block,
      destination,
    }: {
      block: NotebookBlockDomain
      destination: { afterBlockId: string | null; beforeBlockId: string | null }
    }) => {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)

      return moveBlock(client, {
        blockId: block.id,
        afterBlockId: destination.afterBlockId,
        beforeBlockId: destination.beforeBlockId,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })
    },
    onSuccess: (res) => {
      reorderBlocks(res.order)
      setRecordStructureVersion(res.structureVersion)
    },
    onError: async (error) => {
      if (error instanceof DataClientError && error.code === 'stale_version') {
        await refreshStructure()
      }
    },
  })

  async function handleSave(
    block: NotebookBlockDomain,
    payload: NotebookBlockDomain['payload'],
  ): Promise<SaveResult<NotebookBlockDomain['payload']>> {
    const cached =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const current = cached.find((b) => b.id === block.id) ?? block

    const keepOnDevice = async (): Promise<SaveResult<
      NotebookBlockDomain['payload']
    > | null> => {
      if (!offlineEdits.canQueue || !canEditBlockOffline(current.type)) {
        return null
      }

      const checked = validateBlock({
        type: current.type,
        payload,
        payloadSchemaVersion: current.payloadSchemaVersion,
      })

      if (!checked.ok) {
        return {
          ok: false,
          kind: 'validation',
          message: checked.errors.map((e) => e.message).join('; '),
        }
      }

      if (await offlineEdits.queueBlockPayload(current, payload)) {
        void requestBackgroundSync()

        return { ok: true }
      }

      return null
    }

    if (
      offline ||
      (typeof navigator !== 'undefined' && !navigator.onLine) ||
      offlineEdits.isUnsynced(blockEditTargetKey(current.id))
    ) {
      const kept = await keepOnDevice()

      if (kept) return kept
    }

    const result = validateBlock({
      type: current.type,
      payload,
      payloadSchemaVersion: current.payloadSchemaVersion,
    })

    if (!result.ok) {
      return {
        ok: false,
        kind: 'validation',
        message: result.errors.map((e) => e.message).join('; '),
      }
    }

    try {
      const updated = await updateBlockPayload(client, {
        blockId: current.id,
        payload,
        expectedVersion: current.version,
        payloadSchemaVersion: current.payloadSchemaVersion,
      })

      upsertBlock({ ...current, ...updated })

      return { ok: true }
    } catch (err) {
      if (err instanceof DataClientError && err.code === 'stale_version') {
        await queryClient.refetchQueries({ queryKey: blocksKey })

        const refreshed =
          queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? []

        const serverBlock = refreshed.find((b) => b.id === block.id)

        return {
          ok: false,
          kind: 'conflict',
          message: t('notebook.notebookPage.message'),
          serverValue: serverBlock?.payload ?? block.payload,
        }
      }

      if (
        err instanceof DataClientError &&
        (err.code === 'validation_error' || err.status === 400)
      ) {
        return { ok: false, kind: 'validation', message: err.message }
      }

      if (!(err instanceof DataClientError)) {
        const kept = await keepOnDevice()

        if (kept?.ok) return kept
      }

      return {
        ok: false,
        kind: 'transient',
        message:
          err instanceof Error
            ? err.message
            : t('notebook.notebookPage.couldNotSaveTheMessage'),
      }
    }
  }

  async function handleInsert(
    type: string,
    afterBlockId?: string,
    options?: {
      datasetSchemaId?: string
      instanceId?: string
      payload?: NotebookBlockDomain['payload']
    },
  ) {
    if (type === 'sheet_shared' && !options?.instanceId) {
      setEmbedAfterBlockId(afterBlockId)
      setEmbedInstanceId('')
      setEmbedOpen(true)

      return undefined
    }

    const res = await insertMutation.mutateAsync({
      type,
      afterBlockId,
      options,
    })

    return res.block.id
  }

  async function handleMakeSheet(
    block: NotebookBlockDomain,
    request: MakeSheetRequest,
  ) {
    if (!collaborationWorkspaceId) {
      throw new Error(t('notebook.notebookPage.noWorkspaceForSheet'))
    }

    const instance = await createSheetFromWorksheet({
      workspaceId: collaborationWorkspaceId,
      projectId: record.projectId,
      notebookRecordId: record.id,
      name: request.name,
      description: request.description,
      made: request.made,
    })

    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['sheet-instances', 'embed-picker'],
      }),
      queryClient.invalidateQueries({
        queryKey: ['ui-port', 'project-sheets', record.projectId, 'active'],
        exact: true,
      }),
    ])

    await handleInsert('sheet', block.id, { instanceId: instance.id })
  }

  async function handlePinProtocol(
    block: NotebookBlockDomain,
    protocolRecordId: string,
  ) {
    const currentRecord =
      queryClient.getQueryData<NotebookRecord | null>(recordKey) ?? record

    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    await pinProtocolReference(client, {
      blockId: currentBlock.id,
      protocolRecordId,
      expectedBlockVersion: currentBlock.version,
      expectedStructureVersion: currentRecord.structureVersion,
    })
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: blocksKey }),
      queryClient.invalidateQueries({ queryKey: recordKey }),
      queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.links(record.id),
      }),
    ])
  }

  async function handleAttachFile(block: NotebookBlockDomain, file: File) {
    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    try {
      await attachFileToBlock(client, {
        blockId: currentBlock.id,
        expectedBlockVersion: currentBlock.version,
        projectId: record.projectId ?? '',
        file,
      })
    } catch (cause) {
      if (cause instanceof AttachFileError) throw cause
      throw new AttachFileError(
        cause instanceof Error
          ? cause.message
          : t('notebook.notebookPage.couldNotAttachThe'),
        'server_error',
      )
    }

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: blocksKey }),
      queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.links(record.id),
      }),
    ])
  }

  async function handleFreezeChart(block: NotebookBlockDomain) {
    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    await freezeChart(client, {
      blockId: currentBlock.id,
      expectedVersion: currentBlock.version,
    })
    await queryClient.invalidateQueries({ queryKey: blocksKey })
  }

  async function handleUnfreezeChart(block: NotebookBlockDomain) {
    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    await unfreezeChart(client, {
      blockId: currentBlock.id,
      expectedVersion: currentBlock.version,
    })
    await queryClient.invalidateQueries({ queryKey: blocksKey })
  }

  async function handleFreezeAnalysis(block: NotebookBlockDomain) {
    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    await freezeAnalysisBlock(client, {
      blockId: currentBlock.id,
      expectedVersion: currentBlock.version,
    })
    await queryClient.invalidateQueries({ queryKey: blocksKey })
  }

  async function handleUnfreezeAnalysis(block: NotebookBlockDomain) {
    const currentBlocks =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    const currentBlock =
      currentBlocks.find((item) => item.id === block.id) ?? block

    await unfreezeAnalysisBlock(client, {
      blockId: currentBlock.id,
      expectedVersion: currentBlock.version,
    })
    await queryClient.invalidateQueries({ queryKey: blocksKey })
  }

  async function handleDuplicate(block: NotebookBlockDomain) {
    const duplicated = await duplicateMutation.mutateAsync(block)

    return duplicated.block.id
  }

  async function handleDelete(block: NotebookBlockDomain) {
    await deleteMutation.mutateAsync(block)
  }

  async function handleReplaceBlock(
    block: NotebookBlockDomain,
    type: string,
    options?: {
      datasetSchemaId?: string
      payload?: NotebookBlockDomain['payload']
    },
  ): Promise<string | undefined> {
    const newId = await handleInsert(type, block.id, options)
    await deleteMutation.mutateAsync(block)

    return newId
  }

  async function handleUndoDelete(
    type: string,
    payload: NotebookBlockDomain['payload'],
    destination: {
      afterBlockId: string | null
      beforeBlockId: string | null
    },
  ) {
    const restored = await undoDeleteMutation.mutateAsync({
      type,
      payload,
      destination,
    })

    return { id: restored.block.id, moved: true }
  }

  async function handleMove(
    block: NotebookBlockDomain,
    destination: { afterBlockId: string | null; beforeBlockId: string | null },
  ) {
    await moveMutation.mutateAsync({ block, destination })
  }

  async function handleAddSteps(steps: string[]) {
    const existing =
      queryClient.getQueryData<NotebookBlockDomain[]>(blocksKey) ?? blocks

    let stepNumber = existing.filter((b) => b.type === 'procedure_step').length
    let afterBlockId = existing.at(-1)?.id

    for (const text of steps) {
      const current = queryClient.getQueryData<NotebookRecord | null>(recordKey)
      stepNumber += 1

      const res = await insertBlock(client, {
        recordId: record.id,
        type: 'procedure_step',
        payload: { text, stepNumber },
        afterBlockId,
        expectedStructureVersion:
          current?.structureVersion ?? record.structureVersion,
      })

      upsertBlock(res.block)
      setRecordStructureVersion(res.structureVersion)
      afterBlockId = res.block.id
    }
  }

  return {
    record,
    shownBlocks,
    offline,
    outline,
    collaborationWorkspaceId,
    collaborationRole,
    onCellSelectionChange,
    onUnsavedWorkChange,
    setHasUnsavedWork,
    handleAddSteps,
    handleSave,
    handleInsert,
    handlePinProtocol,
    handleAttachFile,
    handleMakeSheet,
    handleFreezeChart,
    handleUnfreezeChart,
    handleFreezeAnalysis,
    handleUnfreezeAnalysis,
    handleDuplicate,
    handleDelete,
    handleUndoDelete,
    handleMove,
    handleReplaceBlock,
    embedOpen,
    setEmbedOpen,
    embedInstanceId,
    setEmbedInstanceId,
    embedCandidates,
    insertMutation,
    embedAfterBlockId,
  }
}

function EditableNotebook(props: Parameters<typeof useEditableNotebook>[0]) {
  const {
    record,
    shownBlocks,
    offline,
    outline,
    collaborationWorkspaceId,
    collaborationRole,
    onCellSelectionChange,
    onUnsavedWorkChange,
    setHasUnsavedWork,
    handleAddSteps,
    handleSave,
    handleInsert,
    handlePinProtocol,
    handleAttachFile,
    handleMakeSheet,
    handleFreezeChart,
    handleUnfreezeChart,
    handleFreezeAnalysis,
    handleUnfreezeAnalysis,
    handleDuplicate,
    handleDelete,
    handleUndoDelete,
    handleMove,
    handleReplaceBlock,
    embedOpen,
    setEmbedOpen,
    embedInstanceId,
    setEmbedInstanceId,
    embedCandidates,
    insertMutation,
    embedAfterBlockId,
  } = useEditableNotebook(props)

  const latestUnsavedWorkChange = useRef(onUnsavedWorkChange)

  useEffect(() => {
    latestUnsavedWorkChange.current = onUnsavedWorkChange
  }, [onUnsavedWorkChange])

  const handleUnsavedWorkChange = useCallback(
    (value: boolean) => {
      setHasUnsavedWork(value)
      latestUnsavedWorkChange.current?.(value)
    },
    [setHasUnsavedWork],
  )

  return (
    <>
      {record.kind === 'protocol_template' ? (
        <div className="flex justify-end pb-2">
          <DraftStepsButton
            recordId={record.id}
            title={record.title}
            onAdd={handleAddSteps}
          />
        </div>
      ) : null}
      <RoutedNotebookDocument
        record={record}
        blocks={shownBlocks}
        onSaveBlock={handleSave}
        offline={offline}
        onUnsavedWorkChange={handleUnsavedWorkChange}
        onInsertBlock={handleInsert}
        onPinProtocol={handlePinProtocol}
        onAttachFile={handleAttachFile}
        onMakeSheet={handleMakeSheet}
        onFreezeChart={handleFreezeChart}
        onUnfreezeChart={handleUnfreezeChart}
        onFreezeAnalysis={handleFreezeAnalysis}
        onUnfreezeAnalysis={handleUnfreezeAnalysis}
        onDuplicateBlock={handleDuplicate}
        onDeleteBlock={handleDelete}
        onUndoDelete={handleUndoDelete}
        onMoveBlock={handleMove}
        onReplaceBlock={handleReplaceBlock}
        collaborationWorkspaceId={collaborationWorkspaceId}
        collaborationRole={collaborationRole}
        collapsedSections={outline?.collapsedSections}
        onToggleSection={outline?.onToggleSection}
        onCellSelectionChange={onCellSelectionChange}
      />
      <Dialog open={embedOpen} onOpenChange={setEmbedOpen}>
        <DialogContent>
          <DialogHeader
            title={t('notebook.notebookPage.linkAnExistingSheetTitle')}
            description={t(
              'notebook.notebookPage.thisNotebookWillShowDescription',
            )}
          />
          <Field label={t('notebook.notebookPage.sheetLabel')}>
            <Select
              id="link-sheet-instance"
              value={embedInstanceId}
              onChange={(event) => setEmbedInstanceId(event.target.value)}
            >
              <option value="">
                {t('notebook.notebookPage.selectASheet')}
              </option>
              {(embedCandidates.data ?? [])
                .filter((instance) => instance.lifecycle === 'active')
                .map((instance) => (
                  <option key={instance.id} value={instance.id}>
                    {instance.name}
                    {instance.sourceDefinitionVersionId
                      ? t('notebook.notebookPage.fromASheetDefinition')
                      : t('notebook.notebookPage.adHocSheet')}
                  </option>
                ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setEmbedOpen(false)}
            >
              {t('common.actions.cancel')}
            </Button>
            <Button
              type="button"
              disabled={!embedInstanceId || insertMutation.isPending}
              onClick={() => {
                void handleInsert('sheet_shared', embedAfterBlockId, {
                  instanceId: embedInstanceId,
                }).then(() => setEmbedOpen(false))
              }}
            >
              {t('notebook.notebookPage.linkSheet')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Gives the analyses below the numbers stored for the submitted version. */
function SubmittedNumbers({
  revisionId,
  children,
}: {
  revisionId: string
  children: React.ReactNode
}) {
  const recorded = useRecordedAnalyses(revisionId)

  return (
    <RecordedAnalysesContext.Provider value={recorded}>
      {children}
    </RecordedAnalysesContext.Provider>
  )
}

function HistoricalNotebookCanvas({
  record,
  revisionId,
  client,
}: {
  record: NotebookRecord
  revisionId: string
  client: DataClient
}) {
  const revision = useQuery({
    queryKey: notebookQueryKeys.revision(revisionId),
    queryFn: () => fetchRevision(client, revisionId),
  })

  const storedEvidence = useQuery({
    queryKey: ['revision-sheet-evidence-rows', revisionId],
    queryFn: () => fetchRevisionSheetEvidence(client, revisionId),
  })

  const recorded = useRecordedAnalyses(revisionId)

  if (revision.isLoading) {
    return (
      <div className="space-y-3" aria-busy="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton
            key={i}
            className="h-24 rounded-card border border-border bg-surface"
          />
        ))}
      </div>
    )
  }

  if (revision.error || !revision.data) {
    return (
      <Notice tone="bad">{t('notebook.notebookPage.couldNotLoadThe2')}</Notice>
    )
  }

  const frozenSheetEvidence = storedEvidence.data?.length
    ? sheetEvidenceFromRevisionRows(storedEvidence.data)
    : sheetEvidenceFromEnvelope(toCanonicalEnvelope(revision.data))

  return (
    <RecordedAnalysesContext.Provider value={recorded}>
      <RoutedNotebookDocument
        record={record}
        blocks={blocksFromRevision(revision.data)}
        readOnly
        frozenSheetEvidence={frozenSheetEvidence}
        actionBlockContext={{
          revisionId: revision.data.id,
          supersededByRevisionId:
            revision.data.superseded_by_revision_id ?? null,
        }}
        onSaveBlock={async () => ({ ok: true })}
        onInsertBlock={async () => undefined}
        onDuplicateBlock={async () => undefined}
        onDeleteBlock={async () => undefined}
      />
    </RecordedAnalysesContext.Provider>
  )
}

function LockedNotebook({
  record,
  blocks,
  client,
  collaborationWorkspaceId,
  collaborationRole = 'viewer',
  onCellSelectionChange,
}: {
  record: NotebookRecord
  blocks: NotebookBlockDomain[]
  client: DataClient

  collaborationWorkspaceId?: string

  collaborationRole?: string

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  const revision = useQuery({
    queryKey: ['revision-sheet-evidence', record.id, record.lockedByRevisionId],
    queryFn: () =>
      record.lockedByRevisionId
        ? fetchRevision(client, record.lockedByRevisionId)
        : fetchLatestRevisionForRecord(client, record.id),
  })

  const revisionId = revision.data?.id ?? record.lockedByRevisionId

  const storedEvidence = useQuery({
    queryKey: ['revision-sheet-evidence-rows', revisionId],
    enabled: Boolean(revisionId),
    queryFn: () => fetchRevisionSheetEvidence(client, revisionId!),
  })

  const frozenSheetEvidence = storedEvidence.data?.length
    ? sheetEvidenceFromRevisionRows(storedEvidence.data)
    : sheetEvidenceFromEnvelope(
        revision.data ? toCanonicalEnvelope(revision.data) : null,
      )

  const recorded = useRecordedAnalyses(revisionId ?? undefined)

  return (
    <RecordedAnalysesContext.Provider value={recorded}>
      <RoutedNotebookDocument
        record={record}
        blocks={blocks}
        readOnly
        frozenSheetEvidence={frozenSheetEvidence}
        onSaveBlock={async () => ({ ok: true })}
        onInsertBlock={async () => undefined}
        onDuplicateBlock={async () => undefined}
        onDeleteBlock={async () => undefined}
        collaborationWorkspaceId={collaborationWorkspaceId}
        collaborationRole={collaborationRole}
        onCellSelectionChange={onCellSelectionChange}
      />
    </RecordedAnalysesContext.Provider>
  )
}

export function EmptyNotebook({ record }: { record: NotebookRecord }) {
  return (
    <Card
      padding="lg"
      className="border-dashed bg-surface-muted/20 py-8 text-center"
    >
      <SectionHeading>
        {t('notebook.notebookPage.thisNotebookIsReady')}
      </SectionHeading>
      <p className="mx-auto mt-2 max-w-md text-prose text-fg-muted">
        {rich('notebook.notebookPage.hasNoContentYet', {
          kind: recordKindLabel(record.kind),
          identifier: record.identifier,
          id: (text) => <span className="font-mono">{text}</span>,
        })}
      </p>
    </Card>
  )
}

export function NotebookSkeleton() {
  return (
    <div aria-busy="true">
      <RecordBodySkeleton />
    </div>
  )
}

export function NotebookErrorState({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  const message =
    error instanceof DataClientError && error.code === 'permission_denied'
      ? t('notebook.notebookPage.youDoNotHave2')
      : t('notebook.notebookPage.couldNotLoadThe3')

  return (
    <div className="space-y-2">
      <p role="alert" className="text-prose text-danger-text">
        {message}
      </p>
      <Button type="button" variant="secondary" onClick={onRetry}>
        {t('common.actions.tryAgain')}
      </Button>
    </div>
  )
}

export function NotebookUnavailableState() {
  return (
    <Card padding="lg" tone="muted" className="max-w-md space-y-3">
      <div className="flex items-center gap-2 text-fg-muted">
        <Icon name="fileWarning" className="size-4" aria-hidden="true" />
        <SectionHeading>
          {t('notebook.notebookPage.notebookUnavailableLabel')}
        </SectionHeading>
      </div>
      <p className="text-prose text-fg-muted">
        {t('notebook.notebookPage.theNotebookMayHave')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          nativeButton={false}
          render={<Link to="/projects" role="link" />}
        >
          {t('notebook.notebookPage.allProjects')}
        </Button>
      </div>
    </Card>
  )
}

export function PermissionRestrictedState() {
  return (
    <Card padding="lg" tone="muted" className="max-w-md space-y-3">
      <div className="flex items-center gap-2 text-fg-muted">
        <Icon name="lock" className="size-4" aria-hidden="true" />
        <SectionHeading>
          {t('notebook.notebookPage.permissionRestricted')}
        </SectionHeading>
      </div>
      <p className="text-prose text-fg-muted">
        {t('notebook.notebookPage.youDoNotHave')}
      </p>
    </Card>
  )
}

const filePayloadSchema = z.object({
  displayName: z.string().optional(),
  mediaType: z.string().optional(),
  byteSize: z.number().optional(),
  fileRecordId: z.string().optional(),
})

function fileItemsFromBlocks(
  blocks: NotebookBlockDomain[],
  options: { includeDownloadHref?: boolean } = {},
): {
  id: string
  name: string
  meta: string
  size: string
  mediaType: string
  href?: string
}[] {
  const includeDownloadHref = options.includeDownloadHref ?? true

  return blocks.map((b) => {
    const payload = filePayloadSchema.safeParse(b.payload)
    const p = payload.success ? payload.data : {}

    const displayName = p.displayName ?? t('notebook.notebookPage.file')

    const mediaType = p.mediaType ?? ''

    const byteSize = p.byteSize ?? 0

    const fileRecordId = p.fileRecordId ?? ''

    return {
      id: b.id,
      name: displayName,
      meta: mediaType || 'unknown',
      mediaType,
      size: formatFileSize(byteSize),
      href:
        includeDownloadHref && fileRecordId
          ? `/api/files/${fileRecordId}/download`
          : undefined,
    }
  })
}

function initialsOf(name: string): string {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
}

function contributorsFromActivity(
  activity: RecordActivityItem[],
  authorUserId: string | null | undefined,
  nameOf: (userId: string) => string | null,
  currentUserId: string | null | undefined,
): { id: string; name: string; initials?: string }[] {
  const seen = new Set<string>()
  const contributors: { id: string; name: string; initials?: string }[] = []

  const authorName = authorUserId ? nameOf(authorUserId) : null

  if (authorUserId && authorName) {
    contributors.push({
      id: authorUserId,
      name: authorName,
      initials: initialsOf(authorName),
    })
    seen.add(authorUserId)
  }

  for (const event of activity) {
    const actorId = event.actorUserId ?? 'unknown'

    if (seen.has(actorId)) continue
    seen.add(actorId)
    const isSelf = currentUserId != null && actorId === currentUserId
    const actorName = nameOf(actorId)
    contributors.push({
      id: actorId,
      name: isSelf
        ? t('notebook.notebookPage.you')
        : (actorName ?? t('notebook.notebookPage.aCollaborator')),
      initials: isSelf ? 'Y' : actorName ? initialsOf(actorName) : '••',
    })
  }

  return contributors
}

const LINK_KIND_LABELS = new Map<string, string>([
  ['sample', t('notebook.notebookPage.samples')],
  ['material', t('notebook.notebookPage.materials')],
  ['protocol_template', t('notebook.notebookPage.protocols')],
  ['dataset', t('notebook.notebookPage.datasetsPlural')],
  ['analysis', t('notebook.notebookPage.analysesPlural')],
  ['experiment', t('notebook.notebookPage.experiments')],
  ['report', t('notebook.notebookPage.reports')],
])

function namedSectionsOfTemplate(
  configuration: NotebookTemplateConfiguration | undefined,
): string[] {
  if (!configuration) return []
  const labels: string[] = []

  for (const placement of configuration.placements) {
    if (placement.kind === 'section_placeholder') labels.push(placement.label)
    else if (placement.kind === 'sheet' && placement.title)
      labels.push(placement.title)
  }

  return [...new Set(labels)]
}

function linkCountsByKind(
  links: NotebookLink[],
): { label: string; count: number; kind: string }[] {
  const counts = new Map<string, number>()

  for (const link of links) {
    const kind = link.targetKind
    counts.set(kind, (counts.get(kind) ?? 0) + 1)
  }

  return Array.from(counts.entries()).map(([kind, count]) => ({
    label: LINK_KIND_LABELS.get(kind) ?? `${recordKindLabel(kind)}s`,
    count,
    kind,
  }))
}

function NotebookTemplateVersionLabel({ versionId }: { versionId: string }) {
  const version = useQuery({
    queryKey: ['notebook-template-version', versionId],
    retry: 1,
    queryFn: () =>
      fetchNotebookTemplateVersion(versionId, notebookTemplateDataClient),
  })

  const template = useQuery({
    queryKey: ['notebook-template', version.data?.templateId],
    enabled: Boolean(version.data?.templateId),

    retry: 1,
    queryFn: () =>
      fetchNotebookTemplate(
        version.data!.templateId,
        notebookTemplateDataClient,
      ),
  })

  if (version.isLoading || template.isLoading) {
    return (
      <span className="text-caption text-fg-muted" role="status">
        {t('notebook.notebookPage.loadingTemplate')}
      </span>
    )
  }

  if (!version.data) {
    return (
      <span className="text-caption">
        {t('notebook.notebookPage.notebookTemplate')}
      </span>
    )
  }

  const name =
    template.data?.name ?? t('notebook.notebookPage.notebookTemplate')

  return (
    <span className="inline-flex min-w-0 flex-col items-start gap-1 text-caption">
      <span className="max-w-full">
        {t('notebook.notebookPage.nameVersionVersion', {
          name,
          version: version.data.version,
        })}
      </span>
    </span>
  )
}

function NotebookTagsEditor({ record }: { record: NotebookRecord }) {
  const queryClient = useQueryClient()
  const [tags, setTags] = useState(() => record.tags)
  const [draft, setDraft] = useState('')

  const save = useMutation({
    mutationFn: (next: string[]) =>
      updateExperimentMetadata(notebookDataClient, {
        recordId: record.id,
        title: record.title,
        tags: next,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: notebookQueryKeys.record(record.id),
      })
    },
  })

  const commit = (next: string[]) => {
    setTags(next)
    save.mutate(next)
  }

  const add = () => {
    const have = new Set(tags)

    const typed = draft
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag && !have.has(tag))

    setDraft('')

    if (typed.length > 0) commit([...tags, ...typed])
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <Chip
          key={tag}
          variant="remove"
          removeLabel={t('notebook.notebookPage.removeTag', { tag })}
          onRemove={() => commit(tags.filter((other) => other !== tag))}
        >
          {tag}
        </Chip>
      ))}
      <Input
        value={draft}
        className="h-7 min-w-28 flex-1"
        placeholder={t('notebook.notebookPage.addTag')}
        aria-label={t('notebook.notebookPage.notebookTagsAriaLabel')}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault()
            add()
          }
        }}
        onBlur={add}
      />
    </div>
  )
}

function useNotebookInspectorModel({
  record,
  projectName,
  currentUserId,
  currentUserName,
  workspaceId,
  links,
  linksLoading,
  blocks,
  actionContext,
  requiredSectionLabels = [],
  activity,
  defaultTab,
  canEditMetadata = false,
  reviewActivity = 'none',
  isHistorical = false,
  revisionEvidence,
  commentsRevisionId,
  outlineControls,
  partsOutline,
  partsAction,
  cell = null,
  unsynced = null,

  extensionPanels = [],
  headerSays = false,
}: {
  headerSays?: boolean
  record: NotebookRecord
  projectName?: string | null
  currentUserId?: string | null
  currentUserName?: string

  workspaceId?: string
  links: NotebookLink[]
  linksLoading: boolean
  blocks?: NotebookBlockDomain[]

  actionContext?: ActionBlockContext

  requiredSectionLabels?: string[]
  activity?: RecordActivityItem[]

  defaultTab?: string
  canEditMetadata?: boolean
  reviewActivity?: NotebookReviewActivity
  isHistorical?: boolean

  revisionEvidence?: {
    blocks: NotebookBlockDomain[]
    links: NotebookLink[]
  }

  commentsRevisionId?: string

  outlineControls?: NotebookOutlineControls

  partsAction?: ReactNode

  partsOutline?: {
    expId: string
    parts: PartProgress[]
    shownPartId: string
    startedAt: string
  }

  cell?: NotebookInspectorCellFacts | null

  unsynced?: ReactNode
  extensionPanels?: InspectorTab[]
}) {
  const evidenceBlocks = isHistorical
    ? (revisionEvidence?.blocks ?? [])
    : (blocks ?? [])

  const evidenceLinks = isHistorical ? (revisionEvidence?.links ?? []) : links

  const evidenceActivity = isHistorical
    ? EMPTY_ACTIVITY
    : (activity ?? EMPTY_ACTIVITY)

  const fileBlocks = evidenceBlocks.filter((b) => b.type === 'file')

  const fileItems = fileItemsFromBlocks(fileBlocks, {
    includeDownloadHref: !isHistorical,
  })

  const peopleIds = useMemo(
    () => [
      record.createdByUserId,
      ...evidenceActivity.map((event) => event.actorUserId ?? ''),
    ],
    [record.createdByUserId, evidenceActivity],
  )

  const people = useUserNames(
    peopleIds,
    currentUserId && currentUserName
      ? { id: currentUserId, name: currentUserName }
      : undefined,
  )

  const nameOf = (userId: string) => people.names[userId] ?? null
  const ownerName = nameOf(record.createdByUserId)

  const contributors = contributorsFromActivity(
    evidenceActivity,
    record.createdByUserId,
    nameOf,
    currentUserId,
  )

  const linkCounts = linkCountsByKind(evidenceLinks)
  const fmtDateTime = (iso: string) => formatNotebookDateTime(iso)

  const lifecycle = notebookLifecycleLabel({
    lockedAt: record.lockedAt,
    archivedAt: record.archivedAt,
    reviewActivity,
    isHistorical,
  })

  const outlineEntries = notebookOutline(
    partsOutline
      ? evidenceBlocks.filter(
          (block) => block.partId === partsOutline.shownPartId,
        )
      : evidenceBlocks,
  )

  const requiredSections = requiredSectionChecklist(
    evidenceBlocks,
    requiredSectionLabels,
  )

  return {
    headerSays,
    record,
    projectName,
    currentUserId,
    currentUserName,
    workspaceId,
    linksLoading,
    actionContext,
    defaultTab,
    canEditMetadata,
    isHistorical,
    revisionEvidence,
    commentsRevisionId,
    outlineControls,
    partsOutline,
    partsAction,
    cell,
    unsynced,
    extensionPanels,
    evidenceBlocks,
    evidenceLinks,
    fileItems,
    ownerName,
    contributors,
    linkCounts,
    fmtDateTime,
    lifecycle,
    outlineEntries,
    requiredSections,
  }
}

function notebookProperties({
  headerSays,
  record,
  projectName,
  currentUserId,
  linksLoading,
  canEditMetadata,
  isHistorical,
  cell,
  unsynced,
  evidenceLinks,
  fileItems,
  ownerName,
  contributors,
  linkCounts,
  fmtDateTime,
  lifecycle,
}: ReturnType<typeof useNotebookInspectorModel>) {
  return (
    <div className="space-y-2">
      {/* EXP-05.2: what is waiting to sync, from the device store. */}
      {unsynced}
      {/* EXP-04.4: the selected Sheet cell — its value, validation,
              provenance and column definition — heads the tab. The record's
              own metadata below is unchanged, so the panel is an addition to
              this live surface rather than a replacement of it. */}
      {cell ? <NotebookCellProperties cell={cell} /> : null}
      {/* Core metadata — Type & Status as semantic badges, then
                  dense key-value rows matching the mockup's layout. */}
      <PropertyList>
        {headerSays ? null : (
          <>
            <Property label={t('notebook.notebookPage.typeLabel')}>
              <Badge variant="kind" className="text-caption">
                <ObjectTypeName
                  modelKey={record.kind}
                  objectId={record.id}
                  fallback={recordKindLabel(record.kind)}
                />
              </Badge>
            </Property>
            <Property label={t('notebook.notebookPage.label')}>
              <StatusBadge
                domain={statusDomainForKind(record.kind)}
                kind={record.kind}
                status={record.status}
              />
            </Property>
            <Property label={t('notebook.notebookPage.idLabel')} mono>
              {record.identifier}
            </Property>
          </>
        )}
        {projectName ? (
          <Property label={t('notebook.notebookPage.projectLabel')}>
            <ObjectLink kind="project" id={record.projectId} mono={false}>
              {projectName}
            </ObjectLink>
          </Property>
        ) : null}
        <Property label={t('notebook.notebookPage.createdLabel')}>
          {fmtDateTime(record.createdAt)}
        </Property>
        <Property label={t('notebook.notebookPage.updatedLabel')}>
          {fmtDateTime(record.updatedAt)}
        </Property>
        {ownerName && !headerSays ? (
          <Property label={t('notebook.notebookPage.createdByLabel')}>
            <Person name={ownerName} userId={record.createdByUserId} />
          </Property>
        ) : null}
        {contributors.length > 0 ? (
          <Property label={t('notebook.notebookPage.contributors')}>
            <ContributorAvatars contributors={contributors} />
          </Property>
        ) : null}
        {/* An experiment's status is in its page header and its frozen
            banner; saying it a third time here only adds noise. */}
        {record.kind === 'experiment' ? null : (
          <Property label={t('notebook.notebookPage.notebookState')}>
            {lifecycle === 'Submitted' ? (
              <Badge variant="add" className="text-caption">
                {t('notebook.notebookPage.submittedEvidenceFrozen')}
              </Badge>
            ) : (
              <Badge variant="kind" className="text-caption">
                {lifecycle === 'In review'
                  ? t('notebook.notebookPage.inReview')
                  : lifecycle === 'Archived'
                    ? t('notebook.notebookPage.archived')
                    : t('notebook.notebookPage.working')}
              </Badge>
            )}
          </Property>
        )}
        {record.sourceNotebookTemplateVersionId ? (
          <Property label={t('notebook.notebookPage.template')} wrap>
            <NotebookTemplateVersionLabel
              versionId={record.sourceNotebookTemplateVersionId}
            />
          </Property>
        ) : null}
      </PropertyList>

      {/* Tags — coloured pills, always visible */}
      <InspectorSection title={t('notebook.notebookPage.tagsTitle')}>
        {canEditMetadata ? (
          <NotebookTagsEditor record={record} />
        ) : record.tags.length > 0 ? (
          <TagPills tags={record.tags} />
        ) : (
          <p className="text-caption text-fg-muted">
            {t('notebook.notebookPage.noTags')}
          </p>
        )}
      </InspectorSection>

      {isHistorical ? null : <RecordAliases recordId={record.id} />}

      <RecordLinksSection
        recordId={record.id}
        sourceModelKey={record.kind}
        isHistorical={isHistorical}
        pinnedLinks={evidenceLinks}
        pinnedPills={
          linkCounts.length > 0 ? (
            <LinkToPills
              items={linkCounts.map((lc) => ({
                label: lc.label,
                count: lc.count,
              }))}
            />
          ) : null
        }
        adder={
          isHistorical || linksLoading ? null : (
            <ScientificRecordLinker
              sourceRecordId={record.id}
              links={evidenceLinks}
              hideSummaries
            />
          )
        }
      />
      {/* FIND-03: contextual discovery across links, provenance and
              project membership. Silent when empty. */}
      {/* Plugin hooks: summaries, holds and sign-off steps. Silent when empty. */}
      {isHistorical ? null : (
        <PluginRecordPanel
          recordId={record.id}
          myUserId={currentUserId ?? null}
        />
      )}
      {isHistorical ? null : (
        <RelatedWorkBeyondLinks recordId={record.id} kind={record.kind} />
      )}

      <InspectorSection title={t('notebook.notebookPage.filesTitle')}>
        <FileList items={fileItems} />
      </InspectorSection>
    </div>
  )
}

function InspectorHistory({
  recordId,
  currentUserId,
  currentUserName,
}: Pick<
  ReturnType<typeof useNotebookInspectorModel>,
  'currentUserId' | 'currentUserName'
> & { recordId: string }) {
  if (!currentUserId || !currentUserName)
    return <EmptyHint>{t('notebook.notebookPage.signInToSee')}</EmptyHint>

  return (
    <NotebookHistoryPanel
      recordId={recordId}
      currentUserId={currentUserId}
      currentUserName={currentUserName}
    />
  )
}

function InspectorComments({
  record,
  workspaceId,
  currentUserId,
  currentUserName,
  canEditMetadata,
  isHistorical,
  commentsRevisionId,
  revisionEvidence,
}: Pick<
  ReturnType<typeof useNotebookInspectorModel>,
  | 'record'
  | 'workspaceId'
  | 'currentUserId'
  | 'currentUserName'
  | 'canEditMetadata'
  | 'isHistorical'
  | 'commentsRevisionId'
  | 'revisionEvidence'
>) {
  const reviewer = currentUserName ?? t('notebook.notebookPage.reviewer')

  if (!isHistorical)
    return (
      <CommentPanel
        recordId={record.id}
        workspaceId={workspaceId}
        currentUserId={currentUserId ?? null}
        currentUserName={reviewer}
        canComment={canEditMetadata && !record.archivedAt}
      />
    )

  if (!commentsRevisionId || !revisionEvidence)
    return (
      <EmptyHint>
        {t('notebook.notebookPage.commentsAreUnavailableWithout')}
      </EmptyHint>
    )

  return (
    <CommentPanel
      key={commentsRevisionId}
      revisionId={commentsRevisionId}
      targetKind="revision"
      target={{}}
      currentUserId={currentUserId ?? null}
      currentUserName={reviewer}
      canComment={false}
    />
  )
}

function InspectorActivity({ recordId }: { recordId: string }) {
  const { groups, loading } = useRecordActivity(
    recordId,
    INSPECTOR_ACTIVITY_LIMIT,
  )

  return <ActivityList groups={groups} loading={loading} />
}

const INSPECTOR_ACTIVITY_LIMIT = 30

export function NotebookInspector(
  props: Parameters<typeof useNotebookInspectorModel>[0],
) {
  const model = useNotebookInspectorModel(props)
  const resultCount = useRecordResults(props.record.id).data?.total

  const {
    record,
    currentUserId,
    currentUserName,
    workspaceId,
    actionContext,
    defaultTab,
    canEditMetadata,
    isHistorical,
    revisionEvidence,
    commentsRevisionId,
    outlineControls,
    partsOutline,
    partsAction,
    extensionPanels,
    evidenceBlocks,
    outlineEntries,
    requiredSections,
  } = model

  const tabs = [
    {
      id: 'properties',
      label: t('notebook.notebookPage.propertiesLabel'),
      content: notebookProperties(model),
    },
    {
      id: 'outline',
      label: t('notebook.notebookPage.outlineLabel'),
      content: (
        <NotebookOutlinePanel
          partsOutline={
            partsAction ??
            (partsOutline ? (
              <PartsOutline
                expId={partsOutline.expId}
                parts={partsOutline.parts}
                shownPartId={partsOutline.shownPartId}
                blocks={evidenceBlocks}
              />
            ) : undefined)
          }
          entries={outlineEntries}
          controls={outlineControls}
          blocks={evidenceBlocks}
          actionContext={actionContext}
          requiredSections={requiredSections}
        />
      ),
    },
    {
      id: 'results',
      label: t('features.recordResults.tab'),
      badge: resultCount || undefined,
      content: <RecordResults recordId={record.id} variant="panel" />,
    },
    {
      id: 'history',
      label: t('notebook.notebookPage.historyLabel'),
      content: (
        <InspectorHistory
          recordId={record.id}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
        />
      ),
    },
    {
      id: 'comments',
      label: t('notebook.notebookPage.commentsLabel'),
      content: (
        <InspectorComments
          record={record}
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          canEditMetadata={canEditMetadata}
          isHistorical={isHistorical}
          commentsRevisionId={commentsRevisionId}
          revisionEvidence={revisionEvidence}
        />
      ),
    },
    ...(isHistorical
      ? []
      : [
          {
            id: 'activity',
            label: t('notebook.notebookPage.activityLabel'),
            content: <InspectorActivity recordId={record.id} />,
          },
        ]),

    ...extensionPanels,
  ]

  return (
    <Inspector
      hideHeader
      title={record.title}
      defaultTab={defaultTab}
      tabs={tabs}
    />
  )
}

function partGateStub(part: PartProgress): RecordGate {
  return {
    gateId: `part:${part.id}`,
    kind: 'part',
    blockId: null,
    partId: part.id,
    partNumber: part.number,
    label: part.title,
    mode: part.gateMode ?? 'warn',
    met: true,
    blocking: false,
    overridden: false,
    overriddenAt: null,
    overriddenByUserId: null,
    overrideReason: null,
    missing: [],
    conditions: [],
    fromTemplate: part.gateFromTemplate ?? false,
  }
}

function firstMissingPart(
  gate: RecordGate,
  parts: readonly PartProgress[],
  go: (number: number) => void,
) {
  const missing = gate.conditions.find(
    (condition) => !condition.met && condition.kind === 'part_done',
  )

  const target = missing?.partId
    ? parts.find(
        (part) =>
          part.id === missing.partId || part.sourcePartId === missing.partId,
      )
    : null

  return target
    ? { number: target.number, onClick: () => go(target.number) }
    : null
}
