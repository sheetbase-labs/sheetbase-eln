
import type { RecordWire } from '#/lib/notebook-data'
import { ObjectLink } from '#/components/ui/object-link'

export function PurposeLink({
  recordId,
  purposes,
  fallback = '—',
}: {
  recordId: string | null | undefined
  purposes: Map<string, RecordWire> | undefined
  fallback?: string
}) {
  const record = recordId ? purposes?.get(recordId) : undefined

  if (!record) return <>{fallback}</>

  if (record.kind === 'sample') {
    return (
      <ObjectLink kind="sample" id={record.id} mono={true}>
        {record.identifier}
      </ObjectLink>
    )
  }

  return (
    <ObjectLink kind="experiment" id={record.id} mono={true}>
      {record.identifier}
    </ObjectLink>
  )
}
