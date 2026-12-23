import { InspectorSection } from '#/components/record'
import { RecordLink } from '#/components/scientific/record-link'
import { RowList } from '#/components/ui/row'
import { relationshipLabel } from '#/lib/lineage-data'
import { recordKindLabel } from '#/lib/notebook-data'
import type { NotebookLink } from '#/lib/notebook-data'
import { useRelationships } from '#/lib/relationships'
import type { RelationshipRow } from '#/lib/relationships'
import { useRelationshipTypeLabels } from '#/lib/model-relationships'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

export const RELATIONSHIP_RENDER_LIMIT = 25

function rowDetail(row: RelationshipRow): string {
  const createdBy = row.createdByUserId ? ` by ${row.createdByUserId}` : ''

  const dupes =
    row.duplicateCount > 1 ? ` · ${row.duplicateCount} identical links` : ''

  return t('settings.knowledgeRelationshipPanel.linked', {
    createdAt: row.createdAt,
    createdBy,
    dupes,
  })
}

function RelationshipRowView({ row }: { row: RelationshipRow }) {
  return (
    <RecordLink
      to={row.destination ?? undefined}
      type={row.label}
      title={row.title}
      meta={row.identifier ?? undefined}
      state={row.state}
      detail={rowDetail(row)}
      actions={
        row.duplicateCount > 1 ? (
          <span
            title={t(
              'settings.knowledgeRelationshipPanel.identicalLinksCollapsed',
              { duplicateCount: row.duplicateCount },
            )}
            aria-label={t(
              'settings.knowledgeRelationshipPanel.identicalLinksAria',
              { duplicateCount: row.duplicateCount },
            )}
            className="rounded bg-surface-muted px-1.5 py-0.5 text-caption font-medium text-fg-muted"
          >
            ×{row.duplicateCount}
          </span>
        ) : undefined
      }
    />
  )
}

function DirectionSection({
  heading,
  rows,
}: {
  heading: string
  rows: RelationshipRow[]
}) {
  if (rows.length === 0) return null

  return (
    <div className="space-y-1">
      <SectionHeading as="h4" level="small">
        {heading}
      </SectionHeading>
      <RowList limit={RELATIONSHIP_RENDER_LIMIT}>
        {rows.map((row) => (
          <RelationshipRowView key={row.linkId} row={row} />
        ))}
      </RowList>
    </div>
  )
}

export function RelationshipList({
  outgoing,
  incoming,
}: {
  outgoing: RelationshipRow[]
  incoming: RelationshipRow[]
}) {
  return (
    <div className="space-y-2">
      <DirectionSection
        heading={t('settings.knowledgeRelationshipPanel.outgoingHeading', {
          length: outgoing.length,
        })}
        rows={outgoing}
      />
      <DirectionSection
        heading={t('settings.knowledgeRelationshipPanel.incomingHeading', {
          length: incoming.length,
        })}
        rows={incoming}
      />
    </div>
  )
}

export function RelationshipPanel({
  recordId,
  sourceModelKey,
}: {
  recordId: string
  sourceModelKey?: string
}) {
  const typeLabels = useRelationshipTypeLabels(sourceModelKey)

  const { outgoing, incoming, isLoading } = useRelationships(
    recordId,
    true,
    typeLabels,
  )

  if (isLoading) {
    return (
      <InspectorSection
        title={t('settings.knowledgeRelationshipPanel.relationships')}
      >
        <p className="py-1 text-caption text-fg-muted">
          {t('settings.knowledgeRelationshipPanel.loadingRelationships')}
        </p>
      </InspectorSection>
    )
  }

  if (outgoing.length === 0 && incoming.length === 0) return null

  return (
    <InspectorSection
      title={t('settings.knowledgeRelationshipPanel.relationships')}
    >
      <RelationshipList outgoing={outgoing} incoming={incoming} />
    </InspectorSection>
  )
}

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
