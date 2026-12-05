import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { functionalUpdate } from '@tanstack/react-table'
import type { SortingState, Updater } from '@tanstack/react-table'
import { z } from 'zod'

import { notebookDataClient } from './notebook-data'
import type { DataClient } from './data-client'

export interface ListViewChoice {
  sorting: SortingState

  hidden: string[]
}

export interface ListView extends ListViewChoice {
  ready: boolean
  setSorting: (updater: Updater<SortingState>) => void
  setHidden: (updater: Updater<string[]>) => void

  reset: () => void
}

const EMPTY: ListViewChoice = { sorting: [], hidden: [] }
const NONE: readonly string[] = []

export const LIST_VIEW_SAVE_MS = 600

export const listViewQueryKey = (key: string) => ['list-view', key] as const

interface ListViewWire {
  sorting: unknown
  hidden_columns: unknown
}

const objectEntryInput = z.custom<{ id?: unknown }>(
  (value) => Object(value) === value,
)

const sortingEntryInput = z.custom<{ id: string; desc?: unknown }>((value) => {
  const entry = objectEntryInput.safeParse(value)

  return entry.success && z.string().safeParse(entry.data.id).success
})

export function toListViewChoice(
  row: ListViewWire | undefined,
): ListViewChoice {
  if (!row) return EMPTY

  const sorting = Array.isArray(row.sorting)
    ? row.sorting.flatMap((entry): SortingState => {
        const candidate = sortingEntryInput.safeParse(entry)

        if (!candidate.success) return []

        return [{ id: candidate.data.id, desc: candidate.data.desc === true }]
      })
    : []

  const hidden = Array.isArray(row.hidden_columns)
    ? row.hidden_columns.flatMap((id) => {
        const parsed = z.string().safeParse(id)

        return parsed.success ? [parsed.data] : []
      })
    : []

  return { sorting: sorting.slice(0, 4), hidden }
}

export function useListView(
  key: string,
  client: DataClient = notebookDataClient,

  defaultHidden: readonly string[] = NONE,
): ListView {
  const queryClient = useQueryClient()
  const queryKey = useMemo(() => listViewQueryKey(key), [key])
  const defaultsKey = defaultHidden.join('\u0000')

  const initial = useMemo<ListViewChoice>(
    () =>
      defaultsKey === ''
        ? EMPTY
        : { sorting: [], hidden: defaultsKey.split('\u0000') },
    [defaultsKey],
  )

  const query = useQuery({
    queryKey,
    queryFn: async (): Promise<ListViewChoice> => {
      const rows = await client.list<ListViewWire>(
        'list_views',
        `?list_key=eq.${encodeURIComponent(key)}&select=sorting,hidden_columns&limit=1`,
      )

      return rows[0] ? toListViewChoice(rows[0]) : initial
    },
    staleTime: Infinity,

    retry: false,
  })

  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pending = useRef<ListViewChoice | undefined>(undefined)

  const flush = useCallback(() => {
    const choice = pending.current
    pending.current = undefined

    if (!choice) return

    void Promise.resolve()
      .then(() =>
        client.rpc('set_list_view', {
          p_list_key: key,
          p_sorting: z.json().parse(choice.sorting),
          p_hidden_columns: z.json().parse(choice.hidden),
        }),
      )
      .catch(() => undefined)
  }, [client, key])

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      flush()
    },
    [flush],
  )

  const update = useCallback(
    (change: (current: ListViewChoice) => ListViewChoice) => {
      const current =
        queryClient.getQueryData<ListViewChoice>(queryKey) ?? initial

      const next = change(current)

      void queryClient.cancelQueries({ queryKey })
      queryClient.setQueryData(queryKey, next)
      pending.current = next
      clearTimeout(timer.current)
      timer.current = setTimeout(flush, LIST_VIEW_SAVE_MS)
    },
    [queryClient, queryKey, flush, initial],
  )

  const setSorting = useCallback(
    (updater: Updater<SortingState>) =>
      update((c) => ({ ...c, sorting: functionalUpdate(updater, c.sorting) })),
    [update],
  )

  const setHidden = useCallback(
    (updater: Updater<string[]>) =>
      update((c) => ({ ...c, hidden: functionalUpdate(updater, c.hidden) })),
    [update],
  )

  const reset = useCallback(() => update(() => initial), [update, initial])

  const choice = query.data ?? initial

  return useMemo(
    () => ({
      ...choice,
      ready: !query.isPending,
      setSorting,
      setHidden,
      reset,
    }),
    [choice, query.isPending, setSorting, setHidden, reset],
  )
}

export function useLocalListView(): ListView {
  const [choice, setChoice] = useState<ListViewChoice>(EMPTY)

  const setSorting = useCallback(
    (updater: Updater<SortingState>) =>
      setChoice((c) => ({
        ...c,
        sorting: functionalUpdate(updater, c.sorting),
      })),
    [],
  )

  const setHidden = useCallback(
    (updater: Updater<string[]>) =>
      setChoice((c) => ({ ...c, hidden: functionalUpdate(updater, c.hidden) })),
    [],
  )

  const reset = useCallback(() => setChoice(EMPTY), [])

  return useMemo(
    () => ({ ...choice, ready: true, setSorting, setHidden, reset }),
    [choice, setSorting, setHidden, reset],
  )
}
