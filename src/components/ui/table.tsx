import { Children } from 'react'

import { cn } from '#/lib/utils'
import { Skeleton } from './skeleton'

export function Table({
  className,
  caption,
  children,
  ...props
}: React.ComponentProps<'table'> & {
  caption?: React.ReactNode
}) {
  return (
    <table
      data-slot="table"
      className={cn('num-cols w-full border-collapse text-body', className)}
      {...props}
    >
      {caption ? <caption className="sr-only">{caption}</caption> : null}
      {children}
    </table>
  )
}

export function TableBox({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn(
        'overflow-x-auto rounded-md border border-border',
        // Phone rows are taller than table rows, so a height set for the
        // table would cut them.
        'has-[[data-phone-rows]]:h-auto!',
        className,
      )}
      {...props}
    />
  )
}

export const TableHeader = (p: React.ComponentProps<'thead'>) => (
  <thead {...p} />
)

export function TableBody({
  children,
  loading = false,
  empty,
  colSpan,
  ...props
}: React.ComponentProps<'tbody'> & {
  loading?: boolean
  empty?: React.ReactNode

  colSpan?: number
}) {
  const hasRows = Children.count(children) > 0

  return (
    <tbody {...props}>
      {loading ? (
        <TableStateRow colSpan={colSpan}>
          <Skeleton className="h-3.5 w-40" />
        </TableStateRow>
      ) : hasRows || empty === undefined ? (
        children
      ) : (
        <TableStateRow colSpan={colSpan}>{empty}</TableStateRow>
      )}
    </tbody>
  )
}

export function TableStateRow({
  colSpan,
  children,
}: {
  colSpan?: number
  children: React.ReactNode
}) {
  return (
    <tr data-slot="table-state-row">
      <td
        colSpan={colSpan}
        className="h-[44px] px-2.5 text-label text-fg-muted first:pl-6"
      >
        {children}
      </td>
    </tr>
  )
}

export function TableRow({
  className,
  selected,
  ...props
}: React.ComponentProps<'tr'> & { selected?: boolean }) {
  return (
    <tr
      aria-selected={selected || undefined}
      className={cn('group/row', className)}
      {...props}
    />
  )
}

export function TableHead({
  className,
  align,
  ...props
}: React.ComponentProps<'th'> & { align?: 'right' }) {
  return (
    <th
      className={cn(
        'h-[31px] whitespace-nowrap border-b border-border bg-surface-muted px-2.5 text-left text-label font-medium text-fg-muted first:pl-6 max-md:first:pl-3',
        align === 'right' && 'text-right',
        className,
      )}
      {...props}
    />
  )
}

export function TableCell({
  className,
  align,
  ...props
}: React.ComponentProps<'td'> & { align?: 'right' }) {
  return (
    <td
      className={cn(
        'h-[33px] whitespace-nowrap border-b border-border-subtle px-2.5 first:pl-6 max-md:first:pl-3 group-hover/row:bg-row-hover group-aria-selected/row:bg-selection',
        align === 'right' && 'text-right',
        className,
      )}
      {...props}
    />
  )
}
