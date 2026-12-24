import type { CellDisplays } from '#/lib/extensions/cell-display'
import { t } from '#/copy'
import type { ErrorInfo, ReactNode } from 'react'
import { Component, useContext, useEffect, useId, useState } from 'react'
import { SheetGridRendererContext } from './sheet-grid-renderer-context'
import type { TableClientGrid } from './sheet-grid-renderer-context'
import { Card } from '#/components/ui/card'
import { Notice } from '#/components/ui/alert'

export type SheetbaseGridJsonValue =
  | string
  | number
  | boolean
  | null
  | readonly SheetbaseGridJsonValue[]
  | { readonly [key: string]: SheetbaseGridJsonValue }

export type SheetbaseGridCellValue = SheetbaseGridJsonValue | Date

export type SheetbaseGridColumnSource = 'bound' | 'local' | 'calculated'

export type SheetbaseGridColumnType =
  'text' | 'number' | 'checkbox' | 'date' | 'datetime' | 'select' | 'record'

export interface SheetbaseGridColumn {
  id: string

  label: string
  source: SheetbaseGridColumnSource

  group?: string

  groupDescription?: string

  sourceLabel?: string

  showSource?: boolean
  type: SheetbaseGridColumnType

  readOnly?: boolean

  width?: number

  numberFormat?: string

  options?: readonly string[]

  dateFormat?: string

  displayText?: (value: SheetbaseGridCellValue) => string | undefined

  editText?: (storedValue: string) => string

  formula?: boolean
}

export interface SheetbaseGridRow {
  id?: string
  cells: readonly SheetbaseGridCellValue[]
}

export interface SheetbaseGridAnnotation {
  rowId: string
  columnId: string
  text: string
}

export type SheetbaseGridWriteSource =
  'edit' | 'paste' | 'fill' | 'clear' | 'load' | 'formula'

export interface SheetbaseGridCellChange {
  rowIndex: number
  rowId?: string
  columnId: string
  previous: SheetbaseGridCellValue
  next: SheetbaseGridCellValue

  editable?: boolean
}

export interface SheetbaseGridSelection {
  rowIndex: number

  rowId?: string
  columnId: string

  input?: string

  rowIds?: readonly string[]
  columnIds?: readonly string[]
}

export interface SheetbaseGridSort {
  columnId: string
  direction: 'asc' | 'desc'
}

export interface SheetbaseGridFilter {
  columnId: string
  operator: 'equals' | 'not-equals' | 'is-empty' | 'is-not-empty'
  value?: string | number | boolean | null
}

export interface SheetbaseGridRange {
  rowStart: number
  rowEnd: number

  columnIds: string[]
}

export interface SheetbaseGridMenuContext {
  ranges: readonly SheetbaseGridRange[]
}

export type SheetbaseGridBuiltinMenuItem =
  | 'separator'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'undo'
  | 'redo'
  | 'insert-row-above'
  | 'insert-row-below'
  | 'remove-row'
  | 'clear-contents'

export interface SheetbaseGridMenuItem {
  id: string
  label: string
  disabled?: () => boolean

  skipEmpty?: boolean
  onSelect?: (context: SheetbaseGridMenuContext) => void
}

export type SheetbaseGridMenuEntry =
  SheetbaseGridBuiltinMenuItem | SheetbaseGridMenuItem

export interface SheetbaseGridRecordEditor {
  commit: (value: string | null) => void

  cancel: () => void
}

export interface SheetbaseGridFormulas {
  engine: unknown
  sheetName: string
}

export interface SheetbaseGridClipboardRange {
  startRow: number
  startColumn: number
  endRow: number
  endColumn: number

  columnIds?: readonly (string | undefined)[]
}

