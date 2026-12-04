import { REFERENCE_COLORS } from './reference-colors'

export function columnToLetter(col: number): string {
  let letter = ''
  let n = col

  while (n >= 0) {
    letter = String.fromCharCode(65 + (n % 26)) + letter
    n = Math.floor(n / 26) - 1
  }

  return letter
}

export function letterToColumn(letters: string): number {
  let col = 0

  for (let i = 0; i < letters.length; i++)
    col = col * 26 + (letters.charCodeAt(i) - 64)

  return col - 1
}

export function shiftFormulaReferences(
  formula: string,
  rowOffset: number,
  colOffset: number,
): string {
  if (rowOffset === 0 && colOffset === 0) return formula

  return formula.replace(
    /"(?:[^"]|"")*"|'(?:[^']|'')*'|(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(])/g,
    (
      match: string,
      colDollar: string | undefined,
      letters: string | undefined,
      rowDollar: string | undefined,
      rowStr: string | undefined,
    ) => {
      if (
        colDollar === undefined ||
        letters === undefined ||
        rowDollar === undefined ||
        rowStr === undefined
      )
        return match
      const col = letterToColumn(letters)
      const row = parseInt(rowStr, 10) - 1
      const newCol = colDollar ? col : col + colOffset
      const newRow = rowDollar ? row : row + rowOffset

      if (newCol < 0 || newRow < 0) return match

      return `${colDollar}${columnToLetter(newCol)}${rowDollar}${newRow + 1}`
    },
  )
}

export function toA1(row: number, col: number): string {
  return `${columnToLetter(col)}${row + 1}`
}

export function normalizeRange(
  rowA: number,
  colA: number,
  rowB: number,
  colB: number,
) {
  return {
    startRow: Math.min(rowA, rowB),
    startCol: Math.min(colA, colB),
    endRow: Math.max(rowA, rowB),
    endCol: Math.max(colA, colB),
  }
}

export function toA1Range(
  rowA: number,
  colA: number,
  rowB: number,
  colB: number,
): string {
  const { startRow, startCol, endRow, endCol } = normalizeRange(
    rowA,
    colA,
    rowB,
    colB,
  )

  if (startRow === endRow && startCol === endCol)
    return toA1(startRow, startCol)

  return `${toA1(startRow, startCol)}:${toA1(endRow, endCol)}`
}

export { REFERENCE_COLORS } from './reference-colors'

export interface PickedReference {
  sheet: string
  startRow: number
  startCol: number
  endRow: number
  endCol: number

  a1: string

  colorIndex: number
}

export function buildReference(
  sheet: string,
  rowA: number,
  colA: number,
  rowB: number,
  colB: number,
  colorIndex: number,
): PickedReference {
  return {
    sheet,
    ...normalizeRange(rowA, colA, rowB, colB),
    a1: toA1Range(rowA, colA, rowB, colB),
    colorIndex,
  }
}

const GRID_CELL_SELECTOR = '[role="gridcell"]'

export const GRID_CANVAS_SELECTOR = '.grid-canvas'

const GRID_ROOT_SELECTOR = '.spreadsheet'

export interface ReferenceGridHost {
  readonly rootElement: HTMLElement
  readonly rootDocument: Document

  getCoords: (
    element: HTMLElement,
  ) => { row: number | null; col: number | null } | null

  getCell: (row: number, col: number) => HTMLElement | null
  countRows: () => number
  countCols: () => number
}

function gridCount(canvas: HTMLElement, attribute: string): number {
  const root = canvas.closest<HTMLElement>(GRID_ROOT_SELECTOR) ?? canvas
  const value = Number(root.getAttribute(attribute))

  return Number.isFinite(value) && value >= 0 ? value : 0
}

export function createReferenceGridHost(
  canvas: HTMLElement,
): ReferenceGridHost {
  return {
    rootElement: canvas,
    rootDocument: canvas.ownerDocument,
    getCoords: (element) => {
      const cell = element.closest<HTMLElement>(GRID_CELL_SELECTOR)

      if (!cell) return null
      const row = Number(cell.getAttribute('aria-rowindex')) - 1
      const col = Number(cell.getAttribute('aria-colindex')) - 1

      if (!Number.isInteger(row) || !Number.isInteger(col)) return null

      return { row, col }
    },
    getCell: (row, col) => {
      if (row < 0 || col < 0) return null

      return canvas.querySelector<HTMLElement>(
        `${GRID_CELL_SELECTOR}[aria-rowindex="${row + 1}"][aria-colindex="${col + 1}"]`,
      )
    },
    countRows: () => gridCount(canvas, 'aria-rowcount'),
    countCols: () => gridCount(canvas, 'aria-colcount'),
  }
}

interface PickerOptions {
  getSheetName: () => string

  insertReference: (a1: string) => void

  refocusEditor: () => void
}

export class ReferencePicker {
  private readonly hot: ReferenceGridHost
  private readonly options: PickerOptions

