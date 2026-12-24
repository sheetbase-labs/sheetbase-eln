import { t } from '#/copy'
import type { PlaceChoice } from '#/lib/storage-positions'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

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
import { DateField } from '#/components/ui/date-field'
import { PlaceField } from '#/components/samples/place-field'
import type { SampleRecord } from '#/lib/samples'
import { parseQuantityInput } from '#/components/samples/quantity-input'
import { PickerMultiSelect } from '#/components/record-picker/entity-picker'
import type { PickerOption } from '#/components/record-picker/entity-picker'
import {
  recordOption,
  recordSearch,
} from '#/components/record-picker/entity-options'
import { listByIds } from '#/lib/chunk-ids'
import { notebookDataClient } from '#/lib/notebook-data'

const searchExperiments = recordSearch(['Experiment'])

const dayInput = (iso: string | null): string => (iso ? iso.slice(0, 10) : '')

const dayToIso = (day: string): string | undefined =>
  day ? `${day}T00:00:00.000Z` : undefined

export interface EditDetailsValue {
  title: string
  notes: string
  tags: string[]
  reason: string
}

export function EditDetailsDialog({
  sample,
  busy,
  initial,
  onClose,
  onSubmit,
}: {
  sample: SampleRecord
  busy: boolean
  // What was typed last time, when the server refused that save.
  initial?: EditDetailsValue
  onClose: () => void
  onSubmit: (value: EditDetailsValue) => void
}) {
  const [title, setTitle] = useState(initial?.title ?? sample.title)

  const [notes, setNotes] = useState(initial?.notes ?? sample.notes ?? '')

  const [tags, setTags] = useState(() =>
    (initial?.tags ?? sample.tags).join(', '),
  )

  const [reason, setReason] = useState(initial?.reason ?? '')
  const valid = title.trim() !== '' && reason.trim() !== ''

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(460px,calc(100vw-32px))]">
        <DialogHeader
          title={t('library.samples.sampleEditDialogs.edit', {
            identifier: sample.identifier,
          })}
        />
        <DialogBody>
          <Field label={t('library.samples.sampleEditDialogs.name')} required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t('library.samples.sampleEditDialogs.notes')}>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <Field
            label={t('library.samples.sampleEditDialogs.tags')}
            hint={t('library.samples.sampleEditDialogs.separateTagsWithCommas')}
          >
            <Input value={tags} onChange={(e) => setTags(e.target.value)} />
          </Field>
          <Field
            label={t('library.samples.sampleEditDialogs.reasonForTheChange')}
            hint={t(
              'library.samples.sampleEditDialogs.recordedInTheSampleHistory',
            )}
            required
          >
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !valid}
            onClick={() =>
              onSubmit({
                title: title.trim(),
                notes: notes.trim(),
                tags: tags
                  .split(',')
                  .map((tag) => tag.trim())
                  .filter(Boolean),
                reason: reason.trim(),
              })
            }
          >
            {t('common.actions.saveChanges')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export interface EditHoldValue {
  holdCondition?: string
  holdStartedAt?: string
  holdDurationDays?: number
  holdUntil?: string
  allowedUseExperimentIds: string[]
  reason: string
}

// The form values the hold dialog opens with: what was typed last time, else
// the sample's own.
function holdStart(sample: SampleRecord, initial: EditHoldValue | undefined) {
  const from = initial
    ? {
        holdCondition: initial.holdCondition ?? null,
        holdStartedAt: initial.holdStartedAt ?? null,
        holdDurationDays: initial.holdDurationDays ?? null,
        holdUntil: initial.holdUntil ?? null,
        allowedUseExperimentIds: initial.allowedUseExperimentIds,
      }
    : sample

  return {
    condition: from.holdCondition ?? '',
    started: dayInput(from.holdStartedAt),
    days: from.holdDurationDays != null ? String(from.holdDurationDays) : '',
    until: dayInput(from.holdUntil),
    allowed: from.allowedUseExperimentIds ?? [],
    reason: initial?.reason ?? '',
  }
}

export function EditHoldDialog({
  sample,
  busy,
  initial,
  onClose,
  onSubmit,
}: {
  sample: SampleRecord
  busy: boolean
  // What was typed last time, when the server refused that save.
  initial?: EditHoldValue
  onClose: () => void
  onSubmit: (value: EditHoldValue) => void
}) {
  const [start] = useState(() => holdStart(sample, initial))

  const [condition, setCondition] = useState(start.condition)
  const [started, setStarted] = useState(start.started)
  const [days, setDays] = useState(start.days)
  const [until, setUntil] = useState(start.until)
  const [allowed, setAllowed] = useState<string[]>(start.allowed)
  const [reason, setReason] = useState(start.reason)

  const [picked, setPicked] = useState<Map<string, PickerOption>>(new Map())

  const stored = useQuery({
    queryKey: ['ui-port', 'sample-hold', 'allowed', sample.id],
    enabled: (sample.allowedUseExperimentIds ?? []).length > 0,
    staleTime: 60_000,
    queryFn: () =>
      listByIds(sample.allowedUseExperimentIds ?? [], (ids) =>
        notebookDataClient.list<{
          id: string
          identifier: string
          title: string
        }>('records', `?id=in.(${ids})&select=id,identifier,title`),
      ),
  })

  const known = new Map<string, PickerOption>([
    ...(stored.data ?? []).map((r) => [r.id, recordOption(r)] as const),
    ...picked,
  ])

  const parsedDays = days.trim() === '' ? null : parseQuantityInput(days)

  const daysInvalid =
    days.trim() !== '' &&
    (parsedDays == null || parsedDays <= 0 || !Number.isInteger(parsedDays))

  const valid = reason.trim() !== '' && !daysInvalid

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('library.samples.sampleEditDialogs.holdLimitFor', {
            identifier: sample.identifier,
          })}
        />
        <DialogBody>
          <Field
            label={t('library.samples.sampleEditDialogs.storageCondition')}
          >
            <Input
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('library.samples.sampleEditDialogs.holdStarted')}>
              <DateField
                value={started || undefined}
                onChange={(day) => setStarted(day ?? '')}
                label={t('library.samples.sampleEditDialogs.holdStarted')}
              />
            </Field>
            <Field
              label={t('library.samples.sampleEditDialogs.holdLimitDays')}
              error={
                daysInvalid
                  ? t('library.samples.sampleEditDialogs.enterAWholeNumberOf')
                  : undefined
              }
            >
              <Input
                inputMode="numeric"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </Field>
          </div>
          <Field
            label={t('library.samples.sampleEditDialogs.holdUntil')}
            hint={t('library.samples.sampleEditDialogs.toExtendAHoldThat')}
          >
            <DateField
              value={until || undefined}
              onChange={(day) => setUntil(day ?? '')}
              label={t('library.samples.sampleEditDialogs.holdUntil')}
            />
          </Field>
          <Field
            label={t(
              'library.samples.sampleEditDialogs.experimentsAllowedToUseThis',
            )}
          >
            <PickerMultiSelect
              noun="experiment"
              values={allowed}
              selected={[...known.values()]}
              search={searchExperiments}
              onChange={(ids, options) => {
                setAllowed(ids)
                setPicked(
                  (p) =>
                    new Map([...p, ...options.map((o) => [o.id, o] as const)]),
                )
              }}
              placeholder={t('library.samples.sampleEditDialogs.placeholder')}
            />
          </Field>
          <Field
            label={t('library.samples.sampleEditDialogs.reasonForTheChange')}
            hint={t(
              'library.samples.sampleEditDialogs.recordedInTheSampleHistory2',
            )}
            required
          >
            <Input value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !valid}
            onClick={() =>
              onSubmit({
                holdCondition: condition.trim() || undefined,
                holdStartedAt: dayToIso(started),
                holdDurationDays: parsedDays ?? undefined,
                holdUntil: dayToIso(until),
                allowedUseExperimentIds: allowed,
                reason: reason.trim(),
              })
            }
          >
            {t('library.samples.sampleEditDialogs.saveHold')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export interface ReceiveValue {
  quantity: number

  place?: PlaceChoice
  notes?: string
}

export function ReceiveStockDialog({
  sample,
  busy,
  canManageStorage,
  onClose,
  onSubmit,
}: {
  sample: SampleRecord
  busy: boolean
  canManageStorage?: boolean
  onClose: () => void
  onSubmit: (value: ReceiveValue) => void
}) {
  const [quantity, setQuantity] = useState('')
  const [place, setPlace] = useState<PlaceChoice | null>(null)
  const [notes, setNotes] = useState('')
  const parsed = parseQuantityInput(quantity)
  const invalid = quantity.trim() !== '' && (parsed == null || parsed <= 0)
  const unit = sample.quantityUnit ?? ''

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader
          title={t('library.samples.sampleEditDialogs.receiveStockInto', {
            identifier: sample.identifier,
          })}
        />
        <DialogBody>
          <Field
            label={
              unit
                ? t('library.samples.sampleEditDialogs.quantityReceived', {
                    unit,
                  })
                : t('library.samples.sampleEditDialogs.quantityReceived2')
            }
            error={
              invalid
                ? t('library.samples.sampleEditDialogs.enterAnAmountAboveZero')
                : undefined
            }
            required
          >
            <Input
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              autoFocus
            />
          </Field>
          <div className="flex flex-col gap-1 text-label">
            <span className="font-medium text-fg">
              {t('library.samples.sampleEditDialogs.location')}
            </span>
            <PlaceField
              value={place}
              onChange={setPlace}
              title={t('library.samples.placeField.pickerTitle', {
                identifier: sample.identifier,
              })}
              canManageStorage={canManageStorage}
            />
            <span className="text-fg-muted">
              {t('library.samples.sampleEditDialogs.leaveBlankToKeep', {
                storageLocation:
                  sample.storageLocation ??
                  t('library.samples.sampleEditDialogs.theCurrentLocation'),
              })}
            </span>
          </div>
          <Field label={t('library.samples.sampleEditDialogs.notes')}>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || parsed == null || parsed <= 0}
            onClick={() =>
              parsed != null &&
              onSubmit({
                quantity: parsed,
                place: place ?? undefined,
                notes: notes.trim() || undefined,
              })
            }
          >
            {t('library.samples.sampleEditDialogs.receive')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
