import { Spreadsheet } from '@sheetbase-labs/sheetbase-table'
import type {
  SpreadsheetHandle,
  SpreadsheetSelection,
} from '@sheetbase-labs/sheetbase-table'
import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { useGridAnnotations } from './grid-client-annotations'
import { gridClipboard } from './grid-client-clipboard'
import { useGridEditors } from './grid-client-editors'
import { useGridHandle } from './grid-client-handle'
import { buildCellMap, useGridLayout } from './grid-client-layout'
import {
  captureGridFilters,
  gridMenuActions,
  gridQuery,
  gridSelection,
} from './grid-client-presentation'
import { gridWrites } from './grid-client-writes'
import { useResolvedTheme } from '#/components/lib/theme'
import { t } from '#/copy'
import { sanitizeSvg } from '#/lib/extensions/screens'
import type {
  CellDisplays,
  CellDisplaySpec,
} from '#/lib/extensions/cell-display'
import type { SheetbaseGridColumn, SheetbaseGridProps } from './sheetbase-grid'

type EngineCellDisplays = NonNullable<
  ComponentProps<typeof Spreadsheet>['cellDisplays']
>

type EngineCellDisplay = EngineCellDisplays[string]

function engineCellDisplay(spec: CellDisplaySpec): EngineCellDisplay {
  if (spec.kind !== 'badge') return spec

  const tones: Extract<EngineCellDisplay, { kind: 'badge' }>['tones'] = {}

  for (const value of Object.keys(spec.tones)) {
    const tone = spec.tones[value]

    if (tone !== undefined) tones[value] = tone
  }

  return { ...spec, tones }
}

function engineCellDisplays(displays: CellDisplays | undefined) {
  if (!displays) return undefined

  const out: Record<string, EngineCellDisplay> = {}

  for (const [columnId, spec] of Object.entries(displays))
    out[columnId] = engineCellDisplay(spec)

  return out
}

const NARROW_GRID_QUERY = '(max-width: 640px)'

const NARROW_COLUMN_WIDTH = 116

function isNarrowGrid(): boolean {
  if (typeof window === 'undefined' || !('matchMedia' in window)) return false

  return window.matchMedia(NARROW_GRID_QUERY).matches
}

function narrowGridLayout(
  widths: readonly number[] | undefined,
  columnCount: number,
  frozenColumns: number | undefined,
) {
  if (!isNarrowGrid()) return { widths, frozenColumns }

  return {
    widths: Array.from(
      { length: columnCount },
      (_, index) => widths?.[index] ?? NARROW_COLUMN_WIDTH,
    ),
    frozenColumns: frozenColumns || (columnCount > 1 ? 1 : 0),
  }
}

type CellRenderContext = Parameters<
  NonNullable<ComponentProps<typeof Spreadsheet>['renderCell']>
>[0]

const TRAILING_UNIT = /^(.*\d.*?)\s+([^\s\d×.+\-⁰¹²³⁴⁵⁶⁷⁸⁹][^\s]*)$/u

function numberCell(display: string): ReactNode {
  if (display === '') return undefined

  return <span className="sheet-cell-number">{numberParts(display)}</span>
}

function numberParts(display: string): ReactNode {
  const match = TRAILING_UNIT.exec(display)

  if (!match) return display

  return (
    <>
      {match[1]}
      <span className="sheet-cell-unit">{match[2]}</span>
    </>
  )
}

function withoutSharedUnit(before: string, after: string): string {
  const was = TRAILING_UNIT.exec(before)
  const now = TRAILING_UNIT.exec(after)

  return was && now && was[2] === now[2] ? was[1] : before
}

function WriteMark({
  mark,
}: {
  mark: {
    state: 'saved' | 'saving' | 'failed'
    retry?: () => void
    reason?: string
  }
}) {
  const label = {
    saved: t('notebook.sheetChanges.markSaved'),
    saving: t('notebook.sheetChanges.markSaving'),
    failed: t('notebook.sheetChanges.markFailed'),
  }[mark.state]

  const said = mark.reason ? `${label} ${mark.reason}` : label

  if (mark.state === 'failed' && mark.retry) {
    const { retry } = mark

    return (
      <button
        type="button"
        className="sheet-write-mark"
        data-write-mark="failed"
        aria-label={said}
        title={said}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation()
          retry()
        }}
      />
    )
  }

  return (
    <span
      className="sheet-write-mark"
      data-write-mark={mark.state}
      role="img"
      aria-label={label}
      title={label}
    />
  )
}

