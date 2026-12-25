import { formatSampleEventDateTime } from '#/components/samples/sample-history'
import { formatHoldDate } from '#/components/samples/sample-hold-data'
import type { RecordWire } from '#/lib/notebook-data'
import { t } from '#/copy'

import { formatVolume } from './-sample-details-data'
import { PurposeLink } from './-sample-purpose-link'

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

/** Where the sample came from: shown in the body, not repeated in Properties. */
export function sampleOriginItems({
  created,
  purposes,
  sample,
}: {
  created: { purposeRecordId: string | null; createdAt: string } | undefined
  purposes: Map<string, RecordWire> | undefined
  sample: { holdStartedAt: string | null }
}): PropertyItem[] {
  return [
    [
      t('library.samples.summary.producedIn'),
      created?.purposeRecordId ? (
        <PurposeLink
          key="produced"
          recordId={created.purposeRecordId}
          purposes={purposes}
        />
      ) : (
        '—'
      ),
    ],
    [
      t('library.samples.summary.harvested'),
      created
        ? formatSampleEventDateTime(created.createdAt)
        : sample.holdStartedAt
          ? formatHoldDate(new Date(sample.holdStartedAt))
          : '—',
    ],
  ]
}
