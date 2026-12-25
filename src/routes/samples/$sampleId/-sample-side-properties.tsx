import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { AddedFields } from '#/components/models/added-fields'
import {
  EditPropertiesButton,
  RecordProperties,
} from '#/components/record-page/record-side-panel'
import type { RecordProperty } from '#/components/record-page/record-side-panel'
import {
  computeSampleHold,
  formatHoldDate,
} from '#/components/samples/sample-hold-data'
import { describeReleaseChecks } from '#/components/samples/sample-state'
import {
  deriveSampleVolumeSummary,
  fetchSampleEvents,
  fetchSampleMeasurements,
  sampleMeasurementsQueryKey,
} from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import { notebookDataClient } from '#/lib/notebook-data'
import { sampleEventsQueryKey } from '#/routes/samples/-sample-keys'
import { t } from '#/copy'

import { usePurposeRecords } from './-sample-details-data'
import {
  samplePropertyItems,
  sampleStorageItems,
} from './-sample-property-items'

/**
 * The header already carries the current volume and the location, so the
 * Properties list leaves them out rather than say them twice.
 */
const IN_HEADER = new Set<string>([
  t('library.samples.summary.currentVolume'),
  t('library.samples.summary.location'),
])

export function SampleSideProperties({
  sample,
  project,
  onEdit,
}: {
  sample: SampleRecord
  project: { id: string; title: string } | null
  onEdit?: () => void
}) {
  const events = useQuery({
    queryKey: sampleEventsQueryKey(sample.id),
    queryFn: () => fetchSampleEvents(notebookDataClient, sample.id),
  })

  const measurements = useQuery({
    queryKey: sampleMeasurementsQueryKey(sample.id),
    queryFn: () => fetchSampleMeasurements(notebookDataClient, sample.id),
  })

  const eventsList = events.data ?? []

  const purposes = usePurposeRecords(
    eventsList.map((event) => event.purposeRecordId ?? ''),
  )

  const capsid = measurements.data?.find((row) =>
    /capsid/i.test(row.measurement),
  )

  const volume = deriveSampleVolumeSummary(sample, eventsList)
  const created = eventsList.find((event) => event.operation === 'create')
  const hold = computeSampleHold(sample)

  const holdLimit = hold
    ? t('library.samples.summary.daysFromHarvest', {
        expiry: formatHoldDate(hold.expiry),
        count: hold.totalDays,
      })
    : '—'

  const items: RecordProperty[] = [
    {
      label: t('library.samples.record.projectFact'),
      value: project ? (
        <Link
          to="/projects/$projectId"
          params={{ projectId: project.id }}
          className="text-link"
        >
          {project.title}
        </Link>
      ) : null,
    },
    ...[
      ...samplePropertyItems({
        volume,
        capsid,
        created,
        purposes: purposes.data,
        sample,
      }),
      ...sampleStorageItems({
        sample,
        holdLimit,
        releaseChecks: describeReleaseChecks(sample.releaseChecks) ?? '—',
      }),
    ].flatMap(([label, value]) =>
      typeof label === 'string' && !IN_HEADER.has(label)
        ? [{ label, value, wrap: true }]
        : [],
    ),
  ]

  return (
    <>
      <RecordProperties
        items={items}
        action={onEdit ? <EditPropertiesButton onClick={onEdit} /> : null}
      />
      <AddedFields modelKey="sample" objectId={sample.id} labelWidth={104} />
    </>
  )
}
