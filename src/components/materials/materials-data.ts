import { useQuery } from '@tanstack/react-query'

import type { Tone } from '#/components/ui/status'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchReagentsCount,
  fetchReagentsPage,
  reagentAttention,
} from '#/lib/reagent-data'
import type { Reagent } from '#/lib/reagent-data'
import type { RegistryQuery } from '#/lib/registry'
import { formatDate, formatDay, formatMonth } from '#/lib/format-date'
import { statusWord } from '#/lib/status-words'
import { toneOf } from '#/lib/status-tone'

export interface MaterialListRow {
  uuid: string
  id: string
  name: string
  supplier: string
  lot: string
  stock: string
  location: string
  status: MaterialStatus
  attention?: MaterialStatus

  expiry: string | null
  tabs: string[]
  metadataVersion: number

  projectId: string | null

  ownerId: string
  updatedAt: string

  catalogNo: string | null
  received: string | null
  releasedBy: string | null
  releasedAt: string | null
  certificate: string | null

  initialQuantity: number | null
  unit: string | null

  expiryNote: string | null

  /** What the lot is, whatever its date: available, quarantined, consumed. */
  state: MaterialStatus

  /** Worth a colour in a list: past its date, or close to it. */
  expiryTone: 'bad' | 'warn' | null
}

const EMPTY_QUERY: RegistryQuery = {
  pageIndex: 0,
  pageSize: 200,

  sorting: [{ id: 'identifier', desc: true }],
  grouping: [],
  filters: [],
}

export interface MaterialStatus {
  readonly tone: Tone
  readonly label: string
}

interface MaterialStatusVocabulary {
  readonly [status: string]: MaterialStatus
}

const STATUS: MaterialStatusVocabulary = {
  available: { tone: toneOf('available'), label: 'Available' },
  reserved: { tone: toneOf('reserved'), label: 'Reserved' },
  consumed: { tone: toneOf('consumed'), label: 'Consumed' },
  quarantined: { tone: toneOf('quarantined'), label: 'Quarantine' },
  expired: { tone: toneOf('expired'), label: 'Expired' },
}

function lotStatus(
  reagent: Reagent,
  attention: ReturnType<typeof reagentAttention>,
): MaterialStatus {
  if (reagent.status === 'quarantined') return STATUS.quarantined
  const expiry = reagent.expiry ? new Date(reagent.expiry) : null

  if (reagent.status === 'expired' || attention.expired) {
    return expiry && !Number.isNaN(expiry.getTime())
      ? {
          tone: 'bad',
          label: `Expired ${formatDay(expiry, { timeZone: 'UTC' })}`,
        }
      : STATUS.expired
  }

  if (expiry && !Number.isNaN(expiry.getTime())) {
    if (attention.nearExpiry) {
      return {
        tone: 'warn',
        label: `Expires ${formatDay(expiry, { timeZone: 'UTC' })}`,
      }
    }

    return {
      tone: 'ok',
      label: `Expires ${formatMonth(expiry, { year: true, timeZone: 'UTC' })}`,
    }
  }

  return (
    STATUS[reagent.status] ?? {
      tone: 'none',
      label: statusWord(reagent.status),
    }
  )
}

function expiryNote(
  reagent: Reagent,
  attention: ReturnType<typeof reagentAttention>,
): string | null {
  if (!reagent.expiry) return null
  const date = new Date(reagent.expiry)

  if (Number.isNaN(date.getTime())) return null
  const days = attention.daysToExpiry

  if (attention.expired) {
    return days != null && days < 0
      ? `Expired ${formatDate(reagent.expiry, { timeZone: 'UTC' })} (${Math.abs(days)} days ago)`
      : `Expired ${formatDate(reagent.expiry, { timeZone: 'UTC' })}`
  }

  if (attention.nearExpiry && days != null) {
    return `Expires ${formatDate(reagent.expiry, { timeZone: 'UTC' })} (${days} ${days === 1 ? 'day' : 'days'})`
  }

  return null
}

export function toMaterialListRow(reagent: Reagent): MaterialListRow {
  const attention = reagentAttention(reagent)
  const status = lotStatus(reagent, attention)

  const expired = attention.expired || reagent.status === 'expired'
  const tabs: string[] = []

  if (reagent.archivedAt) tabs.push('archived')
  else if (reagent.status === 'quarantined') tabs.push('quarantine')
  else if (expired) tabs.push('expired')
  else tabs.push('instock')

  if (tabs.includes('instock') && attention.nearExpiry) tabs.push('expiring')

  return {
    uuid: reagent.id,
    id: reagent.identifier,
    name: reagent.title,
    ownerId: reagent.record.createdByUserId,
    updatedAt: reagent.updatedAt,
    supplier: reagent.supplier ?? '—',
    lot: reagent.lot ?? '—',
    stock:
      reagent.quantity != null
        ? `${reagent.quantity.toLocaleString('en-GB', { maximumFractionDigits: 2 })}${reagent.unit ? ` ${reagent.unit}` : ''}`
        : '—',
    location: reagent.storage ?? '—',
    status,
    catalogNo: reagent.catalogNo,
    received: reagent.received ?? null,
    releasedBy: reagent.releasedBy ?? null,
    releasedAt: reagent.releasedAt ?? null,
    certificate: reagent.certificate ?? null,
    initialQuantity: reagent.initialQuantity ?? null,
    unit: reagent.unit,
    expiryNote: expiryNote(reagent, attention),
    state: STATUS[reagent.status] ?? {
      tone: 'none',
      label: statusWord(reagent.status),
    },
    expiryTone: expired ? 'bad' : attention.nearExpiry ? 'warn' : null,
    attention:
      attention.kind === 'low_stock'
        ? { tone: 'warn', label: 'Low stock' }
        : attention.kind === 'near_expiry'
          ? { tone: 'warn', label: 'Near expiry' }
          : attention.kind === 'expired'
            ? { tone: 'bad', label: 'Expired' }
            : undefined,
    expiry: reagent.expiry ?? null,
    tabs,
    metadataVersion: reagent.metadataVersion,
    projectId: reagent.projectId,
  }
}

export const materialListQueryKeys = {
  page: ['ui-port', 'materials', 'page'] as const,
}

const REAGENT_PAGE_SIZE = 200

const ARCHIVED_QUERY: RegistryQuery = {
  ...EMPTY_QUERY,
  filters: [{ fieldId: 'status', operator: 'eq', values: ['archived'] }],
}

export function useArchivedReagentCount(
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: [...materialListQueryKeys.page, 'archived-count'],
    queryFn: () => fetchReagentsCount(client, ARCHIVED_QUERY),
    staleTime: 15_000,
  })
}

export function useReagentPage(
  client: DataClient = notebookDataClient,
  archived = false,
  enabled = true,
) {
  return useQuery({
    enabled,
    queryKey: archived
      ? [...materialListQueryKeys.page, 'archived']
      : materialListQueryKeys.page,
    queryFn: async () => {
      const rows: Reagent[] = []

      const query = archived ? ARCHIVED_QUERY : EMPTY_QUERY

      for (;;) {
        const page = await fetchReagentsPage(client, {
          ...query,
          pageIndex: Math.floor(rows.length / REAGENT_PAGE_SIZE),
          pageSize: REAGENT_PAGE_SIZE,
        })

        rows.push(...page)

        if (page.length < REAGENT_PAGE_SIZE) break
      }

      const total = await fetchReagentsCount(client, query)

      return { rows, total }
    },
    staleTime: 15_000,
  })
}
