import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { EmptyHint, InspectorSection } from '#/components/record'
import { Row, RowList } from '#/components/ui/row'
import {
  buildTableData,
  fetchLineageGraph,
  LINEAGE_MINI_DEPTH,
  lineageDataClient,
  lineageNodeDestination,
  lineageQueryKeys,
} from '#/lib/lineage-data'
import type { LineageGraph, LineageNode } from '#/lib/lineage-data'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

export function RecordLineageList({
  graph,
  seedRecordId,
  exclude,
  hideEmpty = false,
}: {
  graph: LineageGraph
  seedRecordId: string

  /** Records already listed elsewhere on the page: said once, not twice. */
  exclude?: ReadonlySet<string>

  /** Say nothing when there is nothing to list (a section already says so). */
  hideEmpty?: boolean
}) {
  const items = useMemo(() => {
    const nodeForRow = (rowId: string): LineageNode | null => {
      const direct = graph.nodes.find((node) => rowId === node.id)

      if (direct) return direct

      return graph.nodes.find((node) => rowId.startsWith(`${node.id}:`)) ?? null
    }

    const listed = buildTableData(graph)
      .map((row) => ({ row, node: nodeForRow(row.id) }))
      .filter(
        (item): item is { row: (typeof item)['row']; node: LineageNode } =>
          item.node !== null &&
          item.node.id !== seedRecordId &&
          !exclude?.has(item.node.id),
      )

    const merged = new Map<
      string,
      {
        row: (typeof listed)[number]['row']
        node: LineageNode
        labels: string[]
      }
    >()

    for (const item of listed) {
      const key = `${item.node.id}|${item.row.direction}`
      const existing = merged.get(key)

      if (!existing)
        merged.set(key, { ...item, labels: [item.row.relationshipLabel] })
      else if (!existing.labels.includes(item.row.relationshipLabel))
        existing.labels.push(item.row.relationshipLabel)
    }

    return [...merged.values()]
  }, [graph, seedRecordId, exclude])

  if (hideEmpty && items.length === 0) return null

  return (
    <RowList
      empty={
        <EmptyHint>
          {t('settings.knowledgeRecordLineageSection.lineageLinksYet')}
        </EmptyHint>
      }
    >
      {items.map(({ row, node, labels }) => {
        const destination = lineageNodeDestination(node)

        return (
          <Row
            key={`${node.id}|${row.direction}`}
            href={destination ?? undefined}
            title={
              <span
                className={cn(
                  'mono font-medium',
                  !node.accessible && 'text-fg-muted',
                )}
              >
                {row.identifier}
                {!node.accessible
                  ? ` (${node.status === 'missing' ? 'missing' : 'restricted'})`
                  : null}
              </span>
            }
            meta={[
              ...labels.filter((label) => label && label !== '—'),
              row.entityTypeLabel,
            ].join(' · ')}
            trailing={
              <span className="text-fg-muted">
                {row.direction === 'seed'
                  ? ''
                  : t(
                      `settings.knowledgeRecordLineageSection.direction.${row.direction}`,
                    )}
              </span>
            }
          />
        )
      })}
    </RowList>
  )
}

export function RecordLineageSection({ recordId }: { recordId: string }) {
  const lineageQuery = useQuery({
    queryKey: lineageQueryKeys.graphFor(recordId, LINEAGE_MINI_DEPTH),
    queryFn: () =>
      fetchLineageGraph(lineageDataClient, recordId, LINEAGE_MINI_DEPTH),
    staleTime: 15_000,
  })

  const graph = lineageQuery.data ?? null

  const hasNeighbours = graph?.nodes.some((node) => node.id !== recordId)

  if (!lineageQuery.isLoading && !lineageQuery.error && !hasNeighbours)
    return null

  return (
    <InspectorSection
      title={t('settings.knowledgeRecordLineageSection.lineage')}
    >
      {lineageQuery.isLoading ? (
        <EmptyHint>
          {t('settings.knowledgeRecordLineageSection.loadingLineage')}
        </EmptyHint>
      ) : lineageQuery.error ? (
        <p className="text-caption text-danger-text">
          {t('settings.knowledgeRecordLineageSection.couldLoadLineage')}
          {lineageQuery.error.message}
        </p>
      ) : graph ? (
        <RecordLineageList graph={graph} seedRecordId={recordId} />
      ) : null}
    </InspectorSection>
  )
}
