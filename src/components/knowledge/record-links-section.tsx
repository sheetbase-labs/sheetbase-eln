import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { EmptyHint, InspectorSection } from '#/components/record'
import { RecordLineageList } from '#/components/knowledge/record-lineage-section'
import { PinnedRelationshipPanel } from '#/components/knowledge/relationship-panel'
import { Row, RowList } from '#/components/ui/row'
import {
  fetchLineageGraph,
  LINEAGE_MINI_DEPTH,
  lineageDataClient,
  lineageQueryKeys,
} from '#/lib/lineage-data'
import { useRelationshipTypeLabels } from '#/lib/model-relationships'
import type { NotebookLink } from '#/lib/notebook-data'
import { useRelationships } from '#/lib/relationships'
import type { RelationshipRow } from '#/lib/relationships'
import { t } from '#/copy'

/** One record, once, with every way it is related to this one. */
function mergeByRecord(rows: readonly RelationshipRow[]) {
  const merged = new Map<string, { row: RelationshipRow; labels: string[] }>()

  for (const row of rows) {
    const key = row.otherRecordId ?? row.linkId
    const known = merged.get(key)

    if (!known) merged.set(key, { row, labels: [row.label] })
    else if (!known.labels.includes(row.label)) known.labels.push(row.label)
  }

  return [...merged.values()]
}

/**
 * The Links section of a notebook record: what it is linked to and what it
 * descends from, each linked record on one line with how it is related.
 * Adding a link sits at the foot of the section. Historical revisions show the
 * snapshot taken at the time instead.
 */
export function RecordLinksSection({
  recordId,
  sourceModelKey,
  isHistorical,
  pinnedLinks,
  pinnedPills,
  adder,
}: {
  recordId: string
  sourceModelKey?: string
  isHistorical: boolean
  pinnedLinks: NotebookLink[]

  /** Counts by kind, for a historical revision. */
  pinnedPills?: React.ReactNode
  adder: React.ReactNode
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

  const direct = useMemo(
    () => mergeByRecord([...outgoing, ...incoming]),
    [outgoing, incoming],
  )

  const listed = useMemo(
    () =>
      new Set(
        direct.flatMap(({ row }) =>
          row.otherRecordId ? [row.otherRecordId] : [],
        ),
      ),
    [direct],
  )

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
      ) : direct.length === 0 && !lineage.data ? (
        <EmptyHint>{t('notebook.notebookPage.noLinkedRecordsIn')}</EmptyHint>
      ) : (
        <div className="flex flex-col gap-2">
          {direct.length > 0 ? (
            <RowList>
              {direct.map(({ row, labels }) => (
                <Row
                  key={row.linkId}
                  href={row.destination ?? undefined}
                  title={
                    <span className="mono font-medium">
                      {row.identifier ?? row.title}
                    </span>
                  }
                  meta={[row.identifier ? row.title : null, ...labels]
                    .filter(Boolean)
                    .join(' · ')}
                />
              ))}
            </RowList>
          ) : null}
          {lineage.data ? (
            <RecordLineageList
              graph={lineage.data}
              seedRecordId={recordId}
              exclude={listed}
              hideEmpty
            />
          ) : null}
        </div>
      )}
      {adder}
    </InspectorSection>
  )
}