export interface SheetbaseGridClipboard {
  onCopy?: (
    data: SheetbaseGridCellValue[][],
    range: SheetbaseGridClipboardRange,
  ) => SheetbaseGridCellValue[][] | void
  onCut?: (
    data: SheetbaseGridCellValue[][],
    range: SheetbaseGridClipboardRange,
  ) => SheetbaseGridCellValue[][] | void
  onPaste?: (
    data: SheetbaseGridCellValue[][],
    target: { row: number; column: number },
  ) => SheetbaseGridCellValue[][] | void
  /**
   * A paste is wider than the columns from its target on. Return true when the
   * host applied the whole paste itself (for example by adding columns).
   * Otherwise the grid pastes what fits and the host should say what was left.
   */
  onPasteOverflow?: (info: {
    values: string[][]
    target: { row: number; column: number }
    columns: number
    extraColumns: number
    extraRows: number
  }) => boolean | undefined
}

export interface SheetbaseGridHandle {
  editActiveInput: (value: string) => void
  commitEdit: () => void
  cancelEdit: () => void
  focus: () => void

  snapshot: () => {
    data: ReadonlyMap<string, string>
    selection: {
      anchor: { row: number; column: number }
      focus: { row: number; column: number }
    }
  }

  selectCell: (
    row: number,
    column: number,
    options?: { extend?: boolean },
  ) => void

  selectCellAddress: (
    address: string,
    options?: { extend?: boolean },
  ) => boolean

  scrollCellIntoView: (row: number, column: number) => void
}

export interface SheetbaseGridProps {
  columns: readonly SheetbaseGridColumn[]

  cellDisplays?: CellDisplays
  rows: readonly SheetbaseGridRow[]
  annotations?: readonly SheetbaseGridAnnotation[]
  ariaLabel?: string
  description?: string

  readOnly?: boolean

  rowHeaders?: boolean

  spareRows?: number

  appendRow?: boolean | { label?: string }

  height?: number | 'fill'

  stretch?: 'none' | 'last' | 'all'

  columnWidth?: (columnId: string) => number | undefined

  initialColumnWidths?: readonly number[]

  resizable?: boolean

  columnOrder?: readonly string[]

  reorderable?: boolean

  resetColumnOrderOnChange?: boolean

  frozenColumns?: number

  sorting?: boolean

  sorts?: readonly SheetbaseGridSort[]
  onSortsChange?: (sorts: SheetbaseGridSort[]) => void

  filtering?: boolean

  filters?: readonly SheetbaseGridFilter[]
  onFiltersChange?: (filters: SheetbaseGridFilter[]) => void

  columnMenuItems?: readonly SheetbaseGridMenuEntry[]

  contextMenuItems?: readonly SheetbaseGridMenuEntry[] | false

  onNothingToClear?: () => void

  formulas?: SheetbaseGridFormulas
  clipboard?: SheetbaseGridClipboard

  cellState?: (
    rowIndex: number,
    columnId: string,
  ) => SheetbaseCellState | undefined

  cellBefore?: (rowIndex: number, columnId: string) => string | undefined

  cellMark?: (
    rowIndex: number,
    columnId: string,
  ) =>
    | {
        state: 'saved' | 'saving' | 'failed'
        retry?: () => void
        reason?: string
      }
    | undefined

  beforeCellsChange?: (
    changes: SheetbaseGridCellChange[],
    source: SheetbaseGridWriteSource,
  ) => boolean | void

  onCellsChange?: (
    changes: readonly SheetbaseGridCellChange[],
    source: SheetbaseGridWriteSource,
  ) => void
  onSelectionChange?: (selection: SheetbaseGridSelection | null) => void
  onColumnResize?: (columnId: string, width: number) => void
  onColumnOrderChange?: (columnIds: string[]) => void

  onBeforeRowsInsert?: (rowIndex: number, amount: number) => boolean | void

  onRowsInserted?: (
    rowIndex: number,
    amount: number,
    source: SheetbaseGridWriteSource,
  ) => void

  onBeforeRowsRemove?: (rowIndex: number, amount: number) => boolean | void

  onRowsRemoved?: (
    rowIndex: number,
    amount: number,
    source: SheetbaseGridWriteSource,
  ) => void

