import { Link } from '@tanstack/react-router'

import { Person } from '#/components/ui/person'
import { Status } from '#/components/ui/status'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { recentStatusLabel } from '#/lib/recents'
import type { RecentItem } from '#/lib/recents'
import { formatRelativeTime } from '#/lib/notebook-data'
import { recentTone } from '#/components/home/home-quiet'
import { homeDueLabel } from '#/lib/home-data'
import { now as appNow } from '#/lib/clock'
import { t } from '#/copy'

export type OpenRow<T> = (row: T, event?: React.MouseEvent) => void

export interface HomeReviewRow {
  id: string
  revisionId: string
  identifier: string
  title: string
  projectTitle: string | null
  submittedByName: string | null
  submittedByUserId?: string | null
  dueAt: string | null
}

/** One width for the ID column so the tables on Home line up. */
const ID_SIZE = 110

const PHONE_HIDDEN = {
  headerClassName: 'max-md:hidden',
  cellClassName: 'max-md:hidden',
}

export function homeRecentChange(
  item: Pick<RecentItem, 'signal' | 'lastActivityAt'>,
): string {
  const when = formatRelativeTime(item.lastActivityAt)

  if (item.signal === 'reviewed')
    return t('projects.home.recentChange.submitted', { when })

  if (item.signal === 'edited')
    return t('projects.home.recentChange.edited', { when })

  return t('projects.home.recentChange.viewed', { when })
}

export function homeReviewColumns(
  timeZone: string,
  open: OpenRow<HomeReviewRow>,
): RegistryColumn<HomeReviewRow>[] {
  return [
    {
      id: 'identifier',
      accessorFn: (r) => r.identifier,
      size: ID_SIZE,
      header: t('projects.home.columns.id'),
      cell: ({ row }) => (
        <Link
          to="/review/$revisionId"
          params={{ revisionId: row.original.revisionId }}
          className="mono text-link"
          onClick={(event) => open(row.original, event)}
        >
          {row.original.identifier}
        </Link>
      ),
    },
    {
      id: 'record',
      accessorFn: (r) => r.title,
      meta: { grow: true },
      header: t('projects.home.columns.record'),
      cell: ({ row }) => (
        <Link
          to="/review/$revisionId"
          params={{ revisionId: row.original.revisionId }}
          className="text-fg hover:text-link"
          onClick={(event) => open(row.original, event)}
        >
          {row.original.title}
        </Link>
      ),
    },
    {
      id: 'project',
      accessorFn: (r) => r.projectTitle ?? '',
      size: 240,
      header: t('projects.home.columns.project'),
      meta: PHONE_HIDDEN,
      cell: ({ row }) => row.original.projectTitle ?? '—',
    },
    {
      id: 'submittedBy',
      accessorFn: (r) => r.submittedByName ?? '',
      size: 150,
      header: t('projects.home.columns.submittedBy'),
      meta: PHONE_HIDDEN,
      cell: ({ row }) =>
        row.original.submittedByName ? (
          <Person
            name={row.original.submittedByName}
            userId={row.original.submittedByUserId}
          />
        ) : (
          '—'
        ),
    },
    {
      id: 'due',
      accessorFn: (r) => homeDueLabel(r.dueAt, appNow(), timeZone),
      size: 110,
      header: t('projects.home.columns.due'),
      meta: { ...PHONE_HIDDEN, cellClassName: 'num max-md:hidden' },
      cell: ({ row }) => homeDueLabel(row.original.dueAt, appNow(), timeZone),
    },
  ]
}

export const homeRecentColumns = (
  open: OpenRow<RecentItem>,
): RegistryColumn<RecentItem>[] => [
  {
    id: 'identifier',
    accessorFn: (r) => r.identifier ?? '',
    size: ID_SIZE,
    header: t('projects.home.columns.id'),
    cell: ({ row }) =>
      row.original.identifier ? (
        <Link
          to={row.original.destination}
          className="mono text-link"
          onClick={(event) => open(row.original, event)}
        >
          {row.original.identifier}
        </Link>
      ) : (
        <span className="text-fg-muted">—</span>
      ),
  },
  {
    id: 'name',
    accessorFn: (r) => r.label,
    meta: { grow: true },
    header: t('projects.home.columns.name'),
    cell: ({ row }) => (
      <Link
        to={row.original.destination}
        className="text-fg hover:text-link"
        onClick={(event) => open(row.original, event)}
      >
        {row.original.label}
      </Link>
    ),
  },
  {
    id: 'status',
    accessorFn: (r) => recentStatusLabel(r) ?? '',
    size: 130,
    header: t('projects.home.columns.status'),
    meta: PHONE_HIDDEN,
    cell: ({ row }) => {
      const status = recentStatusLabel(row.original)

      return status ? (
        <Status tone={recentTone(row.original)}>{status}</Status>
      ) : (
        <span className="text-fg-muted">—</span>
      )
    },
  },
  {
    id: 'change',
    accessorFn: (r) => homeRecentChange(r),
    size: 160,
    header: t('projects.home.columns.lastActivity'),
    meta: {
      headerClassName: 'text-right max-md:hidden',
      cellClassName: 'text-right text-fg-muted max-md:hidden',
    },
    cell: ({ row }) => homeRecentChange(row.original),
  },
]
