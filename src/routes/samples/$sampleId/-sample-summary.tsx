import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { useSampleActions } from '#/components/samples/quantity-actions'
import type { SampleActions } from '#/components/samples/quantity-actions'
import {
  computeSampleHold,
  formatHoldDate,
} from '#/components/samples/sample-hold-data'
import { formatSampleEventDay } from '#/components/samples/sample-history'
import { computeUsageSegments } from '#/components/samples/sample-usage-data'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { ObjectLink } from '#/components/ui/object-link'
import { Progress } from '#/components/ui/progress'
import { Stat, StatList } from '#/components/ui/stat-list'
import { notebookDataClient } from '#/lib/notebook-data'
import type { RecordWire } from '#/lib/notebook-data'
import { samplePath } from '#/lib/navigation'
import {
  fetchSampleParentIds,
  fetchSampleQuantityBalances,
  fetchSampleReservations,
  sampleParentsQueryKey,
  sampleQueryKeys,
} from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import { t } from '#/copy'

import {
  formatVolume,
  usePurposeRecords,
  useSampleProject,
} from './-sample-details-data'

const SHOWN = 2

interface Created {
  purposeRecordId: string | null
  createdAt: string
}

/** What someone opens a sample for: how much, where, from what, for what. */
export function SampleSummary({
  sample,
  created,
}: {
  sample: SampleRecord
  created: Created | undefined
}) {
  const actions = useSampleActions()

  const parents = useQuery({
    queryKey: sampleParentsQueryKey(sample.id),
    queryFn: () => fetchSampleParentIds(notebookDataClient, sample.id),
  })

  const reservations = useQuery({
    queryKey: sampleQueryKeys.reservations(sample.id),
    queryFn: () => fetchSampleReservations(notebookDataClient, sample.id),
  })

  const active = (reservations.data ?? []).filter(
    (reservation) => reservation.state === 'active',
  )

  const records = usePurposeRecords([
    ...(parents.data ?? []),
    created?.purposeRecordId ?? '',
    ...active.map((reservation) => reservation.experimentRecordId),
  ])

  // Experiments link to the samples they use as well as the ones they make, so
  // only the experiment named at registration counts as where it came from.
  const origin = [
    ...(parents.data ?? []).flatMap((id) => {
      const record = records.data?.get(id)

      return record?.kind === 'sample' ? [record] : []
    }),
    ...[records.data?.get(created?.purposeRecordId ?? '')].filter(
      (record) => record !== undefined,
    ),
  ]

  const reserved = active.flatMap((reservation) => {
    const experiment = records.data?.get(reservation.experimentRecordId)

    return experiment ? [{ reservation, experiment }] : []
  })

  return (
    <div className="flex flex-col gap-3">
      <Card padding="none" className="overflow-hidden">
        <StatList columns={2} className={FACT_GRID}>
          <AmountLeft sample={sample} />
          <StoredIn sample={sample} />
          <Stat
            className={FACT}
            label={t('library.samples.summary.cameFrom')}
            value={<Origin records={origin} sample={sample} />}
            detail={t('library.samples.summary.registeredOn', {
              date: formatSampleEventDay(
                created?.createdAt ?? sample.createdAt,
              ),
            })}
          />
          <Stat
            className={FACT}
            label={t('library.samples.summary.usedFor')}
            value={<UsedFor reserved={reserved} sample={sample} />}
          />
        </StatList>
      </Card>
      {actions?.live ? <NextActions sample={sample} actions={actions} /> : null}
    </div>
  )
}

/** One hairline between the facts: side by side on a desktop, stacked on a phone. */
const FACT_GRID =
  'grid-cols-1 gap-x-px gap-y-px bg-border sm:grid-cols-1 md:grid-cols-2'

const FACT = 'bg-surface px-4 py-3'

