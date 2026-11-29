/**
 * The registry list's inspector: one instrument's intake, use, calibration and
 * registry standing, with the two writes the registry owns (retire/reinstate,
 * and the intake method).
 *
 * The reads and their derived labels live in `useInstrumentInspector`; each
 * section is a named piece of the panel, so the panel itself reads as a list.
 */
import { Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Dot } from '#/components/ui/status'
import { Notice } from '#/components/ui/alert'
import { DescriptionList, Inspector } from '#/components/ui/layout'
import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { toast } from '#/components/ui/sonner'
import { CalibrationOverdueNotice } from '#/components/instruments/calibration-overdue'
import { IntakeDeliveryNotice } from '#/components/instruments/intake-delivery-notice'
import { ParserFollowUpNotice } from '#/components/instruments/parser-follow-up'
import {
  formatInstrumentDay,
  intakeDeliveryProblem,
  intakeHealth,
  intakeMethodLabel,
  intakeMethodNeedsParser,
  isOutOfService,
  parserFollowUp,
  setInstrumentRetired,
  useInstrumentLastImport,
  useInstrumentNextBooking,
  useInstrumentParsers,
} from '#/components/instruments/instruments-data'
import type {
  InstrumentRow,
  InstrumentNextBooking,
} from '#/components/instruments/instruments-data'
import type { CalibrationState } from '#/components/instruments/calibration-standing'
import type { InstrumentGateMode } from '#/lib/workspace-admin'
import { instrumentTypeOrNothing } from '#/lib/instrument-type-label'
import { cn } from '#/lib/utils'
import { undoToast } from '#/lib/undo-toast'
import { formatDate } from '#/lib/format-date'

/** The calibration standing the list already worked out for this instrument. */
interface CalibrationStandingProp {
  state: CalibrationState
  label: string
  tone: string
}

/** What the inspector's header and sections read and can do. */
function useInstrumentInspector(instrument: InstrumentRow) {
  const queryClient = useQueryClient()
  const parsers = useInstrumentParsers(instrument.id)
  const lastImport = useInstrumentLastImport(instrument.id)
  const booking = useInstrumentNextBooking(instrument.id)
  const parserRows = parsers.data ?? []

  const parserReady = parserRows.some((parser) => parser.validated)

  const needsParser = intakeMethodNeedsParser(instrument.intakeMethod)

  const followUp = parserFollowUp(
    instrument.id,
    instrument.intakeMethod,
    parsers.data,
  )

  const health = intakeHealth(instrument.intakeMethod, {
    parserReady: parsers.isSuccess ? parserReady : undefined,
    lastImport: lastImport.data ?? null,
  })

  const deliveryProblem = intakeDeliveryProblem(health.label)

  const lastDataAt =
    lastImport.data?.status === 'committed' ? lastImport.data.createdAt : null

  const nextBooking = nextBookingLabel(booking)

  const parserLabel = parserStandingLabel({
    needsParser,
    parsers: parserRows,
  })

  const retire = useMutation({
    mutationFn: (retired: boolean) =>
      setInstrumentRetired(instrument.id, retired),
    onSuccess: (_row, retired) => {
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'instruments'],
      })
      undoToast(
        retired
          ? t('library.instruments.list.instrumentRetired')
          : t('library.instruments.list.instrumentReinstated'),
        () => setInstrumentRetired(instrument.id, !retired),
        () =>
          void queryClient.invalidateQueries({
            queryKey: ['ui-port', 'instruments'],
          }),
      )
    },
    onError: () =>
      toast.error(t('library.instruments.list.couldNotChangeTheInstrument')),
  })

  return {
    health,
    needsParser,
    followUp,
    deliveryProblem,
    lastDataAt,
    nextBooking,
    parserLabel,
    retire,
  }
}

/** What the next-booking row says, given the booking read. */
function nextBookingLabel(booking: {
  isSuccess: boolean
  data?: { bookable: boolean; next: InstrumentNextBooking | null }
}): string {
  if (!booking.isSuccess) return '—'

  if (!booking.data?.bookable) return t('library.instruments.list.notBookable')

  if (!booking.data.next) return 'None'

  return `${formatDate(booking.data.next.startsAt, { year: false, time: true })} · ${booking.data.next.title}`
}

