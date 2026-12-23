import { defineFeature } from '../define'
import {
  LAB_SETUP_EXPORT_TOOL,
  LAB_SETUP_IMPORT_TOOL,
  LAB_SETUP_OPERATIONS,
  LAB_SETUP_PREVIEW_TOOL,
  LAB_SETUP_SUBMIT_TOOL,
} from './operations'

export const feature = defineFeature({
  name: 'setup-file',
  operations: LAB_SETUP_OPERATIONS,
  eventLabels: { 'lab_setup.imported': 'A lab setup file is imported' },
  agentArea: { area: 'Lab setup', match: /lab_setup/ },
  assistantReadTools: [LAB_SETUP_EXPORT_TOOL, LAB_SETUP_PREVIEW_TOOL],
  assistantCardActions: {
    [LAB_SETUP_IMPORT_TOOL]: 'import a lab setup file',
    [LAB_SETUP_SUBMIT_TOOL]: 'send imported record types for approval',
  },
})
