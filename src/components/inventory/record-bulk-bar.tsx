import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { PrintLabelsDialog } from '#/components/samples/sample-label-sheet'
import { useStorageLocations } from '#/components/samples/samples-data'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { undoToast } from '#/lib/undo-toast'
import { ModelFieldInput } from '#/components/scientific/model-field-input'
import { isRecordFormulaField } from '#/lib/record-formula'
import {
  fetchProjectSummaries,
  fetchWorkspaceMemberIdentities,
} from '#/components/projects/project-data'
import { t } from '#/copy'
import {
  bulkArchive,
  bulkAssign,
  bulkRestore,
  bulkMoveToLocation,
  bulkMoveToProject,
  bulkSetField,
  fetchBulkLabelRecords,
  fetchBulkTargets,
} from '#/lib/bulk-records'
import type { BulkOutcome, BulkTarget } from '#/lib/bulk-records'
import {
  BACKGROUND_THRESHOLD,
  backgroundTaskKeys,
  startBackgroundTask,
  subjectWord,
} from '#/lib/background-tasks/client'
import type { StartTaskInput } from '#/lib/background-tasks/client'
import { holdRecords } from '#/lib/background-tasks/hold'
import { formatCount } from '#/lib/format-numbers'
import type { JsonValue } from '#/lib/workspace-admin'
import type { DataClient } from '#/lib/data-client'
import {
  fetchModelFields,
  parseModelFieldInput,
  validateModelFieldValue,
} from '#/lib/model-fields'
import type { ModelFieldDefinition } from '#/lib/model-fields'
import { notebookDataClient } from '#/lib/notebook-data'

import type { BulkSelection } from './bulk-selection'
import { Toolbar } from '#/components/ui/toolbar'

// Shows a change to a small selection on every row at once, runs `save`
// behind it and puts back only the rows the server refused. `save` gets the
// version of each row as the person saw it. A list passes one of these
// (built by useBulkInstant) when its rows are on the shared save path.
export type BulkRun = (
  keys: readonly string[],
  save: (versions: ReadonlyMap<string, number>) => Promise<BulkOutcome>,
) => Promise<BulkOutcome>

export interface BulkInstant {
  archive: BulkRun
  restore: BulkRun
  move?: (location: string) => BulkRun
}

type DialogName = 'archive' | 'move' | 'assign' | 'field' | 'labels'

type ActionName = 'archive' | 'restore' | 'move' | 'assign' | 'field'

