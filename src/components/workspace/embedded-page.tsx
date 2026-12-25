import { useRouteContext } from '@tanstack/react-router'

import { cn } from '#/lib/utils'
import { PanePage } from './pane-page'
import type { PanePageHandle } from './pane-page'
import { usePaneContext } from './workspace-navigation'

/**
 * A whole page of the app shown inside another one, such as the open item on
 * Home. It keeps its own history, and leaves the pane's title, breadcrumb and
 * bar to the page around it. Give it a `key` per item so each starts fresh.
 */
export function EmbeddedPage({
  href,
  label,
  onLocationChange,
  onReady,
  className,
}: {
  href: string
  label: string
  onLocationChange?: (href: string) => void
  onReady?: (handle: PanePageHandle | null) => void
  className?: string
}) {
  const context = useRouteContext({ from: '__root__' })

  // Unsaved edits are held per pane. Sharing the pane's own id means leaving
  // the outer page asks about them too.
  const { paneId } = usePaneContext()

  return (
    <div
      role="region"
      aria-label={label}
      data-embedded-page
      className={cn(
        'workspace-page workspace-page-content mx-embed',
        className,
      )}
    >
      <PanePage
        id={paneId ?? 'embedded'}
        href={href}
        active
        embedded
        context={context}
        onLocationChange={(next) => onLocationChange?.(next)}
        onReady={(handle) => onReady?.(handle)}
      />
    </div>
  )
}
