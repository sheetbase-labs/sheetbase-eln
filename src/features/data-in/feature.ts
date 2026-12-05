import { defineFeature } from '../define'
import { DATA_IN_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'data-in',
  operations: DATA_IN_OPERATIONS,
})
