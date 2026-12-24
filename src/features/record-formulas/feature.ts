import { defineFeature } from '../define'
import { RECORD_FORMULA_LAB_TABLES } from './api-tables'

export const feature = defineFeature({
  name: 'record-formulas',
  labTables: RECORD_FORMULA_LAB_TABLES,
})
