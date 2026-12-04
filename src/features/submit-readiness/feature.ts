import { defineFeature } from '../define'
import { SUBMIT_READINESS_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'submit-readiness',
  operations: SUBMIT_READINESS_OPERATIONS,
})
