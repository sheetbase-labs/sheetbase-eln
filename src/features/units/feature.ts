import { UNITS_LAB_TABLES } from './api-tables'
import { UNITS_CONVERT_TOOL, UNITS_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'units',
  operations: UNITS_OPERATIONS,
  labTables: UNITS_LAB_TABLES,
  assistantReadTools: [UNITS_CONVERT_TOOL],
})
