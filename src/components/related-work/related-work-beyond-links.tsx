import { RelatedWorkPanel } from '#/components/related-work/related-work-panel'
import { useRelationships } from '#/lib/relationships'
import { useRelationshipTypeLabels } from '#/lib/model-relationships'

/**
 * Related work is ranked discovery, and Relationships lists every link. A
 * record already in the full list is not offered again as "related".
 */
export function RelatedWorkBeyondLinks({
  recordId,
  kind,
}: {
  recordId: string
  kind?: string
}) {
  const typeLabels = useRelationshipTypeLabels(kind)
  const { outgoing, incoming } = useRelationships(recordId, true, typeLabels)

  const linked = [...outgoing, ...incoming].flatMap((row) =>
    row.otherRecordId ? [row.otherRecordId] : [],
  )

  return (
    <RelatedWorkPanel kind="record" id={recordId} limit={5} exclude={linked} />
  )
}
