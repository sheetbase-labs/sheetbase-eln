import type { WorkItem } from './data'

export function rowKey(item: WorkItem): string {
  return item.sourceId ?? item.recordId ?? item.identifier ?? item.title
}

export function moveListSelection(
  keys: readonly string[],
  current: string | null,
  delta: number,
): string | null {
  if (keys.length === 0) return null
  const index = current ? keys.indexOf(current) : -1
  const base = index === -1 ? 0 : index
  const next = Math.min(keys.length - 1, Math.max(0, base + delta))

  return keys[next]
}

export function runLink(runId: string) {
  return { to: '/pipelines/runs/$runId' as const, params: { runId } }
}

export { itemLink } from './destination'
