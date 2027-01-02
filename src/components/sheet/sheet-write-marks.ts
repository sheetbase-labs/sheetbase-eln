import { useCallback, useMemo, useRef, useState } from 'react'

import { cellAddressKey } from '#/lib/sheet-cell-history'
import type { SheetbaseGridCellValue } from './sheetbase-grid'

export type CellWriteState = 'saving' | 'failed'

export interface TrackedCellWrite {
  key: string
  rowKey: string
  columnId: string
  before: string
  after: string
  // What was typed, as the sheet stores it.
  value: SheetbaseGridCellValue
  at: Date
  state: CellWriteState
  retry: () => void
  // Why the server refused it, once it has.
  reason: string | null
}

interface TrackedCell {
  rowKey: string
  columnId: string
  before: string
  after: string
  value: SheetbaseGridCellValue
}

export function useCellWriteMarks() {
  const [writes, setWrites] = useState<ReadonlyMap<string, TrackedCellWrite>>(
    () => new Map(),
  )

  const tokens = useRef(new Map<string, number>())
  const nextToken = useRef(0)

  const track = useCallback(
    <T>(cells: readonly TrackedCell[], run: () => Promise<T>): Promise<T> => {
      const token = nextToken.current
      nextToken.current += 1

      const entries = cells.map((cell) => ({ cell, key: cellAddressKey(cell) }))

      for (const { key } of entries) tokens.current.set(key, token)

      const owned = () =>
        entries.filter(({ key }) => tokens.current.get(key) === token)

      const place = (
        state: CellWriteState,
        retry: () => void,
        reason: string | null = null,
      ) => {
        const mine = owned()
        const at = new Date()

        setWrites((current) => {
          const next = new Map(current)

          for (const { cell, key } of mine)
            next.set(key, {
              key,
              ...cell,
              at: current.get(key)?.at ?? at,
              state,
              retry,
              reason,
            })

          return next
        })
      }

      const attempt = async (): Promise<T> => {
        place('saving', () => {})

        try {
          const result = await run()
          const mine = owned()

          for (const { key } of mine) tokens.current.delete(key)

          setWrites((current) => {
            const next = new Map(current)

            for (const { key } of mine) next.delete(key)

            return next
          })

          return result
        } catch (cause) {
          place(
            'failed',
            () => {
              void attempt().catch(() => {})
            },
            cause instanceof Error ? cause.message : null,
          )

          throw cause
        }
      }

      return attempt()
    },
    [],
  )

  const writeFor = useCallback(
    (rowKey: string | undefined, columnId: string) =>
      rowKey === undefined
        ? undefined
        : writes.get(cellAddressKey({ rowKey, columnId })),
    [writes],
  )

  const pending = useMemo(
    () => [...writes.values()].sort((a, b) => +b.at - +a.at),
    [writes],
  )

  // A removed row takes its refused writes with it.
  const forgetRows = useCallback((rowKeys: readonly string[]) => {
    const gone = new Set(rowKeys)

    setWrites((current) => {
      const next = new Map(
        [...current].filter(([, write]) => !gone.has(write.rowKey)),
      )

      return next.size === current.size ? current : next
    })
  }, [])

  return { track, writeFor, pending, forgetRows }
}
