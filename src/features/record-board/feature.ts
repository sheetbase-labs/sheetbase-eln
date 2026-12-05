import { RECORD_BOARD_OPERATIONS, RECORD_BOARD_READ_TOOL } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'record-board',
  operations: RECORD_BOARD_OPERATIONS,
  assistantReadTools: [RECORD_BOARD_READ_TOOL],
})
