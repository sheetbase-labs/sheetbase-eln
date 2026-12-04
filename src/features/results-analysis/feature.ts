import { ANALYSIS_READ_TOOL_NAMES } from '#/lib/results-analysis'
import { defineFeature } from '../define'
import { RESULTS_ANALYSIS_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'results-analysis',
  operations: RESULTS_ANALYSIS_OPERATIONS,
  assistantReadTools: ANALYSIS_READ_TOOL_NAMES,
  eventLabels: {
    'analysis.added_to_notebook': 'An analysis is added to a notebook',
  },
})
