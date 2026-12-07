import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'studies',
  agentMayDelete: ['delete_study_deliverable', 'unassign_task_resource'],
})
