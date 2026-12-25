import { TimeField } from '#/components/ui/time-field'
import { CreateDialog } from '#/components/ui/create-dialog'
import { cn } from '#/lib/utils'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Link } from '@tanstack/react-router'

import { RequestQualificationButton } from '#/components/instruments/request-qualification-button'
import { Button } from '#/components/ui/button'
import { useAutoOpenDialog } from '#/components/shell/page-create'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { ObjectLink, objectLinkClass } from '#/components/ui/object-link'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { RepeatFields } from '#/components/recurring/repeat-fields'
import { fetchTrainingGaps } from '#/lib/booking-rules'
import { describeCalendarError } from '#/lib/calendar'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  NO_REPEAT,
  createRepeat,
  repeatFormError,
  repeatFormToRule,
} from '#/lib/recurring'
import type { RepeatForm } from '#/lib/recurring'
import { t } from '#/copy'
import { bookInstrument } from './schedule-data'
import type {
  BookableSample,
  ScheduleBooking,
  ScheduleInstrument,
} from './schedule-data'
import { instantInZone, workspaceTimezone } from './booking-time'
import { ChoiceCheckbox } from '#/components/ui/choice'

const DEFAULT_START = '09:00'
const DEFAULT_END = '10:00'

export interface BookingDialogProps {
  instruments: ScheduleInstrument[]
  defaultDate: string
  workspaceId: string | undefined
  onBooked: (booking: ScheduleBooking) => void

  defaultResourceId?: string

  defaultOpen?: boolean

  /** Open once on request (the top-bar +), then say so. */
  autoOpen?: boolean

  /** Show the button that opens the dialog. The schedule page leaves it to
   * the top-bar +. */
  trigger?: boolean
  onAutoOpened?: () => void

  defaultTitle?: string

  experiment?: {
    id: string
    identifier: string
    title: string
    projectId?: string | null
  }

  sampleOptions?: BookableSample[]

  onCancel?: () => void

  onRepeated?: (made: Awaited<ReturnType<typeof createRepeat>>) => void
}