export function RecordBulkBar({
  selection,
  kind,
  move,
  archive = true,
  restore = false,
  canWrite,
  onChanged,
  instant,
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
  client?: DataClient
}) {
  const [dialog, setDialog] = useState<DialogName | null>(null)
  const [restoring, setRestoring] = useState(false)
  const queryClient = useQueryClient()

  if (selection.count === 0) return null

  // A big selection is handed to the background worker, so the person isn't
  // held up (or lost if they close the tab) while hundreds of saves run.
  const inBackground = selection.count > BACKGROUND_THRESHOLD

  const queue = async (
    action: StartTaskInput['kind'],
    targets: readonly BulkTarget[],
    params: Record<string, JsonValue> = {},
  ): Promise<BulkOutcome> => {
    const kinds = new Set(targets.map((target) => target.kind))
    const subject = kinds.size === 1 ? [...kinds][0] : 'record'

    const started = await startBackgroundTask(client, {
      kind: action,
      items: targets.map((target) => ({
        id: target.id,
        version: target.metadataVersion,
      })),
      params,
      subject,
    })

    // Archived and restored records leave this list now; the worker catches up.
    if (action === 'archive' || action === 'restore') {
      holdRecords(
        started.id,
        targets.map((target) => target.id),
      )
    }

    void queryClient.invalidateQueries({ queryKey: backgroundTaskKeys.all })

    return {
      doneIds: [],
      done: [],
      failed: [],
      queued: { taskId: started.id, count: targets.length, subject },
    }
  }

  // A small selection: show the change at once and run the server work behind
  // it, when the list supports that. Anything else waits for the server.
  const runSmall = async (
    runner: BulkRun | undefined,
    change: (targets: readonly BulkTarget[]) => Promise<BulkOutcome>,
  ): Promise<BulkOutcome> => {
    if (!runner) return change(await fetchBulkTargets(client, selection.ids))

    setDialog(null)

    return runner(selection.ids, async (versions) => {
      const fetched = await fetchBulkTargets(client, selection.ids)

      return change(
        fetched.map((target) => ({
          ...target,
          metadataVersion: versions.get(target.id) ?? target.metadataVersion,
        })),
      )
    })
  }

  const report = (action: ActionName, outcome: BulkOutcome) => {
    if (outcome.queued) {
      toast(
        t('backgroundTasks.toast.started', {
          count: formatCount(outcome.queued.count),
          subject: subjectWord(outcome.queued.subject, outcome.queued.count),
        }),
        { description: t('backgroundTasks.toast.startedBody') },
      )
      selection.clear()
      setDialog(null)

      return
    }

    if (outcome.failed.length === 0) {
      const message = t(`library.bulk.done.${action}`, {
        count: outcome.done.length,
      })

      if (action === 'archive' || action === 'restore') {
        undoToast(
          message,
          async () => {
            const targets = await fetchBulkTargets(client, outcome.doneIds)

            const undone = await (action === 'archive'
              ? bulkRestore(client, targets)
              : bulkArchive(client, targets))

            if (undone.failed.length > 0) {
              throw new Error(undone.failed[0].message)
            }
          },
          onChanged,
        )
      } else {
        toast(message)
      }
    } else {
      const first = outcome.failed[0]
      toast.error(
        t('library.bulk.partial', {
          done: outcome.done.length,
          total: outcome.done.length + outcome.failed.length,
        }),
        {
          description: `${outcome.failed
            .slice(0, 3)
            .map((failure) => failure.identifier)
            .join(
              ', ',
            )}${outcome.failed.length > 3 ? '…' : ''}: ${first.message}`,
        },
      )
    }

    selection.replace(outcome.failed.map((failure) => failure.id))
    setDialog(null)
    onChanged()
  }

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

function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  busyLabel,
  busy,
  disabled,
  danger,
  onConfirm,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirm: string
  busyLabel: string
  busy: boolean
  disabled?: boolean
  danger?: boolean
  onConfirm: () => void
  children?: React.ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader title={title} description={description} />
        {children ? <DialogBody>{children}</DialogBody> : null}
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant={danger ? 'danger-fill' : 'primary'}
            disabled={busy || disabled}
            onClick={onConfirm}
          >
            {busy ? busyLabel : confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function useBulkRun<TArgs extends unknown[]>(
  run: (...args: TArgs) => Promise<BulkOutcome>,
  onDone: (outcome: BulkOutcome) => void,
) {
  return useMutation({
    mutationFn: (args: TArgs) => run(...args),
    onSuccess: onDone,
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('library.bulk.errors.generic'),
      ),
  })
}

function ArchiveDialog({
  open,
  onOpenChange,
  count,
  run,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  run: () => Promise<BulkOutcome>
  onDone: (outcome: BulkOutcome) => void
}) {
  const archive = useBulkRun(run, onDone)

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('library.bulk.archiveDialog.title', { count })}
      description={t('library.bulk.archiveDialog.body')}
      confirm={t('library.bulk.archiveDialog.confirm', { count })}
      busyLabel={t('library.bulk.archiveDialog.busy')}
      busy={archive.isPending}
      danger
      onConfirm={() => archive.mutate([])}
    />
  )
}

function MoveDialog({
  open,
  onOpenChange,
  how,
  count,
  client,
  run,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  how: 'project' | 'location'
  count: number
  client: DataClient
  run: (destination: string) => Promise<BulkOutcome>
  onDone: (outcome: BulkOutcome) => void
}) {
  const [destination, setDestination] = useState('')

  const projects = useQuery({
    queryKey: ['bulk', 'projects'],
    queryFn: () => fetchProjectSummaries(undefined),
    enabled: open && how === 'project',
    staleTime: 30_000,
  })

  const locations = useStorageLocations(client, open && how === 'location')
  const move = useBulkRun(run, onDone)
  const trimmed = destination.trim()

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(`library.bulk.moveDialog.${how}.title`, { count })}
      description={t(`library.bulk.moveDialog.${how}.hint`)}
      confirm={t('library.bulk.moveDialog.confirm', { count })}
      busyLabel={t('library.bulk.moveDialog.busy')}
      busy={move.isPending}
      disabled={!trimmed}
      onConfirm={() => move.mutate([trimmed])}
    >
      {how === 'project' ? (
        <Field label={t('library.bulk.moveDialog.project.label')}>
          <SearchableSelect
            noun="project"
            value={destination}
            onValueChange={(value) => setDestination(value)}
          >
            <option value="" disabled>
              {t('library.bulk.moveDialog.project.choose')}
            </option>
            {(projects.data ?? [])
              .filter((project) => !project.archivedAt)
              .map((project) => (
                <option key={project.id} value={project.id}>
                  {project.displayId
                    ? `${project.displayId} · ${project.title}`
                    : project.title}
                </option>
              ))}
          </SearchableSelect>
        </Field>
      ) : (
        <Field label={t('library.bulk.moveDialog.location.label')}>
          <Input
            value={destination}
            list="bulk-locations"
            onChange={(event) => setDestination(event.target.value)}
          />
          <datalist id="bulk-locations">
            {(locations.data ?? []).map((location) => (
              <option key={location} value={location} />
            ))}
          </datalist>
        </Field>
      )}
    </ActionDialog>
  )
}

const NOBODY = '__nobody'

