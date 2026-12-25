import { useMemo, useState } from 'react'
import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute, redirect } from '@tanstack/react-router'

import { ListLoadError } from '#/components/ui/list-load-error'
import type { ProjectListCol } from '#/components/projects/project-list'
import {
  ProjectList,
  ProjectListOutOfRange,
} from '#/components/projects/project-list'
import { Pager } from '#/components/ui/pager'
import { Tabs } from '#/components/ui/tabs'
import { ProjectSheets } from '#/components/projects/project-sheets'
import { ProjectFolders } from './-folders-panel'
import {
  PROJECT_LIST_PAGE_SIZE,
  parseProjectPage,
  projectPageSummary,
} from '#/components/projects/project-lists'
import { useUserNames } from '#/lib/user-names'
import { notebookDataClient } from '#/lib/notebook-data'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import { hasCapability } from '#/lib/capability'
import {
  FileRowMenu,
  RenameFileDialog,
  UploadFilesButton,
  useFileActions,
} from './-files-actions'
import type { ProjectFile } from './-files-data'
import { fetchProjectFilesPage, toFileDisplayRows } from './-files-data'

export const Route = createFileRoute('/projects/$projectId/files')({
  validateSearch: (search) => {
    const value = z
      .union([z.string(), z.number(), z.null()])
      .optional()
      .catch(undefined)
      .parse(search.page)

    const page = parseProjectPage(value)

    const view = z
      .enum(['folders', 'sheets'])
      .optional()
      .catch(undefined)
      .parse(search.view)

    const result: FilesSearch = {}

    if (page > 1) result.page = page

    if (view) result.view = view

    return result
  },
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    return { context }
  },
  component: ProjectFilesPage,
})

type FilesView = 'folders' | 'sheets'

interface FilesSearch {
  page?: number
  view?: FilesView
}

function ProjectFilesPage() {
  const { projectId } = Route.useParams()
  const { view } = Route.useSearch()
  const params = { projectId }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="px-4 pt-3 md:px-6">
        <Tabs
          mode="url"
          variant="segment"
          label={t('projects.projectFiles.views.label')}
          value={view ?? 'files'}
          items={[
            {
              key: 'files',
              label: t('projects.projectFiles.views.files'),
              link: { to: '/projects/$projectId/files', params, search: {} },
            },
            {
              key: 'folders',
              label: t('projects.projectFiles.views.folders'),
              link: {
                to: '/projects/$projectId/files',
                params,
                search: { view: 'folders' },
              },
            },
            {
              key: 'sheets',
              label: t('projects.projectFiles.views.sheets'),
              link: {
                to: '/projects/$projectId/files',
                params,
                search: { view: 'sheets' },
              },
            },
          ]}
        />
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        {view === 'folders' ? (
          <ProjectFolders projectId={projectId} />
        ) : view === 'sheets' ? (
          <ProjectSheets projectId={projectId} />
        ) : (
          <ProjectFilesTab />
        )}
      </div>
    </div>
  )
}