export function BookDialog({
  instruments,
  defaultDate,
  workspaceId,
  onBooked,
  defaultResourceId,
  defaultOpen,
  autoOpen,
  onAutoOpened,
  trigger = true,
  defaultTitle,
  experiment,
  sampleOptions = [],
  onCancel,
  onRepeated,
}: BookingDialogProps) {
  // The top-bar + opens this on the schedule page, or lands here with ?new.
  const [open, setOpen] = useAutoOpenDialog(
    'booking',
    Boolean(autoOpen || defaultOpen),
    autoOpen ? onAutoOpened : undefined,
  )

  const [resourceId, setResourceId] = useState(defaultResourceId ?? '')

  const [typedTitle, setTitle] = useState<string | null>(null)
  const title = typedTitle ?? defaultTitle ?? ''

  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())

  const chosenSamples = sampleOptions.filter(
    (sample) => !unticked.has(sample.id),
  )

  const toggleSample = (sampleId: string, checked: boolean) =>
    setUnticked((current) => {
      const next = new Set(current)

      if (checked) next.delete(sampleId)
      else next.add(sampleId)

      return next
    })

  const [date, setDate] = useState(defaultDate)
  const [start, setStart] = useState(DEFAULT_START)
  const [end, setEnd] = useState(DEFAULT_END)
  const [repeat, setRepeat] = useState<RepeatForm>(NO_REPEAT)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [refusal, setRefusal] = useState<{
    code: 'SB115' | 'SB116'
    instrument: ScheduleInstrument
  } | null>(null)

  const zonePromise = useRef<Promise<string | null> | null>(null)
  const [timeZone, setTimeZone] = useState<string | null>(null)

  const changeOpen = (next: boolean) => {
    if (next) {
      setDate(defaultDate)
      setStart(DEFAULT_START)
      setEnd(DEFAULT_END)
      setRepeat(NO_REPEAT)
      setResourceId(defaultResourceId ?? '')
    }

    setOpen(next)
  }

  useEffect(() => {
    if (!open) {
      zonePromise.current = null
      setTimeZone(null)

      return
    }

    const promise = workspaceTimezone()
    zonePromise.current = promise
    let cancelled = false
    void promise.then((zone) => {
      if (!cancelled) setTimeZone(zone)
    })

    return () => {
      cancelled = true
    }
  }, [open])

  const [tried, setTried] = useState(false)

  const submit = async () => {
    if (!workspaceId) return

    setTried(true)

    if (!resourceId || !title.trim() || !date || !start || !end) return

    setBusy(true)
    setError(null)

    try {
      const timezone = await (zonePromise.current ?? workspaceTimezone())

      if (!timezone) {
        setError(t('projects.bookDialog.errors.zone'))

        return
      }

      const startsAt = instantInZone(date, start, timezone)
      const endsAt = instantInZone(date, end, timezone)

      if (!startsAt || !endsAt) {
        setError(t('projects.bookDialog.errors.when'))

        return
      }

      if (Date.parse(endsAt) <= Date.parse(startsAt)) {
        setError(t('projects.bookDialog.errors.order'))

        return
      }

      if (repeat.frequency !== 'none') {
        const problem = repeatFormError(repeat, date)

        if (problem) {
          setError(problem)

          return
        }

        const made = await createRepeat(notebookDataClient, {
          kind: 'booking',
          title: title.trim(),
          startsOn: date,
          timezone,
          resourceId,
          startTime: start,
          endTime: end,
          projectId: null,
          ...repeatFormToRule(repeat),
        })

        onRepeated?.(made)
        setOpen(false)
        setTried(false)
        setTitle('')
        setResourceId('')

        return
      }

      const booking = await bookInstrument({
        workspaceId,
        resourceId,
        title: title.trim(),
        startsAt,
        endsAt,
        timezone,
        linkedExperimentRecordId: experiment?.id,
        projectId: experiment?.projectId,
        samples: chosenSamples,
      })

      onBooked(booking)
      setOpen(false)
      setTried(false)
      setTitle('')
      setResourceId('')
      setUnticked(new Set())
    } catch (e) {
      const code = e instanceof DataClientError ? e.code : null
      const instrument = instruments.find((item) => item.id === resourceId)

      if (instrument && (code === 'SB115' || code === 'SB116')) {
        setRefusal({ code, instrument })
        setError(null)
      } else {
        setRefusal(null)
        setError(describeCalendarError(e))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <CreateDialog
      open={open}
      onOpenChange={(next) => {
        changeOpen(next)

        if (!next) onCancel?.()
      }}
      trigger={
        trigger ? (
          <Button
            size="sm"
            className="ml-2 max-md:ml-0 max-md:w-full"
            onClick={() => changeOpen(true)}
          >
            {t('projects.bookInstrument.label')}
          </Button>
        ) : null
      }
      title={t('projects.bookDialog.title')}
      submitLabel={t('projects.bookDialog.book')}
      pendingLabel={t('projects.bookDialog.booking')}
      pending={busy}
      error={error}
      onSubmit={() => void submit()}
    >
      <TitleField title={title} tried={tried} onChange={setTitle} />
      <InstrumentField
        instruments={instruments}
        resourceId={resourceId}
        tried={tried}
        onChange={setResourceId}
      />
      {experiment ? (
        <div className="flex flex-col gap-1 text-label">
          <span className="font-medium text-fg">
            {t('projects.bookDialog.forExperiment')}
          </span>
          <span className="text-body">
            <ObjectLink
              kind="experiment"
              id={experiment.id}
              identifier={experiment.identifier}
            />{' '}
            {experiment.title}
          </span>
        </div>
      ) : null}
      <SampleChoices
        sampleOptions={sampleOptions}
        unticked={unticked}
        onToggle={toggleSample}
      />
      <TimingFields
        date={date}
        start={start}
        end={end}
        tried={tried}
        onDate={setDate}
        onStart={setStart}
        onEnd={setEnd}
      />
      {experiment ? null : (
        <RepeatFields value={repeat} onChange={setRepeat} firstDay={date} />
      )}
      {/* The wall clock the person types is read in one zone; name it so
              10:00 cannot be misread as their own clock. */}
      <p role="note" className="m-0 text-label text-fg-muted">
        {timeZone
          ? t('projects.bookDialog.zoneNamed', { zone: timeZone })
          : t('projects.bookDialog.zone')}
        {repeat.frequency === 'none' ? null : (
          <> {t('projects.recurring.booking.note')}</>
        )}
      </p>
      {refusal ? <BookingRefusal {...refusal} /> : null}
    </CreateDialog>
  )
}

function TitleField({
  title,
  tried,
  onChange,
}: {
  title: string
  tried: boolean
  onChange: (title: string) => void
}) {
  return (
    <Field
      label={t('projects.bookDialog.what')}
      required
      error={
        tried && !title.trim() ? t('projects.bookDialog.errors.what') : null
      }
    >
      <Input
        autoFocus
        value={title}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

function InstrumentField({
  instruments,
  resourceId,
  tried,
  onChange,
}: {
  instruments: ScheduleInstrument[]
  resourceId: string
  tried: boolean
  onChange: (id: string) => void
}) {
  return (
    <Field
      label={t('projects.bookDialog.instrument')}
      required
      error={
        tried && !resourceId ? t('projects.bookDialog.errors.instrument') : null
      }
    >
      <PickerSelect
        noun="instrument"
        value={resourceId}
        onChange={onChange}
        options={instruments.map((i) => ({
          id: i.id,
          identifier: i.displayId ?? undefined,
          label: i.name,
          disabled: i.outOfService,
          disabledReason: i.outOfService
            ? t('library.instruments.outOfService.status')
            : undefined,
        }))}
      />
      <TrainingNotice instrumentId={resourceId} />
      {instruments.length === 0 ? (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.bookDialog.noInstruments')}
        </p>
      ) : null}
    </Field>
  )
}

function SampleChoices({
  sampleOptions,
  unticked,
  onToggle,
}: {
  sampleOptions: BookableSample[]
  unticked: ReadonlySet<string>
  onToggle: (sampleId: string, checked: boolean) => void
}) {
  if (sampleOptions.length === 0) return null

  return (
    <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
      <legend className="mb-1 p-0 text-label font-medium text-fg">
        {t('projects.bookDialog.samples')}
      </legend>
      {sampleOptions.map((sample) => (
        <ChoiceCheckbox
          variant="plain"
          key={sample.id}
          title={sample.title}
          checked={!unticked.has(sample.id)}
          onCheckedChange={(checked) => onToggle(sample.id, checked)}
        >
          <span className="mono">{sample.identifier}</span>
        </ChoiceCheckbox>
      ))}
    </fieldset>
  )
}

function TimingFields({
  date,
  start,
  end,
  tried,
  onDate,
  onStart,
  onEnd,
}: {
  date: string
  start: string
  end: string
  tried: boolean
  onDate: (date: string) => void
  onStart: (start: string) => void
  onEnd: (end: string) => void
}) {
  return (
    <>
      <Field
        label={t('projects.bookDialog.date')}
        required
        error={
          tried && !date ? t('projects.bookDialog.errors.when') : undefined
        }
      >
        <DateField
          value={date || undefined}
          onChange={(day) => onDate(day ?? '')}
          label={t('projects.bookDialog.date')}
          placeholder={t('common.actions.pickDate')}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={t('projects.bookDialog.from')}
          required
          error={
            tried && !start ? t('projects.bookDialog.errors.when') : undefined
          }
        >
          <TimeField
            value={start}
            onChange={onStart}
            label={t('projects.bookDialog.from')}
          />
        </Field>
        <Field
          label={t('projects.bookDialog.to')}
          required
          error={
            tried && !end ? t('projects.bookDialog.errors.when') : undefined
          }
        >
          <TimeField
            value={end}
            onChange={onEnd}
            label={t('projects.bookDialog.to')}
          />
        </Field>
      </div>
    </>
  )
}

function BookingRefusal({
  code,
  instrument,
}: {
  code: 'SB115' | 'SB116'
  instrument: ScheduleInstrument
}) {
  const qualification = code === 'SB115'

  return (
    <div role="alert" className="flex flex-col gap-1.5">
      <p className="m-0 text-label text-danger-text">
        {qualification
          ? t('projects.bookDialog.refusal.unqualified', {
              name: instrument.name,
            })
          : t('projects.bookDialog.refusal.calibration', {
              name: instrument.name,
            })}{' '}
        <Link
          to="/instruments/$instrumentId"
          params={{ instrumentId: instrument.id }}
          search={qualification ? undefined : { record: 1 }}
          className={cn(objectLinkClass)}
        >
          {qualification
            ? t('projects.bookDialog.refusal.open')
            : t('projects.bookDialog.refusal.record')}
        </Link>
      </p>
      {qualification ? (
        <div>
          <RequestQualificationButton
            instrumentId={instrument.id}
            instrumentName={instrument.name}
          />
        </div>
      ) : null}
    </div>
  )
}

function TrainingNotice({ instrumentId }: { instrumentId: string }) {
  const gaps = useQuery({
    queryKey: ['booking-rules', 'gaps', instrumentId],
    queryFn: () => fetchTrainingGaps(notebookDataClient, instrumentId),
    enabled: instrumentId !== '',
    staleTime: 15_000,
  })

  if (!gaps.data || gaps.data.length === 0) return null

  return (
    <div
      role="status"
      className="flex flex-col gap-1 text-label text-warning-text"
    >
      <p className="m-0">{t('library.instruments.bookingRules.notTrained')}</p>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {gaps.data.map((gap) => (
          <li key={gap.protocol_record_id}>
            <Link
              to="/protocols/$protocolId"
              params={{ protocolId: gap.protocol_record_id }}
              className={cn(objectLinkClass)}
            >
              <span className="mono">{gap.identifier}</span> {gap.title}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
