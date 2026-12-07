import { defineFeature } from '../define'
import { LAB_EDITS_EVENTS, LAB_EDITS_EVENT_LABELS } from './events'
import { LAB_EDITS_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'lab-edits',
  operations: LAB_EDITS_OPERATIONS,
  events: LAB_EDITS_EVENTS,
  eventLabels: LAB_EDITS_EVENT_LABELS,
  assistantCardActions: {
    'sheetbase.instrument.update': 'change an instrument’s details',
    'sheetbase.resource.update': 'change a room, hood or bench',
    'sheetbase.resource.archive': 'archive or restore a room, hood or bench',
    'sheetbase.recurring.update': 'change a repeat',
  },
})
