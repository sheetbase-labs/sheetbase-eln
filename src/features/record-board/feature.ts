/**
 * The record board: every record list can show its records as columns, one per
 * status of the kind's workflow. Moving a card is `move_record`; this feature
 * adds the read that lists records by status, on the API, MCP, the assistant
 * and in pipelines.
 */
import { RECORD_BOARD_OPERATIONS, RECORD_BOARD_READ_TOOL } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'record-board',
  operations: RECORD_BOARD_OPERATIONS,
  assistantReadTools: [RECORD_BOARD_READ_TOOL],
})
