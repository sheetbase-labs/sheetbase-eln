import { DATASET_LAB_TABLES } from './api-tables'
import { DATASET_NOT_EXPOSED } from './not-exposed'
import { DATASET_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'datasets',
  operations: DATASET_OPERATIONS,
  labTables: DATASET_LAB_TABLES,
  notExposed: DATASET_NOT_EXPOSED,
  agentArea: {
    area: 'Datasets',
    match: /dataset|intake|measurement/,

    beforeCore: true,
  },

  agentMayDelete: ['delete_dataset_schema_version'],
})