function columnLetter(index: number): string {
  let letters = ''

  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    letters = String.fromCodePoint(65 + ((n - 1) % 26)) + letters

  return letters
}

function columnLookCss(
  scope: string,
  columns: readonly SheetbaseGridColumn[],
): string {
  const root = `[data-grid-columns="${scope}"]`

  return columns
    .flatMap((column, index) => {
      const rules: string[] = []
      const header = `${root} [role="columnheader"][aria-label^="${columnLetter(index)} "]`
      const cells = `${root} [role="gridcell"][aria-colindex="${index + 1}"]`

      if (column.type === 'number')
        rules.push(
          `${header} .column-heading{margin-left:auto;text-align:right}`,
        )

      if (column.source === 'calculated' && column.showSource === false)
        rules.push(
          `${header} .column-heading::after{content:"ƒx";margin-left:6px;font-size:11px;font-style:italic;font-weight:400;color:var(--color-fg-muted)}`,
        )

      if (column.source === 'calculated')
        rules.push(
          `${cells}:not(.selected):not(.cell-flagged){background:var(--surface-derived);color:var(--color-fg-muted)}`,
        )

      return rules
    })
    .join('\n')
}

function SheetbaseTableGridClientBase(props: SheetbaseGridProps) {
  const { columns, rows, sorts, filters } = props
  const handleRef = useRef<SpreadsheetHandle | null>(null)
  const widthsRef = useRef<readonly number[] | null>(null)

  const {
    layout,
    datasetHeader,
    widths,
    initialData,
    fieldIds,
    columnGroups,
    mountKey,
  } = useGridLayout(props)

  const narrow = useMemo(
    () => narrowGridLayout(widths, props.columns.length, props.frozenColumns),
    [widths, props.columns.length, props.frozenColumns],
  )

  const layoutRef = useRef(layout)
  useLayoutEffect(() => {
    layoutRef.current = layout
  }, [layout])

  const annotations = useGridAnnotations(props.annotations, layout, handleRef)

  const touchedKeyRef = useRef<typeof mountKey | null>(null)
  const [touchedKey, setTouchedKey] = useState<typeof mountKey | null>(null)
  const touched = touchedKey === mountKey

  const markTouched = useCallback(() => {
    if (touchedKeyRef.current === mountKey) return
    touchedKeyRef.current = mountKey
    setTouchedKey(mountKey)
  }, [mountKey])

  const handleReady = useGridHandle(handleRef, props.onReady, markTouched)
  const customEditors = useGridEditors(props.onOpenRecordPicker, layout)
  const clipboard = useMemo(() => gridClipboard(props), [props])

  const cellDisplays = useMemo(
    () => engineCellDisplays(props.cellDisplays),
    [props.cellDisplays],
  )

  const writes = useMemo(() => gridWrites(props, layout), [props, layout])

  const { cellBefore, cellMark } = props

  const renderCell = useMemo(
    () =>
      ({ point, display, defaultContent }: CellRenderContext) => {
        const column = layout.columns.at(point.column)
        const columnId = column?.id ?? ''
        const before = cellBefore?.(point.row, columnId)
        const mark = cellMark?.(point.row, columnId)

        const value =
          before === undefined ? (
            column?.type === 'number' ? (
              numberCell(display)
            ) : undefined
          ) : (
            <span
              className="sheet-cell-change"
              data-number={column?.type === 'number' || undefined}
            >
              <span>
                {column?.type === 'number' ? numberParts(display) : display}
              </span>
              <del>{withoutSharedUnit(before, display)}</del>
            </span>
          )

        if (!mark) return value

        return (
          <span className="sheet-cell-marked">
            <span
              className="sheet-cell-marked-value"
              data-number={column?.type === 'number' || undefined}
            >
              {value ?? defaultContent}
            </span>
            <WriteMark mark={mark} />
          </span>
        )
      },
    [cellBefore, cellMark, layout],
  )

  const query = useMemo(
    () => gridQuery({ columns, sorts, filters }),
    [columns, sorts, filters],
  )

  const contextMenuActions = useMemo(
    () => gridMenuActions(props.contextMenuItems, layout),
    [props.contextMenuItems, layout],
  )

  const columnMenuItems = useMemo(
    () => gridMenuActions(props.columnMenuItems, layout, true),
    [props.columnMenuItems, layout],
  )

  useEffect(() => {
    const current = layoutRef.current
    handleRef.current?.replaceData(buildCellMap(current.rows, current.columns))
  }, [rows, mountKey])

  const gridScope = useId().replaceAll(':', '')

  const columnLook = useMemo(
    () => columnLookCss(gridScope, layout.columns),
    [gridScope, layout],
  )

  const theme = useResolvedTheme()

  // The grid reports its selection only when it changes, so the one it opened
  // with is kept for a person who starts from the keyboard.
  const selectionRef = useRef<SpreadsheetSelection | null>(null)

  const reportSelection = () => {
    if (touchedKeyRef.current !== mountKey || !selectionRef.current) return
    props.onSelectionChange?.(
      gridSelection(selectionRef.current, layout, handleRef.current, query),
    )
  }

  const startFromKeyboard = () => {
    if (touchedKeyRef.current === mountKey) return
    markTouched()
    reportSelection()
  }

  return (
    <div
      className="contents"
      data-grid-columns={gridScope}
      data-grid-idle={touched ? undefined : ''}
      onPointerDownCapture={markTouched}
      onMouseDownCapture={markTouched}
      onKeyDownCapture={startFromKeyboard}
    >
      <style>{columnLook}</style>
      {touched ? null : <style>{IDLE_GRID_CSS}</style>}
      <Spreadsheet
        key={mountKey}
        ref={handleRef}
        initialData={initialData}
        {...annotations}
        {...writes}
        rowCount={props.rows.length + (props.spareRows ?? 0)}
        columnCount={props.columns.length}
        columnGroups={columnGroups}
        appendRow={props.appendRow}
        fieldIds={fieldIds}
        datasetHeader={datasetHeader}
        readOnly={props.readOnly ?? false}
        rowHeaders={props.rowHeaders}
        height={props.height}
        stretch={props.stretch}
        frozenColumns={narrow.frozenColumns}
        initialColumnWidths={narrow.widths}
        theme={theme}
        cellState={
          props.cellState
            ? (row, column) =>
                props.cellState?.(row, layout.columns.at(column)?.id ?? '')
            : undefined
        }
        contextMenuActions={contextMenuActions}
        columnMenuItems={columnMenuItems}
        customEditors={customEditors}
        cellDisplays={cellDisplays}
        renderCell={renderCell}
        sanitizeSvg={sanitizeSvg}
        clipboard={clipboard}
        query={query}
        onReady={(handle) => {
          widthsRef.current = handle.snapshot().columnWidths
          handleReady(handle)
        }}
        sortMode="local"
        onSortChange={(next) =>
          props.onSortsChange?.(
            next.map((sort) => ({
              columnId: sort.fieldId,
              direction: sort.direction,
            })),
          )
        }
        onFiltersChange={(next) =>
          props.onFiltersChange?.(captureGridFilters(next, props))
        }
        onSelectionChange={(selection) => {
          selectionRef.current = selection
          reportSelection()
        }}
        onColumnWidthsChange={(next) => {
          const previous = widthsRef.current
          widthsRef.current = [...next]

          if (!previous) return
          next.forEach((width, index) => {
            const definition = layout.columns.at(index)

            if (definition && previous[index] !== width)
              props.onColumnResize?.(definition.id, width)
          })
        }}
        onColumnMove={(from, to) => {
          const order = layout.columns.map((column) => column.id)
          const moved = order.splice(from, 1).at(0)

          if (moved === undefined) return
          order.splice(to, 0, moved)
          props.onColumnOrderChange?.(order)
        }}
      />
    </div>
  )
}

export const SheetbaseTableGridClient = memo(SheetbaseTableGridClientBase)

const IDLE_GRID_CSS = `
[data-grid-idle] .column-header.selected-header {
  color: var(--grid-column-header-ink, var(--accent-ink)) !important;
  background: var(--grid-header-surface, var(--accent-soft)) !important;
  font-weight: 500 !important;
}
[data-grid-idle] .row-header.selected-header {
  color: var(--grid-row-header-ink, var(--accent)) !important;
  background: var(--grid-header-surface, var(--accent-soft)) !important;
  font-weight: 500 !important;
}
[data-grid-idle] .grid-cell.in-selection { background-image: none !important; }
[data-grid-idle] .selection-outline { display: none !important; }
`
