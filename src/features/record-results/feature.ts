import {
  RECORD_RESULTS_OPERATIONS,
  RECORD_RESULTS_READ_TOOL,
} from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'record-results',
  operations: RECORD_RESULTS_OPERATIONS,
  assistantReadTools: [RECORD_RESULTS_READ_TOOL],
})
