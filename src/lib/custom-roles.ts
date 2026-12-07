import type { DataClient } from './data-client'

export const CUSTOM_ROLE_BASES = [
  'admin',
  'steward',
  'member',
  'scientist',
  'analyst',
  'reviewer',
  'viewer',
] as const

export type CustomRoleBase = (typeof CUSTOM_ROLE_BASES)[number]

export interface CustomRole {
  id: string
  name: string
  description: string | null
  base_role: string
}

export const customRoleQueryKeys = {
  list: (workspaceId: string) => ['custom-roles', workspaceId] as const,
}

export function fetchCustomRoles(client: DataClient) {
  return client.list<CustomRole>(
    'custom_roles',
    '?select=id,name,description,base_role&order=name.asc',
  )
}

export function createCustomRole(
  client: DataClient,
  input: { name: string; baseRole: CustomRoleBase; description?: string },
) {
  return client.rpc<CustomRole>('create_custom_role', {
    p_name: input.name,
    p_base_role: input.baseRole,
    p_description: input.description ?? null,
  })
}

export function updateCustomRole(
  client: DataClient,
  input: { id: string; name?: string; description?: string },
) {
  return client.rpc<CustomRole>('update_custom_role', {
    p_role_id: input.id,
    p_name: input.name ?? null,
    p_description: input.description ?? null,
  })
}

export function deleteCustomRole(client: DataClient, id: string) {
  return client.rpc<{ id: string; deleted: true }>('delete_custom_role', {
    p_role_id: id,
  })
}

export function assignCustomRole(
  client: DataClient,
  userId: string,
  customRoleId: string | null,
) {
  return client.rpc('assign_custom_role', {
    p_user_id: userId,
    p_custom_role_id: customRoleId,
  })
}
