import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ObjectLink } from '#/components/ui/object-link'

import { PublishControl } from '#/components/open-data/publish-control'
import { Person } from '#/components/ui/person'
import { Button } from '#/components/ui/button'
import { WithdrawReviewDialog } from '#/components/notebook/withdraw-review-dialog'
import type { ReviewSubmissionWire } from '#/lib/reviews'
import type { NextStep } from '#/components/experiments/next-step'
import { RecordLockedLine } from '#/components/record-page/record-locked-line'
import { RecordStateLine } from '#/components/record-page/record-state-line'
import { formatDate } from '#/lib/notebook-data'
import { RecordTitleInput } from '../records/$recordId/-notebook-page'
import { ExperimentLifecycleActions } from './$expId/-lifecycle-actions'
import type { ExperimentRecordRow } from './-experiment-data'
import { t } from '#/copy'
import { usePhoneChecklist } from '#/components/notebook/phone-checklist-place'
import { cn } from '#/lib/utils'
import { useProjectEditable } from '#/lib/use-project-editable'

export function ExperimentTitle({
  experiment: e,
}: {
  experiment: ExperimentRecordRow
}) {
  // The server refuses a rename in a project the person can only view, or
  // one that is archived, so the name is plain text there.
  const editable = useProjectEditable(e.project_id)
  const checklist = usePhoneChecklist()

  if (e.locked_at || e.archived_at || !editable) return e.title

  return (
    <RecordTitleInput
      recordId={e.id}
      title={e.title}
      tags={e.tags ?? []}
      updatedAt={e.updated_at}
      className={cn(
        'h-auto w-full min-w-0 border-transparent bg-transparent px-0 text-title shadow-none max-md:text-[length:inherit] max-md:leading-6',
        // Above the steps the whole title shows until the page is scrolled.
        checklist?.open
          ? 'max-md:group-data-[collapsed]/header:!h-6 max-md:group-data-[collapsed]/header:whitespace-nowrap max-md:group-data-[collapsed]/header:[mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)]'
          : 'max-md:!h-6 max-md:overflow-hidden max-md:whitespace-nowrap max-md:[mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)]',
      )}
    />
  )
}

export function ExperimentPerson({
  name,
  userId,
  you = false,
}: {
  name: string
  userId: string | null | undefined

  you?: boolean
}) {
  return <Person name={name} userId={userId} you={you} className="text-fg" />
}

export function ExperimentProtocolLink({
  recordId,
  identifier,
}: {
  recordId: string
  identifier: string
}) {
  return (
    <ObjectLink kind="protocol" id={recordId} mono={true}>
      {identifier}
    </ObjectLink>
  )
}

export function ExperimentActions({
  experiment,
  canWrite,
  nextStep,
  reviewRevisionId,
  workspaceId,
}: {
  experiment: ExperimentRecordRow
  canWrite: boolean
  nextStep: NextStep
  reviewRevisionId: string | undefined
  workspaceId: string
}) {
  return (
    <>
      <ExperimentLifecycleActions
        experiment={experiment}
        canWrite={canWrite}
        nextStep={nextStep}
        reviewRevisionId={reviewRevisionId}
      />
      <PublishControl
        workspaceId={workspaceId}
        kind="experiment"
        objectId={experiment.id}
        defaultTitle={experiment.title}
        canPublish={canWrite}
      />
    </>
  )
}

type Submission = Pick<ReviewSubmissionWire, 'submitted_at'>

function waitingTitle(
  reviewing: boolean,
  waitingNames: readonly string[],
): string {
  if (reviewing) return t('projects.experimentPage.reviewBand.title')

  return waitingNames.length > 0
    ? t('projects.experimentPage.reviewBand.authorTitle', {
        reviewers: waitingNames.join(', '),
      })
    : t('projects.experimentPage.reviewBand.waitingTitle')
}

function submittedSentence(
  submission: Submission,
  name: string,
  isSubmitter: boolean,
): string {
  const date = formatDate(submission.submitted_at)

  return isSubmitter
    ? t('projects.experimentPage.reviewBand.youSubmitted', { date })
    : t('projects.experimentPage.reviewBand.submitted', { name, date })
}

function whatHappensNext(reviewing: boolean, isSubmitter: boolean): string {
  if (reviewing) return t('projects.experimentPage.reviewBand.reviewerHint')

  return isSubmitter
    ? t('projects.experimentPage.reviewBand.submitterHint')
    : t('projects.experimentPage.reviewBand.othersHint')
}

export function ExperimentStateLine({
  reviewing,
  inReview,
  isAuthor,
  submission,
  submitterName,
  isSubmitter,
  revisionId,
  waitingNames,
  locked,
  needsSomeoneElse = null,
}: {
  reviewing: boolean
  inReview: boolean
  isAuthor: boolean

  /** Who sent it in and when, which need not be the experiment's owner. */
  submission?: Submission | null
  submitterName: string
  isSubmitter: boolean
  revisionId?: string
  waitingNames: readonly string[]

  /** The submission the author alone would review in a regulated lab, which only someone else can sign. */
  needsSomeoneElse?: ReviewSubmissionWire | null

  locked?: {
    recordId: string
    lockedAt: string
    canAmend: boolean
    onAmended: () => void
  } | null
}) {
  if (!reviewing && !inReview)
    return locked ? <RecordLockedLine {...locked} /> : null

  if (!reviewing && needsSomeoneElse && isAuthor)
    return <NeedsSomeoneElseLine submission={needsSomeoneElse} />

  return (
    <RecordStateLine
      tone="review"
      action={
        // A reviewer's Approve and Request changes already open the review.
        revisionId && !reviewing ? (
          <Link
            to="/review/$revisionId"
            params={{ revisionId }}
            className="text-link"
          >
            {t('projects.experimentPage.reviewBand.open')}
          </Link>
        ) : null
      }
    >
      <strong className="font-medium">
        {waitingTitle(reviewing, waitingNames)}
      </strong>{' '}
      {submission ? (
        <span className="text-fg-muted">
          {submittedSentence(submission, submitterName, isSubmitter)}
        </span>
      ) : null}{' '}
      <span className="text-fg-muted max-md:hidden">
        {whatHappensNext(reviewing, isSubmitter)}
      </span>
    </RecordStateLine>
  )
}

/**
 * In a regulated lab the author can't sign their own work, so a review with
 * only the author as reviewer can't finish. Say so, and offer to take it back
 * so it can be submitted again with another reviewer.
 */
function NeedsSomeoneElseLine({
  submission,
}: {
  submission: ReviewSubmissionWire
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <RecordStateLine
        tone="review"
        action={
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {t('projects.experimentPage.reviewBand.withdraw')}
          </Button>
        }
      >
        <strong className="font-medium">
          {t('projects.experimentPage.reviewBand.waitingTitle')}
        </strong>{' '}
        <span className="text-fg-muted max-md:hidden">
          {t('projects.experimentPage.reviewBand.needsSomeoneElse')}
        </span>
      </RecordStateLine>
      {open ? (
        <WithdrawReviewDialog
          open={open}
          onOpenChange={setOpen}
          submission={submission}
        />
      ) : null}
    </>
  )
}
