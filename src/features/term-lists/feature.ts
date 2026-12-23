import { TERM_LIST_LAB_TABLES } from './api-tables'
import {
  FIELD_MEANING_READ_TOOL,
  TERM_ADD_TOOL,
  TERM_LISTS_READ_TOOL,
  TERM_LIST_ARCHIVE_TOOL,
  TERM_LIST_CREATE_TOOL,
  TERM_LIST_FROM_FIELD_TOOL,
  TERM_LIST_OPERATIONS,
  TERM_LIST_UPDATE_TOOL,
  TERM_RETIRE_TOOL,
  TERM_UPDATE_TOOL,
} from './operations'
import { TERM_LIST_EVENTS, TERM_LIST_EVENT_LABELS } from './events'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'term-lists',
  operations: TERM_LIST_OPERATIONS,
  labTables: TERM_LIST_LAB_TABLES,
  agentArea: {
    area: 'Shared term lists',
    match: /term_list|_term\b|field_meaning/,
    beforeCore: true,
  },
  assistantReadTools: [TERM_LISTS_READ_TOOL, FIELD_MEANING_READ_TOOL],
  assistantCardActions: {
    [TERM_LIST_CREATE_TOOL]: 'add a shared list of terms',
    [TERM_LIST_FROM_FIELD_TOOL]: 'make a shared list from a field’s choices',
    [TERM_LIST_UPDATE_TOOL]: 'change a shared list of terms',
    [TERM_LIST_ARCHIVE_TOOL]: 'archive or restore a shared list of terms',
    [TERM_ADD_TOOL]: 'add a term to a shared list',
    [TERM_UPDATE_TOOL]: 'change a term in a shared list',
    [TERM_RETIRE_TOOL]: 'retire or restore a term in a shared list',
  },
  events: TERM_LIST_EVENTS,
  eventLabels: TERM_LIST_EVENT_LABELS,
})
