// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { eventByName, eventLabel } from '#/lib/event-catalogue'
import { mapEventType } from '#/lib/webhook-events'

import { feature } from './feature'

describe('record workflow events', () => {
  it('delivers record_workflow.updated from record_workflow/update', () => {
    expect(mapEventType('record_workflow', 'update', {})).toBe(
      'record_workflow.updated',
    )

    const entry = eventByName('record_workflow.updated')

    expect(entry?.consumers.webhook).toBe(true)
    expect(eventLabel('record_workflow.updated')).toBe(
      feature.eventLabels['record_workflow.updated'],
    )
  })
})
