import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useMutation, useQuery } from '@tanstack/react-query'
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
import { ModelFieldInput } from '#/components/scientific/model-field-input'
import { isRecordFormulaField } from '#/lib/record-formula'
import {
  fetchProjectSummaries,
  fetchWorkspaceMemberIdentities,
} from '#/components/projects/project-data'
import { t } from '#/copy'
import { fetchBulkLabelRecords } from '#/lib/bulk-records'
import type { BulkOutcome } from '#/lib/bulk-records'
import type { DataClient } from '#/lib/data-client'
import {
  fetchModelFields,
  parseModelFieldInput,
  validateModelFieldValue,
} from '#/lib/model-fields'
import type { ModelFieldDefinition } from '#/lib/model-fields'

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

export function ArchiveDialog({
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

export function MoveDialog({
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

export function AssignDialog({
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

export function SetFieldDialog({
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

export function BulkLabels({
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
