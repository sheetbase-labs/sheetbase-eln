import { defineFeature } from '../define'
import { PIPELINE_STARTS_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'pipeline-starts',
  operations: PIPELINE_STARTS_OPERATIONS,
})
