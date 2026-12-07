import { defineOperations, input } from '#/lib/operations/descriptor'

import {
  ROLE_ASSIGN_TOOL,
  ROLE_CREATE_TOOL,
  ROLE_DELETE_TOOL,
  ROLE_UPDATE_TOOL,
} from './cards'

const roleEvent = (effect: string) => ({
  entityType: 'workspace_settings',
  operation: 'update',
  when: { key: 'effect', equals: effect },
})

export const CUSTOM_ROLES_OPERATIONS = defineOperations([
  {
    name: 'create_custom_role',
    label: 'Make a custom role',
    summary: 'Make a custom role',
    description:
      'Makes a role that starts from a built-in one (`admin`, `steward`, `member`, `scientist`, `analyst`, `reviewer` or `viewer`). Set what it can open and do with `set_settings_access` under the role `custom:<id>`. Needs a workspace admin. Returns the role. Sends `custom_role.created`.',
    kind: 'write',
    inputs: [
      input('p_name', 'text'),
      input('p_base_role', 'text'),
      input('p_description', 'text', false),
    ],
    result: 'row:custom_roles',
    assistant: { tool: ROLE_CREATE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'custom_role.created',
        family: 'administration',
        summary: 'A custom role was made.',
        producer: roleEvent('custom_role.created'),
      },
    ],
  },
  {
    name: 'update_custom_role',
    label: 'Change a custom role',
    summary: 'Rename a custom role or change its description',
    description:
      'Gives a custom role a new name or description. What it can do stays. Needs a workspace admin. Returns the role. Sends `custom_role.updated`.',
    kind: 'write',
    inputs: [
      input('p_role_id', 'uuid'),
      input('p_name', 'text', false),
      input('p_description', 'text', false),
    ],
    result: 'row:custom_roles',
    assistant: { tool: ROLE_UPDATE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'custom_role.updated',
        family: 'administration',
        summary: 'A custom role was changed.',
        producer: roleEvent('custom_role.updated'),
      },
    ],
  },
  {
    name: 'delete_custom_role',
    label: 'Delete a custom role',
    summary: 'Delete a custom role',
    description:
      'Deletes a custom role and what was set for it. Refused while anyone still holds it. Needs a workspace admin. Sends `custom_role.deleted`.',
    kind: 'write',
    inputs: [input('p_role_id', 'uuid')],
    assistant: { tool: ROLE_DELETE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'custom_role.deleted',
        family: 'administration',
        summary: 'A custom role was deleted.',
        producer: roleEvent('custom_role.deleted'),
      },
    ],
  },
  {
    name: 'assign_custom_role',
    label: 'Give someone a custom role',
    summary: 'Give someone a custom role, or take it away',
    description:
      'Gives a member a custom role; their built-in role becomes the role it starts from. Leave the role out to take the custom role away and keep the built-in one. Needs a workspace admin. Returns the membership. Sends `member.custom_role_changed`.',
    kind: 'write',
    inputs: [
      input('p_user_id', 'text'),
      input('p_custom_role_id', 'uuid', false),
    ],
    result: 'row:workspace_memberships',
    assistant: { tool: ROLE_ASSIGN_TOOL },
    pipeline: {},
    events: [
      {
        name: 'member.custom_role_changed',
        family: 'administration',
        summary: 'Someone was given a custom role, or lost one.',
        producer: roleEvent('member_custom_role'),
      },
    ],
  },
])
