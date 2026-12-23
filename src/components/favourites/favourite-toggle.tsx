'use client'

import { Icon } from '#/components/icons'

import { Button } from '#/components/ui/button'
import { Tooltip } from '#/components/ui/tooltip'
import { useFavouriteState } from '#/lib/favourites'
import type { DataClient } from '#/lib/data-client'
import type { FavouriteObjectKind } from '#/lib/favourites'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

export function FavouriteToggle({
  kind,
  objectId,
  client,
  className,
}: {
  kind: FavouriteObjectKind

  objectId: string | null | undefined

  client?: DataClient
  className?: string
}) {
  const { isFavourite, setFavourite, pending, error } = useFavouriteState(
    kind,
    objectId,
    client,
  )

  if (!objectId) return null

  return (
    <span className={cn('inline-flex items-center', className)}>
      <Tooltip
        content={
          isFavourite
            ? t('projects.favouriteToggle.remove')
            : t('projects.favouriteToggle.add')
        }
      >
        <Button
          type="button"
          variant="quiet"
          size="icon"
          aria-label={
            isFavourite
              ? t('projects.favouriteToggle.remove')
              : t('projects.favouriteToggle.add')
          }
          aria-pressed={isFavourite}
          disabled={pending}
          onClick={() => setFavourite(!isFavourite)}
        >
          <Icon
            name="bookmark"
            className={cn(
              'size-3.5',
              isFavourite ? 'fill-current text-fg' : 'text-fg-muted',
            )}
            aria-hidden="true"
          />
        </Button>
      </Tooltip>
      {error ? (
        <span role="alert" className="text-caption text-danger-text">
          {t('projects.favouriteToggle.failed')}
        </span>
      ) : null}
    </span>
  )
}
