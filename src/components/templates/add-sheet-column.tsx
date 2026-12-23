import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { Icon } from '#/components/icons'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { SharedListSelect } from '#/components/models/shared-list-select'
import { columnCategoryFromList } from '#/lib/term-lists'
import type { SharedTermList } from '#/lib/term-lists'
import { toast } from '#/components/ui/sonner'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import { addColumnToTemplateSheet } from '#/lib/template-sheet-column'
import type {
  SheetDefinition,
  SheetDefinitionVersion,
} from '#/lib/sheet-definition-data'
import {
  ADDABLE_COLUMN_TYPES,
  addSheetColumn,
} from '#/lib/sheet-definition-add-column'
import type { AddableColumnType } from '#/lib/sheet-definition-add-column'
import { t } from '#/copy'
import { ChoiceCheckbox } from '#/components/ui/choice'

const TYPE_LABELS: Record<AddableColumnType, () => string> = {
  text: () => t('library.templates.addSheetColumn.types.text'),
  integer: () => t('library.templates.addSheetColumn.types.integer'),
  decimal: () => t('library.templates.addSheetColumn.types.decimal'),
  boolean: () => t('library.templates.addSheetColumn.types.boolean'),
  date: () => t('library.templates.addSheetColumn.types.date'),
  timestamp: () => t('library.templates.addSheetColumn.types.timestamp'),
  time: () => t('library.templates.addSheetColumn.types.time'),
  duration: () => t('library.templates.addSheetColumn.types.duration'),
  well: () => t('library.templates.addSheetColumn.types.well'),
  person: () => t('library.templates.addSheetColumn.types.person'),
  category: () => t('library.templates.addSheetColumn.types.category'),
}

function numberOrUndefined(text: string): number | undefined {
  const trimmed = text.trim()

  if (trimmed === '') return undefined

  const value = Number(trimmed)

  return Number.isFinite(value) ? value : undefined
}

function NumberColumnFields({
  unit,
  min,
  max,
  backwards,
  onUnit,
  onMin,
  onMax,
}: {
  unit: string
  min: string
  max: string
  backwards: boolean
  onUnit: (value: string) => void
  onMin: (value: string) => void
  onMax: (value: string) => void
}) {
  return (
    <>
      <Field
        label={t('library.templates.addSheetColumn.unit')}
        hint={t('library.templates.addSheetColumn.unitHint')}
      >
        <Input
          maxLength={40}
          value={unit}
          onChange={(event) => onUnit(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('library.templates.addSheetColumn.min')}>
          <Input
            inputMode="decimal"
            value={min}
            onChange={(event) => onMin(event.target.value)}
          />
        </Field>
        <Field
          label={t('library.templates.addSheetColumn.max')}
          error={
            backwards
              ? t('library.templates.addSheetColumn.rangeBackwards')
              : undefined
          }
        >
          <Input
            inputMode="decimal"
            value={max}
            onChange={(event) => onMax(event.target.value)}
          />
        </Field>
      </div>
    </>
  )
}

function rangeOf(numeric: boolean, min: string, max: string) {
  const low = numeric ? numberOrUndefined(min) : undefined
  const high = numeric ? numberOrUndefined(max) : undefined

  return {
    low,
    high,
    backwards: low !== undefined && high !== undefined && low > high,
  }
}

function SubmitColumn({
  pending,
  disabled,
}: {
  pending: boolean
  disabled: boolean
}) {
  return (
    <DialogFooter>
      <DialogClose render={<Button type="button" />}>
        {t('common.actions.cancel')}
      </DialogClose>
      <Button type="submit" variant="primary" disabled={disabled || pending}>
        {pending
          ? t('library.templates.addSheetColumn.adding')
          : t('library.templates.addSheetColumn.add')}
      </Button>
    </DialogFooter>
  )
}

function ColumnError({ error }: { error: Error | null }) {
  return error ? (
    <Notice tone="bad">
      {error.message || t('library.templates.addSheetColumn.failed')}
    </Notice>
  ) : null
}

export function AddSheetColumnButton({
  templateVersion,
  placementId,
  sectionName,
  sheet,
  definition,
}: {
  templateVersion: NotebookTemplateVersion
  placementId: string
  sectionName: string
  sheet: SheetDefinitionVersion
  definition: SheetDefinition
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [type, setType] = useState<AddableColumnType>('text')
  const [unit, setUnit] = useState('')
  const [required, setRequired] = useState(false)
  const [min, setMin] = useState('')
  const [max, setMax] = useState('')
  const [list, setList] = useState<SharedTermList | null>(null)
  const numeric = type === 'integer' || type === 'decimal'
  const { low, high, backwards } = rangeOf(numeric, min, max)

  const canAdd =
    Boolean(name.trim()) && !backwards && (type !== 'category' || Boolean(list))

  const add = useMutation({
    mutationFn: async () => {
      const next = addSheetColumn(sheet.configuration, {
        label: name,
        type,
        unit,
        required,
        min: low,
        max: high,
        category: list ? columnCategoryFromList(list) : undefined,
      })

      await addColumnToTemplateSheet(
        {
          definitionId: definition.id,
          definitionRevision: definition.revision,
          templateVersionId: templateVersion.id,
          templateRevision: templateVersion.revision,
          placementId,
        },
        next,
      )
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['ui-port', 'templates'],
      })
      toast(
        t('library.templates.addSheetColumn.added', {
          name: name.trim(),
          section: sectionName,
        }),
      )
      setOpen(false)
      setName('')
      setUnit('')
      setMin('')
      setMax('')
      setRequired(false)
      setType('text')
      setList(null)
      add.reset()
    },
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)

        if (!next) add.reset()
      }}
    >
      <DialogTrigger
        render={
          <Button type="button" variant="quiet" size="sm" className="mt-2" />
        }
      >
        <Icon name="plus" size={14} />
        {t('library.templates.addSheetColumn.button')}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader
          title={t('library.templates.addSheetColumn.title', {
            section: sectionName,
          })}
          description={t('library.templates.addSheetColumn.description')}
        />
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault()

            if (canAdd) add.mutate()
          }}
        >
          <DialogBody>
            <Field label={t('library.templates.addSheetColumn.name')} required>
              <Input
                autoFocus
                required
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label={t('library.templates.addSheetColumn.type')}>
              <Select
                value={type}
                onChange={(event) =>
                  setType(
                    ADDABLE_COLUMN_TYPES.find(
                      (option) => option === event.target.value,
                    ) ?? 'text',
                  )
                }
              >
                {ADDABLE_COLUMN_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {TYPE_LABELS[option]()}
                  </option>
                ))}
              </Select>
            </Field>
            {type === 'category' ? (
              <SharedListSelect
                allowOwn={false}
                listId={list?.id ?? null}
                options={[]}
                onPick={setList}
              />
            ) : null}
            {numeric ? (
              <NumberColumnFields
                unit={unit}
                min={min}
                max={max}
                backwards={backwards}
                onUnit={setUnit}
                onMin={setMin}
                onMax={setMax}
              />
            ) : null}
            <ChoiceCheckbox
              variant="plain"
              checked={required}
              onCheckedChange={(next) => setRequired(next)}
              title={t('library.templates.addSheetColumn.required')}
            />
            <ColumnError error={add.error} />
          </DialogBody>
          <SubmitColumn pending={add.isPending} disabled={!canAdd} />
        </form>
      </DialogContent>
    </Dialog>
  )
}