/** The parser row: which parser, and whether it is validated. */
function parserStandingLabel(input: {
  needsParser: boolean
  parsers: { name: string; validated: boolean }[]
}): string {
  if (!input.needsParser) return t('library.instruments.list.notUsed')

  if (!input.parsers.length)
    return t('library.instruments.list.noParserAttached')

  return input.parsers
    .map(
      (parser) =>
        `${parser.name} · ${parser.validated ? 'validated' : 'not validated'}`,
    )
    .join(', ')
}

/**
 * The inspector's sections are the registry page's top-level sections, so they
 * are h2 — `InspectorSection` is h3-only and belongs inside an already-titled
 * page. Same label typography, one level up.
 */
function RegistrySection({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h2 className="mb-1.5 font-sans text-label font-semibold">{title}</h2>
      {children}
    </section>
  )
}

export function InstrumentInspector({
  instrument,
  calibration,
  ownerLabel,
  canManage,
  canEditParsers,
  canRecordCalibration = false,
  canImport = false,
  gateMode = 'warn',
}: {
  instrument: InstrumentRow
  calibration: { state: CalibrationState; label: string; tone: string }
  ownerLabel: string
  canManage: boolean
  canEditParsers: boolean
  canRecordCalibration?: boolean
  canImport?: boolean
  gateMode?: InstrumentGateMode
}) {
  const view = useInstrumentInspector(instrument)

  return (
    <Inspector
      aria-label={t('library.instruments.list.instrumentDetails')}
      className="w-[340px] gap-0 p-0"
    >
      <InstrumentInspectorHeader
        instrument={instrument}
        canRecordCalibration={canRecordCalibration}
        canManage={canManage}
        retire={view.retire}
      />
      <div className="flex flex-col gap-5 px-4 py-3.5">
        <InstrumentNotices
          instrument={instrument}
          calibration={calibration}
          gateMode={gateMode}
          canRecordCalibration={canRecordCalibration}
          canEditParsers={canEditParsers}
          canImport={canImport}
          followUp={view.followUp}
          deliveryProblem={view.deliveryProblem}
        />
        <IntakeSection
          instrument={instrument}
          health={view.health}
          lastDataAt={view.lastDataAt}
          parserLabel={view.parserLabel}
        />
        <UseSection
          instrument={instrument}
          nextBooking={view.nextBooking}
          ownerLabel={ownerLabel}
        />
        <CalibrationSection calibration={calibration} />
      </div>
    </Inspector>
  )
}

