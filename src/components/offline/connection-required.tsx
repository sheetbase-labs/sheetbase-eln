'use client'

import * as React from 'react'

import { cn } from '#/lib/utils'

export interface ConnectionRequiredState {
  disabled: boolean

  describedBy: string | undefined
}

export interface ConnectionRequiredProps {
  online: boolean

  reason: string
  children: (state: ConnectionRequiredState) => React.ReactNode
  className?: string
}

export function ConnectionRequired({
  online,
  reason,
  children,
  className,
}: ConnectionRequiredProps) {
  const reasonId = React.useId()
  const disabled = !online

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-2', className)}>
      {children({
        disabled,
        describedBy: disabled ? reasonId : undefined,
      })}
      {disabled ? (
        <span
          id={reasonId}
          data-connection-required-reason
          className="text-label text-fg-muted"
        >
          {reason}
        </span>
      ) : null}
    </span>
  )
}
