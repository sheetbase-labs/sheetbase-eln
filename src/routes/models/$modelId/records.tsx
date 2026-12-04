import { Outlet, createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/models/$modelId/records')({
  component: RecordModelRecordsLayout,
})

function RecordModelRecordsLayout() {
  return <Outlet />
}