  onOpenRecordPicker?: (
    cell: {
      rowIndex: number
      columnIndex: number
      columnId: string
    },
    editor: SheetbaseGridRecordEditor,
  ) => void

  onReady?: (handle: SheetbaseGridHandle | null) => void

  cutStatusId?: string
}

export type SheetbaseCellState =
  'invalid' | 'flagged' | 'pending' | 'derived' | 'readonly' | 'unsynced'

interface GridBoundaryProps {
  children: ReactNode
}

interface GridBoundaryState {
  failed: boolean
}

class GridBoundary extends Component<GridBoundaryProps, GridBoundaryState> {
  state: GridBoundaryState = { failed: false }

  static getDerivedStateFromError(): GridBoundaryState {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Sheetbase grid failed to initialise.', error, info)
  }

  render() {
    if (this.state.failed) {
      return <GridFailure message={t('notebook.sheetbaseGrid.couldNotStart')} />
    }

    return this.props.children
  }
}

function GridFailure({ message }: { message: string }) {
  return (
    <Notice
      tone="bad"
      icon={false}
      className="block text-prose text-danger-text"
      role="alert"
    >
      <p className="font-medium">
        {t('notebook.sheetbaseGrid.sheetUnavailable')}
      </p>
      <p className="mt-1 text-caption">
        {t('notebook.sheetbaseGrid.messageReloadThePage', { message })}
      </p>
    </Notice>
  )
}

const DEFAULT_DESCRIPTION = t(
  'notebook.sheetbaseGrid.spreadsheetTabMovesForward',
)

export function SheetbaseTableGrid(props: SheetbaseGridProps) {
  const Injected = useContext(SheetGridRendererContext)

  if (Injected) return <Injected {...props} />

  return <SheetbaseGridShell {...props} />
}

function SheetbaseGridShell({
  ariaLabel = t('notebook.sheetbaseGrid.scientificDataSheet'),
  description = DEFAULT_DESCRIPTION,
  onReady,
  ...props
}: SheetbaseGridProps) {
  const descriptionId = useId()
  const cutStatusId = useId()
  const [TableGrid, setTableGrid] = useState<TableClientGrid | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let active = true
    import('./sheetbase-table-grid-client')
      .then(({ SheetbaseTableGridClient }) => {
        if (active) setTableGrid(() => SheetbaseTableGridClient)
      })
      .catch((cause: unknown) => {
        console.error(
          'Sheetbase table grid client bundle failed to load.',
          cause,
        )

        if (active) setLoadFailed(true)
      })

    return () => {
      active = false
    }
  }, [])

  if (loadFailed) {
    return <GridFailure message="The grid client could not be loaded." />
  }

  return (
    <section
      className="relative h-full min-h-0 w-full overflow-hidden [&_.sheetbase-scope]:[--grid-frame-radius:0] [&_.sheetbase-scope]:[--grid-frame-width:0px] focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/50"
      aria-describedby={descriptionId}
      aria-label={ariaLabel}
    >
      <p className="sr-only" id={descriptionId}>
        {description}
      </p>
      <Card
        render={<p />}
        padding="sm"
        className="pointer-events-none absolute bottom-2 left-2 z-50 max-w-[calc(100%_-_1rem)] bg-popover text-caption text-popover-foreground shadow-md empty:hidden"
        id={cutStatusId}
        aria-live="polite"
      />
      {TableGrid ? (
        <GridBoundary>
          <TableGrid
            {...props}
            ariaLabel={ariaLabel}
            cutStatusId={cutStatusId}
            onReady={onReady}
          />
        </GridBoundary>
      ) : (
        <Card
          padding="lg"
          className="bg-surface-muted/40 py-8 text-center text-prose text-fg-muted"
          role="status"
        >
          {t('notebook.sheetbaseGrid.preparingScientificSheet')}
        </Card>
      )}
    </section>
  )
}
