import { createFileRoute, redirect } from '@tanstack/react-router'

import { embeddedWorkspaceSearchSchema } from '#/routes/review/-workspace-search'

export const Route = createFileRoute('/experiments/$expId/review/$revisionId')({
  validateSearch: embeddedWorkspaceSearchSchema,
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: '/review/$revisionId',
      params: { revisionId: params.revisionId },
      search: {
        comparisonRevisionId: search.comparisonRevisionId,
        commentId: search.commentId,
        signatureMeaning: search.signatureMeaning,
        decide: search.decide,
      },
      replace: true,
    })
  },
})
