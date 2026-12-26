'use client'

import { FavouriteMenuItem } from '#/components/favourites/favourite-menu-item'
import { FavouriteToggle } from '#/components/favourites/favourite-toggle'
import type { DataClient } from '#/lib/data-client'
import type { FavouriteObjectKind } from '#/lib/favourites'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { FollowToggle } from '#/components/follow/follow-toggle'
import type { Crumb } from '#/components/ui/breadcrumb'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Inspector, PageHeader } from '#/components/ui/layout'
import { useState } from 'react'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import type { TabsProps } from '#/components/ui/tabs'
import { toast } from '#/components/ui/sonner'
import { useFollowState } from '#/lib/follows'
import type { FollowKind } from '#/lib/follows'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

import {
  PluginActionHost,
  PluginRecordMenuItems,
  usePluginRecordActions,
} from '#/components/extensions/plugin-places'
import type { PluginValueBag } from '#/lib/extensions/plugin-values'

import { PaneHeaderSlot } from './pane-header-slot'
import { RecordAliasContext } from './record-alias-context'
import { AddAliasDialog, AddAliasMenuItem } from './record-aliases'

export interface RecordFact {
  label: string

  /** Shown in place of the label, as a quiet marker before the value. */
  icon?: IconName
  value: React.ReactNode

  mono?: boolean
}

export const RECORD_FACT_LIMIT = 3

export interface RecordPageProps {
  recordId: string | null | undefined
  followKind?: FollowKind
  trail: readonly Crumb[]
  title: React.ReactNode
  paneTitle?: string
  identifier: string
  status?: { tone: Tone; label: React.ReactNode }

  statusSlot?: React.ReactNode

  facts?: readonly RecordFact[]

  marks?: React.ReactNode

  actions?: React.ReactNode

  /** Bookmarks the page: beside the actions, or in the menu on a phone. */
  favourite?: {
    kind: FavouriteObjectKind
    objectId: string | null | undefined
    client?: DataClient
  }

  more?: React.ReactNode

  moreLabel?: string

  stateLine?: React.ReactNode
  /** Left out on a page with one view: a lone tab says nothing. */
  tabs?: TabsProps

  side?: React.ReactNode
  sideLabel?: string

  /** For a page that opens the side panel itself, as a sheet on a narrow pane. */
  sideOpen?: boolean
  onSideOpenChange?: (open: boolean) => void
  /** The side panel is `InspectorTabs`, which bring their own padding. */
  sideTabbed?: boolean
  /** Stays in view where the side panel, which people add from, is hidden. */
  sideAddButton?: React.ComponentProps<typeof Inspector>['addButton']

  /** Full-width actions leave a phone no room for the details button too. */
  detailsInPhoneMenu?: boolean

  /** A records-table row: a name is added in the menu and shown in the side panel. */
  aliasRecordId?: string

  overlays?: React.ReactNode

  flush?: boolean

  fill?: boolean

  compact?: boolean

  aboveTabs?: React.ReactNode

  actionsOwnMenu?: boolean

  /** The record this page is about, so plugin buttons can join the ⋯ menu. */
  pluginRecord?: PluginValueBag
  children: React.ReactNode
}

function withoutZeroCounts(tabs: TabsProps): TabsProps {
  const hide = <Item extends { count?: React.ReactNode }>(item: Item): Item =>
    item.count === 0 ? { ...item, count: undefined } : item

  return tabs.mode === 'url'
    ? { ...tabs, items: tabs.items.map(hide) }
    : { ...tabs, items: tabs.items.map(hide) }
}

export function RecordPage(props: RecordPageProps) {
  if (!props.pluginRecord) return <RecordPageBody {...props} />

  return (
    <PluginActionHost record={props.pluginRecord}>
      <RecordPageBody {...props} />
    </PluginActionHost>
  )
}

