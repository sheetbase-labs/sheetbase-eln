import { createFileRoute } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import {
  deriveSampleVolumeSummary,
  fetchSampleDerivedSamples,
  fetchSampleEvents,
  fetchSampleMeasurements,
  sampleMeasurementsQueryKey,
  sampleDerivedQueryKey,
} from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import { notebookDataClient } from '#/lib/notebook-data'
import { Muted } from '#/components/ui/layout'
import { useUserNames } from '#/lib/user-names'
import { t } from '#/copy'

import { sampleEventsQueryKey } from '#/routes/samples/-sample-keys'
import { useSampleRecord } from '../-sample-record'

import { usePurposeRecords } from './-sample-details-data'
import { DerivedSamplesSection } from './-sample-derived'
import { SampleResultsSection } from './-sample-overview'
import { SampleSummary } from './-sample-summary'
import { WithdrawalsSection } from './-sample-withdrawals'

const orList = new Intl.ListFormat('en-GB', { type: 'disjunction' })

export const Route = createFileRoute('/samples/$sampleId/')({
  component: SampleDetails,
})

function SampleDetails() {
  const { sampleId } = Route.useParams()
  const { data: sample } = useSampleRecord(sampleId)

  if (!sample) return null

  return <SampleBody sample={sample} />
}

function SampleBody({ sample }: { sample: SampleRecord }) {
  const events = useQuery({
    queryKey: sampleEventsQueryKey(sample.id),
    queryFn: () => fetchSampleEvents(notebookDataClient, sample.id),
  })

  const derived = useQuery({
    queryKey: sampleDerivedQueryKey(sample.id),
    queryFn: () => fetchSampleDerivedSamples(notebookDataClient, sample.id),
  })

  const measurements = useQuery({
    queryKey: sampleMeasurementsQueryKey(sample.id),
    queryFn: () => fetchSampleMeasurements(notebookDataClient, sample.id),
  })

  const eventsList = events.data ?? []
  const created = eventsList.find((event) => event.operation === 'create')

  const withdrawals = eventsList.filter(
    (event) => event.operation === 'consume',
  )

  const purposes = usePurposeRecords(
    eventsList.map((event) => event.purposeRecordId ?? ''),
  )

  const names = useUserNames(
    withdrawals.map((event) => event.actorUserId ?? '').filter(Boolean),
  )

  const volume = deriveSampleVolumeSummary(sample, eventsList)

  // Sections with nothing in them share one line instead of a heading each.
  const empty = [
    events.isSuccess && withdrawals.length === 0
      ? t('library.samples.summary.withdrawalsPart')
      : null,
    measurements.isSuccess && measurements.data.length === 0
      ? t('library.samples.summary.resultsPart')
      : null,
    derived.isSuccess && derived.data.length === 0
      ? t('library.samples.summary.derivedSamplesPart')
      : null,
  ].filter((part) => part !== null)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[26px] px-4 py-[22px] md:px-6">
      <SampleSummary sample={sample} created={created} />

      <SampleResultsSection
        measurements={measurements.data}
        sampleId={sample.id}
      />

      <WithdrawalsSection
        sampleId={sample.id}
        withdrawals={withdrawals}
        purposes={purposes.data}
        userLabel={names.userLabel}
        unit={volume.unit}
      />

      <DerivedSamplesSection derived={derived.data} sampleId={sample.id} />

      {empty.length > 0 ? (
        <Muted>
          {t('library.samples.summary.noneYet', {
            sections: orList.format(empty),
          })}
        </Muted>
      ) : null}
    </div>
  )
}