/** Name, identity, and the three ways on from the registry row. */
function InstrumentInspectorHeader({
  instrument,
  canRecordCalibration,
  canManage,
  retire,
}: {
  instrument: InstrumentRow
  canRecordCalibration: boolean
  canManage: boolean
  retire: { isPending: boolean; mutate: (retired: boolean) => void }
}) {
  return (
    <div className="flex flex-col gap-1 border-b border-border px-4 pb-3 pt-3.5">
      <span className="mono text-fg-muted">
        {[
          instrument.displayId ?? instrument.id.slice(0, 8),
          instrumentTypeOrNothing(instrument.instrumentType),
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <Link
        to="/instruments/$instrumentId"
        params={{ instrumentId: instrument.id }}
        className="font-heading text-doc font-semibold text-fg underline-offset-2 hover:underline"
      >
        {instrument.name}
      </Link>
      <div className="text-label text-fg-muted">
        {instrument.vendor ?? '—'} {instrument.model ?? ''}{' '}
        {t('library.instruments.list.serial')} {instrument.serialNumber ?? '—'}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {canRecordCalibration ? (
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link to="/import" search={{ instrument: instrument.id }} />
            }
          >
            {t('common.actions.upload')}
          </Button>
        ) : null}
        {!instrument.retiredAt && !isOutOfService(instrument) ? (
          <Button
            size="sm"
            nativeButton={false}
            // The Schedule opens its book dialog with this instrument already
            // chosen, so the registry does not send the person back to a list
            // to find the instrument they were just looking at.
            render={<Link to="/schedule" search={{ book: instrument.id }} />}
          >
            {t('library.instruments.list.book')}
          </Button>
        ) : null}
        {canManage ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <IconButton icon="more" label={t('common.actions.more')} />
              }
            />
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={retire.isPending}
                onClick={() => retire.mutate(!instrument.retiredAt)}
              >
                {instrument.retiredAt
                  ? t('library.instruments.list.reinstateInstrument')
                  : t('library.instruments.list.retireInstrument')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  )
}

/** The one warning that applies: out of service, calibration, parser or intake. */
function InstrumentNotices({
  instrument,
  calibration,
  gateMode,
  canRecordCalibration,
  canEditParsers,
  canImport,
  followUp,
  deliveryProblem,
}: {
  instrument: InstrumentRow
  calibration: CalibrationStandingProp
  gateMode: InstrumentGateMode
  canRecordCalibration: boolean
  canEditParsers: boolean
  canImport: boolean
  followUp: ReturnType<typeof parserFollowUp>
  deliveryProblem: ReturnType<typeof intakeDeliveryProblem>
}) {
  if (isOutOfService(instrument)) {
    return (
      <Notice tone="warn" title={t('library.instruments.outOfService.title')}>
        {' '}
        {[
          instrument.outOfServiceReason,
          instrument.expectedBackOn
            ? t('library.instruments.outOfService.expectedBack', {
                date: formatInstrumentDay(instrument.expectedBackOn),
              })
            : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </Notice>
    )
  }

  if (calibration.state === 'overdue') {
    return (
      <CalibrationOverdueNotice
        instrumentName={instrument.name}
        gateMode={gateMode}
        action={
          canRecordCalibration ? (
            <Button
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/instruments/$instrumentId"
                  params={{ instrumentId: instrument.id }}
                  search={{ record: '1' }}
                />
              }
            >
              {t('library.instruments.list.recordCalibration')}
            </Button>
          ) : undefined
        }
      />
    )
  }

  if (followUp) {
    return (
      <ParserFollowUpNotice
        instrumentName={instrument.name}
        followUp={followUp}
        canEdit={canEditParsers}
      />
    )
  }

  if (deliveryProblem) {
    return (
      <IntakeDeliveryNotice
        instrumentId={instrument.id}
        instrumentName={instrument.name}
        problem={deliveryProblem}
        canImport={canImport}
      />
    )
  }

  return null
}

/** How data gets in: its health, its parser, and the method control. */
function IntakeSection({
  instrument,
  health,
  lastDataAt,
  parserLabel,
}: {
  instrument: InstrumentRow
  health: ReturnType<typeof intakeHealth>
  lastDataAt: string | null
  parserLabel: string
}) {
  return (
    <RegistrySection title={t('library.instruments.list.howDataGetsIn')}>
      <DescriptionList
        hideEmpty
        labelWidth={96}
        items={[
          ['Method', intakeMethodLabel(instrument.intakeMethod)],
          [
            'Health',
            <span className="inline-flex items-center gap-1.5">
              <Dot tone={health.tone} />
              {health.label}
            </span>,
          ],
          [
            t('library.instruments.list.lastData'),
            lastDataAt
              ? formatDate(lastDataAt, { time: true })
              : t('library.instruments.list.nothingReceived'),
          ],
          ['Parser', parserLabel],
        ]}
      />
    </RegistrySection>
  )
}

/** Next booking, where it sits, and who owns it. */
function UseSection({
  instrument,
  nextBooking,
  ownerLabel,
}: {
  instrument: InstrumentRow
  nextBooking: string
  ownerLabel: string
}) {
  return (
    <RegistrySection title={t('library.instruments.list.use')}>
      <DescriptionList
        hideEmpty
        labelWidth={96}
        items={[
          [t('library.instruments.list.nextBooking'), nextBooking],
          ['Location', instrument.location ?? '—'],
          ['Owner', ownerLabel],
        ]}
      />
    </RegistrySection>
  )
}

/** When the calibration falls due, in the list's own tone. */
function CalibrationSection({
  calibration,
}: {
  calibration: CalibrationStandingProp
}) {
  return (
    <RegistrySection title={t('library.instruments.list.calibration')}>
      <DescriptionList
        hideEmpty
        labelWidth={96}
        items={[
          [
            'Due',
            <span
              className={cn(
                calibration.tone === 'bad' && 'text-danger-text',
                calibration.tone === 'warn' && 'text-warning-text',
              )}
            >
              {calibration.label}
            </span>,
          ],
        ]}
      />
    </RegistrySection>
  )
}