function RecordPageBody({
  recordId,
  followKind = 'record',
  trail,
  title,
  paneTitle,
  identifier,
  status,
  statusSlot,
  facts = [],
  marks,
  actions,
  favourite,
  more,
  moreLabel,
  stateLine,
  tabs,
  side,
  sideLabel,
  sideOpen: pageSideOpen,
  onSideOpenChange,
  sideTabbed = false,
  sideAddButton,
  detailsInPhoneMenu = false,
  aliasRecordId,
  overlays,
  flush = false,
  fill = false,
  compact = false,
  aboveTabs,
  actionsOwnMenu = false,
  children,
}: RecordPageProps) {
  const [ownSideOpen, setOwnSideOpen] = useState(false)
  const sideOpen = pageSideOpen ?? ownSideOpen

  const setSideOpen = (open: boolean) => {
    setOwnSideOpen(open)
    onSideOpenChange?.(open)
  }

  const [naming, setNaming] = useState(false)
  const sideName = sideLabel ?? t('notebook.recordPage.sidePanel')

  // Details opens from More only on a page that has a More menu; any other
  // page keeps the Details button beside its actions.
  const detailsInMore =
    Boolean(side) && !actionsOwnMenu && Boolean(more || recordId)

  const menu = aliasRecordId ? (
    <>
      {more}
      <AddAliasMenuItem onOpen={() => setNaming(true)} />
    </>
  ) : (
    more
  )

  return (
    <div data-record-page className="flex min-w-0 flex-1 flex-col">
      <PaneHeaderSlot>
        <FollowToggle kind={followKind} objectId={recordId} appearance="pane" />
      </PaneHeaderSlot>
      <PageHeader
        trail={trail}
        title={title}
        paneTitle={paneTitle}
        wrapTitle
        compact={compact}
        meta={
          <RecordMeta
            identifier={identifier}
            status={status}
            statusSlot={statusSlot}
            facts={facts}
            marks={marks}
          />
        }
        actions={
          actionsOwnMenu ? (
            actions
          ) : (
            <RecordActions
              onDetails={detailsInMore ? () => setSideOpen(true) : undefined}
              detailsLabel={sideName}
              detailsInPhoneMenu={detailsInPhoneMenu}
              actions={actions}
              favourite={favourite}
              more={menu}
              moreLabel={moreLabel}
              followKind={followKind}
              recordId={recordId}
            />
          )
        }
        notice={stateLine}
        tabs={headerTabs(aboveTabs, tabs)}
      />
      <div className="flex min-h-0 flex-1">
        <div
          data-record-page-body
          className={cn(
            'flex min-w-0 flex-1',
            fill ? 'min-h-0' : 'flex-col overflow-auto',
            !flush && !fill && 'gap-6 px-4 py-5 md:px-6',
          )}
        >
          {children}
        </div>
        {side ? (
          <Inspector
            aria-label={sideName}
            label={sideName}
            width={300}
            flush={sideTabbed}
            open={detailsInMore ? sideOpen : undefined}
            onOpenChange={setSideOpen}
            addButton={sideAddButton}
          >
            <RecordAliasContext value={aliasRecordId}>
              {side}
            </RecordAliasContext>
          </Inspector>
        ) : null}
      </div>
      {aliasRecordId ? (
        <AddAliasDialog
          recordId={aliasRecordId}
          open={naming}
          onOpenChange={setNaming}
        />
      ) : null}
      {overlays}
    </div>
  )
}

function headerTabs(
  aboveTabs: React.ReactNode,
  tabs: TabsProps | undefined,
): React.ReactNode {
  const row = tabs ? <Tabs {...withoutZeroCounts(tabs)} /> : undefined

  if (!aboveTabs) return row

  return (
    <div className="flex flex-col gap-1.5">
      {aboveTabs}
      {row}
    </div>
  )
}

function RecordMeta({
  identifier,
  status,
  statusSlot,
  facts,
  marks,
}: {
  identifier: string
  status?: RecordPageProps['status']
  statusSlot?: React.ReactNode
  facts: readonly RecordFact[]
  marks?: React.ReactNode
}) {
  return (
    <>
      <span className="font-mono text-fg" data-record-id>
        {identifier}
      </span>
      {statusSlot ??
        (status ? <Status tone={status.tone}>{status.label}</Status> : null)}
      {facts.slice(0, RECORD_FACT_LIMIT).map((fact) => (
        <span
          key={fact.label}
          data-record-fact
          className={cn(
            'min-w-0',
            fact.icon && 'inline-flex items-center gap-1',
          )}
          title={fact.icon ? fact.label : undefined}
        >
          {fact.icon ? <Icon name={fact.icon} size={12} /> : `${fact.label} `}
          <span
            className={cn(
              'font-medium text-fg',
              fact.mono && 'font-mono tabular-nums',
            )}
          >
            {fact.value}
          </span>
        </span>
      ))}
      {marks}
    </>
  )
}

