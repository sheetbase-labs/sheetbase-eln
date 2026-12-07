import { defineAssistant } from '../define'
import { isCustomRolesAction } from './cards'
import type { CustomRolesAction, CustomRolesProposeToolName } from './cards'

const words = (key: string) => `features.customRoles.cards.${key}`

export const assistant = defineAssistant<
  CustomRolesAction,
  CustomRolesProposeToolName
>()({
  isAction: isCustomRolesAction,
  async run(client, action) {
    const { runCustomRolesAction } = await import('./cards-run')

    return runCustomRolesAction(client, action)
  },
  cardWords: {
    'custom_roles.create': words('create'),
    'custom_roles.update': words('update'),
    'custom_roles.delete': words('delete'),
    'custom_roles.assign': words('assign'),
  },
})
