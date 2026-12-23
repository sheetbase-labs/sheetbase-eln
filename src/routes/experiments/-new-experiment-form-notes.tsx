import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Muted } from '#/components/ui/layout'
import { rich, t } from '#/copy'
import { Notice } from '#/components/ui/alert'

export function FormNotes({
  createError,
  projectsLoading,
  projectsFailed,
  onRetryProjects,
  accessPending,
  accessFailed,
  onRetryAccess,
  noProjects,
  noUsableProject,
}: {
  createError: string | undefined
  projectsLoading: boolean
  projectsFailed: boolean
  onRetryProjects: () => void
  accessPending: boolean
  accessFailed: boolean
  onRetryAccess: () => void
  noProjects: boolean
  noUsableProject: boolean
}) {
  return (
    <>
      {createError ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {createError}
        </p>
      ) : null}
      {projectsLoading ? (
        <Muted>{t('projects.newExperiment.loadingNote')}</Muted>
      ) : null}
      {projectsFailed ? (
        <Notice
          tone="bad"
          action={
            <Button size="sm" variant="quiet" onClick={onRetryProjects}>
              {t('common.actions.tryAgain')}
            </Button>
          }
        >
          {t('projects.newExperiment.listFailed')}
        </Notice>
      ) : null}
      {accessPending ? (
        <Muted>{t('projects.newExperiment.checkingNote')}</Muted>
      ) : null}
      {accessFailed ? (
        <Notice
          tone="bad"
          action={
            <Button size="sm" variant="quiet" onClick={onRetryAccess}>
              {t('common.actions.tryAgain')}
            </Button>
          }
        >
          {t('projects.newExperiment.accessFailed')}
        </Notice>
      ) : null}
      {noProjects ? (
        <Muted>
          {rich('projects.newExperiment.needsProject', {
            link: (text) => (
              <Link to="/projects" search={{ new: true }} className="text-link">
                {text}
              </Link>
            ),
          })}
        </Muted>
      ) : null}
      {noUsableProject ? (
        <Muted>{t('projects.newExperiment.noUsable')}</Muted>
      ) : null}
    </>
  )
}
