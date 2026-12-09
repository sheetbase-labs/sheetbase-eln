import { PickerSelect } from '#/components/record-picker/entity-picker'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { recordOption } from '#/components/record-picker/entity-options'
import { useMemo, useState } from 'react'
import { z } from 'zod'
import { formatDate, formatDay as formatPlanDay } from '#/lib/format-date'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { Banner, Notice } from '#/components/ui/alert'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { Select } from '#/components/ui/select'
import { Muted } from '#/components/ui/layout'
import { HelpText } from '#/components/ui/help-text'
import {
  RegistryGrid,
  bandRow,
  useRowFocus,
} from '#/components/inventory/registry-grid'
import type {
  RegistryColumn,
  RegistryRow,
} from '#/components/inventory/registry-grid'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { MilestoneTimeline } from '#/components/projects/milestone-timeline'
import {
  PhasesDialog,
  SaveAsTemplateDialog,
} from '#/components/projects/milestone-plan-dialogs'
import {
  DeleteMilestoneButton,
  MilestoneInstruments,
  MilestoneLinks,
  MilestoneNameField,
  MilestoneOwnerField,
} from '#/components/projects/milestone-edit-sections'
import { planSources } from '#/components/projects/milestone-plan-sources'
import type {
  PlanSource,
  PlanSourceMilestone,
} from '#/components/projects/milestone-plan-sources'
import { phaseBands } from '#/components/projects/milestone-timeline-data'
import type {
  MilestoneScale,
  PlanDependency,
  PlanMilestone,
} from '#/components/projects/milestone-timeline-data'
import {
  fetchProjectSummaries,
  fetchWorkspaceMemberIdentities,
  PROJECTS_KEY,
  workspaceMemberQueryKeys,
} from '#/components/projects/project-data'
import { ProjectListFailure } from '#/components/projects/project-list'
import { DataClientError } from '#/lib/data-client'
import {
  fetchRecordsForProject,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { statusLabel } from '../-project-status'
import { fetchProjectPermissions } from '#/lib/workspace-access'
import {
  createPlanFromProject,
  createStudyDeliverable,
  createStudyTask,
  createStudyWorkstream,
  deleteStudyDeliverable,
  deleteStudyWorkstream,
  describePlannerError,
  editStudyTask,
  fetchMilestoneRisks,
  fetchStudyDeliverables,
  fetchStudyTaskAssignments,
  fetchStudyDependencies,
  fetchStudyTaskDueChanges,
  fetchStudyTasks,
  fetchStudyWorkstreams,
  linkStudyDeliverableEvidence,
  moveStudyTaskDue,
  renameStudyDeliverable,
  reorderStudyDeliverables,
  reorderStudyWorkstreams,
  setStudyDeliverableStatus,
  setStudyTaskClientVisible,
  toStudyTask,
  updateStudyWorkstream,
} from '#/lib/planner'
import {
  applyMilestoneTemplate,
  fetchMilestoneTemplates,
  milestoneTemplateQueryKeys,
  saveProjectPlanAsMilestoneTemplate,
  templateDueDate,
} from '#/lib/milestone-templates'
import type { MilestoneRisk, StudyTask } from '#/lib/planner'
import { cn } from '#/lib/utils'
import { now as appNow } from '#/lib/clock'
import { t } from '#/copy'

export const Route = createFileRoute('/projects/$projectId/milestones')({
  validateSearch: (search): MilestonesSearch => ({
    m: z.string().optional().catch(undefined).parse(search.m),
    scale:
      search.scale === 'week' || search.scale === 'month'
        ? search.scale
        : undefined,

    state:
      import.meta.env.PROD || search.state !== 'denied' ? undefined : 'denied',
  }),
  component: Milestones,
})

interface MilestonesSearch {
  m?: string
  scale?: MilestoneScale
  state?: 'denied'
}

const atRiskRule = () => t('projects.projectMilestones.atRiskRule')

interface MilestoneStatus {
  tone: Tone
  label: string
}

function milestoneStatus(task: StudyTask): MilestoneStatus {
  if (task.status === 'completed')
    return { tone: 'ok', label: t('projects.projectMilestones.status.done') }

  const due = task.dueAt ? Date.parse(task.dueAt) : null

  if (due && due < appNow().getTime())
    return { tone: 'bad', label: t('projects.projectMilestones.status.late') }

  if (task.status === 'blocked')
    return {
      tone: 'bad',
      label: t('projects.projectMilestones.status.blocked'),
    }

  if (task.status === 'review')
    return {
      tone: 'review',
      label: t('projects.projectMilestones.status.inReview'),
    }

  if (task.status === 'in_progress')
    return {
      tone: 'progress',
      label: t('projects.projectMilestones.status.inProgress'),
    }

  return {
    tone: 'none',
    label: t('projects.projectMilestones.status.notStarted'),
  }
}

function daysUntil(dueAt: string, now = appNow().getTime()): number {
  const due = new Date(dueAt)
  due.setHours(0, 0, 0, 0)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)

  return Math.round((due.getTime() - today.getTime()) / 86_400_000)
}

function formatDay(iso: string, timezone = 'UTC'): string {
  try {
    return formatPlanDay(iso, { timeZone: timezone })
  } catch {
    return formatPlanDay(iso, { timeZone: 'UTC' })
  }
}

function relativeDay(dueAt: string, now = appNow().getTime()): string {
  const days = daysUntil(dueAt, now)

  if (days === 0) return t('projects.projectMilestones.relative.today')

  if (days > 0)
    return t('projects.projectMilestones.relative.in', { count: days })

  return t('projects.projectMilestones.relative.late', { count: -days })
}

type PlanTemplateCandidate = PlanSource

