import { experimentStatus } from '#/components/experiments/experiments-data'
import type { Tone } from '#/components/ui/status'
import type { RecentItem } from '#/lib/recents'
import { ladderTone } from '#/lib/status-tone'

export function recentTone(item: Pick<RecentItem, 'kind' | 'status'>): Tone {
  if (item.kind === 'record') return experimentStatus(item.status ?? '').tone

  return (item.status && ladderTone(item.status)) || 'none'
}
