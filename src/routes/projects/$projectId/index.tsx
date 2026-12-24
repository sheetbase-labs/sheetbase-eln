import { useMemo, useState } from 'react'
import { Person } from '#/components/ui/person'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Section } from '#/components/ui/layout'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import {
  backgroundTaskKeys,
  startBackgroundExport,
} from '#/lib/background-tasks/client'
import { ELN_EXPORT_MAX_EXPERIMENTS } from '#/lib/eln/limits'
import { Status } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  useProjectMilestones,
  useProjectSummary,
} from '#/components/projects/project-data'
import { experimentStatus } from '#/components/experiments/experiments-data'
import {
  fetchRecordsForProject,
  formatDate,
  notebookDataClient,
  notebookQueryKeys,
} from '#/lib/notebook-data'
import { ObjectLink } from '#/components/ui/object-link'
import { useUserNames } from '#/lib/user-names'
import { now } from '#/lib/clock'
import { daysUntilDate } from '#/lib/calendar-days'
import { formatListDate } from '#/lib/list-date'
import { t } from '#/copy'
import { useHasCapability } from '#/lib/use-capability'
import { useCanManageProject } from '#/lib/project-permissions'
import { ProjectDescription } from '#/components/projects/project-description'
import {
  ElnImportButton,
  ElnImportDialog,
} from '#/components/projects/eln-import-dialog'

export const Route = createFileRoute('/projects/$projectId/')({
  component: ProjectOverview,
})

interface MilestoneTone {
  tone: 'draft' | 'progress' | 'ok' | 'bad' | 'none'
  label: string
}

function milestoneTone(status: string, dueAt: string | null): MilestoneTone {
  if (status !== 'delivered' && dueAt) {
    const days = daysUntilDate(dueAt, now())

    if (days !== null && days < 0)
      return { tone: 'bad', label: t('projects.projectOverview.overdue') }
  }

  switch (status) {
    case 'planned':
      return { tone: 'draft', label: t('projects.projectOverview.planned') }
    case 'in_progress':
      return {
        tone: 'progress',
        label: t('projects.projectOverview.inProgress'),
      }
    case 'delivered':
      return { tone: 'ok', label: t('projects.projectOverview.delivered') }
    case 'overdue':
      return { tone: 'bad', label: t('projects.projectOverview.overdue') }
    default:
      return {
        tone: 'none',
        label: status
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()),
      }
  }
}

