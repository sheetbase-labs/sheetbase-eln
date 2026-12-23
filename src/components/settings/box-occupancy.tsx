import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmPrompt } from '#/components/ui/confirm-prompt'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Skeleton } from '#/components/ui/skeleton'
import { toast } from '#/components/ui/sonner'
import { Tooltip } from '#/components/ui/tooltip'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { samplePath } from '#/lib/navigation'
import {
  fetchBoxPositions,
  positionKeys,
  removeSampleFromPosition,
  rowLetter,
  setPositionStatus,
} from '#/lib/storage-positions'
import type {
  PositionCell,
  SettablePositionStatus,
} from '#/lib/storage-positions'
import { cn } from '#/lib/utils'
import { Card } from '#/components/ui/card'

const STATUS_ITEMS: ReadonlyArray<{
  status: SettablePositionStatus
  label: 'markAvailable' | 'markQuarantined' | 'markMissing'
}> = [
  { status: 'available', label: 'markAvailable' },
  { status: 'quarantined', label: 'markQuarantined' },
  { status: 'missing', label: 'markMissing' },
]

function usePositionActions(boxId: string, client: DataClient) {
  const queryClient = useQueryClient()

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: positionKeys.box(boxId) })
    void queryClient.invalidateQueries({ queryKey: positionKeys.boxes })
    void queryClient.invalidateQueries({ queryKey: ['storage'] })
  }

  const failed = (e: Error) =>
    toast.error(
      e.message || t('settings.storageLocationsPanel.cell.couldNotChange'),
    )

  const status = useMutation({
    mutationFn: (input: {
      cell: PositionCell
      status: SettablePositionStatus
    }) =>
      setPositionStatus(client, {
        positionId: input.cell.id,
        status: input.status,
      }),
    onSuccess: (_, input) => {
      refresh()
      toast.success(
        t('settings.storageLocationsPanel.cell.statusDone', {
          label: input.cell.label,
          status: t(
            `settings.storageLocationsPanel.cell.statuses.${input.status}`,
          ),
        }),
      )
    },
    onError: failed,
  })

  const takeOut = useMutation({
    mutationFn: (cell: PositionCell) =>
      removeSampleFromPosition(client, { recordId: cell.occupant?.id ?? '' }),
    onSuccess: (_, cell) => {
      refresh()
      toast.success(
        t('settings.storageLocationsPanel.cell.takenOut', {
          identifier: cell.occupant?.identifier ?? '',
          label: cell.label,
        }),
      )
    },
    onError: failed,
  })

  return { status, takeOut }
}

export function BoxOccupancy({
  boxId,
  name,
  rows,
  cols,
  client,
  canManage = false,
}: {
  boxId: string
  name: string
  rows: number
  cols: number
  client: DataClient
  canManage?: boolean
}) {
  const actions = usePositionActions(boxId, client)

  const positions = useQuery({
    queryKey: [...positionKeys.box(boxId), 'settings'],
    queryFn: () => fetchBoxPositions(client, boxId),
  })

  if (positions.isPending) return <Skeleton className="h-32 w-full" />

  if (positions.isError) return null
  const cells = positions.data
  const held = cells.filter((cell) => cell.status === 'occupied').length

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-label font-medium text-fg">
        {t('settings.storageLocationsPanel.positions', {
          held,
          total: cells.length,
        })}
      </span>
      <Card
        tone="plain"
        padding="none"
        className="overflow-auto rounded-md p-2"
      >
        <div
          role="grid"
          aria-label={t('library.samples.positionPicker.gridAria', { name })}
          className="grid w-max gap-0.5"
          style={{ gridTemplateColumns: `1rem repeat(${cols}, 1.375rem)` }}
        >
          <span aria-hidden="true" />
          {Array.from({ length: cols }, (_, col) => (
            <span
              key={col}
              aria-hidden="true"
              className="num text-center text-micro text-fg-muted"
            >
              {col + 1}
            </span>
          ))}
          {Array.from({ length: rows }, (_, row) => (
            <Row
              key={row}
              row={row}
              cols={cols}
              cells={cells}
              canManage={canManage}
              actions={actions}
            />
          ))}
        </div>
      </Card>
    </div>
  )
}

type Actions = ReturnType<typeof usePositionActions>

