import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  bulkArchive,
  bulkAssign,
  bulkRestore,
  bulkMoveToLocation,
  bulkMoveToProject,
  bulkSetField,
  fetchBulkTargets,
} from '#/lib/bulk-records'
import { BACKGROUND_THRESHOLD } from '#/lib/background-tasks/client'
import type { JsonValue } from '#/lib/workspace-admin'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'

import type { BulkSelection } from './bulk-selection'
import { Toolbar } from '#/components/ui/toolbar'
import {
  ArchiveDialog,
  AssignDialog,
  BulkLabels,
  MoveDialog,
  SetFieldDialog,
} from './record-bulk-dialogs'
import { useBulkRunners } from './record-bulk-runners'
import type { BulkInstant } from './record-bulk-runners'

export type { BulkInstant, BulkRun } from './record-bulk-runners'

type DialogName = 'archive' | 'move' | 'assign' | 'field' | 'labels'

export function RecordBulkBar({
  selection,
  kind,
  move,
  archive = true,
  restore = false,
  canWrite,
  onChanged,
  instant,
  extra,
  client = notebookDataClient,
}: {
  selection: BulkSelection

  kind?: string

  move?: 'project' | 'location'

  archive?: boolean

  restore?: boolean
  canWrite: boolean

  onChanged: () => void

  // Small selections show the change at once when the list gives this.
  instant?: BulkInstant

  /** What only this list can do with its selection. */
  extra?: React.ReactNode
  client?: DataClient
}) {
  const [dialog, setDialog] = useState<DialogName | null>(null)
  const [restoring, setRestoring] = useState(false)

  const { queue, runSmall, report } = useBulkRunners({
    selection,
    client,
    closeDialog: () => setDialog(null),
    onChanged,
  })

  if (selection.count === 0) return null

  // A big selection is handed to the background worker, so the person isn't
  // held up (or lost if they close the tab) while hundreds of saves run.
  const inBackground = selection.count > BACKGROUND_THRESHOLD

  const close = (open: boolean) => {
    if (!open) setDialog(null)
  }

  return (
    <div role="region" aria-label={t('library.bulk.bar')}>
      <Toolbar className="gap-1.5 border-border bg-selection py-1.5 max-md:flex-wrap">
        <span className="num mr-1 text-label font-medium">
          {t('library.bulk.selected', { count: selection.count })}
        </span>
        {restore ? null : (
          <Button size="sm" icon="tag" onClick={() => setDialog('labels')}>
            {t('library.bulk.printLabels')}
          </Button>
        )}
        {canWrite && restore ? (
          <Button
            size="sm"
            icon="undo"
            disabled={restoring}
            onClick={() => {
              setRestoring(true)
              void (async () => {
                try {
                  report(
                    'restore',
                    inBackground
                      ? await queue(
                          'restore',
                          await fetchBulkTargets(client, selection.ids),
                        )
                      : await runSmall(instant?.restore, (targets) =>
                          bulkRestore(client, targets),
                        ),
                  )
                } catch (error) {
                  toast.error(
                    error instanceof Error
                      ? error.message
                      : t('library.bulk.errors.generic'),
                  )
                } finally {
                  setRestoring(false)
                }
              })()
            }}
          >
            {t('library.bulk.restore')}
          </Button>
        ) : null}
        {canWrite && !restore ? (
          <>
            {extra}
            <Button size="sm" icon="user" onClick={() => setDialog('assign')}>
              {t('library.bulk.assign')}
            </Button>
            <Button
              size="sm"
              icon="edit"
              disabled={!kind}
              title={kind ? undefined : t('library.bulk.setFieldMixed')}
              onClick={() => setDialog('field')}
            >
              {t('library.bulk.setField')}
            </Button>
            {move ? (
              <Button size="sm" icon="move" onClick={() => setDialog('move')}>
                {t('library.bulk.move')}
              </Button>
            ) : null}
            {archive ? (
              <Button
                size="sm"
                variant="danger"
                icon="archive"
                onClick={() => setDialog('archive')}
              >
                {t('library.bulk.archive')}
              </Button>
            ) : null}
          </>
        ) : null}
        <span className="flex-1" />
        <Button size="sm" variant="quiet" onClick={selection.clear}>
          {t('library.bulk.clear')}
        </Button>

        <ArchiveDialog
          open={dialog === 'archive'}
          onOpenChange={close}
          count={selection.count}
          run={async () =>
            inBackground
              ? queue('archive', await fetchBulkTargets(client, selection.ids))
              : runSmall(instant?.archive, (targets) =>
                  bulkArchive(client, targets),
                )
          }
          onDone={(outcome) => report('archive', outcome)}
        />
        <MoveDialog
          open={dialog === 'move'}
          onOpenChange={close}
          how={move ?? 'project'}
          count={selection.count}
          client={client}
          run={async (destination) => {
            if (inBackground) {
              const targets = await fetchBulkTargets(client, selection.ids)

              return move === 'location'
                ? queue('move_location', targets, { location: destination })
                : queue('move_project', targets, { project_id: destination })
            }

            return runSmall(
              move === 'location' ? instant?.move?.(destination) : undefined,
              (targets) =>
                move === 'location'
                  ? bulkMoveToLocation(client, targets, destination)
                  : bulkMoveToProject(client, targets, destination),
            )
          }}
          onDone={(outcome) => report('move', outcome)}
        />
        <AssignDialog
          open={dialog === 'assign'}
          onOpenChange={close}
          count={selection.count}
          run={async (userId) => {
            const targets = await fetchBulkTargets(client, selection.ids)

            return inBackground
              ? queue('assign', targets, { assignee_user_id: userId })
              : bulkAssign(client, targets, userId)
          }}
          onDone={(outcome) => report('assign', outcome)}
        />
        {kind ? (
          <SetFieldDialog
            open={dialog === 'field'}
            onOpenChange={close}
            kind={kind}
            count={selection.count}
            client={client}
            run={async (fieldName, value) => {
              const targets = await fetchBulkTargets(client, selection.ids)

              return inBackground
                ? queue('set_field', targets, {
                    field: fieldName,
                    // SAFETY: the cell value comes from a JSON-typed field editor.
                    value: value as JsonValue,
                  })
                : bulkSetField(client, targets, fieldName, value)
            }}
            onDone={(outcome) => report('field', outcome)}
          />
        ) : null}
        <BulkLabels
          open={dialog === 'labels'}
          onOpenChange={close}
          ids={selection.ids}
          client={client}
          onPrinted={onChanged}
        />
      </Toolbar>
    </div>
  )
}
