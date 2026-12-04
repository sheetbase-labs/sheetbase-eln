'use client'

import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { Row, RowList } from '#/components/ui/row'
import type { OfflineEdit } from '#/lib/offline/store'
import { describeOfflineEdit, formatClockTime } from './offline-edit-model'
import type { OfflineEditDescription } from './offline-edit-model'

export function UnsyncedMark({
  label = t('notebook.unsyncedChanges.notSyncedYet'),
  detail = t('notebook.unsyncedChanges.savedOnThisDevice'),
  className,
}: {
  label?: string
  detail?: string
  className?: string
}) {
  return (
    <span
      data-unsynced-mark
      aria-label={`${label}. ${detail}`}
      className={cn(
        'inline-flex items-center gap-1 text-label text-fg-muted',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-fg-muted/60"
      />
      <span className="underline decoration-dotted decoration-fg-muted/70 underline-offset-2">
        {label}
      </span>
    </span>
  )
}

export function UnsyncedChangesList({
  edits,
  describe = describeOfflineEdit,
  className,
}: {
  edits: readonly OfflineEdit[]

  describe?: (edit: OfflineEdit) => OfflineEditDescription
  className?: string
}) {
  return (
    <section
      data-unsynced-changes
      aria-label={t('notebook.unsyncedChanges.ariaLabel')}
      className={cn('space-y-2', className)}
    >
      <h3 className="flex items-baseline gap-1.5 text-label font-medium text-fg">
        {t('notebook.unsyncedChanges.ariaLabel')}
        <span className="tabular-nums font-normal text-fg-muted">
          {edits.length}
        </span>
      </h3>
      {edits.length === 0 ? (
        <p className="text-label text-fg-muted">
          {t('notebook.unsyncedChanges.nothingIsWaitingEvery')}
        </p>
      ) : (
        <RowList className="gap-1.5">
          {edits.map((edit) => {
            const description = describe(edit)

            return (
              <Row
                key={edit.id}
                data-unsynced-edit
                leading={
                  <span className="tabular-nums text-fg-muted">
                    {formatClockTime(description.at)}
                  </span>
                }
                title={description.title}
                meta={description.detail}
              />
            )
          })}
        </RowList>
      )}
    </section>
  )
}
