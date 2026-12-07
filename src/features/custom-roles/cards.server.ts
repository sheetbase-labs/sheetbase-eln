import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { NOTE, adminCard, fail } from '#/lib/assistant-admin-cards.server'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

import type { FeatureProposalOutcome, ToolArguments } from '../define.server'
import {
  CUSTOM_ROLES_PROPOSE_TOOL_NAMES,
  ROLE_ASSIGN_TOOL,
  ROLE_CREATE_TOOL,
  ROLE_DELETE_TOOL,
  ROLE_UPDATE_TOOL,
  proposeRoleAssignSchema,
  proposeRoleCreateSchema,
  proposeRoleDeleteSchema,
  proposeRoleUpdateSchema,
} from './cards'
import type { CustomRolesProposeToolName } from './cards'

const ROLES = '/settings/workspace/roles'

export function isCustomRolesProposalTool(
  name: string,
): name is CustomRolesProposeToolName {
  return CUSTOM_ROLES_PROPOSE_TOOL_NAMES.includes(name)
}

export function customRolesProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      ROLE_CREATE_TOOL,
      `Propose making a custom role that starts from a built-in one. What it can open and do is then set on the Roles page. ${NOTE}`,
      proposeRoleCreateSchema,
    ),
    toolDef(
      ROLE_UPDATE_TOOL,
      `Propose renaming a custom role or changing its description. ${NOTE}`,
      proposeRoleUpdateSchema,
    ),
    toolDef(
      ROLE_DELETE_TOOL,
      `Propose deleting a custom role. Refused while anyone holds it. Ask first if the person has not clearly said so. ${NOTE}`,
      proposeRoleDeleteSchema,
    ),
    toolDef(
      ROLE_ASSIGN_TOOL,
      `Propose giving a member a custom role, or taking it away. Their built-in role becomes the one the custom role starts from. ${NOTE}`,
      proposeRoleAssignSchema,
    ),
  ]
}

interface RoleRow {
  id: string
  name: string
  base_role: string
  description: string | null
}

async function findRole(
  client: DataClient,
  text: string,
): Promise<Lookup<RoleRow>> {
  const rows = await client.list<RoleRow>(
    'custom_roles',
    '?select=id,name,base_role,description&order=name.asc',
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows.filter((row) => row.name.toLowerCase().includes(lower)),
    text,
    'custom role',
    (row) => row.name,
    (row) => row.name.toLowerCase() === lower,
  )
}

interface MemberRow {
  user_id: string
  name: string
  role: string
}

async function findPerson(
  client: DataClient,
  text: string,
): Promise<Lookup<MemberRow>> {
  const members = await client.rpc<MemberRow[]>('workspace_members_list', {})
  const lower = text.trim().toLowerCase()
  const words = lower.split(/\s+/).filter(Boolean)

  return pick(
    members.filter((member) =>
      words.every((word) => member.name.toLowerCase().includes(word)),
    ),
    text,
    'member',
    (row) => row.name,
    (row) => row.name.toLowerCase() === lower || row.user_id === text.trim(),
  )
}

export async function buildCustomRolesProposal(
  name: CustomRolesProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  const { client } = context

  switch (name) {
    case ROLE_CREATE_TOOL: {
      const parsed = proposeRoleCreateSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data

      return adminCard(input, {
        tool: name,
        target: input.name.trim(),
        deepLink: ROLES,
        changes: [
          { label: 'Role', before: null, after: input.name.trim() },
          { label: 'Starts from', before: null, after: input.base },
        ],
        action: {
          kind: 'custom_roles.create',
          params: {
            p_name: input.name.trim(),
            p_base_role: input.base,
            p_description: input.description ?? null,
          },
          openHref: ROLES,
        },
      })
    }

    case ROLE_UPDATE_TOOL: {
      const parsed = proposeRoleUpdateSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data

      if (!input.name && input.description === undefined)
        return fail('Say what to change: a new name or a description.')
      const role = await findRole(client, input.role)

      if (!role.ok) return fail(role.message)

      return adminCard(input, {
        tool: name,
        target: role.value.name,
        deepLink: ROLES,
        changes: [
          ...(input.name
            ? [
                {
                  label: 'Name',
                  before: role.value.name,
                  after: input.name.trim(),
                },
              ]
            : []),
          ...(input.description === undefined
            ? []
            : [
                {
                  label: 'Description',
                  before: role.value.description,
                  after: input.description,
                },
              ]),
        ],
        action: {
          kind: 'custom_roles.update',
          params: {
            p_role_id: role.value.id,
            p_name: input.name?.trim() ?? null,
            p_description: input.description ?? null,
          },
          openHref: ROLES,
        },
      })
    }

    case ROLE_DELETE_TOOL: {
      const parsed = proposeRoleDeleteSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const role = await findRole(client, input.role)

      if (!role.ok) return fail(role.message)

      return adminCard(input, {
        tool: name,
        target: role.value.name,
        deepLink: ROLES,
        changes: [{ label: 'Role', before: role.value.name, after: 'Deleted' }],
        action: {
          kind: 'custom_roles.delete',
          params: { p_role_id: role.value.id },
          openHref: ROLES,
        },
      })
    }

    case ROLE_ASSIGN_TOOL: {
      const parsed = proposeRoleAssignSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const person = await findPerson(client, input.person)

      if (!person.ok) return fail(person.message)

      const role = input.role ? await findRole(client, input.role) : null

      if (role && !role.ok) return fail(role.message)

      return adminCard(input, {
        tool: name,
        target: person.value.name,
        deepLink: '/settings/workspace/members',
        changes: [
          {
            label: 'Custom role',
            before: null,
            after: role?.ok ? role.value.name : 'None',
          },
        ],
        action: {
          kind: 'custom_roles.assign',
          params: {
            p_user_id: person.value.user_id,
            p_custom_role_id: role?.ok ? role.value.id : null,
          },
          openHref: '/settings/workspace/members',
        },
      })
    }
  }
}
