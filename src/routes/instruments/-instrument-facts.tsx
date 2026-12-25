import {
  calibrationStatus,
  formatInstrumentDay,
} from '#/components/instruments/instruments-data'
import type {
  InstrumentCalibrationRow,
  InstrumentRow,
} from '#/components/instruments/instruments-data'
import type { RecordFact } from '#/components/record-page/record-page'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'

export function instrumentFacts({
  instrument,
  latest,
  lastDataAt,
  userLabel,
}: {
  instrument: InstrumentRow
  latest: InstrumentCalibrationRow | null
  lastDataAt: string | null
  userLabel: (userId: string) => string
}): RecordFact[] {
  const status = calibrationStatus(latest?.dueAt ?? null)

  return [
    {
      label: t('library.instruments.record.calibration'),
      value: latest
        ? `${status.label} · ${formatInstrumentDay(latest.dueAt)}`
        : t('library.instruments.record.notRecorded'),
    },
    {
      label: t('library.instruments.record.lastData'),
      value: lastDataAt
        ? formatDate(lastDataAt, { time: true })
        : t('library.instruments.record.nothingReceived'),
    },
    {
      label: t('library.instruments.record.ownerFact'),
      value: instrument.ownerId ? userLabel(instrument.ownerId) : '—',
    },
  ]
}
