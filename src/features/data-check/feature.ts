import { defineFeature } from '../define'
import { DATA_CHECK_LAB_TABLES } from './api-tables'
import { DATA_CHECK_EVENT_LABELS, DATA_CHECK_EVENTS } from './events'
import { DATA_CHECK_OPERATIONS, DATA_CHECK_REPORT_TOOL } from './operations'

export const feature = defineFeature({
  name: 'data-check',
  operations: DATA_CHECK_OPERATIONS,
  events: DATA_CHECK_EVENTS,
  eventLabels: DATA_CHECK_EVENT_LABELS,
  labTables: DATA_CHECK_LAB_TABLES,
  assistantReadTools: [DATA_CHECK_REPORT_TOOL],
  agentArea: {
    area: 'Data check',
    match: /data_check/,
    beforeCore: true,
  },
})
