import { useState } from 'react'

import { Notice } from '#/components/ui/alert'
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
import { t } from '#/copy'
import { LAB_UNITS } from '#/lib/lab-units'
import {
  columnTypeChoices,
  planColumnChange,
  SETTABLE_COLUMN_TYPES,
} from '#/lib/sheet-column-type'
import type {
  SettableColumnType,
  SheetLocalField,
} from '#/lib/sheet-column-type'

const UNIT_LIST_ID = 'sheet-column-units'

/** Sets what a column of this sheet holds and the unit its numbers are in. */
export function SheetColumnType({
  field,
  values,
  busy = false,
  onOpenChange,
  onApply,
}: {
  field: SheetLocalField
  values: readonly unknown[]
  busy?: boolean
  onOpenChange: (open: boolean) => void
  onApply: (field: SheetLocalField) => void
}) {
  const choices = columnTypeChoices(field)

  const [type, setType] = useState<SettableColumnType>(
    () => choices.find((choice) => choice === field.logicalType) ?? 'text',
  )

  const [unit, setUnit] = useState(() => field.quantity?.storageUnit ?? '')
  const plan = planColumnChange({ field, type, unit, values })

  const hasNumbers = values.some(
    (value) => value !== null && value !== undefined && value !== '',
  )

  const unitChanged =
    type === 'decimal' &&
    field.logicalType === 'decimal' &&
    unit.trim() !== (field.quantity?.storageUnit ?? '')

  const unchanged =
    type === field.logicalType &&
    (type !== 'decimal' || unit.trim() === (field.quantity?.storageUnit ?? ''))

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('notebook.sheetColumnType.title')} />
        <DialogBody>
          <Field label={t('notebook.sheetColumnType.type')}>
            <Select
              value={type}
              disabled={busy || choices.length < 2}
              onChange={(event) =>
                setType(
                  SETTABLE_COLUMN_TYPES.find(
                    (choice) => choice === event.target.value,
                  ) ?? 'text',
                )
              }
            >
              {choices.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`notebook.sheetColumnType.types.${choice}`)}
                </option>
              ))}
            </Select>
          </Field>
          {type === 'decimal' ? (
            <Field
              label={t('notebook.sheetColumnType.unit')}
              hint={t('notebook.sheetColumnType.unitHint')}
            >
              <Input
                value={unit}
                list={UNIT_LIST_ID}
                disabled={busy}
                placeholder={t('notebook.sheetColumnType.unitPlaceholder')}
                onChange={(event) => setUnit(event.target.value)}
              />
              <datalist id={UNIT_LIST_ID}>
                {LAB_UNITS.map((item) => (
                  <option key={item.symbol} value={item.symbol} />
                ))}
              </datalist>
            </Field>
          ) : null}
          {unitChanged && hasNumbers ? (
            <Notice>{t('notebook.sheetColumnType.relabelNote')}</Notice>
          ) : null}
          {plan.ok ? null : (
            <Notice tone="warn">
              {t('notebook.sheetColumnType.notNumbers', {
                count: plan.count,
                examples: plan.examples.join(', '),
              })}
            </Notice>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={!plan.ok || unchanged || busy}
            onClick={() => plan.ok && onApply(plan.field)}
          >
            {t('common.actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
