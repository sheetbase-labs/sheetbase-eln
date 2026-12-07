import { PROJECT_PLANS_LAB_TABLES } from './api-tables'
import { PROJECT_PLANS_READ_TOOL_NAMES } from './cards'
import {
  MILESTONE_TEMPLATE_APPLY_TOOL,
  MILESTONE_TEMPLATE_CREATE_TOOL,
  MILESTONE_TEMPLATE_DELETE_TOOL,
  MILESTONE_TEMPLATE_SAVE_PLAN_TOOL,
  MILESTONE_TEMPLATE_UPDATE_TOOL,
  PHASE_DELETE_TOOL,
  PHASE_REORDER_TOOL,
  PHASE_UPDATE_TOOL,
  PROJECT_PLAN_OPERATIONS,
} from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'project-plans',
  operations: PROJECT_PLAN_OPERATIONS,
  eventLabels: {
    'milestone_template.created': 'A milestone template is made',
    'milestone_template.updated': 'A milestone template is changed',
    'milestone_template.deleted': 'A milestone template is deleted',
    'milestone_template.applied': 'A milestone template is added to a project',
  },
  labTables: PROJECT_PLANS_LAB_TABLES,
  agentArea: {
    area: 'Project plans',
    match: /milestone_template|study_workstream/,
    beforeCore: true,
  },
  agentMayDelete: ['delete_study_workstream', 'delete_milestone_template'],
  assistantReadTools: PROJECT_PLANS_READ_TOOL_NAMES,
  assistantCardActions: {
    [PHASE_UPDATE_TOOL]: 'rename or recolour a phase of a project plan',
    [PHASE_REORDER_TOOL]: 'put a project’s phases in order',
    [PHASE_DELETE_TOOL]: 'delete a phase of a project plan',
    [MILESTONE_TEMPLATE_CREATE_TOOL]: 'make a milestone template',
    [MILESTONE_TEMPLATE_UPDATE_TOOL]: 'change a milestone template',
    [MILESTONE_TEMPLATE_DELETE_TOOL]: 'delete a milestone template',
    [MILESTONE_TEMPLATE_SAVE_PLAN_TOOL]: 'save a project’s plan as a template',
    [MILESTONE_TEMPLATE_APPLY_TOOL]: 'add a milestone template to a project',
  },
})
