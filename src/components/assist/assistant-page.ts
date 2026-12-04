import { t } from '#/copy'
import { primaryNav, recordNav } from '#/components/shell/nav'

export interface AssistantPage {
  path: string
  title: string
}

const PAGES: Array<{ prefix: string; title: string }> = [
  ...[...primaryNav, ...recordNav].map((item) => ({
    prefix: String(item.link.to),
    title: item.label,
  })),
  { prefix: '/stocktake', title: 'Stocktake' },
  { prefix: '/models', title: 'Models' },
  { prefix: '/settings', title: 'Settings' },
  { prefix: '/inbox', title: 'Inbox' },
]

export function pageFromPathname(
  pathname: string,
  search = '',
): AssistantPage | null {
  let best: { prefix: string; title: string } | null = null

  for (const page of PAGES) {
    const matches =
      page.prefix === '/'
        ? pathname === '/'
        : pathname === page.prefix || pathname.startsWith(`${page.prefix}/`)

    if (matches && (!best || page.prefix.length > best.prefix.length)) {
      best = page
    }
  }

  if (!best) return null

  return {
    path: `${pathname}${search}`.slice(0, 200),
    title: best.title,
  }
}

export function generalSuggestions(): string[] {
  return (
    [
      'suggestHoldUps',
      'suggestInbox',
      'suggestSchedule',
      'suggestReagents',
    ] as const
  ).map((key) => t(`features.assistantConversations.page.${key}`))
}

export function pageSuggestions(page: AssistantPage | null): string[] {
  const say = (
    key:
      | 'myBookings'
      | 'freeTomorrow'
      | 'bookForMe'
      | 'openRequests'
      | 'myRequests'
      | 'openShipments'
      | 'openIncidents'
      | 'briefMe'
      | 'planExperiment'
      | 'openExperiments',
  ) => t(`notebook.assistantPanel.pageSuggest.${key}`)

  switch (page?.title) {
    case 'Home':
      return [say('briefMe'), ...generalSuggestions().slice(0, 2)]
    case 'Experiments':
      return [say('planExperiment'), say('openExperiments')]
    case 'Schedule':
    case 'Instruments':
      return [say('myBookings'), say('freeTomorrow'), say('bookForMe')]
    case 'Requests':
      return [say('openRequests'), say('myRequests')]
    case 'Shipments':
      return [say('openShipments')]
    case 'Incidents':
      return [say('openIncidents')]
    default:
      return generalSuggestions().slice(0, 3)
  }
}
