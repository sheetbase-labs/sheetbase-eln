import { useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import { useRegulatedLab } from '#/lib/regulated-lab'

/**
 * Whether the project asks for an independent reviewer, which the database
 * enforces at submit, and whether the lab is regulated, where the author may
 * not sign their own work either.
 */
export function useIndependentReviewRequired(
  workspaceId: string | undefined,
  projectId: string | null | undefined,
) {
  const { regulated, loaded } = useRegulatedLab(workspaceId)

  const project = useQuery({
    queryKey: ['ui-port', 'project-independent-reviewer', projectId ?? ''],
    queryFn: async () =>
      (
        await notebookDataClient.list<{
          require_independent_reviewer: boolean
        }>(
          'projects',
          `?id=eq.${projectId}&select=require_independent_reviewer`,
        )
      ).at(0)?.require_independent_reviewer ?? false,
    enabled: Boolean(projectId),
  })

  return {
    required: project.data === true,
    regulated,
    loaded: loaded && (!projectId || project.isSuccess),
  }
}

/** Whether the viewer reviews this record: an assigned reviewer, and not its author unless the author may review. */
export function reviewsThisRecord(input: {
  assigned: boolean
  isAuthor: boolean
  independence: { required: boolean; regulated: boolean; loaded: boolean }
}) {
  if (!input.assigned) return false

  if (!input.isAuthor) return true

  const { loaded, required, regulated } = input.independence

  return loaded && !required && !regulated
}

/** Reviewers chosen other than the author, or undefined when the lab does not ask for independence. */
export function independentReviewerCount(
  required: boolean,
  reviewerIds: readonly string[],
  authorId: string,
) {
  if (!required) return undefined

  return reviewerIds.filter((id) => id !== authorId).length
}

/** In a regulated lab the author can't sign their own work, so a review only they would give can't finish. */
export function onlyTheAuthorReviews(input: {
  regulated: boolean
  authorId: string
  reviewerIds: readonly string[]
}) {
  return (
    input.regulated &&
    input.reviewerIds.length > 0 &&
    input.reviewerIds.every((id) => id === input.authorId)
  )
}

/** The submission to offer taking back, when only the author would review it in a regulated lab. */
export function submissionNeedingSomeoneElse<
  T extends { assigned_reviewer_user_ids: readonly string[] },
>(input: { submission: T | null; regulated: boolean; authorId: string }) {
  if (!input.submission) return null

  const only = onlyTheAuthorReviews({
    regulated: input.regulated,
    authorId: input.authorId,
    reviewerIds: input.submission.assigned_reviewer_user_ids,
  })

  return only ? input.submission : null
}
