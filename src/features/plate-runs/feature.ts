import { PLATE_RUN_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'plate-runs',
  operations: PLATE_RUN_OPERATIONS,
  eventLabels: {
    'plate_run.linked': 'A plate run is added to an experiment',
    'plate_run.unlinked': 'A plate run is taken out of an experiment',
  },
})
