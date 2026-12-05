import { PROJECTS_LAB_TABLES } from './api-tables'
import { PROJECTS_READ_TOOL_NAMES } from './cards'
import { PROJECTS_EVENTS, PROJECTS_EVENT_LABELS } from './events'
import { PROJECTS_NOT_EXPOSED } from './exemptions'
import { PROJECTS_OPERATIONS } from './operations'
import { defineFeature } from '../define'

export const feature = defineFeature({
  name: 'projects',
  operations: PROJECTS_OPERATIONS,
  events: PROJECTS_EVENTS,
  eventLabels: PROJECTS_EVENT_LABELS,
  labTables: PROJECTS_LAB_TABLES,
  notExposed: PROJECTS_NOT_EXPOSED,
  agentArea: {
    area: 'Projects, folders and audit',
    match:
      /project|folder|follow_record|audit|trail_evidence|sql_login|notification|work_items|recent_view/,
  },

  agentMayDelete: ['delete_project_folder'],
  assistantReadTools: PROJECTS_READ_TOOL_NAMES,
})