  private _references: PickedReference[] = []

  private _overlays: Array<{ ref: PickedReference; element: HTMLDivElement }> =
    []

  private _anchor: { row: number; col: number } | null = null

  private _current: { row: number; col: number } | null = null

  private _preview: HTMLDivElement | null = null

  private _activePointerId: number | null = null

  private readonly _onPointerMove = (e: PointerEvent) => this.onPointerMove(e)
  private readonly _onPointerUp = (e: PointerEvent) => this.onPointerUp(e)
  private readonly _onPointerCancel = (e: PointerEvent) => this.abortDrag(e)

  private readonly _onBlur = () => this.abortDrag()

  private _repositionAttached = false

  private readonly _onScroll = () => this.repositionHighlights()

  private readonly _onResize = () => this.repositionHighlights()

  constructor(hot: ReferenceGridHost, options: PickerOptions) {
    this.hot = hot
    this.options = options
  }

  get references(): readonly PickedReference[] {
    return this._references
  }

  get isDragging(): boolean {
    return this._anchor !== null
  }

  reset(): void {
    this.clearAllHighlights()
    this._anchor = null
    this._current = null
    this._activePointerId = null
    this.hidePreview()
  }

  onPointerDown(event: PointerEvent): void {
    const target = event.target

    if (
      !(target instanceof HTMLElement) ||
      !this.hot.rootElement.contains(target)
    )
      return

    const coords = this.cellCoordsFromTarget(target)

    if (!coords) return

    event.stopPropagation()
    event.preventDefault()

    if (!event.isPrimary || event.button !== 0) {
      this.options.refocusEditor()

      return
    }

    this._anchor = coords
    this._current = coords
    this._activePointerId = event.pointerId
    this.showPreview(coords.row, coords.col, coords.row, coords.col)
    const doc = this.hot.rootDocument
    doc.addEventListener('pointermove', this._onPointerMove, true)
    doc.addEventListener('pointerup', this._onPointerUp, true)
    doc.addEventListener('pointercancel', this._onPointerCancel, true)

    doc.defaultView?.addEventListener('blur', this._onBlur)
  }

  suppressMouseDown(event: MouseEvent): boolean {
    const target = event.target

    if (
      !(target instanceof HTMLElement) ||
      !this.hot.rootElement.contains(target)
    )
      return false

    if (!this.cellCoordsFromTarget(target)) return false
    event.stopPropagation()
    event.preventDefault()
    this.options.refocusEditor()

    return true
  }

  detachDragListeners(): void {
    const doc = this.hot.rootDocument
    doc.removeEventListener('pointermove', this._onPointerMove, true)
    doc.removeEventListener('pointerup', this._onPointerUp, true)
    doc.removeEventListener('pointercancel', this._onPointerCancel, true)
    doc.defaultView?.removeEventListener('blur', this._onBlur)
  }

  onPointerMove(event: PointerEvent): void {
    if (!this._anchor) return

    if (
      this._activePointerId !== null &&
      event.pointerId !== this._activePointerId
    )
      return
    const coords = this.cellCoordsFromPoint(event.clientX, event.clientY)

    if (!coords) return
    this._current = coords
    this.showPreview(this._anchor.row, this._anchor.col, coords.row, coords.col)
  }

  onPointerUp(event: PointerEvent): void {
    if (
      this._activePointerId !== null &&
      event.pointerId !== this._activePointerId
    )
      return
    event.stopPropagation()
    const anchor = this._anchor
    const current = this._current
    this.abortDrag()

    if (!anchor) return
    const end = current ?? anchor
    this.commitRange(anchor.row, anchor.col, end.row, end.col)

    this.options.refocusEditor()
  }

  pickCell(row: number, col: number): void {
    this.commitRange(row, col, row, col)
  }

  pickRange(rowA: number, colA: number, rowB: number, colB: number): void {
    this.commitRange(rowA, colA, rowB, colB)
  }

  private commitRange(
    rowA: number,
    colA: number,
    rowB: number,
    colB: number,
  ): void {
    const colorIndex = this._references.length % REFERENCE_COLORS.length

    const ref = buildReference(
      this.options.getSheetName(),
      rowA,
      colA,
      rowB,
      colB,
      colorIndex,
    )

    this.applyHighlight(ref)
    this._references.push(ref)
    this.options.insertReference(ref.a1)
  }

  popLastReference(): PickedReference | null {
    const ref = this._references.pop() ?? null
    const overlay = this._overlays.pop()

    if (overlay) overlay.element.remove()

    if (this._overlays.length === 0) this.detachRepositionListeners()

    return ref
  }

  abortDrag(event?: PointerEvent): void {
    if (event) event.stopPropagation()
    this.detachDragListeners()
    this._anchor = null
    this._current = null
    this._activePointerId = null
    this.hidePreview()
  }

