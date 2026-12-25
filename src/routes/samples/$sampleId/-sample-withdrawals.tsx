import { Link } from '@tanstack/react-router'

import { Section } from '#/components/ui/layout'
import { ObjectLink } from '#/components/ui/object-link'
import { TableBox } from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { formatSampleEventDayTime } from '#/components/samples/sample-history'
import type { SampleEvent } from '#/lib/samples'
import type { RecordWire } from '#/lib/notebook-data'
import { t } from '#/copy'

import { formatVolume } from './-sample-details-data'

export function WithdrawalsSection({
  sampleId,
  withdrawals,
  purposes,
  userLabel,
  unit,
}: {
  sampleId: string
  withdrawals: SampleEvent[]
  purposes: Map<string, RecordWire> | undefined
  userLabel: (userId: string) => string
  unit: string | null
}) {
  const columns: RegistryColumn<SampleEvent>[] = [
    {
      id: 'when',
      header: t('library.samples.summary.when'),
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {formatSampleEventDayTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: 'by',
      header: t('library.samples.summary.by'),
      cell: ({ row }) =>
        row.original.actorUserId
          ? userLabel(row.original.actorUserId)
          : t('library.samples.summary.system'),
    },
    {
      id: 'volume',
      accessorFn: (event) => Math.abs(event.quantityDelta ?? 0),
      header: t('library.samples.summary.volume'),
      cell: ({ row }) =>
        formatVolume(
          Math.abs(row.original.quantityDelta ?? 0),
          row.original.quantityUnit ?? unit,
        ),
      meta: rightAligned<SampleEvent>().meta,
    },
    {
      id: 'purpose',
      header: t('library.samples.summary.purpose'),
      cell: ({ row }) => (
        <WithdrawalPurpose
          notes={row.original.notes}
          recordId={row.original.purposeRecordId}
          purposes={purposes}
        />
      ),
      meta: { grow: true, cellClassName: 'whitespace-normal' },
    },
    {
      id: 'remaining',
      header: t('library.samples.summary.remaining'),
      cell: ({ row }) =>
        formatVolume(
          row.original.quantityAfter,
          row.original.quantityUnit ?? unit,
        ),
      meta: rightAligned<SampleEvent>().meta,
    },
  ]

  // Nothing was withdrawn: no heading to explain that.
  if (withdrawals.length === 0) return null

  return (
    <Section
      title={t('library.samples.summary.withdrawals')}
      count={withdrawals.length}
      action={
        <Link
          to="/samples/$sampleId/usage"
          params={{ sampleId }}
          className="text-caption text-link"
        >
          {t('library.samples.summary.allUsage')}
        </Link>
      }
    >
      <TableBox>
        <RegistryGrid
          label={t('library.samples.summary.withdrawals')}
          rows={withdrawals.slice(0, 5)}
          columns={columns}
          getRowId={(event) => event.id}
          selectable={false}
          phoneRows
        />
      </TableBox>
    </Section>
  )
}

function WithdrawalPurpose({
  notes,
  recordId,
  purposes,
}: {
  notes: string | null
  recordId: string | null
  purposes: Map<string, RecordWire> | undefined
}) {
  const record = recordId ? purposes?.get(recordId) : undefined

  if (!notes && !record) return <>—</>

  return (
    <>
      {notes}
      {notes && record ? ', ' : null}
      {record ? (
        record.kind === 'sample' ? (
          <ObjectLink kind="sample" id={record.id} mono={true}>
            {record.identifier}
          </ObjectLink>
        ) : (
          <ObjectLink kind="experiment" id={record.id} mono={true}>
            {record.identifier}
          </ObjectLink>
        )
      ) : null}
    </>
  )
}
