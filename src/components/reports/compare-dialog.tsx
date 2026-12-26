import { EntityPickerDialog } from '#/components/record-picker/entity-picker'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

import {
  EXPERIMENT_LIMIT,
  experimentOptions,
  useSubmittedExperiments,
} from './use-submitted-experiments'

/** Chooses the experiments that a comparison table puts side by side. */
export function CompareDialog({
  projectId,
  chosen,
  onClose,
  onCompare,
}: {
  projectId: string | null
  chosen: readonly string[]
  onClose: () => void
  onCompare: (recordIds: string[]) => void
}) {
  const submitted = useSubmittedExperiments(projectId)

  return (
    <EntityPickerDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('projects.reports.compare.title')}
      noun={t('projects.reports.compare.noun')}
      multiple
      values={[...chosen]}
      loading={submitted.isPending}
      options={experimentOptions(submitted.data)}
      confirmLabel={
        chosen.length > 0
          ? () => t('projects.reports.compare.change')
          : undefined
      }
      onPick={() => undefined}
      onPickMany={(recordIds) => {
        if (recordIds.length > EXPERIMENT_LIMIT)
          toast.error(
            t('projects.reports.compare.tooMany', { n: EXPERIMENT_LIMIT }),
          )
        else if (recordIds.length > 0) onCompare(recordIds)
      }}
    />
  )
}
