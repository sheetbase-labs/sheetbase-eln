import { PIPELINE_SIMPLE_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'pipeline-simple',
  operations: PIPELINE_SIMPLE_OPERATIONS,
})
