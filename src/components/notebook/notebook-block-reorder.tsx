import * as React from 'react'

import { Icon } from '#/components/icons'
import {
  Sortable,
  SortableItem,
  SortableItemHandle,
} from '#/components/reui/sortable'
import { cn } from '#/lib/utils'
import { NotebookBlock } from './notebook-block'
import type { NotebookBlockProps } from './notebook-block'

const ignoreValueChange = () => {}

export interface NotebookBlockListProps {
  ids: readonly string[]

  onMove: (itemId: string, targetIndex: number) => void

  onDraggingChange?: (itemId: string | null) => void
  className?: string
  children: React.ReactNode
}

export function NotebookBlockList({
  ids,
  onMove,
  onDraggingChange,
  className,
  children,
}: NotebookBlockListProps) {
  const value = React.useMemo(() => Array.from(ids), [ids])

  return (
    <Sortable
      value={value}
      onValueChange={ignoreValueChange}
      getItemValue={(itemId: string) => itemId}
      strategy="vertical"
      onMove={({ activeIndex, overIndex }) => {
        const movedId = ids.at(activeIndex)

        if (movedId === undefined) return
        onMove(movedId, overIndex)
      }}
      onDragStart={(event) => onDraggingChange?.(String(event.active.id))}
      onDragEnd={() => onDraggingChange?.(null)}
      onDragCancel={() => onDraggingChange?.(null)}
      className={className}
    >
      {children}
    </Sortable>
  )
}

export interface NotebookBlockHandleProps {
  label?: string
  className?: string
  onClick?: React.MouseEventHandler<HTMLElement>
}

export function NotebookBlockHandle({
  label = 'Drag block',
  className,
  onClick,
}: NotebookBlockHandleProps) {
  return (
    <SortableItemHandle
      render={<button type="button" />}
      aria-label={label}
      onClick={onClick}
      className={cn(
        'rounded p-0.5 text-fg-muted transition-[opacity,background-color,color,scale] duration-150 ease-out hover:bg-surface-hover hover:text-fg active:scale-[.97] focus-visible:ring-2 focus-visible:ring-ring',

        'pointer-fine:opacity-0 pointer-fine:focus-visible:opacity-100 pointer-fine:group-hover:opacity-100',
        className,
      )}
    >
      <Icon name="move" size={14} />
    </SortableItemHandle>
  )
}

export interface NotebookBlockRowProps {
  itemId: string

  enabled: boolean

  row?: React.ComponentProps<'div'> & {
    [key: `data-${string}`]: string | number | boolean | null | undefined
  }

  frame: Omit<
    NotebookBlockProps,
    'children' | 'handle' | 'draggable' | 'onDragStart' | 'onDragEnd'
  >

  handle?: React.ReactNode
  children: React.ReactNode
}

export function NotebookBlockRow({
  itemId,
  enabled,
  row,
  frame,
  handle,
  children,
}: NotebookBlockRowProps) {
  const { className, ...rowProps } = row ?? {}

  return (
    <SortableItem
      value={itemId}
      disabled={!enabled}
      render={<div />}
      aria-disabled={undefined}
      aria-pressed={undefined}
      {...rowProps}
      className={cn(
        'scroll-mt-28 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring',

        handle && 'md:pl-7 print:pl-0 lg:pl-0',
        className,
      )}
    >
      <NotebookBlock {...frame} handle={handle}>
        {children}
      </NotebookBlock>
    </SortableItem>
  )
}
