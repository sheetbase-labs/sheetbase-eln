import * as React from 'react'
import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { cn } from '#/lib/utils'
import { parseWellCode, rowLabel } from '#/lib/plate-map'

export interface PlateWell {
  row: number

  col: number

  value?: number | null

  label?: string

  wellCode?: string

  roleClass?: string

  displayLabel?: string
}

export interface PlateMapBand {
  from: number

  to: number
  label: string
  className: string
}

export interface PlateMapRoleLegendEntry {
  label: string
  className: string
}

export interface PlateMapProps {
  wells: PlateWell[]
  rows?: number
  cols?: number
  bands?: PlateMapBand[]

  selectedIndex?: number
  onSelect?: (index: number) => void

  selectedWellCode?: string | null

  onSelectWellCode?: (wellCode: string) => void
  compact?: boolean

  ariaLabel?: string
  className?: string

  roleLegend?: PlateMapRoleLegendEntry[]

  readOnly?: boolean

  selectable?: boolean

  windowed?: boolean | 'auto'

  rowsPerWindow?: number
}

export const LARGE_PLATE_CELL_THRESHOLD = 384

const DEFAULT_BANDS: PlateMapBand[] = [
  {
    from: 0,
    to: 0,
    label: t('data.plateMap.empty'),
    className: 'bg-surface-muted',
  },
  {
    from: 0.0001,
    to: 0.25,
    label: t('data.plateMap.low'),
    className: 'bg-info/20',
  },
  {
    from: 0.25,
    to: 0.5,
    label: t('data.plateMap.midLow'),
    className: 'bg-info/40',
  },
  {
    from: 0.5,
    to: 0.75,
    label: t('data.plateMap.midHigh'),
    className: 'bg-info/60',
  },
  {
    from: 0.75,
    to: 1.0001,
    label: t('data.plateMap.high'),
    className: 'bg-primary',
  },
]

function bandFor(
  value: number | null | undefined,
  bands: PlateMapBand[],
): string {
  if (value === null || value === undefined) return 'bg-surface-muted/60'
  const band = bands.find((b) => value >= b.from && value <= b.to)

  return band ? band.className : 'bg-muted-foreground/10'
}

function wellCodeForRowCol(r: number, c: number): string {
  return `${rowLabel(r)}${c + 1}`
}

