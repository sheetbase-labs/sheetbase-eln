import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { useNavigate, useRouter } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { InfiniteData } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { groupWorkItems, useInboxPage } from '#/lib/work-items/data'
import { isWaitingOnReview } from '#/lib/review-next-step'
import type { InboxPage, WorkItem } from '#/lib/work-items/data'
import { withItemsSeen } from '#/lib/work-items/mark-seen'
import {
  itemLink,
  moveListSelection,
  rowKey,
  runLink,
} from '#/lib/work-items/inbox-rows'
import type { InboxTab } from '#/lib/work-items/predicate'
import { itemKey } from '#/lib/work-items/predicate'
import { resolveRunForWorkItem } from '#/components/pipelines/pipelines-data'
import { useWorkspaceNavigation } from '#/components/workspace/workspace-navigation'
import {
  useRegisterShortcuts,
  useShortcutScope,
} from '#/components/shortcuts/shortcut-provider'
import { listShortcuts } from '#/lib/shortcut-scopes'
import { t } from '#/copy'

import {
  inboxDueSections,
  inboxSearchSchema,
  inboxSections,
  inboxSelectionCounts,
  laterHoldsEveryRow,
  orderedInboxRows,
  selectedInboxRow,
  visibleInboxRows,
} from './-inbox-model'
import type { InboxSearch, InboxType } from './-inbox-model'

export function useInboxFilters(search: InboxSearch) {
  return { tab: search.tab ?? 'needs-action', type: search.type }
}

export function useInboxViewState({
  search,
  navigate,
}: {
  search: InboxSearch
  navigate: ReturnType<typeof useNavigate>
}) {
  const [later, setLater] = useState<boolean | null>(null)

  const selectedKey = search.item ?? null

  const [selection, setSelection] = useState<Set<string>>(() => new Set())

  const [expandedRepeats, setExpandedRepeats] = useState<Set<string>>(
    () => new Set(),
  )

  const updateSearch = useCallback(
    (patch: InboxSearch) => {
      void navigate({
        to: '/inbox',

        search: (previous) => {
          const current = inboxSearchSchema.parse(previous)

          return {
            tab: 'tab' in patch ? patch.tab : current.tab,
            type: 'type' in patch ? patch.type : current.type,
            item: 'item' in patch ? patch.item : current.item,
          }
        },
      })
    },
    [navigate],
  )

  const selectedKeyRef = useRef<string | null>(selectedKey)

  const setSelectedKey = useCallback(
    (key: string | null) => {
      if (key === selectedKeyRef.current) return
      selectedKeyRef.current = key
      void navigate({
        to: '/inbox',
        search: (previous) => ({
          ...inboxSearchSchema.parse(previous),
          item: key ?? undefined,
        }),
        replace: true,
      })
    },
    [navigate],
  )

  const selectTab = useCallback(
    (next: InboxTab) => {
      setLater(null)
      updateSearch({
        tab: next === 'needs-action' ? undefined : next,
        type: undefined,
        item: undefined,
      })
    },
    [updateSearch],
  )

  const selectType = useCallback(
    (next: InboxType | undefined) => {
      updateSearch({ type: next })
    },
    [updateSearch],
  )

  return {
    later,
    setLater,
    selection,
    setSelection,
    expandedRepeats,
    setExpandedRepeats,
    selectedKey,
    selectedKeyRef,
    setSelectedKey,
    updateSearch,
    selectTab,
    selectType,
  }
}

export type InboxViewState = ReturnType<typeof useInboxViewState>

export function useInboxRows({
  tab,
  type,
  later,
}: {
  tab: InboxTab
  type: InboxType | undefined
  later: boolean | null
}) {
  const query = useInboxPage(tab, type)
  const page = query.data?.pages.at(0)

  const leadsWithReviews =
    tab === 'needs-action' && (type === undefined || type === 'reviews')

  const reviewQuery = useInboxPage(tab, 'reviews', {
    enabled: leadsWithReviews,
  })

  const pageItems = useMemo(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  )

  const reviewItems = useMemo(() => {
    if (!leadsWithReviews) return []

    const source = reviewQuery.data
      ? reviewQuery.data.pages.flatMap((p) => p.items)
      : pageItems

    return source.filter(isWaitingOnReview)
  }, [leadsWithReviews, pageItems, reviewQuery.data])

  const items = useMemo(
    () =>
      leadsWithReviews
        ? pageItems.filter((item) => !isWaitingOnReview(item))
        : pageItems,
    [leadsWithReviews, pageItems],
  )

  const groups = useMemo(() => groupWorkItems(items), [items])

  const visible = useMemo(
    () => [...reviewItems, ...items],
    [reviewItems, items],
  )

  const visibleKeys = useMemo(
    () => new Set(items.map((i) => itemKey(i))),
    [items],
  )

  const laterKeys = useMemo(() => new Set(groups.later), [groups.later])

  const laterExpanded = later ?? laterHoldsEveryRow(items, laterKeys)

  const shown = visibleInboxRows({ visible: items, laterExpanded, laterKeys })

  const hiddenLater = groups.later.length

  const dueSections = useMemo(
    () =>
      inboxDueSections({
        tab,
        groups,
        visibleKeys,
        laterExpanded,
        shown,
        reviewItems,
      }),
    [tab, groups, laterExpanded, shown, visibleKeys, reviewItems],
  )

  return {
    query,
    page,
    items,
    reviewItems,
    visible,
    hiddenLater,
    laterExpanded,
    dueSections,
  }
}

