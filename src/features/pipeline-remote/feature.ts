import { PIPELINE_REMOTE_LAB_TABLES } from './api-tables'
import { PIPELINE_REMOTE_READ_TOOL_NAMES } from './cards'
import { PIPELINE_REMOTE_EVENTS, PIPELINE_REMOTE_EVENT_LABELS } from './events'
import { PIPELINE_REMOTE_NOT_EXPOSED } from './exemptions'
import { PIPELINE_REMOTE_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'pipeline-remote',
  operations: PIPELINE_REMOTE_OPERATIONS,
  events: PIPELINE_REMOTE_EVENTS,
  eventLabels: PIPELINE_REMOTE_EVENT_LABELS,
  labTables: PIPELINE_REMOTE_LAB_TABLES,
  notExposed: PIPELINE_REMOTE_NOT_EXPOSED,
  agentArea: {
    area: 'Remote jobs and lakehouse SQL',
    match: /pipeline_lakehouse/,
  },
  assistantReadTools: PIPELINE_REMOTE_READ_TOOL_NAMES,
})