function ProjectFilesTab() {
  const { projectId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const { page: pageParam } = Route.useSearch()
  const page = pageParam ?? 1
  const [showDeleted, setShowDeleted] = useState(false)
  const [renaming, setRenaming] = useState<ProjectFile | null>(null)
  const actions = useFileActions()
  const view = showDeleted ? 'deleted' : 'current'
  const canWrite = hasCapability(context.workspace?.role, 'record.create')

  const query = useQuery({
    queryKey: ['ui-port', 'project-files', projectId, page, view],
    queryFn: () =>
      fetchProjectFilesPage(notebookDataClient, projectId, page, view),
    enabled: projectId.length > 0,
    staleTime: 15_000,
  })

  const rows = useMemo(() => query.data?.rows ?? [], [query.data?.rows])
  const total = query.data?.total ?? 0

  const { userLabel } = useUserNames(
    useMemo(
      () => rows.flatMap((file) => (file.uploadedBy ? [file.uploadedBy] : [])),
      [rows],
    ),
  )

  const display = useMemo(
    () => toFileDisplayRows(rows, userLabel),
    [rows, userLabel],
  )

  const { mutate: deleteFile } = actions.remove
  const { mutate: restoreFile } = actions.restore

  // One column list per view, so an open row menu survives the list refreshing.
  const cols = useMemo<ProjectListCol<(typeof display)[number]>[]>(
    () => [
      {
        key: 'name',
        label: t('projects.projectFiles.columns.name'),
        cell: (file) => (
          <Link
            to="/records/$recordId"
            params={{ recordId: file.key }}
            className="hover:underline"
          >
            {file.name}
          </Link>
        ),
      },
      {
        key: 'kind',
        label: t('projects.projectFiles.columns.kind'),
        cell: (file) => file.kind,
      },
      {
        key: 'size',
        label: t('projects.projectFiles.columns.size'),
        align: 'right',
        cell: (file) => file.size,
      },
      {
        key: 'uploadedBy',
        label: t('projects.projectFiles.columns.uploadedBy'),
        cell: (file) => file.uploadedBy,
      },
      {
        key: 'uploaded',
        label: t('projects.projectFiles.columns.uploaded'),
        align: 'right',
        className: 'text-fg-muted',
        cell: (file) => file.uploaded,
      },
      ...(canWrite
        ? [
            {
              key: 'actions',
              label: t('projects.projectFiles.columns.actions'),
              hideLabel: true,
              align: 'right' as const,
              cell: (file: (typeof display)[number]) => (
                <FileRowMenu
                  file={file.file}
                  deleted={showDeleted}
                  onRename={setRenaming}
                  onDelete={deleteFile}
                  onRestore={restoreFile}
                />
              ),
            },
          ]
        : []),
    ],
    [canWrite, showDeleted, deleteFile, restoreFile],
  )

  if (query.isError) {
    return (
      <div className="flex min-w-0 flex-1 flex-col overflow-auto px-4 py-[22px] md:px-6">
        <ListLoadError
          error={query.error}
          onRetry={() => void query.refetch()}
          list={t('projects.projectFiles.what')}
        />
      </div>
    )
  }

  const { pageCount, start, end } = projectPageSummary(page, total)

  if (total > 0 && page > pageCount) {
    return (
      <ProjectListOutOfRange
        total={total}
        label={t('projects.projectFiles.noun')}
        link={{
          to: '/projects/$projectId/files',
          params: { projectId },
          search: {},
        }}
      />
    )
  }

  return (
    <>
      <ProjectList
        title={
          showDeleted
            ? t('projects.projectFiles.deletedTitle')
            : t('projects.projectFiles.title')
        }
        count={total}
        action={
          <span className="flex items-center gap-3">
            <button
              type="button"
              className="text-label text-link"
              onClick={() => setShowDeleted((value) => !value)}
            >
              {showDeleted
                ? t('projects.projectFiles.showCurrent')
                : t('projects.projectFiles.showDeleted')}
            </button>
            {canWrite && !showDeleted ? (
              <UploadFilesButton projectId={projectId} />
            ) : null}
          </span>
        }
        cols={cols}
        rows={display}
        mobile={display.map((file) => ({
          key: file.key,
          title: file.name,
          meta: (
            <>
              <span className="mono">{file.id}</span> · {file.kind} ·{' '}
              {file.size} · {file.uploaded}
            </>
          ),
          link: { to: '/records/$recordId', params: { recordId: file.key } },
        }))}
        empty={
          showDeleted
            ? {
                icon: 'archive',
                title: t('projects.projectFiles.empty.deletedTitle'),
                body: t('projects.projectFiles.empty.deletedBody'),
              }
            : {
                icon: 'upload',
                title: t('projects.projectFiles.empty.title'),
                body: t('projects.projectFiles.empty.body'),
              }
        }
        footer={
          total > PROJECT_LIST_PAGE_SIZE ? (
            <Pager
              page={page}
              pageCount={pageCount}
              start={start}
              end={end}
              total={total}
              noun={t('projects.projectFiles.noun')}
              linkFor={(next) => ({
                to: '/projects/$projectId/files',
                params: { projectId },
                search: { page: next },
              })}
            />
          ) : undefined
        }
      />
      <RenameFileDialog
        file={renaming}
        actions={actions}
        onClose={() => setRenaming(null)}
      />
    </>
  )
}
