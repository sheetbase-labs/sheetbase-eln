import type { LinkProps } from '@tanstack/react-router'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { MobileList as SharedMobileList } from '#/components/inventory/list'

export type MobileRow = {
  key: string
  title: React.ReactNode
  meta?: React.ReactNode
  status?: { tone: Tone; label: string }
  link?: LinkProps
  onClick?: () => void
  selected?: boolean
}

/**
 * The phone rows of the project, experiment and search lists. They are the
 * shared phone row, so these lists read the same as every other.
 */
export function MobileList({
  rows,
  label,
}: {
  rows: MobileRow[]
  label: string
  className?: string
}) {
  return (
    <SharedMobileList
      label={label}
      items={rows.map((r) => ({
        key: r.key,
        title: r.title,
        sub: r.meta,
        status: r.status ? (
          <Status tone={r.status.tone}>{r.status.label}</Status>
        ) : undefined,
        link: r.link,
        onSelect: r.onClick,
        selected: r.selected,
      }))}
    />
  )
}

export const stickyCol =
  'max-xl:sticky max-xl:left-0 max-xl:z-[1] max-xl:bg-surface max-xl:shadow-[1px_0_0_var(--border-subtle)]'

export const stickyFirstCell =
  'max-xl:first:sticky max-xl:first:left-0 max-xl:first:z-[1] max-xl:first:bg-surface max-xl:first:shadow-[1px_0_0_var(--border-subtle)]'

export const stickyFirstHead =
  'max-xl:first:sticky max-xl:first:left-0 max-xl:first:z-[1] max-xl:first:bg-surface-muted max-xl:first:shadow-[1px_0_0_var(--border-subtle)]'
