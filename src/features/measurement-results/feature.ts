import { MEASUREMENT_RESULTS_OPERATIONS } from './operations'
import { MEASUREMENT_RESULTS_READ_TOOL_NAMES } from './tool'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'measurement-results',
  operations: MEASUREMENT_RESULTS_OPERATIONS,
  agentArea: {
    area: 'Results across datasets',
    match: /measurement_table_(rows|sources)/,
    beforeCore: true,
  },
  assistantReadTools: MEASUREMENT_RESULTS_READ_TOOL_NAMES,
})
