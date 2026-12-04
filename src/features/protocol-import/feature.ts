import { defineFeature } from '../define'
import { PROTOCOL_IMPORT_OPERATIONS } from './operations'

export const feature = defineFeature({
  name: 'protocol-import',
  operations: PROTOCOL_IMPORT_OPERATIONS,
  eventLabels: { 'protocol.imported': 'A protocol is imported' },
})
