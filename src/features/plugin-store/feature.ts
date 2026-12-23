import { defineFeature } from '../define'
import { PLUGIN_STORE_LAB_TABLES } from './api-tables'
import { PLUGIN_STORE_EVENT_LABELS, PLUGIN_STORE_EVENTS } from './events'
import { PLUGIN_STORE_OPERATIONS, PLUGIN_STORE_READ_TOOL } from './operations'

export const feature = defineFeature({
  name: 'plugin-store',
  operations: PLUGIN_STORE_OPERATIONS,
  events: PLUGIN_STORE_EVENTS,
  eventLabels: PLUGIN_STORE_EVENT_LABELS,
  labTables: PLUGIN_STORE_LAB_TABLES,
  assistantReadTools: [PLUGIN_STORE_READ_TOOL],
  agentArea: {
    area: 'Plugin store',
    match: /plugin_store/,
    beforeCore: true,
  },
})
