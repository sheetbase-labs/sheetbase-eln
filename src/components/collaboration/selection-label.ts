import { z } from 'zod'
import type { PresenceSelection } from '#/lib/collaboration/types'

export interface SelectionPeer {
  connectionId?: number
  info?: { name?: string; avatar?: string }
  selection?: PresenceSelection | null
}

export interface RemoteSelectionChip {
  key: string
  name: string
  rowsLabel: string
}

export function selectionRowsLabel(
  selection: PresenceSelection | null | undefined,
): string {
  if (!selection || !selection.rowKey) return ''

  const isRange =
    z.string().safeParse(selection.endRowKey).success &&
    selection.endRowKey !== '' &&
    selection.endRowKey !== selection.rowKey

  return isRange ? 'multiple rows' : '1 row'
}

export function remoteSelectionChips(
  peers: readonly SelectionPeer[],
): RemoteSelectionChip[] {
  const chips: RemoteSelectionChip[] = []

  for (const [index, peer] of peers.entries()) {
    const rowsLabel = selectionRowsLabel(peer.selection)

    if (!rowsLabel) continue
    chips.push({
      key:
        peer.connectionId !== undefined
          ? String(peer.connectionId)
          : `peer-${index}`,
      name: peer.info?.name?.trim() || 'Someone',
      rowsLabel,
    })
  }

  return chips
}
