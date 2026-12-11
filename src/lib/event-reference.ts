import { format, resolveConfig } from 'prettier'

import { EVENT_CATALOGUE, eventLabel } from './event-catalogue'
import type { EventCatalogueEntry } from './event-catalogue'

// The complete list of events, written from the catalogue so it cannot leave
// one out. docs/api/event-catalogue.md explains the envelope and the families;
// this is the reference to look a name up in. `pnpm docs:events` rewrites it,
// and src/lib/event-reference.test.ts fails when the file is out of date.

export const EVENT_REFERENCE_PATH = 'docs/api/event-reference.md'

function deliveredTo(entry: EventCatalogueEntry): string {
  const where = [
    entry.consumers.webhook && entry.wireName !== null ? 'webhook' : null,
    entry.consumers.sse ? 'stream' : null,
    entry.consumers.pipeline ? 'pipeline' : null,
  ].filter(Boolean)

  return where.length > 0 ? where.join(', ') : 'none yet'
}

function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ')
}

export async function renderEventReference(): Promise<string> {
  const groups = new Map<string, EventCatalogueEntry[]>()

  for (const entry of EVENT_CATALOGUE) {
    const group = entry.name.split('.')[0]!
    groups.set(group, [...(groups.get(group) ?? []), entry])
  }

  const webhookCount = EVENT_CATALOGUE.filter(
    (entry) => entry.consumers.webhook && entry.wireName !== null,
  ).length

  const lines = [
    '# Event reference',
    '',
    'Every event Sheetbase can emit, by name, grouped by the first part of the\nname. Generated from the event catalogue',
    '(`src/lib/event-catalogue.ts`) by `pnpm docs:events`; do not edit by hand.',
    '[Event catalogue](event-catalogue.md) explains the envelope, ordering and',
    'versioning, and what each family means.',
    '',
    `${EVENT_CATALOGUE.length} events, ${webhookCount} of them deliverable to a webhook.`,
    '',
    '**Delivered to.** `webhook` events can be subscribed to when you set up a',
    'webhook (by the name below, or by its wire alias). `stream` events come over',
    'the replayable event stream. `pipeline` events can start a pipeline. `none yet`',
    'names are reserved or not surfaced outside the app yet.',
    '',
    '**Status.** `stable` is safe to build on. `provisional` may change shape.',
    '`reserved` is never sent: the name is held so it cannot be reused.',
    '',
  ]

  for (const [group, entries] of [...groups].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    lines.push(`## \`${group}.*\``, '')
    lines.push('| Event | Wire alias | Status | Delivered to | What happened |')
    lines.push('| ----- | ---------- | ------ | ------------ | ------------- |')

    for (const entry of [...entries].sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const alias =
        entry.wireName !== null && entry.wireName !== entry.name
          ? `\`${entry.wireName}\``
          : ''

      lines.push(
        `| \`${entry.name}\` | ${alias} | ${entry.status} | ${deliveredTo(entry)} | ${cell(eventLabel(entry.name))} |`,
      )
    }

    lines.push('')
  }

  const config = await resolveConfig(EVENT_REFERENCE_PATH)

  return format(`${lines.join('\n').trimEnd()}\n`, {
    ...config,
    parser: 'markdown',
  })
}
