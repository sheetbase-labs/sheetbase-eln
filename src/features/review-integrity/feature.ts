import { defineFeature } from '../define'
import { REVIEW_INTEGRITY_OPERATIONS, REVIEW_MOVED_TOOL } from './operations'

export const feature = defineFeature({
  name: 'review-integrity',
  operations: REVIEW_INTEGRITY_OPERATIONS,
  assistantReadTools: [REVIEW_MOVED_TOOL],
})
