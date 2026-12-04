import { createFileRoute } from '@tanstack/react-router'

import { RecordNotebookPage } from '../../records/$recordId/-notebook-page'

export const Route = createFileRoute('/experiments/$expId/notebook')({
  component: ExperimentNotebookTab,
})

function ExperimentNotebookTab() {
  const { context } = Route.useRouteContext()
  const { expId } = Route.useParams()

  return <RecordNotebookPage context={context} recordId={expId} embedded />
}
