import type { LineageGraph, LineageNode } from './lineage-data'

export interface SampleTreeRow {
  node: LineageNode

  relation: string | null
  indent: number

  branch: '├' | '└'

  group: { count: number; last: LineageNode } | null
}

const MIN_GROUP = 3

export function sampleLineageRows(
  graph: LineageGraph,
  sampleId: string,
): SampleTreeRow[] {
  const samples = graph.nodes.filter((node) => node.entityType === 'sample')
  const seed = samples.find((node) => node.recordId === sampleId)

  if (!seed) return []

  const incoming = (node: LineageNode): string | null => {
    const edge = graph.edges.find(
      (candidate) =>
        candidate.targetId === node.id &&
        samples.some((n) => n.id === candidate.sourceId),
    )

    return edge ? edge.relationLabel : null
  }

  const byIdentifier = (a: LineageNode, b: LineageNode) =>
    a.identifier.localeCompare(b.identifier)

  const upstream = samples
    .filter((node) => node.direction === 'upstream')
    .sort((a, b) => b.depth - a.depth || byIdentifier(a, b))

  const downstream = samples
    .filter((node) => node.direction === 'downstream')
    .sort(byIdentifier)

  const seedIndent = upstream.length

  const rows: SampleTreeRow[] = [
    ...upstream.map((node, index) => ({
      node,
      relation: incoming(node) ?? node.subtype ?? null,
      indent: index,
      branch: '├' as const,
      group: null,
    })),
    {
      node: seed,
      relation: incoming(seed) ?? 'This sample',
      indent: seedIndent,
      branch: '└' as const,
      group: null,
    },
    ...downstream.map((node) => ({
      node,
      relation: incoming(node),
      indent: seedIndent + node.depth,
      branch: '├' as const,
      group: null,
    })),
  ]

  const collapsed = collapseSiblings(rows)

  collapsed.forEach((row, index) => {
    if (row.node.direction === 'upstream') {
      row.branch = '├'

      return
    }

    if (row.node.recordId === sampleId) {
      row.branch = '└'

      return
    }

    let last = true

    for (let next = index + 1; next < collapsed.length; next++) {
      if (collapsed[next].indent < row.indent) break

      if (collapsed[next].indent === row.indent) {
        last = false
        break
      }
    }

    row.branch = last ? '└' : '├'
  })

  return collapsed
}

function collapseSiblings(rows: SampleTreeRow[]): SampleTreeRow[] {
  const out: SampleTreeRow[] = []

  for (let start = 0; start < rows.length;) {
    const row = rows[start]
    let end = start + 1

    while (
      end < rows.length &&
      rows[end].indent === row.indent &&
      rows[end].relation === row.relation &&
      rows[end].node.direction === 'downstream' &&
      row.node.direction === 'downstream' &&
      !(rows[end + 1] && rows[end + 1].indent > row.indent)
    )
      end++
    const count = end - start

    if (count >= MIN_GROUP && row.node.direction === 'downstream') {
      out.push({ ...row, group: { count, last: rows[end - 1].node } })
    } else {
      out.push(...rows.slice(start, end))
    }

    start = end
  }

  return out
}

export function rowIdentifier(row: SampleTreeRow): string {
  if (!row.group) return row.node.identifier
  const last = row.group.last.identifier

  return `${row.node.identifier} … ${last.slice(last.lastIndexOf('-') + 1)}`
}

export function rowTitle(row: SampleTreeRow): string {
  if (!row.group) return row.node.title
  const [firstHead, ...firstRest] = row.node.title.split(' ')
  const [lastHead, ...lastRest] = row.group.last.title.split(' ')
  const suffix = firstRest.join(' ')

  if (suffix && suffix === lastRest.join(' ')) {
    const plural = suffix.endsWith('s') ? suffix : `${suffix}s`

    return `${firstHead} to ${lastHead} ${plural} (${row.group.count})`
  }

  return `${row.node.title} to ${row.group.last.title} (${row.group.count})`
}

export function sampleLineageSummary(
  graph: LineageGraph,
  sampleId: string,
): { parentChains: number; derived: number } | null {
  const samples = graph.nodes.filter((node) => node.entityType === 'sample')

  if (!samples.some((node) => node.recordId === sampleId)) return null
  const upstream = samples.filter((node) => node.direction === 'upstream')

  const hasParent = (node: LineageNode) =>
    graph.edges.some(
      (edge) =>
        edge.targetId === node.id &&
        upstream.some((candidate) => candidate.id === edge.sourceId),
    )

  return {
    parentChains: upstream.filter((node) => !hasParent(node)).length,
    derived: samples.filter((node) => node.direction === 'downstream').length,
  }
}
