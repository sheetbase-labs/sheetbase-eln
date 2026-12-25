import { useMemo } from 'react'

import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { HazardPictograms } from '#/components/materials/material-safety'
import { rightAligned } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import type { MaterialListRow } from '#/components/materials/materials-data'
import { useAddedFieldListColumns } from '#/components/models/added-fields'
import { withAddedColumns } from '#/components/models/added-field-columns'
import type { MaterialSafety } from '#/lib/material-safety'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'
import {
  ownerColumn,
  statusColumn,
  updatedColumn,
  useOwnerNames,
} from '#/components/inventory/list-columns'

import { NARROW_HIDE } from './-materials-page-model'

/** A lot's date is only coloured once it is close or past. */
export function Expires({ lot }: { lot: MaterialListRow }) {
  if (!lot.expiry) return <span className="text-fg-muted">—</span>

  const day = formatDate(lot.expiry, { timeZone: 'UTC' })

  const words = (
    <>
      <span className="md:hidden">{t('library.materials.page.expires')} </span>
      {day}
    </>
  )

  return lot.expiryTone ? (
    <Status tone={lot.expiryTone}>{words}</Status>
  ) : (
    <span className="text-fg-muted">{words}</span>
  )
}

function baseMaterialColumns(
  safetyMap: Map<string, MaterialSafety> | undefined,
  owners: ReadonlyMap<string, string> | undefined,
): RegistryColumn<MaterialListRow>[] {
  return [
    {
      id: 'identifier',
      header: 'ID',
      accessorFn: (m) => m.id,
      enableHiding: false,
      cell: ({ row }) => (
        <ObjectLink
          kind="material"
          id={row.original.uuid}
          identifier={row.original.id}
        />
      ),
    },
    {
      id: 'material',
      header: 'Material',
      accessorFn: (m) => m.name,
      size: 220,
      cell: ({ row }) => (
        <span title={row.original.name}>{row.original.name}</span>
      ),
    },
    {
      id: 'supplier',
      header: 'Supplier',
      accessorFn: (m) => m.supplier,
    },
    { id: 'lot', header: 'Lot', accessorFn: (m) => m.lot },
    {
      id: 'stock',
      header: 'Stock',
      accessorFn: (m) => m.stock,
      enableSorting: false,
      meta: rightAligned<MaterialListRow>().meta,
    },
    {
      id: 'location',
      header: 'Location',
      accessorFn: (m) => m.location,
      size: 180,
      cell: ({ row }) => (
        <span title={row.original.location}>{row.original.location}</span>
      ),
    },
    {
      id: 'hazards',
      header: t('safety.badge.column'),
      enableSorting: false,
      meta: NARROW_HIDE,
      cell: ({ row }) => (
        <HazardPictograms
          pictograms={safetyMap?.get(row.original.uuid)?.pictograms ?? []}
          size={20}
        />
      ),
    },
    {
      id: 'expiry',
      header: t('library.materials.page.expires'),
      size: 150,
      accessorFn: (m) => m.expiry ?? undefined,
      cell: ({ row }) => <Expires lot={row.original} />,
      meta: { exportValue: (m: MaterialListRow) => m.expiry ?? '' },
    },
    {
      ...statusColumn<MaterialListRow>((m) => m.state),
      meta: { hideWhenUniform: true },
    },
    ownerColumn((m) => m.ownerId, owners),
    updatedColumn((m) => m.updatedAt),
  ]
}

export function useMaterialColumns(
  safetyMap: Map<string, MaterialSafety> | undefined,
): RegistryColumn<MaterialListRow>[] {
  const addedColumns = useAddedFieldListColumns<MaterialListRow>(
    'material',
    'uuid',
  )

  const owners = useOwnerNames()

  const baseColumns = useMemo(
    () => baseMaterialColumns(safetyMap, owners),
    [safetyMap, owners],
  )

  return useMemo(
    () => withAddedColumns(baseColumns, addedColumns),
    [baseColumns, addedColumns],
  )
}
