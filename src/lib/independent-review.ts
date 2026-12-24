import { useQuery } from '@tanstack/react-query'

import { notebookDataClient } from '#/lib/notebook-data'
import { useRegulatedLab } from '#/lib/regulated-lab'

/**
 * Whether the author may be (one of) the reviewers of their own notebook: not
 * in a regulated lab, and not in a project that asks for an independent
 * reviewer. The database refuses a submission the author alone would review
 * under either rule.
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
    required: regulated || project.data === true,
    loaded: loaded && (!projectId || project.isSuccess),
  }
}
