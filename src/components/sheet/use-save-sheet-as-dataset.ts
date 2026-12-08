import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from '#/components/ui/sonner'

import { t } from '#/copy'
import { saveSheetAsDataset } from '#/lib/sheet-to-dataset'
import { sheetInstanceDataClient } from '#/lib/sheet-instance-data'
import type { SheetInstance } from '#/lib/sheet-instance-data'

/**
 * Saves a notebook sheet's rows as a dataset and opens it in the analysis
 * studio. A sheet with no rows, or one already bound to a dataset, has nothing
 * to save.
 */
export function useSaveSheetAsDataset(
  instance: SheetInstance,
  userId: string | null,
) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const save = useMutation({
    mutationFn: () =>
      saveSheetAsDataset(sheetInstanceDataClient, {
        instance,
        name: instance.name,
        createdByUserId: userId,
      }),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({
        queryKey: ['chart-available-datasets'],
      })
      toast.success(
        t('notebook.canonicalSheetWorkspace.savedAsDataset', {
          count: saved.rowCount,
        }),
      )
      void navigate({
        to: '/analysis/new',
        search: { dataset: saved.datasetId },
      })
    },
    onError: (failure) => toast.error(failure.message),
  })

  const hasData =
    instance.state.localFields.length > 0 &&
    Object.keys(instance.state.localValues).length > 0

  const bound = instance.state.bindings.some((b) => b.kind === 'dataset')

  return { save, canSave: hasData && !bound }
}
