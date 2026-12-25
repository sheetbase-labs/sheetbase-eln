import { InspectorSection } from '#/components/record'
import { RecordLink } from '#/components/scientific/record-link'
import { RowList } from '#/components/ui/row'
import { relationshipLabel } from '#/lib/lineage-data'
import { recordKindLabel } from '#/lib/notebook-data'
import type { NotebookLink } from '#/lib/notebook-data'
import { t } from '#/copy'

/** The links a signed revision had when it was signed, as they were then. */
export function PinnedRelationshipPanel({ links }: { links: NotebookLink[] }) {
  if (links.length === 0) return null

  return (
    <InspectorSection
      title={t('settings.knowledgeRelationshipPanel.relationships')}
    >
      <RowList>
        {links.map((link) => (
          <RecordLink
            key={link.id}
            type={relationshipLabel(link.linkType)}
            title={link.targetIdentifier}
            meta={recordKindLabel(link.targetKind)}
          />
        ))}
      </RowList>
    </InspectorSection>
  )
}
