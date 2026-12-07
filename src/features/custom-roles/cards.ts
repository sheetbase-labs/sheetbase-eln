import { z } from 'zod'

import type { RpcCardAction } from '#/lib/assistant-admin-cards'

export const ROLE_CREATE_TOOL = 'sheetbase.role.create'
export const ROLE_UPDATE_TOOL = 'sheetbase.role.update'
export const ROLE_DELETE_TOOL = 'sheetbase.role.delete'
export const ROLE_ASSIGN_TOOL = 'sheetbase.role.assign'

export const CUSTOM_ROLES_PROPOSE_TOOL_NAMES: readonly string[] = [
  ROLE_CREATE_TOOL,
  ROLE_UPDATE_TOOL,
  ROLE_DELETE_TOOL,
  ROLE_ASSIGN_TOOL,
]

export type CustomRolesProposeToolName =
  | typeof ROLE_CREATE_TOOL
  | typeof ROLE_UPDATE_TOOL
  | typeof ROLE_DELETE_TOOL
  | typeof ROLE_ASSIGN_TOOL

export const CUSTOM_ROLES_RPC = {
  'custom_roles.create': 'create_custom_role',
  'custom_roles.update': 'update_custom_role',
  'custom_roles.delete': 'delete_custom_role',
  'custom_roles.assign': 'assign_custom_role',
} as const

export type CustomRolesAction = RpcCardAction<keyof typeof CUSTOM_ROLES_RPC>

const ACTIONS: ReadonlySet<string> = new Set(Object.keys(CUSTOM_ROLES_RPC))

export function isCustomRolesAction(action: {
  kind: string
}): action is CustomRolesAction {
  return ACTIONS.has(action.kind)
}

export const CUSTOM_ROLE_BASES = [
  'admin',
  'steward',
  'member',
  'scientist',
  'analyst',
  'reviewer',
  'viewer',
] as const

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)
const roleName = z.string().min(1).max(60)

export const proposeRoleCreateSchema = z.strictObject({
  title,
  summary,
  name: roleName.describe('The new role’s name.'),
  base: z.enum(CUSTOM_ROLE_BASES).describe('The built-in role it starts from.'),
  description: z.string().max(400).optional(),
})

export const proposeRoleUpdateSchema = z.strictObject({
  title,
  summary,
  role: roleName.describe('The custom role, by its name.'),
  name: roleName.optional().describe('Its new name.'),
  description: z.string().max(400).optional(),
})

export const proposeRoleDeleteSchema = z.strictObject({
  title,
  summary,
  role: roleName.describe('The custom role, by its name.'),
})

export const proposeRoleAssignSchema = z.strictObject({
  title,
  summary,
  person: z
    .string()
    .min(1)
    .max(200)
    .describe('The person, by name, username or email.'),
  role: roleName
    .optional()
    .describe('The custom role to give them. Leave out to take it away.'),
})
