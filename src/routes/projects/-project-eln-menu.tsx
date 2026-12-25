import { useQueryClient } from '@tanstack/react-query'

import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { toast } from '#/components/ui/sonner'
import {
  backgroundTaskKeys,
  startBackgroundExport,
} from '#/lib/background-tasks/client'
import { ELN_EXPORT_MAX_EXPERIMENTS } from '#/lib/eln/limits'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'

/** Import and export of a whole project sit in its ⋯ menu, not in a heading. */
export function ProjectElnMenuItems({
  projectId,
  experimentCount,
  canImport,
  onImport,
}: {
  projectId: string
  experimentCount: number
  canImport: boolean
  onImport: () => void
}) {
  const queryClient = useQueryClient()

  const startExport = () =>
    void startBackgroundExport(notebookDataClient, projectId)
      .then((started) => {
        void queryClient.invalidateQueries({
          queryKey: backgroundTaskKeys.all,
        })

        toast(
          t('backgroundTasks.toast.exportStarted', { count: started.total }),
          { description: t('backgroundTasks.toast.startedBody') },
        )
      })
      .catch((error) =>
        toast.error(
          error instanceof Error
            ? error.message
            : t('backgroundTasks.toast.couldNotStart'),
        ),
      )

  return (
    <>
      {canImport ? (
        <DropdownMenuItem icon="upload" onClick={onImport}>
          {t('projects.elnImport.open')}
        </DropdownMenuItem>
      ) : null}
      {experimentCount > 0 ? (
        experimentCount > ELN_EXPORT_MAX_EXPERIMENTS ? (
          <DropdownMenuItem icon="download" onClick={startExport}>
            {t('projects.projectOverview.experiments.export')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            icon="download"
            onClick={() =>
              window.location.assign(`/api/export/project/${projectId}/eln`)
            }
          >
            {t('projects.projectOverview.experiments.export')}
          </DropdownMenuItem>
        )
      ) : null}
    </>
  )
}
