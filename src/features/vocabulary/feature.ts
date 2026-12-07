import { defineFeature } from '../define'
import { VOCABULARY_LAB_TABLES } from './api-tables'
import { VOCABULARY_EVENT_LABELS, VOCABULARY_EVENTS } from './events'
import { VOCABULARY_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'vocabulary',
  operations: VOCABULARY_OPERATIONS,
  events: VOCABULARY_EVENTS,
  eventLabels: VOCABULARY_EVENT_LABELS,
  labTables: VOCABULARY_LAB_TABLES,
  agentArea: {
    area: 'Units and storage',
    match: /workspace_unit|storage_unit_type/,
    beforeCore: true,
  },
})
