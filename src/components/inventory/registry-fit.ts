import { useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import type { RefObject } from 'react'
import type { ColumnVisibilityState } from '@tanstack/react-table'

function scrollerOf(root: HTMLElement): HTMLElement | null {
  let el = root.querySelector('table')?.parentElement ?? null

  while (el && el !== root.parentElement) {
    const overflowX = getComputedStyle(el).overflowX

    if (overflowX === 'auto' || overflowX === 'scroll') return el
    el = el.parentElement
  }

  return null
}

interface FitState {
  readonly ids: readonly string[]

  readonly widths: Readonly<Record<string, number>>
}

type FitAction =
  | {
      kind: 'overflow'
      width: number
      /** How wide the table needs to be with every column in. */
      need: number
      candidates: readonly string[]
    }
  | { kind: 'reset' }
  | { kind: 'room'; width: number; candidates: readonly string[] }

function fitReducer(state: FitState, action: FitAction): FitState {
  if (action.kind === 'reset')
    return state.ids.length ? { ids: [], widths: {} } : state

  const open = new Set(action.candidates)

  const ids = state.ids.filter((id) => open.has(id))
  const gone = ids.length !== state.ids.length

  if (action.kind === 'overflow') {
    const held = new Set(ids)
    const next = action.candidates.find((id) => !held.has(id))

    if (!next) return gone ? { ...state, ids } : state

    return {
      ids: [...ids, next],
      widths: { ...state.widths, [next]: action.need },
    }
  }

  const last = ids.at(-1)

  if (last && action.width >= (state.widths[last] ?? Infinity)) {
    return { ...state, ids: ids.slice(0, -1) }
  }

  return gone ? { ...state, ids } : state
}

export function useFitColumns(
  gridRef: RefObject<HTMLDivElement | null>,
  candidateKey: string,
  enabled: boolean,
  remeasureKey: string | number,
): ReadonlySet<string> {
  const [state, dispatch] = useReducer(fitReducer, { ids: [], widths: {} })

  const candidates = useMemo(
    () => (candidateKey ? candidateKey.split('\u0000') : []),
    [candidateKey],
  )

  // A new set of rows (loading placeholders, then data) can need a different
  // width, so what was dropped for the old rows is decided again.
  const seen = useRef(remeasureKey)

  useLayoutEffect(() => {
    if (seen.current === remeasureKey) return
    seen.current = remeasureKey
    dispatch({ kind: 'reset' })
  }, [remeasureKey])

  useLayoutEffect(() => {
    const root = gridRef.current

    if (!enabled || !root) return

    const measure = () => {
      const scroller = scrollerOf(root)

      if (!scroller || scroller.clientWidth === 0) return
      const overflow = scroller.scrollWidth - scroller.clientWidth > 1

      dispatch({
        kind: overflow ? 'overflow' : 'room',
        width: scroller.clientWidth,
        need: scroller.scrollWidth,
        candidates,
      })
    }

    measure()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)

    observer.observe(root)
    const scroller = scrollerOf(root)

    if (scroller) observer.observe(scroller)

    return () => observer.disconnect()
  }, [gridRef, enabled, candidates, state, remeasureKey])

  return useMemo(() => new Set(state.ids), [state.ids])
}

export function dropOrder(
  ids: readonly (string | undefined)[],
  pinned: readonly string[],
  hidden: ColumnVisibilityState,
  keep: readonly string[] = [],
  force: readonly string[] = [],
): string {
  const data = ids.filter((id): id is string => Boolean(id) && id !== '__bulk')

  const stay = new Set([
    ...pinned,
    ...data.slice(0, 2),
    ...data.filter((id) => id === 'status'),
    ...force,
  ])

  // `keep` runs from the one that matters most, so the last of it goes first.
  const rank = (id: string) => {
    const at = keep.indexOf(id)

    return at < 0 ? keep.length : at
  }

  return data
    .filter((id) => !stay.has(id) && hidden[id] !== false)
    .reverse()
    .sort((a, b) => rank(b) - rank(a))
    .join('\u0000')
}

export function useFittedColumns({
  gridRef,
  ids,
  ticks,
  hidden,
  keep,
  force,
  fit,
  rowCount,
  viewing,
}: {
  gridRef: RefObject<HTMLDivElement | null>
  ids: readonly (string | undefined)[]

  ticks: boolean
  hidden: ColumnVisibilityState
  keep?: readonly string[]
  /** Columns the person asked for: never dropped to fit. */
  force?: readonly string[]
  fit?: boolean
  rowCount: number

  viewing: boolean
}) {
  const key = ids.join('\u0000')

  const columnPinning = useMemo(() => {
    const all = key.split('\u0000').filter(Boolean)
    const end: string[] = []

    for (const id of [...all].reverse()) {
      if (id !== 'status' && id !== 'actions') break
      end.unshift(id)
    }

    return {
      start: ticks ? all.slice(0, 2) : all.slice(0, 1),
      end: all.length > 2 ? end : [],
    }
  }, [key, ticks])

  const dropped = useFitColumns(
    gridRef,
    dropOrder(
      ids,
      [...columnPinning.start, ...columnPinning.end],
      hidden,
      keep,
      force,
    ),
    fit !== false,
    rowCount,
  )

  const visibility = useMemo(
    () =>
      viewing || dropped.size > 0 || Object.keys(hidden).length > 0
        ? {
            ...hidden,
            ...Object.fromEntries([...dropped].map((id) => [id, false])),
          }
        : undefined,
    [viewing, hidden, dropped],
  )

  return { columnPinning, dropped, visibility }
}
