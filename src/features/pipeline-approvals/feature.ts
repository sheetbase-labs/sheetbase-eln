import { defineFeature } from '../define'
import { PIPELINE_APPROVAL_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'pipeline-approvals',
  operations: PIPELINE_APPROVAL_OPERATIONS,
})
