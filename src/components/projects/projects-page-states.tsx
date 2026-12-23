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

export function ProjectsLoadFailure({
  error,
  onRetry,
}: {
  error: string
  onRetry?: () => void
}) {
  return (
    <div role="alert">
      <EmptyState
        icon="warn"
        title={t('projects.projectsPage.loadFailed')}
        description={error}
        action={
          <Button onClick={onRetry}>{t('common.actions.tryAgain')}</Button>
        }
      />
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
        <Button variant="primary" disabled={!canCreate} onClick={onNew}>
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
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-2 px-4 py-12 text-center md:px-6"
    >
      <div className="text-prose font-semibold">
        {q
          ? t('projects.projectsPage.noResults.matching', { q })
          : t('projects.projectsPage.noResults.inTab', {
              tab: tabLabel(tab).toLowerCase(),
            })}
      </div>
      <div className="max-w-[460px] leading-[19px] text-fg-muted">
        {q ? (
          <>
            {archived === 'exclude'
              ? t('projects.projectsPage.noResults.searchedCurrent')
              : t('projects.projectsPage.noResults.searchedAll')}
            {archivedMatches
              ? ` ${t('projects.projectsPage.noResults.archivedMatch', { count: archivedMatches })}`
              : ''}
          </>
        ) : archivedMatches ? (
          t('projects.projectsPage.noResults.archivedHidden', {
            count: archivedMatches,
          })
        ) : (
          t('projects.projectsPage.noResults.nothing')
        )}
      </div>
      <div className="mt-2 flex gap-1.5">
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
      </div>
    </div>
  )
}
