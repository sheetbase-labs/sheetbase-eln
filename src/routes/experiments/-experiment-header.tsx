import { useState } from 'react'
import { Link } from '@tanstack/react-router'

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
import { useProjectEditable } from '#/lib/use-project-editable'

export function ExperimentTitle({
  experiment: e,
}: {
  experiment: ExperimentRecordRow
}) {
  // The server refuses a rename in a project the person can only view, or
  // one that is archived, so the name is plain text there.
  const editable = useProjectEditable(e.project_id)

  if (e.locked_at || e.archived_at || !editable) return e.title

  return (
    <RecordTitleInput
      recordId={e.id}
      title={e.title}
      tags={e.tags ?? []}
      updatedAt={e.updated_at}
      className="h-auto w-full min-w-0 border-transparent bg-transparent px-0 text-title shadow-none max-md:!h-6 max-md:overflow-hidden max-md:whitespace-nowrap max-md:text-[length:inherit] max-md:leading-6 max-md:[mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)]"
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
    <Link
      to="/protocols/$protocolId"
      params={{ protocolId: recordId }}
      className="mono text-link"
    >
      {identifier}
    </Link>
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

export function ExperimentStateLine({
  reviewing,
  inReview,
  ownerName,
  isAuthor,
  submittedAt,
  revisionId,
  waitingNames,
  locked,
  needsSomeoneElse = null,
}: {
  reviewing: boolean
  inReview: boolean
  ownerName: string

  isAuthor: boolean
  submittedAt?: string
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

  const date = submittedAt ? formatDate(submittedAt) : ''

  return (
    <RecordStateLine
      tone="review"
      action={
        revisionId ? (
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
        {reviewing
          ? t('projects.experimentPage.reviewBand.title')
          : waitingNames.length > 0
            ? t('projects.experimentPage.reviewBand.authorTitle', {
                reviewers: waitingNames.join(', '),
              })
            : t('projects.experimentPage.reviewBand.waitingTitle')}
      </strong>{' '}
      <span className="text-fg-muted max-md:hidden">
        {reviewing
          ? t('projects.experimentPage.reviewBand.body', {
              name: ownerName,
              date,
            })
          : isAuthor
            ? t('projects.experimentPage.reviewBand.authorBody', { date })
            : t('projects.experimentPage.reviewBand.othersBody', {
                name: ownerName,
                date,
              })}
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
