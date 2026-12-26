import { t } from '#/copy'
import * as React from 'react'

import { cn } from '#/lib/utils'
import { IconButton } from '#/components/ui/icon-button'
import { Skeleton } from '#/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Icon } from '#/components/icons'
import { SectionHeading } from '#/components/ui/section-heading'
import { Input } from '#/components/ui/input'
import { Button } from '#/components/ui/button'

export type NotebookBlockState =
  | 'default'
  | 'selected'
  | 'editing'
  | 'dragging'
  | 'invalid'
  | 'locked'
  | 'loading'
  | 'read-only'

export interface NotebookBlockProps {
  label: string

  title?: string

  onTitleChange?: (title: string) => void
  children: React.ReactNode
  state?: NotebookBlockState

  draggable?: boolean

  handle?: React.ReactNode

  onDragStart?: (event: React.DragEvent<HTMLButtonElement>) => void

  onDragEnd?: (event: React.DragEvent<HTMLButtonElement>) => void

  actions?: React.ReactNode

  menuItems?: {
    id: string
    label: string
    onSelect?: () => void
    disabled?: boolean
    separatorAfter?: boolean

    movesSelection?: boolean
  }[]

  menuExtra?: React.ReactNode
  className?: string

  ariaLabel?: string

  continuous?: boolean

  toolbarInGutter?: boolean
}

const stateRing: Record<NotebookBlockState, string> = {
  default: 'bg-transparent',
  selected: 'bg-transparent',
  editing: 'bg-transparent',
  dragging: 'bg-surface opacity-60 shadow-sm ring-1 ring-inset ring-ring/50',
  invalid: 'ring-1 ring-inset ring-destructive/60',
  locked: 'bg-surface-muted/20',
  loading: 'bg-transparent',
  'read-only': 'bg-transparent',
}

function blockPadding(continuous: boolean, readOnly: boolean): string {
  if (continuous) return 'py-0'

  return cn(
    readOnly ? 'py-2' : 'py-1',
    'transition-[background-color,box-shadow]',
  )
}

export function NotebookBlock({
  label,
  title,
  onTitleChange,
  children,
  state = 'default',
  draggable = false,
  handle,
  onDragStart,
  onDragEnd,
  actions,
  menuItems,
  menuExtra,
  className,
  ariaLabel,
  continuous = false,
  toolbarInGutter = false,
}: NotebookBlockProps) {
  const locked = state === 'locked'
  const readOnly = state === 'read-only' || locked
  const invalid = state === 'invalid'
  const loading = state === 'loading'
  const hasMenu = (!!menuItems && menuItems.length > 0) || menuExtra != null
  const [menuOpen, setMenuOpen] = React.useState(false)

  return (
    <div
      className={cn(
        'group relative',

        blockPadding(continuous, readOnly),
        !continuous && stateRing[state],
        className,
      )}
      aria-label={ariaLabel}
      data-block-type={label}
      data-state={state}
      data-continuous={continuous || undefined}
    >
      {/* Left-margin grip handle, rendered at every width.
          It is the row's single drag control: a pointer or touch drag starts
          here through the sortable item's listeners, and the keyboard sensor
          lifts it from the same element. Below `lg` the row carries this gutter
          itself (`NotebookBlockRow`'s leading padding), because the page margin
          there is not wide enough to hold it.
          Clicking the grip opens the block actions menu; dragging it reorders
          the block. A pointer drag leaves no click behind, because the sortable
          item's sensor stops it once the drag is under way, so the two
          interactions do not conflict. Positioned in the negative left margin so
          it doesn't indent the content, and it joins the print-hide set with the
          rest of the row's chrome. */}
      <BlockGrip
        handle={handle}
        draggable={draggable}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={() => {
          if (hasMenu) setMenuOpen(true)
        }}
      />

      {/* Right-edge hover toolbar — no overlap with content */}
      <div
        data-slot="block-toolbar"
        data-print-hide
        className={cn(
          'pointer-events-none absolute z-10 flex items-center gap-1',
          toolbarInGutter
            ? '-left-6 top-8 w-5 justify-center'
            : 'top-1 right-1',
        )}
      >
        <div
          className={cn(
            'pointer-events-auto flex items-center gap-1',
            toolbarInGutter && 'flex-col',
          )}
        >
          {actions}
          {locked ? (
            <Icon
              name="lock"
              size={14}
              className="text-fg-muted"
              aria-label={t('notebook.notebookBlock.blockLockedAriaLabel')}
            />
          ) : null}
          {invalid ? (
            <Icon
              name="warn"
              size={14}
              className="text-danger-text"
              aria-label={t('notebook.notebookBlock.blockHasErrorsAriaLabel')}
            />
          ) : null}
          {hasMenu ? (
            <BlockActionsMenu
              open={menuOpen}
              onOpenChange={setMenuOpen}
              menuExtra={menuExtra}
              menuItems={menuItems}
              readOnly={readOnly}
            />
          ) : null}
        </div>
      </div>

      {continuous ? null : (
        <NotebookBlockTitle
          title={title}
          editing={state === 'editing'}
          onTitleChange={onTitleChange}
        />
      )}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-live="polite">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : (
        <div className={cn(readOnly && 'select-none')}>{children}</div>
      )}
    </div>
  )
}