  private cellCoordsFromTarget(target: HTMLElement): {
    row: number
    col: number
  } | null {
    const cell = target.closest<HTMLElement>(GRID_CELL_SELECTOR)

    if (!cell || !this.hot.rootElement.contains(cell)) return null
    const coords = this.hot.getCoords(cell)

    if (!coords) return null

    if (coords.row === null || coords.row < 0) return null

    if (coords.col === null || coords.col < 0) return null

    return { row: coords.row, col: coords.col }
  }

  private cellCoordsFromPoint(
    x: number,
    y: number,
  ): { row: number; col: number } | null {
    const doc = this.hot.rootDocument

    const stack = doc.elementsFromPoint(x, y)

    for (const el of stack) {
      if (!(el instanceof HTMLElement)) continue

      if (!this.hot.rootElement.contains(el)) continue
      const coords = this.cellCoordsFromTarget(el)

      if (coords) return coords
    }

    return null
  }

  private applyHighlight(ref: PickedReference): void {
    const color = REFERENCE_COLORS[ref.colorIndex] ?? REFERENCE_COLORS[0]
    const root = this.hot.rootElement
    const el = root.ownerDocument.createElement('div')
    el.className = 'sheetbase-ref-highlight'
    el.style.position = 'absolute'
    el.style.pointerEvents = 'none'
    el.style.boxSizing = 'border-box'
    el.style.zIndex = '5'
    el.style.border = `2px dashed ${color}`
    el.style.background = `${color}1a`

    if (
      !this.positionOverlay(
        el,
        ref.startRow,
        ref.startCol,
        ref.endRow,
        ref.endCol,
      )
    ) {
      el.style.display = 'none'
    }

    root.appendChild(el)
    this._overlays.push({ ref, element: el })
    this.attachRepositionListeners()
  }

  clearAllHighlights(): void {
    for (const { element } of this._overlays) element.remove()
    this._overlays = []
    this._references = []
    this.detachRepositionListeners()
  }

  repositionHighlights(): void {
    for (const { ref, element } of this._overlays) {
      const visible = this.positionOverlay(
        element,
        ref.startRow,
        ref.startCol,
        ref.endRow,
        ref.endCol,
      )

      element.style.display = visible ? '' : 'none'
    }
  }

  private attachRepositionListeners(): void {
    if (this._repositionAttached) return

    this.hot.rootDocument.addEventListener('scroll', this._onScroll, true)
    this.hot.rootDocument.defaultView?.addEventListener(
      'resize',
      this._onResize,
    )
    this._repositionAttached = true
  }

  private detachRepositionListeners(): void {
    if (!this._repositionAttached) return
    this.hot.rootDocument.removeEventListener('scroll', this._onScroll, true)
    this.hot.rootDocument.defaultView?.removeEventListener(
      'resize',
      this._onResize,
    )
    this._repositionAttached = false
  }

  private positionOverlay(
    element: HTMLDivElement,
    rowA: number,
    colA: number,
    rowB: number,
    colB: number,
  ): boolean {
    const { startRow, startCol, endRow, endCol } = normalizeRange(
      rowA,
      colA,
      rowB,
      colB,
    )

    const startCell = this.hot.getCell(startRow, startCol)
    const endCell = this.hot.getCell(endRow, endCol)

    if (!startCell || !endCell) return false
    const root = this.hot.rootElement

    if (getComputedStyle(root).position === 'static') {
      root.style.position = 'relative'
    }

    const rootRect = root.getBoundingClientRect()
    const startRect = startCell.getBoundingClientRect()
    const endRect = endCell.getBoundingClientRect()
    const left = Math.min(startRect.left, endRect.left) - rootRect.left
    const top = Math.min(startRect.top, endRect.top) - rootRect.top
    const right = Math.max(startRect.right, endRect.right) - rootRect.left
    const bottom = Math.max(startRect.bottom, endRect.bottom) - rootRect.top
    element.style.left = `${left}px`
    element.style.top = `${top}px`
    element.style.width = `${right - left}px`
    element.style.height = `${bottom - top}px`

    return true
  }

  private showPreview(
    rowA: number,
    colA: number,
    rowB: number,
    colB: number,
  ): void {
    const color =
      REFERENCE_COLORS[this._references.length % REFERENCE_COLORS.length] ??
      REFERENCE_COLORS[0]

    if (!this._preview) {
      const root = this.hot.rootElement
      const el = root.ownerDocument.createElement('div')
      el.className = 'sheetbase-ref-preview'
      el.style.position = 'absolute'
      el.style.pointerEvents = 'none'
      el.style.boxSizing = 'border-box'
      el.style.zIndex = '5'
      el.style.border = `2px dashed ${color}`
      el.style.background = `${color}1a`
      root.appendChild(el)
      this._preview = el
    }

    this.positionOverlay(this._preview, rowA, colA, rowB, colB)
  }

  hidePreview(): void {
    if (this._preview) {
      this._preview.remove()
      this._preview = null
    }
  }
}
