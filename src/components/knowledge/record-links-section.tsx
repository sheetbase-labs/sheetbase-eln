import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { EmptyHint, InspectorSection } from '#/components/record'
import { PinnedRelationshipPanel } from '#/components/knowledge/relationship-panel'
import { RelatedWorkList } from '#/components/related-work/related-work-panel'
import type { RelatedWorkRow } from '#/components/related-work/related-work-panel'
import {
  buildTableData,
  fetchLineageGraph,
  LINEAGE_MINI_DEPTH,
  lineageDataClient,
  lineageNodeDestination,
  lineageQueryKeys,
} from '#/lib/lineage-data'
import type { LineageGraph, LineageNode } from '#/lib/lineage-data'
import { useRelationshipTypeLabels } from '#/lib/model-relationships'
import type { NotebookLink } from '#/lib/notebook-data'
import { useRelationships } from '#/lib/relationships'
import type { RelationshipRow } from '#/lib/relationships'
import { t } from '#/copy'

/** The experiment's own review events: History and the review page cover them. */
const OWN_EVENTS: ReadonlySet<LineageNode['entityType']> = new Set([
  'review',
  'approval',
  'rejection',
  'signature',
])

const NO_LINKS: NotebookLink[] = []

/** One record, once, as a row of the shared list: its name, its kind, one relation. */
function directRows(rows: readonly RelationshipRow[]): RelatedWorkRow[] {
  const seen = new Set<string>()
  const items: RelatedWorkRow[] = []

  for (const row of rows) {
    const key = row.otherRecordId ?? row.linkId

    if (seen.has(key)) continue
    seen.add(key)

    items.push({
      kind: 'record',
      id: key,
      recordKind: row.recordKind ?? null,
      label: row.title,
      identifier: row.identifier,
      reason: row.label,
      destination: row.destination,
    })
  }

  return items
}

/** What the record came from or led to, past the links already listed. */
function lineageRows(
  graph: LineageGraph,
  seedId: string,
  listed: ReadonlySet<string>,
): RelatedWorkRow[] {
  const items = new Map<string, RelatedWorkRow>()

  for (const row of buildTableData(graph)) {
    const node = graph.nodes.find(
      (candidate) =>
        candidate.id === row.id || row.id.startsWith(`${candidate.id}:`),
    )

    if (
      !node ||
      node.id === seedId ||
      listed.has(node.id) ||
      items.has(node.id) ||
      OWN_EVENTS.has(node.entityType) ||
      !node.accessible
    )
      continue

    items.set(node.id, {
      kind: 'record',
      id: node.id,
      recordKind: node.kind,
      label: node.title,
      identifier: node.identifier,
      reason:
        row.direction === 'upstream'
          ? t('notebook.notebookPage.cameFrom')
          : row.direction === 'downstream'
            ? t('notebook.notebookPage.ledTo')
            : t('notebook.notebookPage.linkedTo'),
      destination: lineageNodeDestination(node),
    })
  }

  return [...items.values()]
}

/**
 * The Links section of a record: what it is linked to and what it
 * descends from, each linked record on one line with how it is related.
 * Adding a link sits at the foot of the section. Historical revisions show the
 * snapshot taken at the time instead.
 */
export function RecordLinksSection({
  recordId,
  sourceModelKey,
  isHistorical = false,
  pinnedLinks = NO_LINKS,
  pinnedPills,
  adder,
  limit,
}: {
  recordId: string
  sourceModelKey?: string
  isHistorical?: boolean
  pinnedLinks?: NotebookLink[]

  /** Counts by kind, for a historical revision. */
  pinnedPills?: React.ReactNode
  adder?: React.ReactNode

  /** Show this many links, with a button for the rest. */
  limit?: number
}) {
  const typeLabels = useRelationshipTypeLabels(sourceModelKey)

  const { outgoing, incoming, isLoading } = useRelationships(
    recordId,
    !isHistorical,
    typeLabels,
  )

  const lineage = useQuery({
    queryKey: lineageQueryKeys.graphFor(recordId, LINEAGE_MINI_DEPTH),
    queryFn: () =>
      fetchLineageGraph(lineageDataClient, recordId, LINEAGE_MINI_DEPTH),
    staleTime: 15_000,
    enabled: !isHistorical,
  })

  const rows = useMemo(() => {
    const direct = directRows([...outgoing, ...incoming])
    const listed = new Set(direct.map((item) => item.id))

    return [
      ...direct,
      ...(lineage.data ? lineageRows(lineage.data, recordId, listed) : []),
    ]
  }, [outgoing, incoming, lineage.data, recordId])

  if (isHistorical)
    return (
      <>
        <InspectorSection title={t('notebook.notebookPage.linksTitle')}>
          {pinnedPills ?? (
            <EmptyHint>
              {t('notebook.notebookPage.noLinkedRecordsIn')}
            </EmptyHint>
          )}
        </InspectorSection>
        <PinnedRelationshipPanel links={pinnedLinks} />
      </>
    )

  return (
    <InspectorSection title={t('notebook.notebookPage.linksTitle')}>
      {isLoading ? (
        <EmptyHint>{t('notebook.notebookPage.loadingLinks')}</EmptyHint>
      ) : rows.length === 0 ? (
        <EmptyHint>{t('notebook.notebookPage.noLinkedRecordsIn')}</EmptyHint>
      ) : (
        <RelatedWorkList items={rows} typeInMeta limit={limit} />
      )}
      {adder}
    </InspectorSection>
  )
}
