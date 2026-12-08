import { t } from '#/copy'

/**
 * What to call someone the workspace can no longer name (removed, or never a
 * member). A short word such as "system" is kept; an id fragment is not a name.
 */
export function unknownPersonLabel(userId: string): string {
  return /^[a-z][a-z-]{1,7}$/i.test(userId) ? userId : t('common.unknownPerson')
}