function useMilestonePlan() {
  const { projectId } = Route.useParams()
  const { m, scale: scaleParam, state } = Route.useSearch()
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''

  const permissions = useQuery({
    queryKey: ['project-permissions', workspaceId, projectId],
    queryFn: () => fetchProjectPermissions(notebookDataClient, projectId),
    enabled: Boolean(projectId),
  })

  const canEdit = permissions.data?.can_edit === true
  const denied = state === 'denied' || !canEdit
  const scale: MilestoneScale = scaleParam ?? 'month'
  const queryClient = useQueryClient()
  const openMilestone = useNavigate({ from: '/projects/$projectId/milestones' })
  const [addOpen, setAddOpen] = useState(false)
  const [moveOpen, setMoveOpen] = useState(false)
  const [hideOpen, setHideOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [phasesOpen, setPhasesOpen] = useState(false)
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)
  const [templateSourceId, setTemplateSourceId] = useState<string | null>(null)
  const [stale, setStale] = useState<string | null>(null)

  const tasks = useQuery({
    queryKey: ['ui-port', 'milestones', 'tasks', workspaceId],
    queryFn: () =>
      fetchStudyTasks(notebookDataClient, workspaceId).then((rows) =>
        rows.map((row) => toStudyTask(row)),
      ),
    enabled: Boolean(workspaceId),
  })

  const workstreams = useQuery({
    queryKey: ['ui-port', 'milestones', 'workstreams', workspaceId],
    queryFn: () => fetchStudyWorkstreams(notebookDataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const savedTemplates = useQuery({
    queryKey: milestoneTemplateQueryKeys.all(workspaceId),
    queryFn: () => fetchMilestoneTemplates(notebookDataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const risks = useQuery({
    queryKey: ['ui-port', 'milestones', 'risks', workspaceId],
    queryFn: () => fetchMilestoneRisks(notebookDataClient, workspaceId),
    enabled: Boolean(workspaceId),
    staleTime: 15_000,
  })

  const dependencies = useQuery({
    queryKey: ['ui-port', 'milestones', 'dependencies', workspaceId],
    queryFn: () => fetchStudyDependencies(notebookDataClient, workspaceId),
    enabled: Boolean(workspaceId),
  })

  const members = useQuery({
    queryKey: workspaceMemberQueryKeys.identities,
    queryFn: () => fetchWorkspaceMemberIdentities(),
  })

  const projects = useQuery({
    queryKey: [...PROJECTS_KEY, 'summary'],
    queryFn: () => fetchProjectSummaries(undefined),
  })

  const projectRecords = useQuery({
    queryKey: notebookQueryKeys.records(projectId),
    queryFn: () => fetchRecordsForProject(notebookDataClient, projectId),
    enabled: Boolean(projectId),
  })

  const evidenceChoices = (projectRecords.data ?? []).filter(
    (r) => !r.archivedAt,
  )

  const project = projects.data?.find((item) => item.id === projectId) ?? null

  const clientLabel =
    project?.clientName ??
    project?.clientCode ??
    t('projects.projectMilestones.theClient')

  const milestones = useMemo(
    () =>
      (tasks.data ?? []).filter(
        (item) => item.projectId === projectId && item.taskType === 'milestone',
      ),
    [tasks.data, projectId],
  )

  const phases = useMemo(
    () => (workstreams.data ?? []).filter((w) => w.projectId === projectId),
    [workstreams.data, projectId],
  )

  const riskByTask = useMemo(() => {
    const map = new Map<string, MilestoneRisk>()

    for (const risk of risks.data ?? []) map.set(risk.taskId, risk)

    return map
  }, [risks.data])

  const dependenciesFor = useMemo(() => {
    const ids = new Set(milestones.map((item) => item.id))

    return (dependencies.data ?? []).filter(
      (d) => ids.has(d.predecessorId) || ids.has(d.successorId),
    )
  }, [dependencies.data, milestones])

  const planMilestones: PlanMilestone[] = useMemo(
    () =>
      milestones.map((task) => ({
        id: task.id,
        title: task.title,
        dueAt: task.dueAt,
        status: task.status,
        risk: riskByTask.get(task.id)?.risk ?? 'unknown',
        clientVisible: task.clientVisible,
        workstreamId: task.workstreamId,
      })),
    [milestones, riskByTask],
  )

  const planDependencies: PlanDependency[] = dependenciesFor.map((d) => ({
    id: d.id,
    predecessorId: d.predecessorId,
    successorId: d.successorId,
  }))

  const bands = useMemo(
    () => phaseBands(planMilestones, phases),
    [planMilestones, phases],
  )

  const titleOf = (taskId: string) =>
    milestones.find((item) => item.id === taskId)?.title ??
    t('projects.projectMilestones.anotherMilestone')

  const clientDates = useMemo(
    () =>
      milestones
        .filter(
          (item) =>
            item.clientVisible && item.status !== 'completed' && item.dueAt,
        )
        .sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!)),
    [milestones],
  )

  const nextClientDate = clientDates.at(0)

  const templateCandidates: PlanTemplateCandidate[] = useMemo(
    () =>
      planSources({
        templates: savedTemplates.data ?? [],
        tasks: tasks.data ?? [],
        workstreams: workstreams.data ?? [],
        projects: projects.data ?? [],
        projectId,
      }),
    [
      savedTemplates.data,
      tasks.data,
      workstreams.data,
      projects.data,
      projectId,
    ],
  )

  const deliverables = useQueries({
    queries: milestones.map((task) => ({
      queryKey: ['ui-port', 'milestones', 'deliverables', task.id],
      queryFn: () => fetchStudyDeliverables(notebookDataClient, task.id),
      staleTime: 15_000,
    })),
  })

  const assignments = useQueries({
    queries: milestones.map((task) => ({
      queryKey: ['ui-port', 'milestones', 'assignments', task.id],
      queryFn: () => fetchStudyTaskAssignments(notebookDataClient, task.id),
      staleTime: 15_000,
    })),
  })

  const ownerOf = (taskId: string) => {
    const index = milestones.findIndex((item) => item.id === taskId)
    const owner = assignments[index]?.data?.find((a) => a.role === 'assignee')

    return owner?.displayName ?? null
  }

  const ownerIdOf = (taskId: string) => {
    const index = milestones.findIndex((item) => item.id === taskId)
    const owner = assignments[index]?.data?.find((a) => a.role === 'assignee')

    return owner?.userId ?? null
  }

  const deliverablesFor = (taskId: string) => {
    const index = milestones.findIndex((item) => item.id === taskId)

    return deliverables[index]?.data ?? []
  }

  const selected: StudyTask | undefined =
    milestones.find((item) => item.id === m) ??
    clientDates.at(0) ??
    milestones.at(0)

  const selectedRisk = selected ? riskByTask.get(selected.id) : undefined

  const gridRows: RegistryRow<StudyTask>[] = bands.flatMap((band) => [
    bandRow(`${band.name} · ${band.milestones.length}`),
    ...band.milestones.flatMap((planMilestone) => {
      const task = milestones.find((item) => item.id === planMilestone.id)

      return task ? [task] : []
    }),
  ])

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    selected?.id ?? null,
    (id) =>
      void openMilestone({
        to: '/projects/$projectId/milestones',
        params: { projectId },
        search: (prev) => ({
          ...prev,
          m: id ?? undefined,
        }),
        replace: true,
      }),
  )

  const milestoneColumns: RegistryColumn<StudyTask>[] = [
    {
      id: 'milestone',
      header: () => (
        <span className="-ml-3">
          {t('projects.projectMilestones.columns.milestone')}
        </span>
      ),

      cell: ({ row }) => (
        <span className="-ml-3 font-medium">{row.original.title}</span>
      ),
    },
    {
      id: 'due',
      header: t('projects.projectMilestones.columns.due'),
      cell: ({ row }) => {
        const risk = riskByTask.get(row.original.id)

        return (
          <span
            className={cn(
              'text-fg-muted',
              risk?.risk === 'late' && 'text-danger-text',
            )}
          >
            {row.original.dueAt
              ? formatDay(row.original.dueAt, row.original.timezone)
              : '—'}
            {risk?.late && row.original.dueAt ? (
              <span className="block text-caption">
                {relativeDay(row.original.dueAt)}
              </span>
            ) : null}
          </span>
        )
      },
    },
    {
      id: 'owner',
      header: t('projects.projectMilestones.columns.owner'),
      cell: ({ row }) => (
        <span className="text-fg-muted">{ownerOf(row.original.id) ?? '—'}</span>
      ),
    },
    {
      id: 'status',
      header: t('projects.projectMilestones.columns.status'),
      cell: ({ row }) => {
        const status = milestoneStatus(row.original)

        return <Status tone={status.tone}>{status.label}</Status>
      },
    },
    {
      id: 'doneWhen',
      header: t('projects.projectMilestones.columns.doneWhen'),
      cell: ({ row }) => {
        const items = deliverablesFor(row.original.id)
        const met = items.filter((d) => d.status === 'delivered').length

        return (
          <span className="text-fg-muted">
            {items.length
              ? t('projects.projectMilestones.metOf', {
                  met,
                  total: items.length,
                })
              : t('projects.projectMilestones.noConditions')}
          </span>
        )
      },
    },
    {
      id: 'evidence',
      header: t('projects.projectMilestones.columns.evidence'),
      cell: ({ row }) => {
        const ids = [
          ...new Set(
            deliverablesFor(row.original.id).flatMap((d) =>
              d.linkedRecordIdentifier ? [d.linkedRecordIdentifier] : [],
            ),
          ),
        ]

        return ids.length ? (
          <span className="font-mono text-label text-link">
            {ids.join(', ')}
          </span>
        ) : (
          <span className="text-fg-muted">
            {t('projects.projectMilestones.noneYet')}
          </span>
        )
      },
    },
    {
      id: 'visibility',
      header: clientLabel,
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.clientVisible
            ? t('projects.projectMilestones.visibleSince', {
                date: row.original.sharedSince
                  ? formatDay(row.original.sharedSince, row.original.timezone)
                  : '—',
              })
            : t('projects.projectMilestones.internal')}
        </span>
      ),
      meta: { headerClassName: 'pr-3!', cellClassName: 'pr-3! text-fg-muted' },
    },
  ]

  const dueChanges = useQuery({
    queryKey: ['ui-port', 'milestones', 'due-changes', selected?.id ?? ''],
    queryFn: () =>
      selected
        ? fetchStudyTaskDueChanges(notebookDataClient, selected.id)
        : Promise.resolve([]),
    enabled: Boolean(selected),
    staleTime: 15_000,
  })

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ['ui-port', 'milestones'] })

  const reportWriteError = (error: Error, what: string) => {
    if (error instanceof DataClientError && error.code === 'SB001') {
      setStale(t('projects.projectMilestones.stale.message'))

      return true
    }

    toast(what, { description: describePlannerError(error) })

    return false
  }

  const nextPhasePosition = () =>
    phases.reduce((max, phase) => Math.max(max, phase.position + 1), 0)

  const add = useMutation({
    mutationFn: async (input: {
      title: string
      dueAt: string
      workstreamId: string
      newPhase: string
    }) => {
      const workstreamId = input.newPhase
        ? (
            await createStudyWorkstream(notebookDataClient, {
              workspaceId,
              name: input.newPhase,
              projectId,
              position: nextPhasePosition(),
            })
          ).id
        : input.workstreamId || null

      return createStudyTask(notebookDataClient, workspaceId, {
        title: input.title,
        taskType: 'milestone',
        projectId,
        workstreamId,
        dueAt: input.dueAt,
        status: 'not_started',
      })
    },
    onSuccess: () => {
      void invalidate()
      setAddOpen(false)
      toast(t('projects.projectMilestones.toasts.added'))
    },
    onError: (error) =>
      reportWriteError(error, t('projects.projectMilestones.errors.add')),
  })

  const move = useMutation({
    mutationFn: (input: {
      task: StudyTask
      dueAt: string
      reason: string
      notifyClient: boolean
    }) =>
      moveStudyTaskDue(notebookDataClient, {
        taskId: input.task.id,
        dueAt: input.dueAt,
        reason: input.reason,
        notifyClient: input.notifyClient,
        expectedMetadataVersion: input.task.metadataVersion,
      }),
    onSuccess: () => {
      void invalidate()
      setMoveOpen(false)
      toast(t('projects.projectMilestones.toasts.dateChanged'))
    },
    onError: (error) => {
      if (reportWriteError(error, t('projects.projectMilestones.errors.move')))
        setMoveOpen(false)
    },
  })

  const setVisibility = useMutation({
    mutationFn: (input: {
      task: StudyTask
      clientVisible: boolean
      reason: string
    }) =>
      setStudyTaskClientVisible(notebookDataClient, {
        taskId: input.task.id,
        clientVisible: input.clientVisible,
        reason: input.reason,
        expectedMetadataVersion: input.task.metadataVersion,
      }),
    onSuccess: () => {
      void invalidate()
      setHideOpen(false)
      toast(t('projects.projectMilestones.toasts.visibilityChanged'))
    },
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.visibility'),
      ),
  })

  const markDone = useMutation({
    mutationFn: (task: StudyTask) =>
      editStudyTask(notebookDataClient, {
        taskId: task.id,
        status: 'completed',
        expectedMetadataVersion: task.metadataVersion,
      }),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.markedDone'))
    },
    onError: (error) =>
      reportWriteError(error, t('projects.projectMilestones.errors.markDone')),
  })

  const addCondition = useMutation({
    mutationFn: (input: { taskId: string; name: string }) =>
      createStudyDeliverable(notebookDataClient, input),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.conditionAdded'))
    },
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.addCondition'),
      ),
  })

  const refresh = () => void invalidate()

  const renameCondition = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      renameStudyDeliverable(notebookDataClient, input),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.conditionRenamed'))
    },
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.updateCondition'),
      ),
  })

  const removeCondition = useMutation({
    mutationFn: (id: string) => deleteStudyDeliverable(notebookDataClient, id),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.conditionRemoved'))
    },
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.updateCondition'),
      ),
  })

  const reorderConditions = useMutation({
    mutationFn: (input: { taskId: string; ids: string[] }) =>
      reorderStudyDeliverables(notebookDataClient, input),
    onSuccess: () => void invalidate(),
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.updateCondition'),
      ),
  })

  const setConditionStatus = useMutation({
    mutationFn: (input: { id: string; status: 'delivered' | 'planned' }) =>
      setStudyDeliverableStatus(notebookDataClient, input),
    onSuccess: () => void invalidate(),
    onError: (error) =>
      reportWriteError(
        error,
        t('projects.projectMilestones.errors.updateCondition'),
      ),
  })

  const linkCondition = useMutation({
    mutationFn: (input: { id: string; recordIdentifier: string }) =>
      linkStudyDeliverableEvidence(notebookDataClient, input),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.linked'))
    },
    onError: (error) =>
      reportWriteError(error, t('projects.projectMilestones.errors.link')),
  })

  const phaseWrite = useMutation({
    mutationFn: async (
      input:
        | { kind: 'add'; name: string }
        | { kind: 'rename'; id: string; name: string }
        | { kind: 'move'; id: string; direction: -1 | 1 }
        | { kind: 'delete'; id: string },
    ) => {
      switch (input.kind) {
        case 'add':
          await createStudyWorkstream(notebookDataClient, {
            workspaceId,
            name: input.name,
            projectId,
            position: nextPhasePosition(),
          })

          return t('projects.projectMilestones.phases.added')
        case 'rename':
          await updateStudyWorkstream(notebookDataClient, {
            workstreamId: input.id,
            name: input.name,
          })

          return t('projects.projectMilestones.phases.renamed')
        case 'move': {
          const ids = phases.map((phase) => phase.id)
          const from = ids.indexOf(input.id)
          const to = from + input.direction

          if (from < 0 || to < 0 || to >= ids.length) return null
          ids.splice(to, 0, ...ids.splice(from, 1))
          await reorderStudyWorkstreams(notebookDataClient, {
            projectId,
            workstreamIds: ids,
          })

          return null
        }

        case 'delete':
          await deleteStudyWorkstream(notebookDataClient, input.id)

          return t('projects.projectMilestones.phases.deleted')
      }
    },
    onSuccess: (message) => {
      void invalidate()

      if (message) toast(message)
    },
    onError: (error) =>
      reportWriteError(error, t('projects.projectMilestones.phases.error')),
  })

  const setMilestonePhase = useMutation({
    mutationFn: (input: { task: StudyTask; workstreamId: string | null }) =>
      editStudyTask(notebookDataClient, {
        taskId: input.task.id,
        workstreamId: input.workstreamId ?? '__clear__',
        expectedMetadataVersion: input.task.metadataVersion,
      }),
    onSuccess: () => {
      void invalidate()
      toast(t('projects.projectMilestones.toasts.phaseChanged'))
    },
    onError: (error) =>
      reportWriteError(error, t('projects.projectMilestones.errors.phase')),
  })

  const saveAsTemplate = useMutation({
    mutationFn: (input: { name: string; description: string }) =>
      saveProjectPlanAsMilestoneTemplate(notebookDataClient, {
        projectId,
        name: input.name,
        description: input.description,
      }),
    onSuccess: (template) => {
      void queryClient.invalidateQueries({
        queryKey: milestoneTemplateQueryKeys.all(workspaceId),
      })
      setSaveTemplateOpen(false)
      toast(t('projects.projectMilestones.saveTemplate.saved'), {
        description: t('projects.projectMilestones.saveTemplate.savedHint', {
          name: template.name,
        }),
      })
    },
    onError: (error) =>
      toast(t('projects.projectMilestones.saveTemplate.error'), {
        description: describePlannerError(error),
      }),
  })

  const applyTemplate = useMutation({
    mutationFn: async (input: { sourceId: string; startDate: string }) => {
      const source = templateCandidates.find((c) => c.id === input.sourceId)

      if (source?.kind === 'template') {
        const made = await applyMilestoneTemplate(notebookDataClient, {
          projectId,
          templateId: source.sourceId,
          startDate: input.startDate,
        })

        return { milestones: made.milestones, phases: made.phases }
      }

      return createPlanFromProject(notebookDataClient, {
        targetProjectId: projectId,
        sourceProjectId: source?.sourceId ?? input.sourceId,
        startDate: input.startDate,
      })
    },
    onSuccess: (result) => {
      void invalidate()
      setTemplateOpen(false)
      toast(t('projects.projectMilestones.toasts.planCreated'), {
        description: t('projects.projectMilestones.toasts.planCopied', {
          milestones: result.milestones,
          phases: result.phases,
        }),
      })
    },
    onError: (error) => {
      if (
        reportWriteError(
          error,
          t('projects.projectMilestones.errors.createPlan'),
        )
      )
        setTemplateOpen(false)
    },
  })

  const reloadPlan = () => {
    setStale(null)
    void invalidate()
  }

  return {
    projectId,
    workspaceId,
    refresh,
    ownerIdOf,
    renameCondition,
    removeCondition,
    reorderConditions,
    permissions,
    denied,
    scale,
    openMilestone,
    addOpen,
    setAddOpen,
    moveOpen,
    setMoveOpen,
    hideOpen,
    setHideOpen,
    templateOpen,
    setTemplateOpen,
    templateSourceId,
    setTemplateSourceId,
    phasesOpen,
    setPhasesOpen,
    saveTemplateOpen,
    setSaveTemplateOpen,
    stale,
    reloadPlan,
    tasks,
    risks,
    members,
    evidenceChoices,
    project,
    clientLabel,
    milestones,
    phases,
    riskByTask,
    dependenciesFor,
    planMilestones,
    planDependencies,
    titleOf,
    nextClientDate,
    templateCandidates,
    deliverablesFor,
    selected,
    selectedRisk,
    gridRows,
    rowSelection,
    onRowSelectionChange,
    milestoneColumns,
    dueChanges,
    add,
    move,
    setVisibility,
    markDone,
    addCondition,
    setConditionStatus,
    linkCondition,
    applyTemplate,
    phaseWrite,
    setMilestonePhase,
    saveAsTemplate,
  }
}

