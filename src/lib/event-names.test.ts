import { describe, expect, it } from 'vitest'

import {
  EVENT_CATALOGUE,
  EVENT_LABELS,
  eventByName,
  eventGroup,
  eventLabel as catalogueLabel,
  resolveEventAlias as catalogueAlias,
} from './event-catalogue'
import { eventLabel, eventNameEntry, resolveEventAlias } from './event-names'
import { EVENT_NAME_ROWS, TRIGGER_EVENT_ROWS } from './event-names.gen'
import { triggerableEvents } from './pipeline-trigger-producers'

const REGENERATE = 'run `pnpm exec tsx scripts/generate-browser-lists.ts`'

describe('event names for the browser', () => {
  it('lists every catalogue event, in order', () => {
    expect(
      EVENT_NAME_ROWS.map(([name, wireName]) => [name, wireName]),
      REGENERATE,
    ).toEqual(EVENT_CATALOGUE.map((entry) => [entry.name, entry.wireName]))
  })

  it('lists the pipeline trigger events with their areas', () => {
    expect(TRIGGER_EVENT_ROWS, REGENERATE).toEqual(
      triggerableEvents().map((entry) => [entry.name, eventGroup(entry.name)]),
    )
  })

  it('words, resolves and finds events as the catalogue does', () => {
    const names = [
      ...EVENT_CATALOGUE.map((entry) => entry.name),
      ...EVENT_CATALOGUE.flatMap((entry) =>
        entry.wireName === null ? [] : [entry.wireName],
      ),
      ...Object.keys(EVENT_LABELS),
      'sheet.row.moved',
      'not.an.event',
      '',
    ]

    for (const name of names) {
      expect(eventLabel(name), `${name}: ${REGENERATE}`).toBe(
        catalogueLabel(name),
      )
      expect(resolveEventAlias(name)).toBe(catalogueAlias(name))
      expect(eventNameEntry(name)?.wireName).toBe(eventByName(name)?.wireName)
    }
  })
})
