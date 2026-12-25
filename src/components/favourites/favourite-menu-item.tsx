import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { useFavouriteState } from '#/lib/favourites'
import type { FavouriteObjectKind } from '#/lib/favourites'

/** A phone keeps the bookmark in the page's menu, so the buttons fit a line. */
export function FavouriteMenuItem({
  kind,
  objectId,
  client,
}: {
  kind: FavouriteObjectKind
  objectId: string | null | undefined
  client?: DataClient
}) {
  const { isFavourite, setFavourite, pending } = useFavouriteState(
    kind,
    objectId,
    client,
  )

  if (!objectId) return null

  return (
    <DropdownMenuItem
      icon="bookmark"
      className="md:hidden"
      disabled={pending}
      onClick={() => setFavourite(!isFavourite)}
    >
      {isFavourite
        ? t('projects.favouriteToggle.remove')
        : t('projects.favouriteToggle.add')}
    </DropdownMenuItem>
  )
}