function AmountLeft({ sample }: { sample: SampleRecord }) {
  const balances = useQuery({
    queryKey: sampleQueryKeys.balances(sample.id),
    queryFn: () => fetchSampleQuantityBalances(notebookDataClient, sample.id),
  })

  const unit = sample.quantityUnit
  const label = t('library.samples.summary.amountLeft')

  if (sample.quantity == null)
    return (
      <Stat
        className={FACT}
        label={label}
        value={t('library.samples.summary.noAmount')}
      />
    )

  const segments = computeUsageSegments(balances.data ?? null)
  const touched = segments.used > 0 || segments.reserved > 0

  const split = [
    t('library.samples.summary.freeAmount', {
      amount: formatVolume(segments.free, unit),
    }),
    segments.reserved > 0
      ? t('library.samples.summary.reservedAmount', {
          amount: formatVolume(segments.reserved, unit),
        })
      : null,
    segments.used > 0
      ? t('library.samples.summary.usedAmount', {
          amount: formatVolume(segments.used, unit),
        })
      : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')

  return (
    <Stat
      className={FACT}
      label={label}
      size="section"
      value={
        <>
          {formatVolume(sample.quantity, unit)}
          {touched ? (
            <Progress
              size="md"
              className="mt-1.5 mb-1"
              label={split}
              segments={[
                { value: segments.freePct, className: 'bg-chart-1' },
                { value: segments.reservedPct, className: 'bg-chart-1/45' },
              ]}
            />
          ) : null}
        </>
      }
      detail={
        !balances.isSuccess
          ? null
          : touched
            ? split
            : t('library.samples.summary.noneUsedOrReserved')
      }
    />
  )
}

/** "Lab 2 / Fridge F-2 / Box 14 / B3" reads as "Box 14, B3", then the rest. */
function splitPlace(location: string) {
  const parts = location.split(' / ')

  if (parts.length < 3) return { place: location, within: '' }

  return {
    place: parts.slice(-2).join(', '),
    within: parts.slice(0, -2).reverse().join(', '),
  }
}

function holdLine(sample: SampleRecord): string | null {
  const hold = computeSampleHold(sample)

  if (!hold) return null
  const date = formatHoldDate(hold.expiry)

  return hold.expired
    ? t('library.samples.summary.holdEnded', { date })
    : t('library.samples.summary.useBy', { date, count: hold.daysLeft })
}

function StoredIn({ sample }: { sample: SampleRecord }) {
  const { place, within } = splitPlace(sample.storageLocation ?? '')

  return (
    <Stat
      className={FACT}
      label={t('library.samples.summary.storedIn')}
      size="section"
      value={
        <span className="normal-nums">
          {place || t('library.samples.summary.notStored')}
        </span>
      }
      detail={[within, sample.holdCondition, holdLine(sample)]
        .filter(Boolean)
        .join(' · ')}
    />
  )
}

function Origin({
  records,
  sample,
}: {
  records: readonly RecordWire[]
  sample: SampleRecord
}) {
  if (records.length > 0)
    return records.slice(0, SHOWN).map((record) => (
      <span key={record.id} className="block">
        <ObjectLink kind={record.kind} id={record.id} mono>
          {record.identifier}
        </ObjectLink>{' '}
        <span className="text-fg-muted">{record.title}</span>
      </span>
    ))

  const batch = z.string().safeParse(sample.customFields.batch)

  return (
    <span className="normal-nums">
      {batch.data?.trim()
        ? t('library.samples.summary.batch', { batch: batch.data.trim() })
        : t('library.samples.summary.noAmount')}
    </span>
  )
}

function UsedFor({
  reserved,
  sample,
}: {
  reserved: readonly {
    reservation: { id: string; quantity: number; unit: string | null }
    experiment: RecordWire
  }[]
  sample: SampleRecord
}) {
  const project = useSampleProject(sample.projectId).data

  if (!project && reserved.length === 0)
    return t('library.samples.summary.noPurpose')

  return (
    <>
      {reserved.slice(0, SHOWN).map(({ reservation, experiment }) => (
        <span key={reservation.id} className="block">
          <ObjectLink kind="experiment" id={experiment.id} mono>
            {experiment.identifier}
          </ObjectLink>{' '}
          <span className="text-fg-muted">
            {t('library.samples.summary.reservedAmount', {
              amount: formatVolume(
                reservation.quantity,
                reservation.unit ?? sample.quantityUnit,
              ),
            })}
          </span>
        </span>
      ))}
      {project ? (
        <ObjectLink kind="project" id={project.id}>
          {project.title}
        </ObjectLink>
      ) : null}
    </>
  )
}

function NextActions({
  sample,
  actions,
}: {
  sample: SampleRecord
  actions: SampleActions
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {actions.canWithdraw ? (
        <>
          <Button onClick={actions.openAliquot}>
            {t('library.samples.summary.makeAliquots')}
          </Button>
          <Button onClick={actions.openReserve}>
            {t('library.samples.summary.reserve')}
          </Button>
        </>
      ) : null}
      <Button onClick={actions.openMove}>
        {t('library.samples.summary.move')}
      </Button>
      <Button
        nativeButton={false}
        render={
          <Link
            to="/readings/new"
            search={{ sample: sample.id, returnTo: samplePath(sample.id) }}
          />
        }
      >
        {t('library.samples.summary.recordReading')}
      </Button>
      <Button
        nativeButton={false}
        render={
          <Link
            to="/experiments/new"
            search={{
              project: sample.projectId ?? undefined,
              sample: sample.id,
            }}
          />
        }
      >
        {t('library.samples.summary.newExperiment')}
      </Button>
    </div>
  )
}
