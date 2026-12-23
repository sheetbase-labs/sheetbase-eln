import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  addSeriesMember,
  seriesQueryKeys,
  useSeriesMembership,
} from '#/lib/experiment-series'
import type { SeriesMembership } from '#/lib/experiment-series'
import { notebookDataClient } from '#/lib/notebook-data'
import { useQueryClient } from '@tanstack/react-query'
import { ChoiceCheckbox } from '#/components/ui/choice'

export function SeriesOffer({
  sourceId,
  checked,
  onChange,
}: {
  sourceId: string
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  const membership = useSeriesMembership(sourceId)

  if (!membership.data) return null

  return (
    <ChoiceCheckbox
      variant="plain"
      checked={checked}
      onCheckedChange={(on) => onChange(Boolean(on))}
      title={t('projects.series.offer.label', {
        identifier: membership.data.series_identifier,
      })}
    >
      {t('projects.series.offer.hint', {
        title: membership.data.series_title,
      })}
    </ChoiceCheckbox>
  )
}

export function useJoinSeries() {
  const queryClient = useQueryClient()

  return async (
    membership: SeriesMembership | null | undefined,
    recordId: string,
  ) => {
    if (!membership) return

    try {
      await addSeriesMember(notebookDataClient, {
        seriesId: membership.series_record_id,
        memberId: recordId,
      })
      void queryClient.invalidateQueries({ queryKey: seriesQueryKeys.all })
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : t('projects.series.tab.failed'),
      )
    }
  }
}