function BlockGrip({
  handle,
  draggable,
  onDragStart,
  onDragEnd,
  onClick,
}: Pick<
  NotebookBlockProps,
  'handle' | 'draggable' | 'onDragStart' | 'onDragEnd'
> & {
  onClick: () => void
}) {
  if (!handle && !draggable) return null

  const grip = React.isValidElement<{
    onClick?: React.MouseEventHandler
  }>(handle) ? (
    React.cloneElement(handle, {
      onClick: (event: React.MouseEvent) => {
        handle.props.onClick?.(event)
        onClick()
      },
    })
  ) : (
    <Button
      variant="quiet"
      size="icon"
      type="button"
      aria-label={t('notebook.notebookBlock.ariaLabel')}
      draggable
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      className="size-auto cursor-grab rounded-sm p-0.5 text-fg-muted opacity-0 transition-[opacity,background-color,color,scale] hover:text-fg focus-visible:opacity-100 group-hover:opacity-100 active:cursor-grabbing max-md:size-auto"
    >
      <Icon name="move" size={14} />
    </Button>
  )

  return (
    <div
      data-print-hide
      className="absolute -left-6 top-2 flex w-5 items-center justify-center max-md:left-auto max-md:right-1 max-md:top-1.5 max-md:opacity-0 max-md:group-focus-within:opacity-100 max-md:group-hover:opacity-100"
    >
      {grip}
    </div>
  )
}

function BlockActionsMenu({
  open,
  onOpenChange,
  menuExtra,
  menuItems,
  readOnly,
}: Pick<NotebookBlockProps, 'menuExtra' | 'menuItems'> & {
  open: boolean
  onOpenChange: (open: boolean) => void
  readOnly: boolean
}) {
  const selectionMovedRef = React.useRef(false)

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next) selectionMovedRef.current = false
        onOpenChange(next)
      }}
    >
      <DropdownMenuTrigger
        render={
          <IconButton
            variant="quiet"
            label={t('notebook.notebookBlock.blockActionsAriaLabel')}
            className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
            icon="more"
          />
        }
      />
      <DropdownMenuContent
        align="end"
        finalFocus={() => !selectionMovedRef.current}
      >
        {menuItems?.map((item) => (
          <React.Fragment key={item.id}>
            <DropdownMenuItem
              onClick={() => {
                if (item.movesSelection) selectionMovedRef.current = true
                item.onSelect?.()
              }}
              disabled={item.disabled || readOnly}
            >
              {item.label}
            </DropdownMenuItem>
            {item.separatorAfter ? <DropdownMenuSeparator /> : null}
          </React.Fragment>
        ))}
        {menuExtra}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NotebookBlockTitle({
  title,
  editing,
  onTitleChange,
}: Pick<NotebookBlockProps, 'title' | 'onTitleChange'> & {
  editing: boolean
}) {
  const [titleDraft, setTitleDraft] = React.useState(title ?? '')
  const titleInputRef = React.useRef<HTMLInputElement>(null)
  const [sourceTitle, setSourceTitle] = React.useState(title)

  if (sourceTitle !== title) {
    setSourceTitle(title)
    setTitleDraft(title ?? '')
  }

  if (!editing || !onTitleChange)
    return title ? (
      <SectionHeading as="h3" level="group" className="mb-1">
        {title}
      </SectionHeading>
    ) : null

  return (
    <Input
      ref={titleInputRef}
      type="text"
      value={titleDraft}
      onChange={(e) => setTitleDraft(e.target.value)}
      onBlur={() => {
        const trimmed = titleDraft.trim()

        if (!trimmed) setTitleDraft(title ?? '')
        else if (trimmed !== title) onTitleChange(trimmed)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          titleInputRef.current?.blur()
        }
      }}
      placeholder={t('common.states.untitled')}
      className="mb-1 h-auto rounded-none border-0 bg-transparent p-0 pr-20 font-display text-prose font-semibold focus-visible:outline-none placeholder:text-fg-muted/40"
    />
  )
}