export type InboxRows = ReturnType<typeof useInboxRows>

export function useInboxList(
  rows: InboxRows,
  expandedRepeats: ReadonlySet<string>,
) {
  const sections = useMemo(
    () => inboxSections(rows.dueSections, expandedRepeats),
    [rows.dueSections, expandedRepeats],
  )

  const orderedRows = useMemo(() => orderedInboxRows(sections), [sections])

  return { sections, orderedRows }
}

export function useInboxSelection({
  orderedRows,
  visible,
  selection,
  tab,
  selectedKey,
}: {
  orderedRows: readonly WorkItem[]
  visible: readonly WorkItem[]
  selection: ReadonlySet<string>
  tab: InboxTab
  selectedKey: string | null
}) {
  const selected = selectedInboxRow(orderedRows, selectedKey)

  const counts = useMemo(
    () => inboxSelectionCounts({ visible, selection, tab }),
    [visible, selection, tab],
  )

  return { selected, ...counts }
}

export function useInboxShortcuts({
  orderedRows,
  selectedKey,
  selectedKeyRef,
  setSelectedKey,
  setSelection,
  navigate,
  router,
}: {
  orderedRows: readonly WorkItem[]
  selectedKey: string | null
  selectedKeyRef: React.RefObject<string | null>
  setSelectedKey: (key: string | null) => void
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>
  navigate: ReturnType<typeof useNavigate>
  router: Pick<ReturnType<typeof useRouter>, 'buildLocation'>
}) {
  const workspace = useWorkspaceNavigation()
  const filterRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<WorkItem[]>([...orderedRows])

  useEffect(() => {
    rowsRef.current = [...orderedRows]
    selectedKeyRef.current = selectedKey
  }, [orderedRows, selectedKey, selectedKeyRef])

  const move = useCallback(
    (delta: number) => {
      setSelectedKey(
        moveListSelection(
          rowsRef.current.map(rowKey),
          selectedKeyRef.current,
          delta,
        ),
      )
    },
    [selectedKeyRef, setSelectedKey],
  )

  const openItem = useCallback(
    async (item: WorkItem, where?: 'beside' | 'below') => {
      const runId =
        item.kind === 'run_failed' || item.kind === 'run_waiting'
          ? await resolveRunForWorkItem(item).catch(() => null)
          : null

      const destination = runId ? runLink(runId) : itemLink(item)

      if (workspace && where) {
        const { href } = router.buildLocation(destination)

        const placement: Parameters<typeof workspace.open>[1] = {
          beside: true,
          title: item.title,
        }

        if (where === 'below') placement.below = true

        workspace.open(href, placement)
      } else void navigate(destination)
    },
    [navigate, router, workspace],
  )

  const openSelected = useCallback(() => {
    const item =
      rowsRef.current.find((i) => rowKey(i) === selectedKeyRef.current) ??
      rowsRef.current.at(0)

    if (item) void openItem(item)
  }, [openItem, selectedKeyRef])

  const selectCurrent = useCallback(
    (add: boolean) => {
      const item =
        rowsRef.current.find((i) => rowKey(i) === selectedKeyRef.current) ??
        rowsRef.current.at(0)

      if (!item) return
      setSelection(
        (current) => new Set([...(add ? current : []), rowKey(item)]),
      )
    },
    [selectedKeyRef, setSelection],
  )

  useShortcutScope('list')
  useRegisterShortcuts(
    useMemo(
      () =>
        listShortcuts({
          moveUp: () => move(-1),
          moveDown: () => move(1),
          next: () => move(1),
          previous: () => move(-1),
          open: openSelected,
          addToSelection: () => selectCurrent(true),
          filter: () =>
            filterRef.current
              ?.querySelector<HTMLButtonElement>('button')
              ?.focus(),
        }),
      [move, openSelected, selectCurrent],
    ),
  )

  return { filterRef, openItem }
}

export function useMarkInboxSeen({
  router,
}: {
  router: Pick<ReturnType<typeof useRouter>, 'invalidate'>
}) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (keys: string[]) =>
      notebookDataClient.rpc('mark_work_items_seen', { p_item_keys: keys }),
    // The items leave "Needs action" at once; the server catches up behind.
    onMutate: async (keys: string[]) => {
      await queryClient.cancelQueries({ queryKey: PAGES })

      const before = queryClient.getQueriesData<InfiniteData<InboxPage>>({
        queryKey: PAGES,
      })

      const seen = new Set(keys)

      for (const [queryKey, data] of before)
        if (data && queryKey[2] === 'needs-action')
          queryClient.setQueryData(queryKey, withItemsSeen(data, seen))

      toast(t('projects.inbox.markedSeen'))

      return { before }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['work-items'] })

      void router.invalidate()
    },

    onError: (cause: unknown, _keys, context) => {
      for (const [queryKey, data] of context?.before ?? [])
        queryClient.setQueryData(queryKey, data)

      toast.error(
        cause instanceof Error ? cause.message : t('projects.inbox.markFailed'),
      )
    },
  })
}

const PAGES = ['work-items', 'page'] as const
