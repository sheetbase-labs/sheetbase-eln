import { defineFeature } from '../define'
import { STUDY_OPERATIONS, STUDY_RESULTS_READ_TOOL } from './operations'

export const feature = defineFeature({
  name: 'studies',
  operations: STUDY_OPERATIONS,
  agentMayDelete: ['delete_study_deliverable', 'unassign_task_resource'],
  assistantReadTools: [STUDY_RESULTS_READ_TOOL],
})
