import { paneKind } from '#/lib/workspace-state'
import type { WorkspaceTab } from '#/lib/workspace-state'
import { PAGE_MIME, LINK_MIME } from './use-record-links'

export function followedSelectionFor(
  tab: WorkspaceTab,
  paneId: string,
  selected: Record<string, string | undefined>,
): string | undefined {
  const link = tab.links.find((entry) => entry.followerIds.includes(paneId))

  return link ? selected[link.driverId] : undefined
}

export function mainScroller(pane: Element): HTMLElement | null {
  let best: HTMLElement | null = null
  let extent = 1

  for (const element of pane.querySelectorAll<HTMLElement>('*')) {
    const overflow = getComputedStyle(element).overflowY

    if (overflow !== 'auto' && overflow !== 'scroll') continue
    const room = element.scrollHeight - element.clientHeight

    if (room > extent) {
      best = element
      extent = room
    }
  }

  return best
}

export function carriesRecordLink(transfer: DataTransfer): boolean {
  return transfer.types.includes(LINK_MIME)
}

export function pageTitleFor(href: string) {
  return paneKind(href).label
}

export function carriesPageLink(transfer: DataTransfer): boolean {
  return transfer.types.includes(PAGE_MIME)
}
