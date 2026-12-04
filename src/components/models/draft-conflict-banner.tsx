import { Banner } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import type { DraftConflict } from '#/lib/dataset-schema-draft'
import { t } from '#/copy'

export function DraftConflictBanner({
  conflict,
  onReload,
  onMerge,
  onKeepMine,
  busy = false,
}: {
  conflict: DraftConflict
  onReload: () => void
  onMerge: () => void
  onKeepMine: () => void
  busy?: boolean
}) {
  const changed = conflict.theirs.size

  return (
    <Banner
      tone="warn"
      icon="warn"
      title={
        conflict.overlap
          ? t('library.models.draftConflictBanner.someoneElseChangedAField')
          : t('library.models.draftConflictBanner.thisDraftChangedOnThe')
      }
      action={
        <>
          <Button size="sm" variant="quiet" disabled={busy} onClick={onReload}>
            {t('library.models.draftConflictBanner.reloadTheirs')}
          </Button>
          {conflict.overlap ? (
            <Button
              size="sm"
              variant="danger"
              disabled={busy}
              onClick={onKeepMine}
            >
              {t('library.models.draftConflictBanner.keepMine')}
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={onMerge}
            >
              {t('library.models.draftConflictBanner.mergeAndKeepEditing')}
            </Button>
          )}
        </>
      }
    >
      {conflict.overlap
        ? t('library.models.draftConflictBanner.nothingIsOverwrittenUntilYou')
        : t('library.models.draftConflictBanner.theyChangedDifferentFieldsSo')}
      {changed > 0 ? (
        <span className="text-fg-muted">
          {t('library.models.draftConflictBanner.fieldsChangedElsewhere', {
            count: changed,
          })}
        </span>
      ) : null}
    </Banner>
  )
}