function Milestones() {
  const plan = useMilestonePlan()

  const {
    projectId,
    permissions,
    denied,
    scale,
    openMilestone,
    setAddOpen,
    moveOpen,
    setMoveOpen,
    hideOpen,
    setHideOpen,
    setTemplateOpen,
    setTemplateSourceId,
    setPhasesOpen,
    setSaveTemplateOpen,
    stale,
    reloadPlan,
    tasks,
    risks,
    project,
    clientLabel,
    milestones,
    phases,
    planMilestones,
    planDependencies,
    nextClientDate,
    templateCandidates,
    selected,
    gridRows,
    rowSelection,
    onRowSelectionChange,
    milestoneColumns,
    move,
    setVisibility,
  } = plan

  const staleBanner = stale ? (
    <Banner
      tone="warn"
      title={t('projects.projectMilestones.stale.title')}
      action={
        <Button size="sm" onClick={reloadPlan}>
          {t('projects.projectMilestones.stale.reload')}
        </Button>
      }
    >
      {stale} {t('projects.projectMilestones.stale.retry')}
    </Banner>
  ) : null

  const deniedNotice = (
    <MilestoneAccessNotice
      loading={permissions.isLoading}
      denied={denied}
      leadName={project?.leadName}
    />
  )

  if (tasks.isError) {
    return (
      <div className="px-4 py-5 md:px-6">
        <ProjectListFailure
          error={tasks.error}
          what={t('projects.projectMilestones.thisPlan')}
          onRetry={() => void tasks.refetch()}
        />
      </div>
    )
  }

  if (tasks.isLoading) {
    return (
      <div className="px-4 py-5 md:px-6" aria-busy="true">
        <LoadingBlock label={t('projects.projectMilestones.loading')} />
      </div>
    )
  }

  const templateSection = (
    <MilestoneTemplates
      candidates={templateCandidates}
      denied={denied}
      onSelect={(id) => {
        setTemplateSourceId(id)
        setTemplateOpen(true)
      }}
    />
  )

  if (!selected) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        {staleBanner}
        <div className="px-4 py-5 md:px-6">
          {deniedNotice}
          <EmptyState
            icon="calendar"
            title={t('projects.projectMilestones.empty.title')}
            description={t('projects.projectMilestones.empty.body')}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  variant="primary"
                  disabled={denied}
                  onClick={() => setAddOpen(true)}
                >
                  {t('projects.projectMilestones.empty.add')}
                </Button>
                <Button disabled={denied} onClick={() => setPhasesOpen(true)}>
                  {t('projects.projectMilestones.phases.trigger')}
                </Button>
                <Button
                  disabled={denied || templateCandidates.length === 0}
                  onClick={() => setTemplateOpen(true)}
                >
                  {t('projects.projectMilestones.template.start')}
                </Button>
              </div>
            }
          />
          {templateSection}
        </div>
        <MilestoneCreationDialogs plan={plan} />
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {staleBanner}
      <div className="flex min-w-0 flex-1 flex-col overflow-auto xl:flex-row xl:overflow-hidden">
        <div className="min-w-0 flex-1 px-4 py-4 md:px-6 xl:overflow-auto">
          {deniedNotice}
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <Muted>
              {t('projects.projectMilestones.doneOf', {
                done: milestones.filter((item) => item.status === 'completed')
                  .length,
                total: milestones.length,
              })}
            </Muted>
            <Button
              size="sm"
              disabled={denied}
              onClick={() => setAddOpen(true)}
            >
              {t('projects.projectMilestones.addMilestone')}
            </Button>
            <Button
              size="sm"
              disabled={denied}
              onClick={() => setPhasesOpen(true)}
            >
              {t('projects.projectMilestones.phases.trigger')}
            </Button>
            <Button
              size="sm"
              disabled={denied || templateCandidates.length === 0}
              onClick={() => setTemplateOpen(true)}
            >
              {t('projects.projectMilestones.template.start')}
            </Button>
            <Button size="sm" onClick={() => setSaveTemplateOpen(true)}>
              {t('projects.projectMilestones.saveTemplate.trigger')}
            </Button>
          </div>
          <Muted className="mb-2 block">
            {nextClientDate
              ? t('projects.projectMilestones.nextClientDate', {
                  client: clientLabel,
                  title: nextClientDate.title,
                  date: formatDay(
                    nextClientDate.dueAt!,
                    nextClientDate.timezone,
                  ),
                  relative: relativeDay(nextClientDate.dueAt!),
                })
              : t('projects.projectMilestones.nothingShared', {
                  client: clientLabel,
                })}
          </Muted>
          <Muted className="mb-3 block">
            <HelpText>{atRiskRule()}</HelpText>
          </Muted>
          {risks.isError ? (
            <Notice tone="warn" className="mb-3">
              {t('projects.projectMilestones.riskUnreadable')}
            </Notice>
          ) : null}

          <MilestoneTimeline
            milestones={planMilestones}
            phases={phases.map((phase) => ({
              id: phase.id,
              name: phase.name,
            }))}
            dependencies={planDependencies}
            scale={scale}
            onScaleChange={(next) =>
              void openMilestone({
                to: '/projects/$projectId/milestones',
                params: { projectId },
                search: (prev) => ({
                  ...prev,
                  scale: next,
                }),
                replace: true,
              })
            }
            selectedId={selected.id}
            onSelect={(id) =>
              void openMilestone({
                to: '/projects/$projectId/milestones',
                params: { projectId },
                search: (prev) => ({ ...prev, m: id }),
                replace: true,
              })
            }
          />

          <div className="overflow-x-auto rounded-md border border-border">
            <RegistryGrid
              label={t('projects.projectMilestones.title')}
              rows={gridRows}
              columns={milestoneColumns}
              getRowId={(task) => task.id}
              rowSelection={rowSelection}
              onRowSelectionChange={onRowSelectionChange}
              selectable={false}
            />
          </div>
          <Muted className="mt-3">
            {t('projects.projectMilestones.doneRule')}
          </Muted>
        </div>

        <MilestoneDetails plan={plan} selected={selected} />
      </div>
      <MilestoneCreationDialogs plan={plan} />
      {moveOpen ? (
        <MoveDateDialog
          task={selected}
          clientLabel={clientLabel}
          onClose={() => setMoveOpen(false)}
          onSubmit={(input) => move.mutate({ task: selected, ...input })}
          busy={move.isPending}
        />
      ) : null}
      {hideOpen ? (
        <HideFromClientDialog
          clientLabel={clientLabel}
          onClose={() => setHideOpen(false)}
          onSubmit={(reason) =>
            setVisibility.mutate({
              task: selected,
              clientVisible: false,
              reason,
            })
          }
          busy={setVisibility.isPending}
        />
      ) : null}
    </div>
  )
}

