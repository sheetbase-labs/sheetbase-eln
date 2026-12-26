import { describe, expect, it } from 'vitest'

import { scheduleSpecLabel } from './-schedule-labels'

const noDatasets = new Map<string, string>()

describe('scheduleSpecLabel', () => {
  it('reads an interval spec as a duration', () => {
    expect(
      scheduleSpecLabel('interval', { intervalMinutes: 60 }, noDatasets),
    ).toBe('Every hour')
    expect(
      scheduleSpecLabel('interval', { intervalMinutes: 15 }, noDatasets),
    ).toBe('Every 15 minutes')
  })

  it('reads a daily spec as a time in its zone', () => {
    expect(
      scheduleSpecLabel(
        'daily',
        { dailyAt: '09:10', timeZone: 'Europe/London' },
        noDatasets,
      ),
    ).toBe('Daily at 09:10 (Europe/London)')

    expect(scheduleSpecLabel('daily', { dailyAt: '09:10' }, noDatasets)).toBe(
      'Daily at 09:10 (UTC)',
    )
  })

  it('reads an event spec as its event, naming the filtered dataset', () => {
    expect(
      scheduleSpecLabel(
        'event',
        { eventType: 'dataset.versioned' },
        noDatasets,
      ),
    ).toBe('A Dataset gets a new version')
    expect(
      scheduleSpecLabel(
        'event',
        { eventType: 'dataset.versioned', datasetId: 'ds-1' },
        new Map([['ds-1', 'Plate reader readings']]),
      ),
    ).toBe('A Dataset gets a new version · Plate reader readings')
  })

  it('renders a gap rather than raw jsonb when the spec cannot be read', () => {
    expect(scheduleSpecLabel('interval', {}, noDatasets)).toBe('—')
    expect(scheduleSpecLabel('daily', {}, noDatasets)).toBe('—')
    expect(scheduleSpecLabel('event', {}, noDatasets)).toBe('—')
  })

  it('never prints a raw dataset uuid it cannot resolve to a name', () => {
    const label = scheduleSpecLabel(
      'event',
      { eventType: 'dataset.versioned', datasetId: 'ds-unreadable' },
      noDatasets,
    )

    expect(label).not.toContain('ds-unreadable')
    expect(label).toBe(
      'A Dataset gets a new version · Dataset no longer readable',
    )
  })
})
