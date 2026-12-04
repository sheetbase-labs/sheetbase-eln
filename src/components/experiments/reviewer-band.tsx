import { Link } from '@tanstack/react-router'

import { Icon } from '#/components/icons'
import { formatDate } from '#/lib/notebook-data'
import { t } from '#/copy'

export function ReviewerBand({
  ownerName,
  submittedAt,
  revisionId,
  waitingFor,
}: {
  ownerName: string
  submittedAt?: string
  revisionId?: string

  waitingFor?: string
}) {
  return (
    <div
      role="status"
      data-reviewer-band
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface-muted px-4 py-2 text-label text-fg-muted md:px-6"
    >
      <Icon name="info" size={14} className="shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 basis-64 max-md:basis-0">
        <strong className="font-medium text-fg">
          {waitingFor
            ? t('projects.experimentPage.reviewBand.authorTitle', {
                reviewers: waitingFor,
              })
            : t('projects.experimentPage.reviewBand.title')}
        </strong>{' '}
        {/* The sentence under the title is for a wide screen: on a phone the
            band is the title and the link, one line instead of three. */}
        <span className="max-md:hidden">
          {waitingFor
            ? t('projects.experimentPage.reviewBand.authorBody', {
                date: submittedAt ? formatDate(submittedAt) : '',
              })
            : t('projects.experimentPage.reviewBand.body', {
                name: ownerName,
                date: submittedAt ? formatDate(submittedAt) : '',
              })}
        </span>
      </p>
      {revisionId ? (
        <Link
          to="/review/$revisionId"
          params={{ revisionId }}
          className="shrink-0 text-link"
        >
          {t('projects.experimentPage.reviewBand.open')}
        </Link>
      ) : null}
    </div>
  )
}

export function ReviewStatusBand({
  reviewing,
  inReview,
  ownerName,
  submittedAt,
  revisionId,
  waitingNames,
}: {
  reviewing: boolean
  inReview: boolean
  ownerName: string
  submittedAt?: string
  revisionId?: string
  waitingNames: readonly string[]
}) {
  if (reviewing) {
    return (
      <ReviewerBand
        ownerName={ownerName}
        submittedAt={submittedAt}
        revisionId={revisionId}
      />
    )
  }

  if (!inReview || waitingNames.length === 0) return null

  return (
    <ReviewerBand
      ownerName={ownerName}
      submittedAt={submittedAt}
      revisionId={revisionId}
      waitingFor={waitingNames.join(', ')}
    />
  )
}
