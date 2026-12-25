import { ListLoadError } from '#/components/ui/list-load-error'
import { objectLinkClass } from '#/components/ui/object-link'
import { cn } from '#/lib/utils'
import { Link, createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'

import { Status } from '#/components/ui/status'
import { Pager } from '#/components/ui/pager'
import {
  ProjectList,
  ProjectListOutOfRange,
} from '#/components/projects/project-list'
import {
  projectPageSummary,
  useProjectDatasetsPage,
  PROJECT_LIST_PAGE_SIZE,
} from '#/components/projects/project-lists'
import { datasetValidation } from '#/components/datasets/datasets-data'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'

const projectSearchSchema = z.object({
  page: z.coerce.number().int().safe().positive().catch(1),
})

export const Route = createFileRoute('/projects/$projectId/datasets')({
  validateSearch: (search): { page?: number } => {
    const { page } = projectSearchSchema.parse(search)

    return page > 1 ? { page } : {}
  },
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    return { context }
  },
  component: ProjectDatasetsTab,
})

function ProjectDatasetsTab() {
  const { projectId } = Route.useParams()
  const { page: pageParam } = Route.useSearch()
  const page = pageParam ?? 1
  const query = useProjectDatasetsPage(projectId, page)
  const rows = query.data?.rows ?? []
  const total = query.data?.total ?? 0

  const display = rows.map((d) => ({ key: d.uuid, ...d }))

  if (query.isError) {
    return (
      <div className="flex min-w-0 flex-1 flex-col overflow-auto px-4 py-[22px] md:px-6">
        <ListLoadError
          error={query.error}
          onRetry={() => void query.refetch()}
          list={t('projects.projectDatasets.what')}
        />
      </div>
    )
  }

  const { pageCount, start, end } = projectPageSummary(page, total)

  if (total > 0 && page > pageCount) {
    return (
      <ProjectListOutOfRange
        total={total}
        label={t('projects.projectDatasets.noun')}
        link={{
          to: '/projects/$projectId/datasets',
          params: { projectId },
          search: {},
        }}
      />
    )
  }

  return (
    <ProjectList
      title={t('projects.projectDatasets.title')}
      count={total}
      action={
        <Link to="/datasets" className="text-label text-link">
          {t('projects.projectDatasets.all')}
        </Link>
      }
      cols={[
        {
          key: 'id',
          label: t('projects.projectDatasets.columns.id'),
          cell: (d) => (
            <Link
              to="/datasets/$datasetId"
              params={{ datasetId: d.key }}
              className={cn('mono', objectLinkClass)}
            >
              {d.id}
            </Link>
          ),
        },
        {
          key: 'name',
          label: t('projects.projectDatasets.columns.name'),
          cell: (d) => <span className="font-medium">{d.name}</span>,
        },
        {
          key: 'model',
          label: t('projects.projectDatasets.columns.model'),
          cell: (d) => d.model,
        },
        {
          key: 'rows',
          label: t('projects.projectDatasets.columns.rows'),
          align: 'right',
          cell: (d) => d.rows,
        },
        {
          key: 'validation',
          label: t('projects.projectDatasets.columns.validation'),
          cell: (d) => {
            const v = datasetValidation(d)

            return <Status tone={v.tone}>{v.label}</Status>
          },
        },
      ]}
      rows={display}
      mobile={display.map((d) => ({
        key: d.key,
        title: d.name,
        meta: (
          <>
            <span className="mono">{d.id}</span> ·{' '}
            {t('common.counts.rows', { count: d.rows })}
          </>
        ),
        status: datasetValidation(d),
        link: { to: '/datasets/$datasetId', params: { datasetId: d.key } },
      }))}
      empty={{
        icon: 'database',
        title: t('projects.projectDatasets.empty.title'),
        body: t('projects.projectDatasets.empty.body'),
      }}
      footer={
        total > PROJECT_LIST_PAGE_SIZE ? (
          <Pager
            page={page}
            pageCount={pageCount}
            start={start}
            end={end}
            total={total}
            noun={t('projects.projectDatasets.noun')}
            linkFor={(next) => ({
              to: '/projects/$projectId/datasets',
              params: { projectId },
              search: { page: next },
            })}
          />
        ) : undefined
      }
    />
  )
}
