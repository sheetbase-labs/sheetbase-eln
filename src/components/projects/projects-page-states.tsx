import { Button } from '#/components/ui/button'
import { TableSkeleton } from '#/components/ui/page-skeleton'
import { t } from '#/copy'

import { NO_PROJECT_ACCESS_BODY, noProjectAccessTitle } from './project-access'
import { createDisabledBodyText, tabLabel } from './projects-page-model'
import type { ArchivedMode, ProjectsTab } from './projects-page-model'
import { EmptyState } from '#/components/ui/empty-state'

export function ProjectsLoading() {
  return (
    <div role="status">
      <span className="sr-only">{t('projects.projectsPage.loading')}</span>
      <TableSkeleton columns={5} rows={8} />
    </div>
  )
}

export function ProjectsEmptyState({
  onNew,
  noAccess,
  canCreate,
}: {
  onNew: () => void
  noAccess: boolean
  canCreate: boolean
}) {
  return (
    <EmptyState
      icon={noAccess ? 'lock' : 'folder'}
      title={
        noAccess
          ? noProjectAccessTitle('projects')
          : t('projects.projectsPage.empty.title')
      }
      description={
        <>
          <span>
            {noAccess
              ? NO_PROJECT_ACCESS_BODY
              : t('projects.projectsPage.empty.body')}
          </span>
          {!noAccess && !canCreate ? (
            <span className="mt-2 block">{createDisabledBodyText()}</span>
          ) : null}
        </>
      }
      action={
        <Button
          variant="primary"
          icon="plus"
          disabled={!canCreate}
          onClick={onNew}
        >
          {t('projects.projectsPage.newProject')}
        </Button>
      }
    />
  )
}

export function ProjectsNoResults({
  q,
  tab,
  archived,
  archivedMatches,
  onIncludeArchived,
  onClear,
}: {
  q?: string
  tab: ProjectsTab
  archived: ArchivedMode
  archivedMatches: number
  onIncludeArchived: () => void
  onClear: () => void
}) {
  const matches = archivedMatches
    ? ` ${t('projects.projectsPage.noResults.archivedMatch', { count: archivedMatches })}`
    : ''

  const searched = t(
    archived === 'exclude'
      ? 'projects.projectsPage.noResults.searchedCurrent'
      : 'projects.projectsPage.noResults.searchedAll',
  )

  const unsearched = archivedMatches
    ? t('projects.projectsPage.noResults.archivedHidden', {
        count: archivedMatches,
      })
    : t('projects.projectsPage.noResults.nothing')

  return (
    <div role="status" className="px-4 md:px-6">
      <EmptyState
        icon={q ? 'search' : 'folder'}
        title={
          q
            ? t('projects.projectsPage.noResults.matching', { q })
            : t('projects.projectsPage.noResults.inTab', {
                tab: tabLabel(tab).toLowerCase(),
              })
        }
        description={q ? `${searched}${matches}` : unsearched}
        action={
          <>
            {archivedMatches ? (
              <Button onClick={onIncludeArchived}>
                {t('projects.projectsPage.noResults.includeArchived', {
                  count: archivedMatches,
                })}
              </Button>
            ) : null}
            {q ? (
              <Button onClick={onClear}>
                {t('projects.projectsPage.noResults.clearSearch')}
              </Button>
            ) : null}
          </>
        }
      />
    </div>
  )
}
