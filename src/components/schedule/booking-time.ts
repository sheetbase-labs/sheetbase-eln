import { getDisplayTimeZone } from '#/lib/display-time-zone'
import { dateTimeFormat } from '#/lib/intl-cache'
import { fetchWorkspaceGeneral } from '#/lib/workspace-general'

export async function workspaceTimezone(): Promise<string | null> {
  try {
    const zone =
      getDisplayTimeZone() ?? (await fetchWorkspaceGeneral())?.timezone

    if (!zone) return null

    new Intl.DateTimeFormat('en-US', { timeZone: zone })

    return zone
  } catch {
    return null
  }
}

export function instantInZone(
  date: string,
  time: string,
  timeZone: string,
): string | null {
  const naiveMs = Date.parse(`${date}T${time}:00.000Z`)

  if (Number.isNaN(naiveMs)) return null
  let instant = new Date(naiveMs)

  for (let pass = 0; pass < 2; pass += 1) {
    instant = new Date(naiveMs - wallClockOffsetMs(instant, timeZone))
  }

  return instant.toISOString()
}

function wallClockOffsetMs(instant: Date, timeZone: string): number {
  const parts = dateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant)

  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  const wallMs = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour') % 24,
    get('minute'),
    get('second'),
  )

  return wallMs - instant.getTime()
}
