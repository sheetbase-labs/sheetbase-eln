import { formatHoldDate } from '#/components/samples/sample-hold-data'
import { t } from '#/copy'

import { formatVolume } from './-sample-details-data'

export type PropertyItem = [string, React.ReactNode]

export function samplePropertyItems({
  volume,
}: {
  volume: {
    registered: number | null
    current: number | null
    unit: string | null
  }
}): PropertyItem[] {
  return [
    [
      t('library.samples.summary.registeredVolume'),
      formatVolume(volume.registered, volume.unit),
    ],
    [
      t('library.samples.summary.currentVolume'),
      <span className="font-medium">
        {formatVolume(volume.current, volume.unit)}
      </span>,
    ],
    [t('library.samples.summary.cellLine'), '—'],
  ]
}

export function sampleStorageItems({
  sample,
  holdLimit,
  releaseChecks,
}: {
  sample: {
    storageLocation: string | null
    holdCondition: string | null
    releasedAt: string | null
  }
  holdLimit: string
  releaseChecks: string
}): PropertyItem[] {
  return [
    [t('library.samples.summary.location'), sample.storageLocation ?? '—'],
    [t('library.samples.summary.condition'), sample.holdCondition ?? '—'],
    [t('library.samples.summary.holdLimit'), holdLimit],
    [
      t('library.samples.summary.released'),
      sample.releasedAt ? formatHoldDate(new Date(sample.releasedAt)) : '—',
    ],
    [t('library.samples.summary.releaseBasis'), releaseChecks],
  ]
}
