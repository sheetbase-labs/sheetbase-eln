/**
 * The Plates page's table columns: one set for the runs, one for the worklists.
 * Each is built once per page; the values they read are formatted by the
 * shared plate helpers.
 */
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { useRobotInstruments } from '#/components/instruments/robot-section'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Status } from '#/components/ui/status'
import { ownerColumn, useOwnerNames } from '#/components/inventory/list-columns'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchInstrumentJobs, robotQueryKeys } from '#/lib/robots'
import { plateRunReference, worklistReference } from '#/lib/plate-runs'
import type { PlateRunRow, PlateWorklistRow } from '#/lib/plate-runs'

import { qcTone, qualityLabel } from './plates-shared'

/** The sections the Plates page offers. */
export const platesTabSchema = z.enum([
  'runs',
  'potency',
  'quality',
  'worklists',
])

export type PlatesTab = z.infer<typeof platesTabSchema>

/** Where a worklist is: the robot it was sent to and how far the job has got. */
function WorklistRobot({ worklistId }: { worklistId: string }) {
  const jobs = useQuery({
    queryKey: robotQueryKeys.recentJobs,
    queryFn: () => fetchInstrumentJobs(notebookDataClient, { limit: 200 }),
    staleTime: 10_000,
  })

  const robots = useRobotInstruments()
  const job = jobs.data?.find((j) => j.worklist_id === worklistId)

  if (!job) return <span className="text-fg-muted">—</span>

  const name =
    robots.data?.find((r) => r.instrument.id === job.instrument_id)?.instrument
      .name ?? ''

  return (
    <span className="truncate">
      {name} · {t(`automation.robot.jobs.statuses.${job.status}`)}
    </span>
  )
}

export function usePlateRunColumns(
  runs: readonly PlateRunRow[],
): RegistryColumn<PlateRunRow>[] {
  const owners = useOwnerNames()
  // Z′ is a column only once some run has one: a column of blanks says nothing.
  const hasZPrime = runs.some((r) => r.results?.qc.zPrime != null)

  return useMemo<RegistryColumn<PlateRunRow>[]>(() => {
    const columns: RegistryColumn<PlateRunRow>[] = [
      {
        id: 'number',
        header: t('plates.columns.number'),
        size: 110,
        accessorFn: (r) => plateRunReference(r.number),
        cell: ({ row }) => (
          <span className="mono text-fg-muted">
            {plateRunReference(row.original.number)}
          </span>
        ),
      },
      {
        id: 'name',
        header: t('plates.columns.name'),
        size: 240,
        accessorFn: (r) => r.name,
        cell: ({ row }) => (
          <span className="truncate font-medium text-fg">
            {row.original.name}
          </span>
        ),
      },
      {
        id: 'format',
        header: t('plates.columns.format'),
        size: 110,
        accessorFn: (r) => t(`plates.formats.${r.format}`),
        cell: ({ row }) => (
          <span>{t(`plates.formats.${row.original.format}`)}</span>
        ),
      },
      {
        id: 'zprime',
        header: t('plates.columns.zPrime'),
        size: 90,
        accessorFn: (r) => r.results?.qc.zPrime ?? undefined,
        cell: ({ row }) => (
          <span className="num text-fg-muted">
            {row.original.results?.qc.zPrime?.toFixed(2) ?? ''}
          </span>
        ),
      },
      {
        id: 'hits',
        header: t('plates.columns.hits'),
        size: 130,
        cell: ({ row }) => {
          const s = row.original.results?.summary

          return (
            <span className="num text-fg-muted">
              {s
                ? t('plates.hitsOf', {
                    hits: s.hitSamples,
                    tested: s.testedSamples,
                  })
                : ''}
            </span>
          )
        },
      },
      {
        id: 'quality',
        header: t('plates.columns.quality'),
        size: 140,
        accessorFn: qualityLabel,
        cell: ({ row }) => (
          <Status
            tone={qcTone(
              row.original.status === 'draft' ? null : row.original.qc_status,
            )}
          >
            {qualityLabel(row.original)}
          </Status>
        ),
      },
      {
        id: 'analysed',
        header: t('plates.columns.analysed'),
        size: 130,
        accessorFn: (r) => r.analysed_at ?? '',
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {row.original.analysed_at
              ? formatDate(row.original.analysed_at)
              : ''}
          </span>
        ),
      },
      ownerColumn((r) => r.created_by, owners),
    ]

    return columns.filter((column) => column.id !== 'zprime' || hasZPrime)
  }, [owners, hasZPrime])
}

export function usePlateWorklistColumns(): RegistryColumn<PlateWorklistRow>[] {
  return useMemo<RegistryColumn<PlateWorklistRow>[]>(
    () => [
      {
        id: 'number',
        header: t('plates.worklists.columns.number'),
        size: 110,
        accessorFn: (w) => worklistReference(w.number),
        cell: ({ row }) => (
          <span className="mono text-fg-muted">
            {worklistReference(row.original.number)}
          </span>
        ),
      },
      {
        id: 'name',
        header: t('plates.worklists.columns.name'),
        size: 240,
        accessorFn: (w) => w.name,
        cell: ({ row }) => (
          <span className="truncate font-medium text-fg">
            {row.original.name}
          </span>
        ),
      },
      {
        id: 'source',
        header: t('plates.worklists.columns.source'),
        size: 130,
        cell: ({ row }) => (
          <span>
            {t(
              `plates.worklists.sources.${row.original.options.source === 'hits' ? 'hits' : row.original.mode}`,
            )}
          </span>
        ),
      },
      {
        id: 'format',
        header: t('plates.worklists.columns.format'),
        size: 200,
        accessorFn: (w) => t(`plates.worklist.formats.${w.format}`),
        cell: ({ row }) => (
          <span>{t(`plates.worklist.formats.${row.original.format}`)}</span>
        ),
      },
      {
        id: 'transfers',
        header: t('plates.worklists.columns.transfers'),
        size: 110,
        cell: ({ row }) => (
          <span className="num">{row.original.transfers.length}</span>
        ),
      },
      {
        id: 'status',
        header: t('plates.worklists.columns.status'),
        size: 120,
        accessorFn: (w) => t(`plates.worklists.statuses.${w.status}`),
        cell: ({ row }) => (
          <Status
            tone={
              row.original.status === 'complete'
                ? 'ok'
                : row.original.status === 'cancelled'
                  ? 'draft'
                  : 'progress'
            }
          >
            {t(`plates.worklists.statuses.${row.original.status}`)}
          </Status>
        ),
      },
      {
        id: 'robot',
        header: t('plates.worklists.columns.robot'),
        size: 220,
        cell: ({ row }) => <WorklistRobot worklistId={row.original.id} />,
      },
      {
        id: 'created',
        header: t('plates.worklists.columns.created'),
        size: 130,
        accessorFn: (w) => w.created_at,
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {formatDate(row.original.created_at)}
          </span>
        ),
      },
    ],
    [],
  )
}
