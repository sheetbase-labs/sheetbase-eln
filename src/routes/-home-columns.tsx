/**
 * Home's two tables: submissions awaiting this reader's review and the person's
 * own recently viewed work.
 */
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

/** The registry's click rule for a row (see `useOpenRow`). */
export type OpenRow<T> = (row: T, event?: React.MouseEvent) => void

/** A submission awaiting this reader's review, as `fetchHomeReviews` returns
 * it. */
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

/**
 * A phone has room for the record and the way into it, not for every column:
 * the rest stay in the table from tablet width up.
 */
const PHONE_HIDDEN = {
  headerClassName: 'max-md:hidden',
  cellClassName: 'max-md:hidden',
}

/** What the person last did to a recent item and when, in one phrase:
 * "Viewed 7h ago", "Edited 2d ago". */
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

/** Awaiting your review, which names the record, its project, who submitted it
 * and its due date. The whole row opens the review. */
export function homeReviewColumns(
  timeZone: string,
  open: OpenRow<HomeReviewRow>,
): RegistryColumn<HomeReviewRow>[] {
  return [
    {
      id: 'identifier',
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
      header: t('projects.home.columns.project'),
      meta: PHONE_HIDDEN,
      cell: ({ row }) => row.original.projectTitle ?? '—',
    },
    {
      id: 'submittedBy',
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
      header: t('projects.home.columns.due'),
      meta: { ...PHONE_HIDDEN, cellClassName: 'num max-md:hidden' },
      cell: ({ row }) => homeDueLabel(row.original.dueAt, appNow(), timeZone),
    },
  ]
}

/** The person's own recent work, which names the record, its status and what
 * they last did to it. */
export const homeRecentColumns = (
  open: OpenRow<RecentItem>,
): RegistryColumn<RecentItem>[] => [
  {
    id: 'identifier',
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
    header: t('projects.home.columns.lastActivity'),
    meta: {
      headerClassName: 'text-right max-md:hidden',
      cellClassName: 'text-right text-fg-muted max-md:hidden',
    },
    cell: ({ row }) => homeRecentChange(row.original),
  },
]
