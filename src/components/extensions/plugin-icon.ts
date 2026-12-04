import { ICONS } from '#/components/icons'
import type { IconName } from '#/components/icons'

function isIconName(name: string): name is IconName {
  return Object.hasOwn(ICONS, name)
}

export function pluginIcon(name: string | undefined): IconName {
  return name && isIconName(name) ? name : 'plug'
}
