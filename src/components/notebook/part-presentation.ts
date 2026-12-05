import { t } from '#/copy'
import {
  daysSinceStart,
  formatPartDate,
  partDate,
} from '#/lib/experiment-parts'
import type { PartProgress } from '#/lib/experiment-parts'

export type PartFilterValue = string

export function partHref(expId: string, number: number): string {
  return `/experiments/${expId}/notebook/${number}`
}

export function partDayLine(
  part: Pick<PartProgress, 'dayOffset'>,
  startedAt: string,
  now: Date = new Date(),
): string {
  const day = String(part.dayOffset)

  if (daysSinceStart(startedAt, now) === part.dayOffset) {
    return t('notebook.parts.dayToday', { day })
  }

  return t('notebook.parts.dayOn', {
    day,
    date: formatPartDate(partDate(startedAt, part.dayOffset)),
  })
}

export function showsForPart(
  itemPartId: string | null | undefined,
  filter: PartFilterValue,
): boolean {
  return filter === 'all' || !itemPartId || itemPartId === filter
}