function MilestoneCreationDialogs({
  plan,
}: {
  plan: ReturnType<typeof useMilestonePlan>
}) {
  const {
    addOpen,
    setAddOpen,
    phases,
    milestones,
    project,
    add,
    templateOpen,
    setTemplateOpen,
    templateCandidates,
    templateSourceId,
    applyTemplate,
    phasesOpen,
    setPhasesOpen,
    phaseWrite,
    saveTemplateOpen,
    setSaveTemplateOpen,
    saveAsTemplate,
  } = plan

  return (
    <>
      {addOpen ? (
        <AddMilestoneDialog
          phases={phases.map((p) => ({ id: p.id, name: p.name }))}
          onClose={() => setAddOpen(false)}
          onSubmit={(input) => add.mutate(input)}
          busy={add.isPending}
        />
      ) : null}
      {templateOpen ? (
        <StartFromTemplateDialog
          candidates={templateCandidates}
          initialSourceId={
            templateSourceId ?? templateCandidates.at(0)?.id ?? ''
          }
          onClose={() => setTemplateOpen(false)}
          onSubmit={(input) => applyTemplate.mutate(input)}
          busy={applyTemplate.isPending}
        />
      ) : null}
      {phasesOpen ? (
        <PhasesDialog
          phases={phases.map((phase) => ({
            id: phase.id,
            name: phase.name,
            milestoneCount: milestones.filter(
              (item) => item.workstreamId === phase.id,
            ).length,
          }))}
          busy={phaseWrite.isPending}
          onClose={() => setPhasesOpen(false)}
          onAdd={(name) => phaseWrite.mutate({ kind: 'add', name })}
          onRename={(id, name) =>
            phaseWrite.mutate({ kind: 'rename', id, name })
          }
          onMove={(id, direction) =>
            phaseWrite.mutate({ kind: 'move', id, direction })
          }
          onDelete={(id) => phaseWrite.mutate({ kind: 'delete', id })}
        />
      ) : null}
      {saveTemplateOpen ? (
        <SaveAsTemplateDialog
          defaultName={t(
            'projects.projectMilestones.saveTemplate.defaultName',
            {
              project:
                project?.title ??
                t('projects.projectMilestones.untitledProject'),
            },
          )}
          milestoneCount={milestones.length}
          phaseCount={phases.length}
          busy={saveAsTemplate.isPending}
          onClose={() => setSaveTemplateOpen(false)}
          onSubmit={(input) => saveAsTemplate.mutate(input)}
        />
      ) : null}
    </>
  )
}

