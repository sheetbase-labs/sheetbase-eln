import { Stat, StatList } from '#/components/ui/stat-list'
import * as React from 'react'
import { z } from 'zod'

import { cn } from '#/lib/utils'

export interface PropertyListProps {
  children: React.ReactNode
  className?: string
}

export interface PropertyProps {
  label: string
  children: React.ReactNode

  mono?: boolean

  stacked?: boolean

  wrap?: boolean
}

function CodeValue({ children }: { children: React.ReactNode }) {
  const text = z.string().safeParse(children)

  if (!text.success) return children

  return text.data.split(/([,;/:=])/).map((part, index) => (
    <React.Fragment key={`${part}-${index}`}>
      {part}
      {/^[,;/:=]$/.test(part) ? <wbr /> : null}
    </React.Fragment>
  ))
}

function PropertyList({ children, className }: PropertyListProps) {
  return (
    <StatList className={cn('grid-cols-1 gap-y-2 sm:grid-cols-1', className)}>
      {children}
    </StatList>
  )
}

function Property({
  label,
  children,
  mono,
  stacked = false,
  wrap = false,
}: PropertyProps) {
  if (stacked)
    return (
      <Stat
        className="flex flex-col gap-1"
        label={label}
        value={
          <span
            className={cn(
              'block text-caption font-medium break-words',
              mono && 'font-mono leading-4 tracking-[-0.015em] tabular-nums',
            )}
          >
            {mono ? <CodeValue>{children}</CodeValue> : children}
          </span>
        }
      />
    )

  return (
    <div
      className={cn(
        'grid min-h-6 grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 gap-y-1',
        wrap ? 'items-start pb-1' : 'items-center',
      )}
    >
      <dt className="text-caption text-fg-muted">{label}</dt>
      <dd
        className={cn(
          'm-0 min-w-0 text-caption font-medium text-fg',
          wrap ? 'break-words' : 'truncate',
          mono && 'font-mono tabular-nums',
        )}
      >
        {children}
      </dd>
    </div>
  )
}

export { Property, PropertyList }