export function PlateMap({
  wells,
  rows = 8,
  cols = 12,
  bands = DEFAULT_BANDS,
  selectedIndex,
  onSelect,
  selectedWellCode,
  onSelectWellCode,
  compact = false,
  ariaLabel = t('data.plateMap.microplate'),
  className,
  roleLegend,
  readOnly = false,
  selectable = false,
  windowed = 'auto',
  rowsPerWindow = 8,
}: PlateMapProps) {
  const gridRef = React.useRef<HTMLDivElement>(null)
  const interactive = !readOnly || selectable

  const wellByCell = React.useMemo(() => {
    const map = new Map<string, { well: PlateWell; index: number }>()
    wells.forEach((well, index) => {
      map.set(`${well.row}:${well.col}`, { well, index })
    })

    return map
  }, [wells])

  const windowing =
    windowed === true ||
    (windowed === 'auto' && rows * cols > LARGE_PLATE_CELL_THRESHOLD)

  const windowCount = Math.max(1, Math.ceil(rows / Math.max(1, rowsPerWindow)))
  const [windowIndex, setWindowIndex] = React.useState(0)
  const safeWindowIndex = Math.min(windowIndex, windowCount - 1)
  const windowStartRow = windowing ? safeWindowIndex * rowsPerWindow : 0

  const windowEndRow = windowing
    ? Math.min(rows, windowStartRow + rowsPerWindow)
    : rows

  React.useEffect(() => {
    if (!windowing || !selectedWellCode) return
    const parsed = parseWellCode(selectedWellCode)

    if (!parsed || parsed.row < 0 || parsed.row >= rows) return
    const target = Math.floor(parsed.row / rowsPerWindow)

    if (target !== safeWindowIndex) setWindowIndex(target)
  }, [windowing, selectedWellCode, rows, rowsPerWindow, safeWindowIndex])

  function handleSelect(r: number, c: number) {
    if (!interactive) return
    const cell = wellByCell.get(`${r}:${c}`)
    const code = wellCodeForRowCol(r, c)

    if (onSelectWellCode) {
      onSelectWellCode(code)
    }

    if (onSelect && cell?.index !== undefined) {
      onSelect(cell.index)
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!interactive) return
    const focused = document.activeElement

    if (!(focused instanceof HTMLButtonElement) || !focused.dataset.cell) return

    const [r, c] = focused.dataset.cell.split(':').map(Number)
    let nr = r
    let nc = c

    switch (e.key) {
      case 'ArrowRight':
        nc = Math.min(c + 1, cols - 1)
        break
      case 'ArrowLeft':
        nc = Math.max(c - 1, 0)
        break
      case 'ArrowDown':
        nr = Math.min(r + 1, rows - 1)
        break
      case 'ArrowUp':
        nr = Math.max(r - 1, 0)
        break
      case 'Home':
        if (e.ctrlKey) {
          nr = 0
          nc = 0
        } else {
          nc = 0
        }

        break
      case 'End':
        if (e.ctrlKey) {
          nr = rows - 1
          nc = cols - 1
        } else {
          nc = cols - 1
        }

        break
      default:
        return
    }

    e.preventDefault()

    if (nr === r && nc === c) return

    const targetBtn = gridRef.current?.querySelector<HTMLButtonElement>(
      `button[data-cell="${nr}:${nc}"]`,
    )

    if (targetBtn) {
      targetBtn.focus()
      handleSelect(nr, nc)
    }
  }

  const legendEntries = roleLegend ?? bands

  const wellSize = compact ? 'min-w-5' : 'min-w-5 sm:min-w-6'
  const labelSize = compact ? 'w-5' : 'w-6'
  const gap = compact ? 'gap-0.5' : 'gap-1'

  return (
    <div className={cn('space-y-2', className)}>
      {windowing ? (
        <div className="flex items-center gap-2 text-caption text-fg-muted">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('data.plateMap.ariaPreviousRowBand')}
            disabled={safeWindowIndex === 0}
            onClick={() => setWindowIndex(safeWindowIndex - 1)}
          >
            ←
          </Button>
          <span aria-live="polite" className="tabular-nums">
            {t('data.plateMap.rowsOf', {
              from: rowLabel(windowStartRow),
              to: rowLabel(windowEndRow - 1),
              last: rowLabel(rows - 1),
              size: `${windowEndRow - windowStartRow}×${cols}`,
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            aria-label={t('data.plateMap.ariaNextRowBand')}
            disabled={safeWindowIndex >= windowCount - 1}
            onClick={() => setWindowIndex(safeWindowIndex + 1)}
          >
            →
          </Button>
        </div>
      ) : null}
      <div
        ref={gridRef}

        role="grid"
        aria-label={ariaLabel}
        className="inline-block"
        // A phone narrower than the usual width shows smaller wells, so a
        // 96-well plate keeps its last column (often controls) on screen.
        style={{ minWidth: compact ? '18rem' : 'min(24rem, 100%)' }}
        onKeyDown={handleKeyDown}
      >
        {/* Column header row */}
        <div role="row" className={cn('flex', gap)}>
          <span className={cn('shrink-0', labelSize)} aria-hidden="true" />
          {Array.from({ length: cols }, (_, c) => (
            <span
              key={c}
              role="columnheader"
              className={cn(
                'flex-1 text-center text-caption font-medium text-fg-muted',
                wellSize,
              )}
            >
              {c + 1}
            </span>
          ))}
        </div>

        {Array.from(
          { length: windowEndRow - windowStartRow },
          (_, i) => windowStartRow + i,
        ).map((r) => (
          <div role="row" key={r} className={cn('mt-0.5 flex', gap)}>
            <span
              role="rowheader"
              className={cn(
                'flex shrink-0 items-center justify-center text-caption font-medium text-fg-muted',
                labelSize,
              )}
            >
              {rowLabel(r)}
            </span>
            {Array.from({ length: cols }, (_col, c) => {
              const cell = wellByCell.get(`${r}:${c}`)
              const well = cell?.well
              const index = cell?.index

              const missing =
                !well || well.value === null || well.value === undefined

              const code = wellCodeForRowCol(r, c)

              const selectedByIndex =
                index !== undefined && index === selectedIndex

              const selectedByCode = selectedWellCode === code
              const selected = selectedByIndex || selectedByCode

              const title =
                well?.label ??
                `${rowLabel(r)}${c + 1}${missing ? ' (empty)' : ''}`

              const cellColour = well?.roleClass ?? bandFor(well?.value, bands)

              return (
                <span
                  role="gridcell"
                  key={c}
                  className="flex-1"
                  aria-selected={selected}
                >
                  <button
                    type="button"
                    aria-label={title}
                    data-cell={`${r}:${c}`}
                    disabled={!interactive}
                    onClick={() => handleSelect(r, c)}
                    className={cn(
                      'flex aspect-square w-full items-center justify-center overflow-hidden rounded-full border border-white/60 text-micro font-medium leading-none text-white/90 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 dark:border-black/20',
                      wellSize,
                      cellColour,
                      selected && 'ring-2 ring-ring ring-offset-1',
                      !interactive && 'cursor-default hover:scale-100',
                    )}
                  >
                    {well?.displayLabel ?? ''}
                  </button>
                </span>
              )
            })}
          </div>
        ))}
      </div>

      {legendEntries.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3 text-caption text-fg-muted">
          {legendEntries.map((b) => (
            <span key={b.label} className="inline-flex items-center gap-1">
              <span
                className={cn(
                  'inline-block size-2.5 rounded-full',
                  b.className,
                )}
              />
              {b.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}