function MilestonePhaseField({
  plan,
  selected,
}: {
  plan: ReturnType<typeof useMilestonePlan>
  selected: StudyTask
}) {
  return (
    <Field label={t('projects.projectMilestones.add.phase')}>
      <Select
        aria-label={t('projects.projectMilestones.phaseOf', {
          title: selected.title,
        })}
        value={selected.workstreamId ?? ''}
        disabled={plan.setMilestonePhase.isPending}
        onChange={(e) =>
          plan.setMilestonePhase.mutate({
            task: selected,
            workstreamId: e.target.value || null,
          })
        }
      >
        <option value="">{t('projects.projectMilestones.add.noPhase')}</option>
        {plan.phases.map((phase) => (
          <option key={phase.id} value={phase.id}>
            {phase.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function MilestoneDetails({
  plan,
  selected,
}: {
  plan: ReturnType<typeof useMilestonePlan>
  selected: StudyTask
}) {
  const {
    denied,
    setMoveOpen,
    markDone,
    deliverablesFor,
    evidenceChoices,
    setConditionStatus,
    linkCondition,
    addCondition,
    clientLabel,
    setVisibility,
    setHideOpen,
    dueChanges,
  } = plan

  const memberName = (userId: string | null) =>
    (userId &&
      plan.members.data?.find((member) => member.user_id === userId)?.name) ||
    t('projects.projectMilestones.someone')

  return (
    <aside
      aria-label={t('projects.projectMilestones.details', {
        title: selected.title,
      })}
      className="flex w-full shrink-0 flex-col gap-4 border-t border-border bg-surface p-4 xl:w-[340px] xl:overflow-auto xl:border-l xl:border-t-0"
    >
      <MilestoneIdentity
        selected={selected}
        phases={plan.phases}
        risk={plan.selectedRisk}
      />
      <MilestoneRiskNotice risk={plan.selectedRisk} />
      {denied ? null : (
        <>
          <MilestoneNameField
            task={selected}
            denied={denied}
            onChanged={plan.refresh}
          />
          <MilestonePhaseField plan={plan} selected={selected} />
        </>
      )}
      <MilestoneOwnerField
        task={selected}
        ownerId={plan.ownerIdOf(selected.id)}
        members={plan.members.data ?? []}
        denied={denied}
        onChanged={plan.refresh}
      />
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={denied} onClick={() => setMoveOpen(true)}>
          {t('projects.projectMilestones.moveDate.trigger')}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={
            denied ||
            selected.status === 'completed' ||
            deliverablesFor(selected.id).some(
              (d) => d.status !== 'delivered',
            ) ||
            deliverablesFor(selected.id).length === 0
          }
          onClick={() => markDone.mutate(selected)}
        >
          {t('projects.projectMilestones.markDone')}
        </Button>
      </div>
      {deliverablesFor(selected.id).some((d) => d.status !== 'delivered') ? (
        <Muted>
          {t('projects.projectMilestones.markDoneNeeds', {
            open: deliverablesFor(selected.id).filter(
              (d) => d.status !== 'delivered',
            ).length,
          })}
        </Muted>
      ) : null}

      <div className="flex flex-col gap-2">
        <h3 className="text-label font-medium text-fg-muted">
          {t('projects.projectMilestones.columns.doneWhen')}
        </h3>
        {deliverablesFor(selected.id).length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {deliverablesFor(selected.id).map((d, index, all) => (
              <ConditionItem
                key={d.id}
                condition={d}
                first={index === 0}
                last={index === all.length - 1}
                onRename={(name) =>
                  plan.renameCondition.mutate({ id: d.id, name })
                }
                onRemove={() => plan.removeCondition.mutate(d.id)}
                onMove={(step) => {
                  const ids = all.map((item) => item.id)
                  const [moved] = ids.splice(index, 1)

                  ids.splice(index + step, 0, moved)
                  plan.reorderConditions.mutate({ taskId: selected.id, ids })
                }}
                choices={evidenceChoices}
                denied={denied}
                busy={
                  setConditionStatus.isPending ||
                  linkCondition.isPending ||
                  plan.renameCondition.isPending ||
                  plan.removeCondition.isPending ||
                  plan.reorderConditions.isPending
                }
                onToggle={() =>
                  setConditionStatus.mutate({
                    id: d.id,
                    status: d.status === 'delivered' ? 'planned' : 'delivered',
                  })
                }
                onLink={(recordIdentifier) =>
                  linkCondition.mutate({ id: d.id, recordIdentifier })
                }
              />
            ))}
          </ul>
        ) : (
          <Muted>
            {t('projects.projectMilestones.noConditionsRecorded')}{' '}
            {denied
              ? t('projects.projectMilestones.markDoneUnavailable')
              : t('projects.projectMilestones.addConditionToEnable')}
          </Muted>
        )}
        {denied ? null : (
          <AddConditionForm
            busy={addCondition.isPending}
            onAdd={(name) => addCondition.mutate({ taskId: selected.id, name })}
          />
        )}
      </div>

      <MilestoneLinks
        key={`links-${selected.id}`}
        task={selected}
        milestones={plan.milestones}
        dependencies={plan.dependenciesFor}
        workspaceId={plan.workspaceId}
        denied={denied}
        onChanged={plan.refresh}
      />
      <MilestoneInstruments
        key={`instruments-${selected.id}`}
        task={selected}
        workspaceId={plan.workspaceId}
        denied={denied}
        onChanged={plan.refresh}
      />

      <div className="flex flex-col gap-2">
        <h3 className="text-label font-medium text-fg-muted">
          {t('projects.projectMilestones.clientPortal')}
        </h3>
        <label className="flex items-start gap-2 text-body">
          <input
            type="checkbox"
            aria-label={t('projects.projectMilestones.showTo', {
              client: clientLabel,
            })}
            disabled={denied || setVisibility.isPending}
            checked={selected.clientVisible}
            onChange={(e) => {
              if (e.target.checked)
                setVisibility.mutate({
                  task: selected,
                  clientVisible: true,
                  reason: '',
                })
              else setHideOpen(true)
            }}
          />
          <span>
            {t('projects.projectMilestones.showTo', {
              client: clientLabel,
            })}
            {selected.clientVisible && selected.sharedSince ? (
              <span className="block text-label text-fg-muted">
                {t('projects.projectMilestones.sharedSince', {
                  date: formatDay(selected.sharedSince, selected.timezone),
                })}
              </span>
            ) : null}
          </span>
        </label>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-label font-medium text-fg-muted">
          {t('projects.projectMilestones.dateHistory')}
        </h3>
        {dueChanges.data?.length ? (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {dueChanges.data.map((c) => (
              <li key={c.id} className="text-label leading-[17px]">
                <span className="text-fg-muted">
                  {c.fromDueAt
                    ? formatDay(c.fromDueAt, selected.timezone)
                    : '—'}{' '}
                  → {c.toDueAt ? formatDay(c.toDueAt, selected.timezone) : '—'}
                </span>{' '}
                {c.reason}
                <span className="block text-fg-muted">
                  {memberName(c.changedByUserId)} ·{' '}
                  {formatDate(c.changedAt, { time: true })}
                  {c.clientNotified
                    ? ` · ${t('projects.projectMilestones.clientTold', { client: clientLabel })}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Muted>{t('projects.projectMilestones.noDateChanges')}</Muted>
        )}
      </div>

      <Muted>
        {t('projects.projectMilestones.planRevision', {
          version: selected.metadataVersion,
          date: formatDate(selected.updatedAt),
        })}
      </Muted>
      {denied ? null : (
        <DeleteMilestoneButton
          task={selected}
          onDeleted={() => {
            plan.refresh()
            void plan.openMilestone({
              to: '/projects/$projectId/milestones',
              params: { projectId: plan.projectId },
              search: (prev) => ({ ...prev, m: undefined }),
            })
          }}
        />
      )}
    </aside>
  )
}

function MilestoneAccessNotice({
  loading,
  denied,
  leadName,
}: {
  loading: boolean
  denied: boolean
  leadName: string | null | undefined
}) {
  if (loading)
    return (
      <Muted className="mb-3 block">
        {t('projects.projectMilestones.checking')}
      </Muted>
    )

  if (!denied) return null

  return (
    <Notice tone="info" className="mb-3" icon="lock">
      {t('projects.projectMilestones.denied.notice')}
      {leadName
        ? ` ${t('projects.projectMilestones.denied.withLead', { name: leadName })}`
        : ` ${t('projects.projectMilestones.denied.noLead')}`}
    </Notice>
  )
}

function MilestoneIdentity({
  selected,
  phases,
  risk,
}: {
  selected: StudyTask
  phases: ReturnType<typeof useMilestonePlan>['phases']
  risk: MilestoneRisk | undefined
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-label text-fg-muted">
        {phases.find((p) => p.id === selected.workstreamId)?.name ??
          t('projects.projectMilestones.internalMilestone')}
      </span>
      <div className="font-heading text-doc font-semibold">
        {selected.title}
      </div>
      <div className="flex items-center gap-2">
        <Status tone={milestoneStatus(selected).tone}>
          {milestoneStatus(selected).label}
        </Status>
        {risk?.risk === 'at_risk' ? (
          <Status tone="review">
            {t('projects.projectMilestones.atRisk')}
          </Status>
        ) : null}
      </div>
    </div>
  )
}

function MilestoneRiskNotice({ risk }: { risk: MilestoneRisk | undefined }) {
  if (risk?.risk === 'late')
    return (
      <Notice tone="bad" title={t('projects.projectMilestones.status.late')}>
        {risk.riskReason}
      </Notice>
    )

  if (risk?.risk === 'at_risk')
    return (
      <Notice tone="warn" title={t('projects.projectMilestones.atRisk')}>
        {risk.riskReason}
      </Notice>
    )

  return null
}

/** Saved templates come first, so the cards show them before other plans. */
const MAX_TEMPLATE_CARDS = 6

function MilestoneTemplates({
  candidates,
  denied,
  onSelect,
}: {
  candidates: PlanTemplateCandidate[]
  denied: boolean
  onSelect: (id: string) => void
}) {
  return (
    <div className="mt-4 flex flex-col gap-2">
      <h3 className="text-label font-medium text-fg-muted">
        {t('projects.projectMilestones.template.title')}
      </h3>
      {candidates.length ? (
        <>
          <Muted>{t('projects.projectMilestones.template.explain')}</Muted>
          <div className="flex flex-wrap gap-2">
            {candidates.slice(0, MAX_TEMPLATE_CARDS).map((candidate) => (
              <div
                key={candidate.id}
                className="w-[240px] rounded-md border border-border bg-surface p-3"
              >
                <div className="text-body font-medium">{candidate.title}</div>
                <div className="text-label text-fg-muted">
                  {sourceKindLabel(candidate)} ·{' '}
                  {t('projects.projectMilestones.milestoneCount', {
                    count: candidate.milestones.length,
                  })}{' '}
                  ·{' '}
                  {candidate.milestones
                    .slice(0, 3)
                    .map((milestone) => milestone.title)
                    .join(' · ')}
                  {candidate.milestones.length > 3 ? '…' : ''}
                </div>
                <Button
                  size="sm"
                  className="mt-2"
                  disabled={denied}
                  onClick={() => onSelect(candidate.id)}
                >
                  {t('projects.projectMilestones.template.use')}
                </Button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <Muted>{t('projects.projectMilestones.template.none')}</Muted>
      )}
    </div>
  )
}

function sourceKindLabel(source: PlanTemplateCandidate): string {
  return source.kind === 'template'
    ? t('projects.projectMilestones.template.savedTemplate')
    : t('projects.projectMilestones.template.projectPlan')
}

function StartFromTemplateDialog({
  candidates,
  initialSourceId,
  onClose,
  onSubmit,
  busy,
}: {
  candidates: PlanTemplateCandidate[]
  initialSourceId: string
  onClose: () => void
  onSubmit: (input: { sourceId: string; startDate: string }) => void
  busy: boolean
}) {
  const [sourceId, setSourceId] = useState(initialSourceId)

  const [startDate, setStartDate] = useState(() =>
    appNow().toISOString().slice(0, 10),
  )

  const source = candidates.find((c) => c.id === sourceId)

  const previewColumns: RegistryColumn<PlanSourceMilestone>[] = [
    {
      id: 'milestone',
      header: t('projects.projectMilestones.columns.milestone'),
      cell: ({ row }) => row.original.title,
      meta: { headerClassName: 'pl-3!', cellClassName: 'pl-3!' },
    },
    {
      id: 'phase',
      header: t('projects.projectMilestones.add.phase'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.phase ?? t('projects.projectMilestones.add.noPhase')}
        </span>
      ),
    },
    {
      id: 'due',
      header: t('projects.projectMilestones.columns.due'),
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {startDate
            ? formatDate(
                `${templateDueDate(startDate, row.original.offsetDays)}T00:00:00Z`,
                { timeZone: 'UTC' },
              )
            : '—'}
        </span>
      ),
    },
    {
      id: 'visibility',
      header: t('projects.projectMilestones.columns.visibility'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.clientVisible
            ? t('projects.projectMilestones.visible')
            : t('projects.projectMilestones.internal')}
        </span>
      ),
      meta: {
        headerClassName: 'pr-3!',
        cellClassName: 'pr-3! text-fg-muted',
      },
    },
  ]

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(640px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.template.title')}
          description={t('projects.projectMilestones.template.dialogHint')}
        />
        <DialogBody>
          <Field
            label={t('projects.projectMilestones.template.field')}
            required
          >
            <PickerSelect
              noun="plan"
              aria-label={t('projects.projectMilestones.template.field')}
              value={sourceId}
              onChange={(id) => setSourceId(id)}
              options={candidates.map((candidate) => ({
                id: candidate.id,
                label: candidate.title,
                detail: `${sourceKindLabel(candidate)} · ${t(
                  'projects.projectMilestones.milestoneCount',
                  { count: candidate.milestones.length },
                )}`,
              }))}
            />
          </Field>
          <Field
            label={t('projects.projectMilestones.template.startDate')}
            required
          >
            <DateField
              value={startDate || undefined}
              onChange={(day) => setStartDate(day ?? '')}
              label={t('projects.projectMilestones.template.startDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
          {source ? (
            <div className="overflow-hidden rounded-md border border-border">
              <RegistryGrid
                label={t('projects.projectMilestones.template.preview')}
                rows={source.milestones}
                columns={previewColumns}
                getRowId={(milestone) => milestone.key}
                selectable={false}
              />
            </div>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !sourceId || !startDate}
            onClick={() => onSubmit({ sourceId, startDate })}
          >
            {t('projects.projectMilestones.template.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const NEW_PHASE = '__new__'

function AddMilestoneDialog({
  phases,
  onClose,
  onSubmit,
  busy,
}: {
  phases: { id: string; name: string }[]
  onClose: () => void
  onSubmit: (input: {
    title: string
    dueAt: string
    workstreamId: string
    newPhase: string
  }) => void
  busy: boolean
}) {
  const [title, setTitle] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [workstreamId, setWorkstreamId] = useState('')
  const [newPhase, setNewPhase] = useState('')
  const creatingPhase = workstreamId === NEW_PHASE

  const phaseTaken =
    creatingPhase &&
    phases.some(
      (p) => p.name.trim().toLowerCase() === newPhase.trim().toLowerCase(),
    )

  const phaseMissing = creatingPhase && !newPhase.trim()

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.add.title')}
          description={t('projects.projectMilestones.add.description')}
        />
        <DialogBody>
          <Field
            label={t('projects.projectMilestones.add.name')}
            required
            error={
              title.length > 0 && title.trim().length < 3
                ? t('projects.projectMilestones.add.nameError')
                : undefined
            }
          >
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('projects.projectMilestones.add.namePlaceholder')}
            />
          </Field>
          <Field label={t('projects.projectMilestones.add.dueDate')} required>
            <DateField
              value={dueAt || undefined}
              onChange={(day) => setDueAt(day ?? '')}
              label={t('projects.projectMilestones.add.dueDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
          <Field label={t('projects.projectMilestones.add.phase')}>
            <Select
              aria-label={t('projects.projectMilestones.add.phase')}
              value={workstreamId}
              onChange={(e) => setWorkstreamId(e.target.value)}
            >
              <option value="">
                {t('projects.projectMilestones.add.noPhase')}
              </option>
              {phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              <option value={NEW_PHASE}>
                {t('projects.projectMilestones.add.newPhase')}
              </option>
            </Select>
          </Field>
          {creatingPhase ? (
            <Field
              label={t('projects.projectMilestones.add.newPhaseName')}
              required
              error={
                phaseTaken
                  ? t('projects.projectMilestones.phases.taken')
                  : undefined
              }
            >
              <Input
                value={newPhase}
                maxLength={200}
                onChange={(e) => setNewPhase(e.target.value)}
                placeholder={t(
                  'projects.projectMilestones.phases.newPlaceholder',
                )}
              />
            </Field>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={
              busy ||
              title.trim().length < 3 ||
              !dueAt ||
              phaseMissing ||
              phaseTaken
            }
            onClick={() =>
              onSubmit({
                title: title.trim(),
                dueAt,
                workstreamId: creatingPhase ? '' : workstreamId,
                newPhase: creatingPhase ? newPhase.trim() : '',
              })
            }
          >
            {t('projects.projectMilestones.addMilestone')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A condition's name with rename, move and remove controls beside it. */
function ConditionEditing({
  name,
  denied,
  busy,
  first,
  last,
  onRename,
  onRemove,
  onMove,
}: {
  name: string
  denied: boolean
  busy: boolean
  first: boolean
  last: boolean
  onRename: (name: string) => void
  onRemove: () => void
  onMove: (step: -1 | 1) => void
}) {
  const [renaming, setRenaming] = useState<string | null>(null)

  return (
    <>
      {renaming === null ? (
        <span className="min-w-0 flex-1">{name}</span>
      ) : (
        <Input
          autoFocus
          className="h-7 min-w-0 flex-1"
          aria-label={t('projects.projectMilestones.condition.nameOf', {
            name,
          })}
          value={renaming}
          maxLength={200}
          onChange={(e) => setRenaming(e.target.value)}
          onBlur={() => {
            const next = renaming.trim()

            if (next && next !== name) onRename(next)
            setRenaming(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()

            if (e.key === 'Escape') setRenaming(null)
          }}
        />
      )}
      {denied ? null : (
        <span className="flex shrink-0 items-center">
          <IconButton
            icon="edit"
            label={t('projects.projectMilestones.condition.rename', {
              name,
            })}
            onClick={() => setRenaming(name)}
          />
          <IconButton
            icon="arrowUp"
            label={t('projects.projectMilestones.condition.moveUp', {
              name,
            })}
            disabled={busy || first}
            onClick={() => onMove(-1)}
          />
          <IconButton
            icon="arrowDown"
            label={t('projects.projectMilestones.condition.moveDown', {
              name,
            })}
            disabled={busy || last}
            onClick={() => onMove(1)}
          />
          <IconButton
            icon="trash"
            label={t('projects.projectMilestones.condition.remove', {
              name,
            })}
            disabled={busy}
            onClick={onRemove}
          />
        </span>
      )}
    </>
  )
}

function ConditionItem({
  condition,
  choices,
  denied,
  busy,
  first,
  last,
  onToggle,
  onLink,
  onRename,
  onRemove,
  onMove,
}: {
  condition: {
    name: string
    status: string
    linkedRecordId: string | null
    linkedRecordIdentifier: string | null
  }
  choices: { id: string; identifier: string; title: string; status: string }[]
  denied: boolean
  busy: boolean
  first: boolean
  last: boolean
  onToggle: () => void
  onLink: (recordIdentifier: string) => void
  onRename: (name: string) => void
  onRemove: () => void
  onMove: (step: -1 | 1) => void
}) {
  const met = condition.status === 'delivered'
  const [linking, setLinking] = useState(false)
  const [identifier, setIdentifier] = useState('')
  const linked = choices.find((r) => r.id === condition.linkedRecordId)
  const linkedStatus = linked ? `· ${statusLabel(linked.status)}` : null

  return (
    <li className="flex flex-col gap-1 text-body">
      <div className="flex items-start gap-2">
        <Status tone={met ? 'ok' : 'none'}>
          {met
            ? t('projects.projectMilestones.condition.met')
            : t('projects.projectMilestones.condition.open')}
        </Status>
        <ConditionEditing
          name={condition.name}
          denied={denied}
          busy={busy}
          first={first}
          last={last}
          onRename={onRename}
          onRemove={onRemove}
          onMove={onMove}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 pl-1 text-label text-fg-muted">
        {condition.linkedRecordId ? (
          <>
            <Link
              to="/records/$recordId"
              params={{ recordId: condition.linkedRecordId }}
              className="text-accent-text underline"
            >
              {condition.linkedRecordIdentifier ??
                t('projects.projectMilestones.condition.linkedRecord')}
            </Link>
            {linkedStatus ? <span>{linkedStatus}</span> : null}
          </>
        ) : (
          <span>{t('projects.projectMilestones.condition.noRecord')}</span>
        )}
        {denied ? null : (
          <>
            <Button size="sm" disabled={busy} onClick={onToggle}>
              {met
                ? t('projects.projectMilestones.condition.reopen')
                : t('projects.projectMilestones.condition.markMet')}
            </Button>
            <Button size="sm" onClick={() => setLinking((on) => !on)}>
              {condition.linkedRecordId
                ? t('projects.projectMilestones.condition.changeRecord')
                : t('projects.projectMilestones.condition.linkRecord')}
            </Button>
          </>
        )}
      </div>
      {linking && !denied ? (
        <div className="flex items-center gap-1.5">
          <PickerSelect
            noun="record"
            aria-label={t('projects.projectMilestones.condition.evidenceFor', {
              name: condition.name,
            })}
            className="h-8 min-w-0 flex-1 text-xs"
            value={identifier}
            onChange={(id) => setIdentifier(id)}
            placeholder={t('projects.projectMilestones.condition.choose')}
            options={choices.map((r) => ({
              ...recordOption(r),
              id: r.identifier,
            }))}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={busy || identifier.trim().length === 0}
            onClick={() => {
              onLink(identifier.trim())
              setLinking(false)
              setIdentifier('')
            }}
          >
            {t('projects.projectMilestones.condition.link')}
          </Button>
        </div>
      ) : null}
    </li>
  )
}

function AddConditionForm({
  busy,
  onAdd,
}: {
  busy: boolean
  onAdd: (name: string) => void
}) {
  const [name, setName] = useState('')

  return (
    <div className="flex items-center gap-1.5">
      <Input
        aria-label={t('projects.projectMilestones.condition.new')}
        className="h-8 text-xs"
        placeholder={t('projects.projectMilestones.condition.newPlaceholder')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        size="sm"
        disabled={busy || name.trim().length === 0}
        onClick={() => {
          onAdd(name.trim())
          setName('')
        }}
      >
        {t('projects.projectMilestones.condition.add')}
      </Button>
    </div>
  )
}

function MoveDateDialog({
  task,
  clientLabel,
  onClose,
  onSubmit,
  busy,
}: {
  task: StudyTask
  clientLabel: string
  onClose: () => void
  onSubmit: (input: {
    dueAt: string
    reason: string
    notifyClient: boolean
  }) => void
  busy: boolean
}) {
  const [dueAt, setDueAt] = useState(() => task.dueAt?.slice(0, 10) ?? '')
  const [reason, setReason] = useState('')
  const [notifyClient, setNotifyClient] = useState(task.clientVisible)

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.moveDate.title')}
          description={t('projects.projectMilestones.moveDate.description')}
        />
        <DialogBody>
          <Field label={t('projects.projectMilestones.moveDate.current')}>
            <Input value={formatDate(task.dueAt)} disabled />
          </Field>
          <Field
            label={t('projects.projectMilestones.moveDate.newDate')}
            required
          >
            <DateField
              value={dueAt || undefined}
              onChange={(day) => setDueAt(day ?? '')}
              label={t('projects.projectMilestones.moveDate.newDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
          <Field
            label={t('projects.projectMilestones.moveDate.reason')}
            required
            hint={
              task.clientVisible
                ? t('projects.projectMilestones.moveDate.reasonHint', {
                    client: clientLabel,
                  })
                : undefined
            }
          >
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('projects.projectMilestones.moveDate.placeholder')}
            />
          </Field>
          {task.clientVisible ? (
            <label className="flex items-center gap-2 text-body">
              <input
                type="checkbox"
                checked={notifyClient}
                onChange={(e) => setNotifyClient(e.target.checked)}
              />
              {t('projects.projectMilestones.moveDate.tell', {
                client: clientLabel,
              })}
            </label>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !dueAt || reason.trim().length < 3}
            onClick={() =>
              onSubmit({ dueAt, reason: reason.trim(), notifyClient })
            }
          >
            {t('projects.projectMilestones.moveDate.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function HideFromClientDialog({
  clientLabel,
  onClose,
  onSubmit,
  busy,
}: {
  clientLabel: string
  onClose: () => void
  onSubmit: (reason: string) => void
  busy: boolean
}) {
  const [reason, setReason] = useState('')
  const tooShort = reason.trim().length < 3

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.hide.title', {
            client: clientLabel,
          })}
          description={t('projects.projectMilestones.hide.description', {
            client: clientLabel,
          })}
        />
        <DialogBody>
          <Field
            label={t('projects.projectMilestones.hide.reason')}
            required
            error={
              reason.length > 0 && tooShort
                ? t('projects.projectMilestones.hide.reasonError')
                : undefined
            }
          >
            <Input
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('projects.projectMilestones.hide.placeholder')}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || tooShort}
            onClick={() => onSubmit(reason.trim())}
          >
            {t('projects.projectMilestones.hide.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