function AssignDialog({
  open,
  onOpenChange,
  count,
  run,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  count: number
  run: (userId: string | null) => Promise<BulkOutcome>
  onDone: (outcome: BulkOutcome) => void
}) {
  const [person, setPerson] = useState('')

  const members = useQuery({
    queryKey: ['bulk', 'members'],
    queryFn: fetchWorkspaceMemberIdentities,
    enabled: open,
    staleTime: 60_000,
  })

  const assign = useBulkRun(run, onDone)

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('library.bulk.assignDialog.title', { count })}
      description={t('library.bulk.assignDialog.hint')}
      confirm={t('library.bulk.assignDialog.confirm', { count })}
      busyLabel={t('library.bulk.assignDialog.busy')}
      busy={assign.isPending}
      disabled={!person}
      onConfirm={() => assign.mutate([person === NOBODY ? null : person])}
    >
      <Field label={t('library.bulk.assignDialog.person')}>
        <SearchableSelect
          noun="member"
          value={person}
          onValueChange={(value) => setPerson(value)}
        >
          <option value="" disabled>
            {t('library.bulk.assignDialog.choose')}
          </option>
          <option value={NOBODY}>
            {t('library.bulk.assignDialog.nobody')}
          </option>
          {(members.data ?? [])
            .map((member) => ({
              userId: member.user_id,
              name: member.name || member.user_id,
            }))
            .sort((x, y) => x.name.localeCompare(y.name, 'en-GB'))
            .map(({ userId, name }) => (
              <option key={userId} value={userId}>
                {name}
              </option>
            ))}
        </SearchableSelect>
      </Field>
    </ActionDialog>
  )
}

function SetFieldDialog({
  open,
  onOpenChange,
  kind,
  count,
  client,
  run,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  kind: string
  count: number
  client: DataClient
  run: (
    fieldName: string,
    value: ReturnType<typeof parseModelFieldInput>,
  ) => Promise<BulkOutcome>
  onDone: (outcome: BulkOutcome) => void
}) {
  const [fieldName, setFieldName] = useState('')
  const [value, setValue] = useState<string | boolean>('')

  const fields = useQuery({
    queryKey: ['bulk', 'fields', kind],
    queryFn: () => fetchModelFields(client, kind),
    enabled: open,
    staleTime: 30_000,
  })

  const choices = (fields.data ?? []).filter(
    (field) => field.lifecycle === 'active' && !isRecordFormulaField(field),
  )

  const field: ModelFieldDefinition | undefined = choices.find(
    (candidate) => candidate.fieldName === fieldName,
  )

  const parsed = field ? parseModelFieldInput(field, value) : undefined
  const problem = field ? validateModelFieldValue(field, parsed) : null
  const set = useBulkRun(run, onDone)

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('library.bulk.fieldDialog.title', { count })}
      description={t('library.bulk.fieldDialog.hint')}
      confirm={t('library.bulk.fieldDialog.confirm', { count })}
      busyLabel={t('library.bulk.fieldDialog.busy')}
      busy={set.isPending}
      disabled={!field || Boolean(problem)}
      onConfirm={() =>
        field && parsed !== undefined && set.mutate([field.fieldName, parsed])
      }
    >
      {fields.isPending ? null : choices.length === 0 ? (
        <p className="m-0 text-body text-fg-muted">
          {t('library.bulk.fieldDialog.none')}
        </p>
      ) : (
        <>
          <Field label={t('library.bulk.fieldDialog.field')}>
            <Select
              value={fieldName}
              onChange={(event) => {
                setFieldName(event.target.value)

                const next = choices.find(
                  (candidate) => candidate.fieldName === event.target.value,
                )

                setValue(next?.logicalType === 'boolean' ? false : '')
              }}
            >
              <option value="" disabled>
                {t('library.bulk.fieldDialog.choose')}
              </option>
              {choices.map((candidate) => (
                <option key={candidate.id} value={candidate.fieldName}>
                  {candidate.label}
                </option>
              ))}
            </Select>
          </Field>
          {field ? (
            <div key={field.fieldName}>
              <ModelFieldInput
                definition={field}
                value={value}
                onChange={setValue}
              />
              {problem && value !== '' ? (
                <p
                  role="alert"
                  className="m-0 mt-1 text-label text-danger-text"
                >
                  {problem}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </ActionDialog>
  )
}

function BulkLabels({
  open,
  onOpenChange,
  ids,
  client,
  onPrinted,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  ids: readonly string[]
  client: DataClient
  onPrinted: () => void
}) {
  const records = useQuery({
    queryKey: ['bulk', 'label-records', ids],
    queryFn: () => fetchBulkLabelRecords(client, ids),
    enabled: open,
    staleTime: 0,
  })

  if (!open) return null

  return (
    <PrintLabelsDialog
      open
      onOpenChange={onOpenChange}
      records={records.data ?? []}
      scope={t('library.bulk.labels.scope', { count: ids.length })}
      client={client}
      onPrinted={onPrinted}
    />
  )
}
