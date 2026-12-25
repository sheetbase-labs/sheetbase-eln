import type { ReactNode } from 'react'

import { Button } from '#/components/ui/button'
import { Sheet, SheetContent } from '#/components/ui/sheet'
import { t } from '#/copy'
import { usePhone } from '#/lib/use-phone'

/**
 * The panel beside a settings list that shows the item picked in it. It is
 * only there while something is picked, so the list has the full width until
 * then. On a phone it opens over the list instead of under it.
 */
export function SettingsDetail({
  label,
  onClose,
  children,
}: {
  label: string
  onClose: () => void
  /** The picked item's form, or nothing when no item is picked. */
  children: ReactNode
}) {
  const phone = usePhone()

  if (!children) return null

  if (phone) {
    return (
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <SheetContent title={label}>
          <div className="p-4">{children}</div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <aside
      aria-label={label}
      className="relative shrink-0 border-t border-border bg-surface p-4 lg:w-[360px] lg:border-l lg:border-t-0"
    >
      {children}
      <Button
        variant="quiet"
        size="icon"
        icon="x"
        aria-label={t('common.actions.close')}
        className="absolute right-2 top-2.5 bg-surface"
        onClick={onClose}
      />
    </aside>
  )
}
