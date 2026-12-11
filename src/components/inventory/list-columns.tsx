import type { RowData } from '@tanstack/react-table'

import { Person } from '#/components/ui/person'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { useWorkspaceMemberNames } from '#/components/projects/project-data'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import type { RegistryColumn } from './registry-grid-data'

export interface ListStatus {
  label: string
  tone: Tone
}

export function readableStatus(value: string): string {
  const spaced = value.replaceAll(/[_-]+/g, ' ').trim()

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function statusColumn<T extends RowData>(
  read: (row: T) => ListStatus | null | undefined,
): RegistryColumn<T> {
  return {
    id: 'status',
    header: t('common.filter.status'),
    size: 190,
    accessorFn: (row) => read(row)?.label ?? '',
    cell: ({ row }) => {
      const status = read(row.original)

      return status ? (
        <Status tone={status.tone}>{status.label}</Status>
      ) : (
        <span className="text-fg-muted">—</span>
      )
    },
  }
}

export function ownerColumn<T extends RowData>(
  read: (row: T) => string | null | undefined,
  names: ReadonlyMap<string, string> | ((userId: string) => string) | undefined,

  header: string = t('common.filter.owner'),
): RegistryColumn<T> {
  const nameOf = (row: T) => {
    const id = read(row)

    if (!id || !names) return ''

    return names instanceof Function ? names(id) : (names.get(id) ?? '')
  }

  return {
    id: 'owner',
    header,
    size: 140,
    meta: { hideWhenUniform: true },
    accessorFn: nameOf,
    cell: ({ row }) => {
      const name = nameOf(row.original)

      return name ? (
        <Person name={name} userId={read(row.original)} />
      ) : (
        <span className="text-fg-muted">—</span>
      )
    },
  }
}

export function useOwnerNames(): ReadonlyMap<string, string> | undefined {
  return useWorkspaceMemberNames().data
}

export function updatedColumn<T extends RowData>(
  read: (row: T) => string | null | undefined,
  header: string = t('common.filter.updated'),
): RegistryColumn<T> {
  return {
    id: 'updated',
    header,
    size: 124,
    meta: { hideWhenUniform: (row) => formatDate(read(row)) },
    accessorFn: (row) => read(row) ?? '',
    cell: ({ row }) => (
      <span className="text-fg-muted">{formatDate(read(row.original))}</span>
    ),
  }
}
