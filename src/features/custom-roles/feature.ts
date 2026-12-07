import { defineFeature } from '../define'
import { CUSTOM_ROLES_OPERATIONS } from './operations'
import {
  ROLE_ASSIGN_TOOL,
  ROLE_CREATE_TOOL,
  ROLE_DELETE_TOOL,
  ROLE_UPDATE_TOOL,
} from './cards'

export const feature = defineFeature({
  name: 'custom-roles',
  operations: CUSTOM_ROLES_OPERATIONS,
  assistantCardActions: {
    [ROLE_CREATE_TOOL]: 'create a custom role',
    [ROLE_UPDATE_TOOL]: 'change a custom role',
    [ROLE_DELETE_TOOL]: 'delete a custom role',
    [ROLE_ASSIGN_TOOL]: 'give someone a custom role',
  },
  eventLabels: {
    'custom_role.created': 'A custom role is made',
    'custom_role.updated': 'A custom role is changed',
    'custom_role.deleted': 'A custom role is deleted',
    'member.custom_role_changed': 'Someone is given or loses a custom role',
  },
})
