import type { WorkItem } from './data'

export function repeatKey(item: WorkItem): string {
  return [
    item.kind,
    item.connectorId ?? item.recordId ?? item.datasetId ?? item.identifier,
    item.title,
    item.reason,
  ].join('\u0000')
}

export interface InboxEntry {
  item: WorkItem

  group: string

  count: number

  members: WorkItem[]

  repeat: boolean
}

export function collapseRepeats(
  items: readonly WorkItem[],
  expanded: ReadonlySet<string>,
): InboxEntry[] {
  const groups = new Map<string, WorkItem[]>()

  for (const item of items) {
    const key = repeatKey(item)
    const members = groups.get(key)

    if (members) members.push(item)
    else groups.set(key, [item])
  }

  const entries: InboxEntry[] = []

  for (const [group, members] of groups) {
    const [first, ...rest] = members
    entries.push({
      item: first,
      group,
      count: members.length,
      members,
      repeat: false,
    })

    if (expanded.has(group)) {
      for (const item of rest) {
        entries.push({ item, group, count: 1, members, repeat: true })
      }
    }
  }

  return entries
}
