/**
 * Record workflows: the statuses each kind of record moves through, chosen by
 * the workspace, each in one of five fixed categories, and the rules before a
 * record is done (review, signature). Read on the API, MCP, the assistant and
 * in pipelines; changed in Settings → Workflows and, with the same checks, by
 * assistant cards, tokens and pipelines. Moving records by them and the board
 * view build on it.
 */
import { RECORD_WORKFLOW_LAB_TABLES } from './api-tables'
import { RECORD_WORKFLOW_EVENT_LABELS, RECORD_WORKFLOW_EVENTS } from './events'
import {
  RECORD_WORKFLOW_OPERATIONS,
  RECORD_MOVE_TOOL,
  RECORD_WORKFLOW_READ_TOOL,
} from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'record-workflows',
  operations: RECORD_WORKFLOW_OPERATIONS,
  events: RECORD_WORKFLOW_EVENTS,
  eventLabels: {
    ...RECORD_WORKFLOW_EVENT_LABELS,
    'record_workflow.updated': 'A record workflow is changed',
  },
  labTables: RECORD_WORKFLOW_LAB_TABLES,
  agentArea: {
    area: 'Workflows',
    match: /_record_workflow/,
    beforeCore: true,
  },
  assistantReadTools: [RECORD_WORKFLOW_READ_TOOL],
  assistantCardActions: {
    [RECORD_MOVE_TOOL]: 'move a record to another status',
  },
  notExposed: {
    status_category:
      'A computed column on records, not an action: tokens read it as `status_category` in a records select and filter on it (docs/api/record-workflows-api.md).',
  },
})
