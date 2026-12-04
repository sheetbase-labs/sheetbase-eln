import { useSyncExternalStore } from 'react'

import { t } from '#/copy'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { BoardButton } from '#/features/pipelines/board/board'
import './sheet-board.css'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { cn } from '#/lib/utils'

const PHONE_TOOLBAR_QUERY = '(max-width: 640px)'

function phoneQuery(): MediaQueryList | null {
  return 'matchMedia' in globalThis
    ? globalThis.matchMedia(PHONE_TOOLBAR_QUERY)
    : null
}

function subscribePhone(onChange: () => void): () => void {
  const query = phoneQuery()

  if (!query) return () => {}

  query.addEventListener('change', onChange)

  return () => query.removeEventListener('change', onChange)
}

export function usePhoneToolbar(): boolean {
  return useSyncExternalStore(
    subscribePhone,
    () => phoneQuery()?.matches ?? false,
    () => false,
  )
}

export type SheetSaveState = 'saved' | 'saving' | 'failed' | 'read-only'

export function SheetSaveStatus({
  state,
  detail,
}: {
  state: SheetSaveState | null

  detail?: string
}) {
  if (!state) return null

  const label = {
    saved: t('notebook.sheetToolbar.saved'),
    saving: t('notebook.sheetToolbar.saving'),
    failed: t('notebook.sheetToolbar.saveFailed'),
    'read-only': t('notebook.sheetToolbar.readOnly'),
  }[state]

  return (
    <span
      role="status"
      aria-live="polite"
      title={state === 'failed' ? detail : label}
      data-save-state={state}
      className={cn('tx-sv', state === 'failed' && 'is-bad')}
    >
      {state === 'saved' ? (
        <Icon
          name="check"
          size={13}
          aria-hidden="true"
          className="text-success"
        />
      ) : state === 'failed' ? (
        <Icon name="warn" size={13} aria-hidden="true" />
      ) : state === 'read-only' ? (
        <Icon name="lock" size={13} aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className="size-1.5 animate-pulse rounded-full bg-fg-muted"
        />
      )}
      {/* A narrow toolbar keeps the mark; the words stay for screen readers. */}
      <span className="@max-[56rem]:sr-only">{label}</span>
    </span>
  )
}

export function SheetToolbarRule() {
  return <span aria-hidden="true" className="tx-vr" />
}

export function SheetToolbarSwitch({
  on,
  label,
  title,
  onChange,
}: {
  on: boolean
  label: string
  title?: string
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      title={title}
      onClick={() => onChange(!on)}
      className={cn('tx-sw', on && 'on')}
    >
      <i aria-hidden="true" />
      {label}
    </button>
  )
}

export interface SheetMoreItem {
  id: string
  label: string
  icon?: IconName
  disabled?: boolean
  onSelect: () => void
}

export function SheetMoreMenu({
  groups,
}: {
  groups: ReadonlyArray<{
    id: string
    label?: string
    items: readonly SheetMoreItem[]
  }>
}) {
  const shown = groups.filter((group) => group.items.length > 0)

  if (shown.length === 0) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <BoardButton
            size="sm"
            iconOnly
            icon="more"
            aria-label={t('notebook.sheetToolbar.moreTools')}
            title={t('notebook.sheetToolbar.moreTools')}
          />
        }
      >
        <span className="sr-only">{t('notebook.sheetToolbar.more')}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {shown.map((group, index) => (
          <DropdownMenuGroup key={group.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            {group.label ? (
              <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            ) : null}
            {group.items.map((item) => (
              <DropdownMenuItem
                key={item.id}
                icon={item.icon}
                disabled={item.disabled}
                onClick={item.onSelect}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
