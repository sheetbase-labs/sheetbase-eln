import { TimeField } from '#/components/ui/time-field'
import { useState } from 'react'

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
import { describeCalendarError, editBooking } from '#/lib/calendar'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'

import { instantInZone } from './booking-time'
import { toScheduleBooking } from './schedule-data'
import type { BookableSample, ScheduleBooking } from './schedule-data'
import { ChoiceCheckbox } from '#/components/ui/choice'

/** What the dialog asks for, once it has checked the form. */
export interface BookingEditChange {
  title: string
  date: string
  start: string
  end: string
  startsAt: string
  endsAt: string
  notes: string | null
  samples:
    | Array<{
        sampleRecordId: string
        sampleIdentifier: string
        sampleTitle: string
      }>
    | undefined
  ticked: string[]
}

export function EditBookingDialog({
  booking,
  sampleOptions = [],
  currentSampleIds = [],
  client = notebookDataClient,
  onSaved,
  onClose,
  onSubmit,
  typed,
}: {
  booking: ScheduleBooking

  sampleOptions?: BookableSample[]

  currentSampleIds?: string[]
  client?: DataClient
  onSaved: (booking: ScheduleBooking) => void
  onClose: () => void

  /**
   * When given, the dialog hands the change to the screen instead of saving
   * it: the screen shows it at once and saves behind.
   */
  onSubmit?: (change: BookingEditChange) => void

  /** What was typed when the server refused the change; the dialog reopens with it. */
  typed?: BookingEditChange | null
}) {
  const [title, setTitle] = useState(typed?.title ?? booking.title)
  const [date, setDate] = useState(typed?.date ?? booking.date)
  const [start, setStart] = useState(typed?.start ?? booking.start)
  const [end, setEnd] = useState(typed?.end ?? booking.end)
  const [notes, setNotes] = useState(typed?.notes ?? booking.notes ?? '')

  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(typed?.ticked ?? currentSampleIds),
  )

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    const startsAt = instantInZone(date, start, booking.timezone)
    const endsAt = instantInZone(date, end, booking.timezone)

    if (!title.trim()) {
      setError(t('projects.editBooking.noTitle'))

      return
    }

    if (!startsAt || !endsAt) {
      setError(t('projects.bookDialog.errors.when'))

      return
    }

    if (Date.parse(endsAt) <= Date.parse(startsAt)) {
      setError(t('projects.bookDialog.errors.order'))

      return
    }

    const samples = sampleOptions.length
      ? sampleOptions
          .filter((sample) => ticked.has(sample.id))
          .map((sample) => ({
            sampleRecordId: sample.id,
            sampleIdentifier: sample.identifier,
            sampleTitle: sample.title,
          }))
      : undefined

    if (onSubmit) {
      onSubmit({
        title: title.trim(),
        date,
        start,
        end,
        startsAt,
        endsAt,
        notes: notes.trim() || null,
        samples,
        ticked: [...ticked],
      })

      return
    }

    setBusy(true)
    setError(null)

    try {
      const wire = await editBooking(client, {
        bookingId: booking.id,
        title: title.trim(),
        startsAt,
        endsAt,
        timezone: booking.timezone,
        notes: notes.trim() || null,
        expectedMetadataVersion: booking.metadataVersion,

        samples,
      })

      onSaved(toScheduleBooking(wire))
    } catch (cause) {
      setError(describeCalendarError(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader title={t('projects.editBooking.title')} />
        <DialogBody>
          <Field label={t('projects.bookDialog.what')} required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label={t('projects.bookDialog.date')} required>
            <DateField
              value={date || undefined}
              onChange={(day) => setDate(day ?? '')}
              label={t('projects.bookDialog.date')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('projects.bookDialog.from')} required>
              <TimeField
                value={start}
                onChange={setStart}
                label={t('projects.bookDialog.from')}
              />
            </Field>
            <Field label={t('projects.bookDialog.to')} required>
              <TimeField
                value={end}
                onChange={setEnd}
                label={t('projects.bookDialog.to')}
              />
            </Field>
          </div>
          <p role="note" className="m-0 text-label text-fg-muted">
            {t('projects.editBooking.times', { zone: booking.timezone })}
          </p>
          <Field label={t('projects.editBooking.notes')}>
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {sampleOptions.length ? (
            <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-label font-medium text-fg">
                {t('projects.bookDialog.samples')}
              </legend>
              {sampleOptions.map((sample) => (
                <ChoiceCheckbox
                  variant="plain"
                  key={sample.id}
                  title={sample.title}
                  checked={ticked.has(sample.id)}
                  onCheckedChange={(checked) =>
                    setTicked((current) => {
                      const next = new Set(current)

                      if (checked) next.add(sample.id)
                      else next.delete(sample.id)

                      return next
                    })
                  }
                >
                  <span className="mono">{sample.identifier}</span>
                </ChoiceCheckbox>
              ))}
            </fieldset>
          ) : null}
          {error ? (
            <p role="alert" className="m-0 text-label text-danger-text">
              {error}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? t('common.states.saving') : t('common.actions.saveChanges')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