function Row({
  row,
  cols,
  cells,
  canManage,
  actions,
}: {
  row: number
  cols: number
  cells: readonly PositionCell[]
  canManage: boolean
  actions: Actions
}) {
  return (
    <>
      <span
        aria-hidden="true"
        className="num flex items-center justify-center text-micro text-fg-muted"
      >
        {rowLetter(row)}
      </span>
      {Array.from({ length: cols }, (_, col) => {
        const cell = cells.find((c) => c.rowIndex === row && c.colIndex === col)

        if (!cell) return <span key={col} />

        return canManage ? (
          <ManagedCell key={col} cell={cell} actions={actions} />
        ) : (
          <ReadOnlyCell key={col} cell={cell} />
        )
      })}
    </>
  )
}

const CELL_BASE =
  'flex size-[22px] items-center justify-center rounded-sm border'

function cellTone(cell: PositionCell): string {
  if (cell.occupant) return 'border-border-strong bg-nav-selected text-fg'

  return cell.status === 'available'
    ? 'border-border bg-surface'
    : 'border-border-strong bg-surface-disabled'
}

function cellTip(cell: PositionCell): string {
  if (cell.occupant) {
    return `${cell.label}: ${cell.occupant.identifier}${cell.occupant.title ? ` · ${cell.occupant.title}` : ''}`
  }

  if (cell.status === 'available') {
    return `${cell.label}: ${t('library.samples.positionPicker.legendFree')}`
  }

  return `${cell.label}: ${
    cell.status === 'missing'
      ? t('library.samples.positionPicker.missing')
      : t('library.samples.positionPicker.setAside')
  }`
}

function CellMark({ cell }: { cell: PositionCell }) {
  if (cell.occupant) {
    return (
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
    )
  }

  return cell.status === 'available' ? null : (
    <span aria-hidden="true" className="text-micro leading-none text-fg-muted">
      {cell.status === 'missing' ? '?' : '–'}
    </span>
  )
}

function ReadOnlyCell({ cell }: { cell: PositionCell }) {
  if (cell.occupant) {
    return (
      <Tooltip content={cellTip(cell)}>
        <Link
          to={samplePath(cell.occupant.id)}
          aria-label={`${cell.label}: ${cell.occupant.identifier}`}
          className={cn(CELL_BASE, cellTone(cell))}
        >
          <CellMark cell={cell} />
        </Link>
      </Tooltip>
    )
  }

  return (
    <Tooltip content={cellTip(cell)}>
      <span
        role="img"
        aria-label={cell.label}
        className={cn(CELL_BASE, cellTone(cell))}
      >
        <CellMark cell={cell} />
      </span>
    </Tooltip>
  )
}

function ManagedCell({
  cell,
  actions,
}: {
  cell: PositionCell
  actions: Actions
}) {
  const [confirming, setConfirming] = useState(false)
  const occupant = cell.occupant

  return (
    <>
      <DropdownMenu>
        <Tooltip content={cellTip(cell)}>
          <DropdownMenuTrigger
            aria-label={t('settings.storageLocationsPanel.cell.menu', {
              label: cell.label,
            })}
            className={cn(
              CELL_BASE,
              cellTone(cell),
              'cursor-pointer hover:border-fg-muted focus-visible:outline-2',
            )}
          >
            <CellMark cell={cell} />
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="start" className="min-w-56">
          {occupant ? (
            <>
              <DropdownMenuLinkItem
                icon="arrowUpRight"
                render={<Link to={samplePath(occupant.id)} />}
              >
                {t('settings.storageLocationsPanel.cell.openSample', {
                  identifier: occupant.identifier,
                })}
              </DropdownMenuLinkItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem danger onClick={() => setConfirming(true)}>
                {t('settings.storageLocationsPanel.cell.takeOut', {
                  identifier: occupant.identifier,
                })}
              </DropdownMenuItem>
            </>
          ) : (
            STATUS_ITEMS.flatMap((item) =>
              item.status === cell.status
                ? []
                : [
                    <DropdownMenuItem
                      key={item.status}
                      onClick={() =>
                        actions.status.mutate({ cell, status: item.status })
                      }
                    >
                      {t(`settings.storageLocationsPanel.cell.${item.label}`)}
                    </DropdownMenuItem>,
                  ],
            )
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {confirming && occupant ? (
        <ConfirmPrompt
          message={t('settings.storageLocationsPanel.cell.takeOutTitle', {
            identifier: occupant.identifier,
            label: cell.label,
          })}
          confirmLabel={t('settings.storageLocationsPanel.cell.takeOutConfirm')}
          onConfirm={() => {
            setConfirming(false)
            actions.takeOut.mutate(cell)
          }}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </>
  )
}
