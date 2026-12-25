import {
  createFileRoute,
  useNavigate,
  useRouter,
  useSearch,
} from '@tanstack/react-router'
import type { ReactElement } from 'react'

import { useReviewQueueFacts } from '#/lib/review-queue'

import { inboxSearchSchema, types } from './-inbox-model'
import type { InboxSearch } from './-inbox-model'
import {
  useInboxFilters,
  useInboxList,
  useInboxRows,
  useInboxSelection,
  useInboxShortcuts,
  useInboxViewState,
  useMarkInboxSeen,
} from './-inbox-page-model'
import { InboxHeader, InboxList, InboxToolbar } from './-inbox-page-parts'

export const Route = createFileRoute('/inbox')({
  validateSearch: (search): InboxSearch => inboxSearchSchema.parse(search),
  component: Inbox,
})

export interface InboxDeps {
  search: InboxSearch
  navigate: ReturnType<typeof useNavigate>
  router: Pick<ReturnType<typeof useRouter>, 'buildLocation' | 'invalidate'>
  notificationSettingsLink?: ReactElement
}

export function Inbox() {
  const search = useSearch({ from: '/inbox' })
  const navigate = useNavigate()
  const router = useRouter()

  return <InboxPage search={search} navigate={navigate} router={router} />
}

export function InboxPage({
  search,
  navigate,
  router,
  notificationSettingsLink,
}: InboxDeps) {
  const { tab, type } = useInboxFilters(search)

  const view = useInboxViewState({ search, navigate })

  const rows = useInboxRows({ tab, type, later: view.later })
  const list = useInboxList(rows, view.expandedRepeats)

  const shortcuts = useInboxShortcuts({
    orderedRows: list.orderedRows,
    selectedKey: view.selectedKey,
    selectedKeyRef: view.selectedKeyRef,
    setSelectedKey: view.setSelectedKey,
    setSelection: view.setSelection,
    navigate,
    router,
  })

  const { selected, selectedCount, selectedSeenKeys, markableKeys } =
    useInboxSelection({
      orderedRows: list.orderedRows,
      visible: rows.visible,
      selection: view.selection,
      tab,
      selectedKey: view.selectedKey,
    })

  const markSeen = useMarkInboxSeen({ router })
  const queue = useReviewQueueFacts(rows.reviewItems)

  const page = rows.page

  const countsKnown = Boolean(page)

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <InboxHeader
          hasNextPage={Boolean(rows.query.hasNextPage)}
          markableCount={markableKeys.length}
          marking={markSeen.isPending}
          onMarkSeen={() => markSeen.mutate(markableKeys)}
          tab={tab}
          onSelectTab={view.selectTab}
          countsKnown={countsKnown}
          tabCount={(name) => page?.tabs[name] ?? 0}
          notificationSettingsLink={notificationSettingsLink}
        />

        <InboxToolbar
          filterRef={shortcuts.filterRef}
          type={type}
          onSelectType={view.selectType}
          countsKnown={countsKnown}
          typeCount={(name) => page?.types[name] ?? 0}
          selectedCount={selectedCount}
          marking={markSeen.isPending}
          onMarkSelected={() => {
            markSeen.mutate(selectedSeenKeys)
            view.setSelection(new Set())
          }}
          onClearSelection={() => view.setSelection(new Set())}
        />

        <InboxList
          query={rows.query}
          rows={rows}
          orderedRowCount={list.orderedRows.length}
          onExpandLater={() => view.setLater(true)}
          sections={list.sections}
          tab={tab}
          selection={view.selection}
          onSelectionChange={view.setSelection}
          selected={selected}
          cursor={view.selectedKey !== null}
          expandedRepeats={view.expandedRepeats}
          onExpandedRepeatsChange={view.setExpandedRepeats}
          onOpenItem={shortcuts.openItem}
          onSelectKey={view.setSelectedKey}
          onCollapseLater={() => view.setLater(false)}
          type={type}
          typeLabel={
            type
              ? (types.find(([name]) => name === type)?.[1] ?? type)
              : undefined
          }
          onClearType={() => view.selectType(undefined)}
          queue={queue}
        />
      </div>
    </div>
  )
}
