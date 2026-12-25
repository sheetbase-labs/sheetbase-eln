import { Link, createFileRoute } from '@tanstack/react-router'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { EmptyState } from '#/components/ui/empty-state'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { formatNotebookDateTime, notebookDataClient } from '#/lib/notebook-data'
import { useUserNames } from '#/lib/user-names'
import { t } from '#/copy'

export const Route = createFileRoute('/experiments/$expId/review/submissions')({
  component: Submissions,
})

interface SubmissionRow {
  id: string
  revision_id: string
  state: string
  submitted_at: string
  submitted_by_user_id: string
  assigned_reviewer_user_ids: string[]
}

const STATE_LABEL = new Map<string, string>([
  ['submitted', t('projects.revisionPage.status.underReview')],
  ['approved', t('projects.revisionPage.status.approved')],
  ['rejected', t('projects.revisionPage.status.rejected')],
  ['withdrawn', t('projects.revisionPage.status.withdrawn')],
  ['returned', t('projects.experimentsData.returned')],
  ['changes_requested', t('projects.experimentsData.returned')],
])

const SUBMISSION_COLUMNS = [
  t('projects.experimentPage.submissions.submitted'),
  t('projects.experimentPage.submissions.by'),
  t('projects.experimentPage.submissions.reviewers'),
  t('projects.experimentPage.submissions.outcome'),
]

function Submissions() {
  const { expId } = Route.useParams()

  const submissions = useQuery({
    queryKey: ['ui-port', 'experiment-submissions', expId],
    queryFn: () =>
      notebookDataClient.list<SubmissionRow>(
        'review_submissions',
        `?record_id=eq.${encodeURIComponent(expId)}&order=submitted_at.desc&select=id,revision_id,state,submitted_at,submitted_by_user_id,assigned_reviewer_user_ids`,
      ),
  })

  const submitted = useMemo(() => submissions.data ?? [], [submissions.data])

  const people = useMemo(
    () =>
      submitted.flatMap((row) => [
        row.submitted_by_user_id,
        ...row.assigned_reviewer_user_ids,
      ]),
    [submitted],
  )

  const { userLabel } = useUserNames(people)

  // The table remembers each row's values, so the names travel with the rows
  // and show once they are known.
  const rows = useMemo(
    () =>
      submitted.map((row) => ({
        ...row,
        by: userLabel(row.submitted_by_user_id),
        reviewers: row.assigned_reviewer_user_ids.map(userLabel).join(', '),
      })),
    [submitted, userLabel],
  )

  const columns: RegistryColumn<(typeof rows)[number]>[] = [
    {
      id: 'submitted',
      header: SUBMISSION_COLUMNS[0],
      accessorFn: (row) => row.submitted_at,
      cell: ({ row }) => (
        <Link
          to="/experiments/$expId/review/$revisionId"
          params={{ expId, revisionId: row.original.revision_id }}
          className="text-link"
        >
          {formatNotebookDateTime(row.original.submitted_at, { zone: true })}
        </Link>
      ),
    },
    {
      id: 'by',
      header: SUBMISSION_COLUMNS[1],
      accessorFn: (row) => row.by,
      meta: { phone: 'name' },
    },
    {
      id: 'reviewers',
      header: SUBMISSION_COLUMNS[2],
      enableSorting: false,
      accessorFn: (row) => row.reviewers || '—',
    },
    {
      id: 'state',
      header: SUBMISSION_COLUMNS[3],
      accessorFn: (row) => STATE_LABEL.get(row.state) ?? row.state,
    },
  ]

  return (
    <div className="min-w-0 flex-1 px-4 py-4 md:px-6">
      {submissions.isError ? (
        <p role="alert" className="m-0 text-label text-fg-muted">
          {t('projects.experimentPage.submissions.loadFailed')}
        </p>
      ) : submissions.isPending ? (
        <LoadingBlock
          label={t('projects.experimentPage.submissions.loading')}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="check"
          title={t('projects.experimentPage.submissions.emptyTitle')}
          description={t('projects.experimentPage.submissions.emptyBody')}
        />
      ) : (
        <TableBox>
          <RegistryGrid
            label={t('projects.experimentPage.section.submissions')}
            rows={rows}
            columns={columns}
            getRowId={(row) => row.id}
            selectable={false}
          />
        </TableBox>
      )}
    </div>
  )
}
