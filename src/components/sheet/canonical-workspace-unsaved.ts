import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { CanonicalSheetGridMatrix } from '#/lib/canonical-sheet-grid'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import {
  arrangeRows,
  overlayUnsavedCells,
  steadyRowOrder,
} from '#/lib/sheet-unsaved-overlay'
import type { UnsavedCell } from '#/lib/sheet-unsaved-overlay'

/**
 * What was typed stays on screen, in its own row, while it is being saved and
 * after the server refused it. The sheet is redrawn for many reasons, such as
 * calculations arriving, and a redraw without it would empty the cell and let
 * the next value typed land on top of it. Calculations, charts and exports read
 * the stored sheet, so none of them see a value that is not saved.
 */
export function useMatrixWithUnsavedCells(
  stored: CanonicalSheetGridMatrix,
  unsaved: readonly UnsavedCell[],
): CanonicalSheetGridMatrix {
  const typed = useMemo(
    () => overlayUnsavedCells(stored, unsaved),
    [stored, unsaved],
  )

  const [drawnOrder, setDrawnOrder] = useState<readonly string[]>([])

  const order = useMemo(
    () => steadyRowOrder(drawnOrder, typed.rowKeys),
    [drawnOrder, typed.rowKeys],
  )

  if (order !== drawnOrder) setDrawnOrder(order)

  return useMemo(() => arrangeRows(typed, order), [typed, order])
}

/**
 * Waits for the sheet a save answered with to be drawn. A saved value counts as
 * saving until then, so there is no moment when neither the sheet nor the
 * pending write shows it.
 */
export function useUntilDrawn(
  instance: SheetInstance,
): (saved: SheetInstance) => Promise<void> {
  const drawnRevision = useRef(instance.revision)
  const waiting = useRef<Array<{ revision: number; done: () => void }>>([])

  useLayoutEffect(() => {
    drawnRevision.current = instance.revision

    const all = waiting.current
    waiting.current = all.filter((item) => item.revision > instance.revision)

    for (const item of all) if (item.revision <= instance.revision) item.done()
  }, [instance])

  return useCallback(
    (saved) =>
      saved.revision <= drawnRevision.current
        ? Promise.resolve()
        : new Promise((done) => {
            waiting.current.push({ revision: saved.revision, done })
          }),
    [],
  )
}
