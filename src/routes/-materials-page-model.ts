import { now as appNow } from '#/lib/clock'
import { t } from '#/copy'
import {
  NO_PROJECT_ACCESS_BODY,
  noProjectAccessTitle,
} from '#/components/projects/project-access'
import type { MaterialListRow } from '#/components/materials/materials-data'
import type { Reagent } from '#/lib/reagent-data'
import type { ReagentOrder } from '#/lib/reagent-orders'
import { formatDate, formatDay } from '#/lib/format-date'

export const tabs = [
  'instock',
  'expiring',
  'quarantine',
  'expired',
  'archived',
  'orders',
  'spend',
] as const

export type MaterialTab = (typeof tabs)[number]

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A mutation failure is a caught throw, untyped by definition; Error supplies its message and anything else falls back.
export function failureMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function todayISO(): string {
  const now = appNow()
  const month = `${now.getMonth() + 1}`.padStart(2, '0')
  const day = `${now.getDate()}`.padStart(2, '0')

  return `${now.getFullYear()}-${month}-${day}`
}

export function dayLabel(iso: string | null): string {
  return formatDate(iso, { timeZone: 'UTC' })
}

export function shortDay(iso: string | null): string {
  return iso ? formatDay(iso, { timeZone: 'UTC' }) : ''
}

export function stockOfTotal(row: MaterialListRow): string {
  const unit = row.unit ? ` ${row.unit}` : ''
  const current = row.stock

  if (row.initialQuantity == null) return current

  const total = row.initialQuantity.toLocaleString('en-GB', {
    maximumFractionDigits: 2,
  })

  return `${current.replace(unit, '')} of ${total}${unit}`
}

export const NARROW_HIDE = {
  headerClassName: 'hide-in-narrow-pane',
  cellClassName: 'hide-in-narrow-pane',
}

export const tabLabel: Record<MaterialTab, string> = {
  instock: t('library.materials.page.inStock'),
  expiring: t('library.materials.page.expiringSoon'),
  quarantine: 'Quarantine',
  expired: 'Expired',
  archived: t('library.materials.page.archived'),
  orders: t('library.materials.orders.tab'),
  spend: t('spend.spendReport.tab'),
}

export function isMaterialInTab(
  row: MaterialListRow,
  tab: MaterialTab,
): boolean {
  return row.tabs.includes(tab)
}

export function sortReagentsByExpiry(reagents: readonly Reagent[]): Reagent[] {
  const byExpiry = (a: Reagent, b: Reagent) => {
    if (a.expiry === b.expiry) return 0

    if (a.expiry === null) return 1

    if (b.expiry === null) return -1

    return a.expiry.localeCompare(b.expiry)
  }

  return [...reagents].sort(byExpiry)
}

export function materialTabCounts({
  rows,
  orders,
  archivedCount,
}: {
  rows: readonly MaterialListRow[]
  orders: readonly ReagentOrder[]
  archivedCount: number
}) {
  return Object.fromEntries(
    tabs.map((item): [MaterialTab, number] => [
      item,
      item === 'orders'
        ? orders.filter(
            (order) =>
              order.status === 'requested' || order.status === 'ordered',
          ).length
        : item === 'spend'
          ? 0
          : item === 'archived'
            ? archivedCount
            : rows.filter((row) => isMaterialInTab(row, item)).length,
    ]),
  )
}

export function visibleMaterials({
  rows,
  tab,
  query,
}: {
  rows: readonly MaterialListRow[]
  tab: MaterialTab
  query: string
}): MaterialListRow[] {
  const q = query.trim().toLowerCase()

  return rows
    .filter((row) => isMaterialInTab(row, tab))
    .filter(
      (row) =>
        !q ||
        [row.id, row.name, row.supplier, row.lot, row.location].some((value) =>
          value.toLowerCase().includes(q),
        ),
    )
}

export function linkedMaterialTab({
  rows,
  selected,
  tab,
}: {
  rows: readonly MaterialListRow[]
  selected: string | undefined
  tab: MaterialTab
}): MaterialTab | undefined {
  const linked = selected
    ? rows.find((row) => row.uuid === selected)
    : undefined

  return linked && !isMaterialInTab(linked, tab)
    ? tabs.find((item) => isMaterialInTab(linked, item))
    : undefined
}

export function materialsTab({
  requested,
  canPlaceOrders,
}: {
  requested: MaterialTab | undefined
  canPlaceOrders: boolean
}): MaterialTab {
  return requested === 'spend' && !canPlaceOrders
    ? 'instock'
    : (requested ?? 'instock')
}

export function isMaterialPanelTab(tab: MaterialTab): boolean {
  return tab === 'orders' || tab === 'spend'
}

export type MaterialsEmptyAction = 'none' | 'clear' | 'back' | 'register'

export interface MaterialsEmptyCopy {
  icon: 'search' | 'box'
  title: string
  description: string
  action: MaterialsEmptyAction
}

export function materialsEmptyState({
  tab,
  query,
  searchTerm,
  hasProjectAccess,
}: {
  tab: MaterialTab

  query: boolean
  searchTerm: string | undefined
  hasProjectAccess: boolean | undefined
}): MaterialsEmptyCopy {
  const icon = query ? 'search' : 'box'

  if (hasProjectAccess === false) {
    return {
      icon,
      title: noProjectAccessTitle('materials'),
      description: NO_PROJECT_ACCESS_BODY,
      action: 'none',
    }
  }

  const title = query
    ? t('library.materials.page.noMaterialLotsMatch', { q: searchTerm ?? '' })
    : tab === 'instock'
      ? t('library.materials.page.noLotsInStock')
      : tab === 'archived'
        ? t('library.materials.page.noArchivedLots')
        : t('library.materials.page.noLots', {
            toLowerCase: tabLabel[tab].toLowerCase(),
          })

  const description = query
    ? t('library.materials.page.searchLooksAtIdMaterial')
    : tab === 'instock'
      ? t('library.materials.page.registerAMaterialLotTo')
      : tab === 'archived'
        ? t('library.materials.page.archivedStayHere')
        : t('library.materials.page.lotsAppearHereWhenTheir')

  return {
    icon,
    title,
    description,
    action: query ? 'clear' : tab !== 'instock' ? 'back' : 'register',
  }
}
