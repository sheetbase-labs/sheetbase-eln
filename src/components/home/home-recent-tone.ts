import { experimentStatus } from '#/components/experiments/experiments-data'
import type { Tone } from '#/components/ui/status'
import type { RecentItem } from '#/lib/recents'

export function recentTone(item: Pick<RecentItem, 'kind' | 'status'>): Tone {
  if (item.kind === 'record') return experimentStatus(item.status ?? '').tone

  if (item.status === 'active') return 'progress'

  if (item.status === 'archived' || item.status === 'retired') return 'stored'

  return 'none'
}