function PhoneDetailsButton({
  label,
  onOpen,
}: {
  label: string
  onOpen?: () => void
}) {
  if (!onOpen) return null

  return (
    <Button
      variant="secondary"
      icon="info"
      className="md:hidden"
      aria-label={label}
      title={label}
      onClick={onOpen}
    />
  )
}

function DetailsMenuItem({
  label,
  onOpen,
  onPhone,
}: {
  label: string
  onOpen?: () => void
  onPhone: boolean
}) {
  if (!onOpen) return null

  return (
    <DropdownMenuItem
      icon="info"
      className={onPhone ? undefined : 'max-md:hidden'}
      onClick={onOpen}
    >
      {label}
    </DropdownMenuItem>
  )
}

function RecordActions({
  actions,
  favourite,
  more,
  moreLabel,
  followKind,
  recordId,
  onDetails,
  detailsLabel,
  detailsInPhoneMenu,
}: {
  actions?: React.ReactNode
  favourite?: RecordPageProps['favourite']
  more?: React.ReactNode
  moreLabel?: string
  followKind: FollowKind
  recordId: string | null | undefined
  onDetails?: () => void
  detailsLabel: string
  detailsInPhoneMenu: boolean
}) {
  // The details panel is a side column on a wide pane. On a narrow one it opens
  // from More, so a cramped title row is not given one more button.
  const [asideHidden, setAsideHidden] = useState(false)
  const fromPlugins = usePluginRecordActions().length > 0

  if (!more && !recordId && !onDetails && !fromPlugins && !favourite?.objectId)
    return <>{actions}</>

  return (
    <>
      {favourite ? (
        <FavouriteToggle {...favourite} className="max-md:hidden" />
      ) : null}
      {actions}
      {detailsInPhoneMenu ? null : (
        <PhoneDetailsButton label={detailsLabel} onOpen={onDetails} />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="secondary"
              aria-label={moreLabel ?? t('notebook.recordPage.moreActions')}
              title={moreLabel ?? t('notebook.recordPage.moreActions')}
              icon="more"
              data-page-menu

              className={
                more || onDetails || fromPlugins ? undefined : 'md:hidden'
              }
              onClick={(event) => {
                const aside = event.currentTarget
                  .closest('[data-record-page]')
                  ?.querySelector('[data-local-inspector]')

                setAsideHidden(
                  aside !== null &&
                    aside !== undefined &&
                    getComputedStyle(aside).display === 'none',
                )
              }}
            />
          }
        />
        <DropdownMenuContent align="end" className="min-w-[200px]">
          <DetailsMenuItem
            label={detailsLabel}
            onOpen={asideHidden ? onDetails : undefined}
            onPhone={detailsInPhoneMenu}
          />
          {more}
          <PluginRecordMenuItems />
          {favourite ? <FavouriteMenuItem {...favourite} /> : null}
          <FollowMenuItem kind={followKind} objectId={recordId} />
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

export function FollowMenuItem({
  kind,
  objectId,
}: {
  kind: FollowKind
  objectId: string | null | undefined
}) {
  const { following, ready, pending, setFollowing } = useFollowState(
    kind,
    objectId,
  )

  if (!objectId) return null

  return (
    <DropdownMenuItem
      icon="bell"
      className="md:hidden"
      disabled={pending || !ready}
      onClick={() => {
        const next = !following
        setFollowing(next)
        toast(
          next
            ? t('account.follow.followedToast')
            : t('account.follow.unfollowedToast'),
        )
      }}
    >
      {following ? t('account.follow.unfollow') : t('account.follow.follow')}
    </DropdownMenuItem>
  )
}
