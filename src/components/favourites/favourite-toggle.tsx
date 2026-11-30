'use client'

import { Icon } from '#/components/icons'

import { Button } from '#/components/ui/button'
import { Tooltip } from '#/components/ui/tooltip'
import { useFavouriteState } from '#/lib/favourites'
import type { DataClient } from '#/lib/data-client'
import type { FavouriteObjectKind } from '#/lib/favourites'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

/**
 * FIND-02 — the bookmark that pins a canonical object to the sidebar. It is a
 * bookmark, not a pin, because the pane header's pin keeps a pane on the
 * shelf. Rendered in the object page header.
 *
 * Optimistic and never blocking: the bookmark fills at once, the write goes
 * through the `set_record_favourite` SECURITY DEFINER RPC, and a failed write
 * rolls it back and shows a small error. Unknown or no-longer-visible objects
 * are ignored server-side (the RPC returns null), so a stale one never
 * creates data.
 */
export function FavouriteToggle({
  kind,
  objectId,
  client,
  className,
}: {
  kind: FavouriteObjectKind
  /** Null when the page has no canonical object selected; renders nothing. */
  objectId: string | null | undefined
  /** Injectable client for presentational tests; defaults to the app client. */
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
        <span role="alert" className="text-xs text-danger-text">
          {t('projects.favouriteToggle.failed')}
        </span>
      ) : null}
    </span>
  )
}
