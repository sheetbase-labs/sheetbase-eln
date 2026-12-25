import { cn } from '#/lib/utils'

/**
 * The bar under a header that holds search, filters and view controls. Lists
 * use `ListToolbar`, which is built on this; any other filter or action row
 * (an audit filter, report controls, an editor bar) uses `Toolbar` directly.
 */
export function Toolbar({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <div
      data-toolbar
      className={cn(
        'flex flex-wrap items-center gap-1 border-b border-border-subtle px-4 py-2 max-md:flex-nowrap max-md:py-1.5 md:px-6',
        className,
      )}
    >
      {children}
    </div>
  )
}

/** Pushes what follows to the right end of a toolbar. */
export function ToolbarSpacer() {
  return <span aria-hidden className="flex-1 max-md:hidden" />
}

/** A thin divider between groups of toolbar controls. */
export function ToolbarDivider() {
  return <span aria-hidden className="mx-1 h-4 w-px bg-border max-md:hidden" />
}
