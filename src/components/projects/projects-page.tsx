import { useEffect, useRef, useState } from 'react'

import { ListLoadError } from '#/components/ui/list-load-error'
import { toast } from '#/components/ui/sonner'
import { useHasProjectAccess } from './project-access'
import { t } from '#/copy'

import {
  createDisabledBodyText,
  createDisabledReasonText,
  projectsView,
} from './projects-page-model'
import type { NewProjectInput, ProjectsSearch } from './projects-page-model'
import { ProjectsEmptyState, ProjectsLoading } from './projects-page-states'
import { ProjectsListBody } from './projects-list-body'
import { ProjectsHeader } from './projects-header'
import { ArchiveConfirmDialog } from './archive-confirm-dialog'
import { ProjectPeek } from './project-peek'
import { useProjectPeek } from './use-project-peek'
import { useOpenProject } from './use-project-open'
import { ImportProjectsDialog } from './import-projects-dialog'
import { NewProjectDialog } from './new-project-dialog'
import { usePageCreate } from '#/components/shell/page-create'
import { useProjectCreateIntent } from './use-project-create-intent'
import { useProjectSelection } from './use-project-selection'
import type { ProjectRow } from './types'

export type { ProjectRow } from './types'

export type {
  ArchivedMode,
  NewProjectInput,
  ProjectsSearch,
  ProjectsSort,
  ProjectsTab,
} from './projects-page-model'

export { archivedModeFor } from './projects-page-filters'

const NO_OPTIONS: { id: string; label: string }[] = []

export function ProjectsPage({
  projects,
  me,
  meId,
  canCreate = true,
  loading = false,
  error = null,
  onRetry,
  onOpenProject,
  search,
  setSearch,
  onCreate,
  creating = false,
  createError = null,
  createdProjectId = null,
  clientOptions = NO_OPTIONS,
  memberOptions = NO_OPTIONS,
  canCreateClient = false,
}: {
  projects: ProjectRow[]
  me: string
  meId?: string
  canCreate?: boolean
  loading?: boolean
  error?: Error | null
  onRetry?: () => void

  onOpenProject?: (p: ProjectRow) => void
  search: ProjectsSearch
  setSearch: (patch: Partial<ProjectsSearch>) => void
  onCreate: (input: NewProjectInput) => void
  creating?: boolean
  createError?: string | null

  createdProjectId?: string | null
  clientOptions?: { id: string; label: string }[]
  memberOptions?: { id: string; label: string }[]

  canCreateClient?: boolean
}) {
  const openProject = useOpenProject(onOpenProject)
  const hasProjectAccess = useHasProjectAccess()
  const view = projectsView(projects, search, me, meId)

  const { tab, counts, rows } = view

  const intent = useProjectCreateIntent({
    canCreate,
    requested: search.new,
    createdProjectId,
    setSearch,
  })

  useEffect(() => {
    if (createdProjectId && search.new) setSearch({ new: undefined })
  }, [createdProjectId, search.new, setSearch])

  usePageCreate('project', canCreate ? intent.request : null)

  const refusedNewProject = useRef(false)

  useEffect(() => {
    if (!search.new) {
      refusedNewProject.current = false

      return
    }

    if (canCreate || refusedNewProject.current) return
    refusedNewProject.current = true
    toast.error(createDisabledReasonText(), {
      description: createDisabledBodyText(),
    })
    setSearch({ new: undefined })
  }, [search.new, canCreate, setSearch])

  const selection = useProjectSelection({ meId, rows })

  const { peeked, setPeek } = useProjectPeek(rows)
  const [importing, setImporting] = useState(false)

  const createDisabledReason = !canCreate
    ? createDisabledReasonText()
    : loading
      ? t('projects.projectsPage.waitingForList')
      : null

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ProjectsHeader
          hasProjects={projects.length > 0}
          loading={loading}
          canCreate={canCreate}
          createDisabledReason={createDisabledReason}
          onImport={() => setImporting(true)}
          tab={tab}
          counts={counts}
          search={search}
        />

        {error ? (
          <ListLoadError
            list={t('common.lists.projects')}
            error={error}
            onRetry={() => onRetry?.()}
          />
        ) : loading ? (
          <ProjectsLoading />
        ) : projects.length ? (
          <>
            <ProjectsListBody
              view={view}
              projects={projects}
              search={search}
              setSearch={setSearch}
              selection={selection}
              openProject={openProject}
              peekId={peeked?.id ?? null}
              onPeek={(project) => setPeek(project.id)}
            />
          </>
        ) : (
          <ProjectsEmptyState
            noAccess={hasProjectAccess === false}
            canCreate={canCreate}
            onNew={intent.request}
          />
        )}
      </div>

      {peeked && !loading && !error ? (
        <ProjectPeek project={peeked} onClose={() => setPeek(false)} />
      ) : null}

      <ArchiveConfirmDialog selection={selection} />

      <ImportProjectsDialog
        open={importing}
        onOpenChange={setImporting}
        clientOptions={clientOptions}
        memberOptions={memberOptions}
      />

      <NewProjectDialog
        open={intent.open}
        onOpenChange={(open) => {
          if (open) return
          intent.close()
        }}
        onCreate={onCreate}
        creating={creating}
        error={createError}
        clientOptions={clientOptions}
        memberOptions={memberOptions}
        meId={meId}
        canCreateClient={canCreateClient}
      />
    </div>
  )
}
