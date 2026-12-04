import { defineFeature } from '../define'
import { VERSION_FILE_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'pipeline-version-file',
  operations: VERSION_FILE_OPERATIONS,
})
