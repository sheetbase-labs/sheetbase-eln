import { Link, useRouteContext } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

/** Whether this person may move a lab in: owners and admins. */
export function useCanMoveIn(): boolean {
  const { auth } = useRouteContext({ from: '__root__' })

  return hasCapability(auth?.workspace?.role, 'schema.edit')
}

/** The one way into the move-in page from a menu of ways to import. */
export function MoveInMenuItem() {
  return (
    <DropdownMenuLinkItem render={<Link to="/settings/lab/move-in" />}>
      {t('moveIn.entry.menu')}
    </DropdownMenuLinkItem>
  )
}

/**
 * An Import menu for a list that has no other ways to import: it holds the
 * move-in page for owners and admins, and shows nothing to anyone else.
 */
export function MoveInImportMenu() {
  const can = useCanMoveIn()

  if (!can) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary">{t('common.actions.import')}</Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-56">
        <MoveInMenuItem />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