function ProjectOverview() {
  const canWrite = useHasCapability('record.create')
  const [importOpen, setImportOpen] = useState(false)
  const queryClient = useQueryClient()
  const { projectId } = Route.useParams()
  const { project } = useProjectSummary(projectId)
  const { context } = Route.useRouteContext()

  const { canManage } = useCanManageProject(
    projectId,
    project?.leadUserId,
    context.user.id,
  )

  const milestonesQuery = useProjectMilestones(projectId)

  const milestones = (milestonesQuery.data ?? []).filter(
    (m) => m.kind === 'milestone',
  )

  const recordsQuery = useQuery({
    queryKey: notebookQueryKeys.records(projectId),
    queryFn: () => fetchRecordsForProject(notebookDataClient, projectId),
  })

  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])

  const experiments = useMemo(
    () =>
      records
        .filter((r) => r.kind === 'experiment')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 5),
    [records],
  )

  const ownerIds = useMemo(
    () => experiments.map((e) => e.createdByUserId),
    [experiments],
  )

  const { userLabel } = useUserNames(ownerIds)

  if (!project) return null

  const experimentColumns: RegistryColumn<(typeof experiments)[number]>[] = [
    {
      id: 'identifier',
      header: t('projects.projectOverview.columns.id'),
      cell: ({ row }) => (
        <ObjectLink
          kind="experiment"
          id={row.original.id}
          identifier={row.original.identifier}
        />
      ),
    },
    {
      id: 'title',
      header: t('projects.projectOverview.columns.experiment'),
      cell: ({ row }) => (
        <ObjectLink kind="experiment" id={row.original.id} mono={false}>
          <span className="font-medium">{row.original.title}</span>
        </ObjectLink>
      ),
    },
    {
      id: 'owner',
      header: t('projects.projectOverview.columns.owner'),
      cell: ({ row }) => (
        <Person
          name={userLabel(row.original.createdByUserId)}
          userId={row.original.createdByUserId}
        />
      ),
    },
    {
      id: 'status',
      header: t('projects.projectOverview.columns.status'),
      cell: ({ row }) => {
        const status = experimentStatus(row.original.status)

        return <Status tone={status.tone}>{status.label}</Status>
      },
    },
    {
      id: 'updated',
      header: t('projects.projectOverview.columns.updated'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {formatListDate(row.original.updatedAt, now())}
        </span>
      ),
      meta: {
        ...rightAligned<(typeof experiments)[number]>().meta,
        cellClassName: 'text-right text-fg-muted',
      },
    },
  ]

  const loaded = milestonesQuery.isSuccess && recordsQuery.isSuccess

  if (loaded && milestones.length === 0 && experiments.length === 0) {
    return (
      <>
        <div className="flex min-w-0 flex-1 flex-col gap-[26px] overflow-auto px-4 py-[22px] md:px-8">
          <ProjectDescription project={project} canEdit={canManage} />
          <EmptyState
            className="py-2"
            title={t('projects.projectOverview.nothingYet.title')}
            description={t('projects.projectOverview.nothingYet.body')}
            action={
              canWrite ? (
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    nativeButton={false}
                    render={
                      <Link
                        to="/projects/$projectId/milestones"
                        params={{ projectId }}
                      />
                    }
                  >
                    {t('projects.projectOverview.milestones.add')}
                  </Button>
                  <ElnImportButton onOpen={() => setImportOpen(true)} />
                </div>
              ) : undefined
            }
          />
        </div>
        <ElnImportDialog
          projectId={projectId}
          open={importOpen}
          onOpenChange={setImportOpen}
        />
      </>
    )
  }

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-[26px] overflow-auto px-4 py-[22px] md:px-8">
        <ProjectDescription project={project} canEdit={canManage} />
        <OverviewMilestones milestones={milestones} />

        {experiments.length ? (
          <Section
            title={t('projects.projectOverview.experiments.title')}
            count={project.experimentCount}
            action={
              <div className="flex flex-wrap gap-2">
                {canWrite ? (
                  <ElnImportButton onOpen={() => setImportOpen(true)} />
                ) : null}
                {project.experimentCount > ELN_EXPORT_MAX_EXPERIMENTS ? (
                  <Button
                    onClick={() =>
                      void startBackgroundExport(notebookDataClient, projectId)
                        .then((started) => {
                          void queryClient.invalidateQueries({
                            queryKey: backgroundTaskKeys.all,
                          })
                          toast(
                            t('backgroundTasks.toast.exportStarted', {
                              count: started.total,
                            }),
                            {
                              description: t(
                                'backgroundTasks.toast.startedBody',
                              ),
                            },
                          )
                        })
                        .catch((error: unknown) =>
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : t('backgroundTasks.toast.couldNotStart'),
                          ),
                        )
                    }
                  >
                    {t('projects.projectOverview.experiments.export')}
                  </Button>
                ) : (
                  <Button
                    nativeButton={false}
                    render={
                      <a
                        href={`/api/export/project/${projectId}/eln`}
                        aria-label={t(
                          'projects.projectOverview.experiments.export',
                        )}
                      />
                    }
                  >
                    {t('projects.projectOverview.experiments.export')}
                  </Button>
                )}
              </div>
            }
          >
            <TableBox>
              <RegistryGrid
                label={t('projects.projectOverview.experiments.title')}
                rows={experiments}
                columns={experimentColumns}
                getRowId={(e) => e.id}
                selectable={false}
              />
            </TableBox>
          </Section>
        ) : null}
      </div>
      <ElnImportDialog
        projectId={projectId}
        open={importOpen}
        onOpenChange={setImportOpen}
      />
    </>
  )
}

function OverviewMilestones({
  milestones,
}: {
  milestones: NonNullable<ReturnType<typeof useProjectMilestones>['data']>
}) {
  if (milestones.length === 0) return null

  const milestoneColumns: RegistryColumn<(typeof milestones)[number]>[] = [
    {
      id: 'milestone',
      header: t('projects.projectOverview.columns.milestone'),
      cell: ({ row }) => (
        <span className="font-medium">{row.original.name}</span>
      ),
    },
    {
      id: 'status',
      header: t('projects.projectOverview.columns.status'),
      cell: ({ row }) => {
        const tone = milestoneTone(row.original.status, row.original.dueAt)

        return <Status tone={tone.tone}>{tone.label}</Status>
      },
    },
    {
      id: 'due',
      header: t('projects.projectOverview.columns.due'),
      cell: ({ row }) => (
        <span className="text-fg-muted">{formatDate(row.original.dueAt)}</span>
      ),
    },
    {
      id: 'evidence',
      header: t('projects.projectOverview.columns.evidence'),
      cell: ({ row }) =>
        row.original.linkedRecordId ? (
          <Link
            to="/records/$recordId"
            params={{ recordId: row.original.linkedRecordId }}
            className="text-link"
          >
            <span className="mono">
              {row.original.linkedRecordIdentifier ??
                t('projects.projectOverview.record')}
            </span>
          </Link>
        ) : (
          <span className="text-fg-muted">—</span>
        ),
    },
  ]

  return (
    <Section
      title={t('projects.projectOverview.milestones.title')}
      count={milestones.length}
    >
      <TableBox>
        <RegistryGrid
          label={t('projects.projectOverview.milestones.label')}
          rows={milestones}
          columns={
            milestones.some((milestone) => milestone.linkedRecordId)
              ? milestoneColumns
              : milestoneColumns.filter((column) => column.id !== 'evidence')
          }
          getRowId={(milestone) => milestone.id}
          selectable={false}
        />
      </TableBox>
    </Section>
  )
}
