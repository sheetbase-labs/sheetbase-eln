import { useCallback, useEffect, useState } from 'react'
import { createFileRoute, redirect } from '@tanstack/react-router'
import type { GroupNode } from '@sheetbase-labs/sheetbase-shared'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { useProjectNameMap } from '#/components/experiments/experiments-data'
import type { WorkspaceMemberIdentity } from '#/components/projects/project-data'
import {
  fetchSearchFacets,
  parseSearchDay,
  searchQueryKeys,
} from '#/lib/search'
import {
  completeFilter,
  encodeFilter,
  normaliseFilterParam,
  parseSearchSort,
} from '#/lib/search-filter'
import { notebookDataClient } from '#/lib/notebook-data'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useSearchFields } from '#/components/search/use-search-fields'
import { useSearchAi } from './-search-ai'

import {
  readMeaningPreference,
  writeMeaningPreference,
  useSearchFacets,
  useSearchMeaning,
  useSearchPlugins,
  useSearchResults,
} from './-search-page-model'
import type { SearchPageSearch } from './-search-page-model'
import { SearchControls } from './-search-controls'
import {
  SavedSearchesPopover,
  SearchHeader,
  SearchTypeTabs,
} from './-search-header'
import { SearchResultsSection } from './-search-results'

export { searchMatchCount } from './-search-page-model'

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- URL search values arrive unparsed; this is the decoder that yields text or nothing.
function urlText(value: unknown): string | undefined {
  const parsed = z.string().safeParse(value)

  return parsed.success ? parsed.data : undefined
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- URL search values arrive unparsed; this is the decoder that yields the text entries.
function urlTextList(value: unknown): string[] | undefined {
  const parsed = z.array(z.unknown()).safeParse(value)

  if (!parsed.success) return undefined

  return parsed.data.flatMap((entry) => {
    const text = z.string().safeParse(entry)

    return text.success ? [text.data] : []
  })
}

export const Route = createFileRoute('/search')({
  validateSearch: (search): SearchPageSearch => ({
    q: urlText(search.q),
    type: urlTextList(search.type),
    project: urlTextList(search.project),
    updated: search.updated === '7d' ? '7d' : undefined,
    owner: urlText(search.owner) || undefined,
    from: parseSearchDay(search.from),
    to: parseSearchDay(search.to),
    archived:
      search.archived === true || search.archived === 'true' || undefined,
    filter: normaliseFilterParam(search.filter),
    sort: parseSearchSort(search.sort),
    builder: search.builder === true || search.builder === 'true' || undefined,
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: SearchPage,
})

function SearchPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const { context } = Route.useRouteContext()
  const q = search.q ?? ''

  const facetsState = useSearchFacets(search)

  const projectNames = useProjectNameMap()

  const resultsModel = useSearchResults({
    search,
    active: facetsState.active,
    q,
    treeFilter: facetsState.treeFilter,
  })

  const workspaceId = context.workspace?.id ?? ''
  const [meaningOn, setMeaningOn] = useState(readMeaningPreference)

  const meaning = useSearchMeaning({
    workspaceId,
    q,
    filterCount: facetsState.filterCount,
    meaningOn,
  })

  const plugins = useSearchPlugins({
    workspaceId,
    q,
    filterCount: facetsState.filterCount,
  })

  const members = useQuery({
    queryKey: ['ui-port', 'workspace-members'],
    queryFn: () =>
      notebookDataClient.rpc<WorkspaceMemberIdentity[]>(
        'workspace_members_list',
        {},
      ),
    enabled: facetsState.active,
    staleTime: 60_000,
  })

  const setSearch = useCallback(
    (patch: Partial<SearchPageSearch>) =>
      void navigate({
        to: '/search',
        search: (s) => ({ ...s, ...patch }),
      }),
    [navigate],
  )

  const [draft, setDraft] = useState(q)
  useEffect(() => setDraft(q), [q])

  const [builderOpen, setBuilderOpen] = useState(Boolean(search.builder))
  const [focusId, setFocusId] = useState<string | undefined>()

  useEffect(() => {
    if (!search.builder) return
    setBuilderOpen(true)
    void navigate({
      to: '/search',
      search: (s) => ({ ...s, builder: undefined }),
      replace: true,
    })
  }, [search.builder, navigate])

  const [draftTree, setDraftTree] = useState<GroupNode | null>(null)

  const filterFields = useSearchFields(resultsModel.typeFields)
  const draftComplete = draftTree ? completeFilter(draftTree) : undefined
  const draftEncoded = draftComplete ? encodeFilter(draftComplete) : undefined

  const draftCount = useQuery({
    queryKey: [
      'search-draft-count',
      ...searchQueryKeys.search(resultsModel.facetFilters),
      draftEncoded ?? null,
    ],
    queryFn: async () => {
      const rows = await fetchSearchFacets(notebookDataClient, {
        ...resultsModel.facetFilters,
        filter: draftComplete,
      })

      return rows.reduce((sum, row) => sum + row.count, 0)
    },
    enabled: builderOpen && Boolean(draftEncoded),
    staleTime: 10_000,
  })

  const ai = useSearchAi({
    draft,
    setDraft,
    filterFields,
    setSearch,
    onOpenBuilder: () => setBuilderOpen(true),
  })

  const closeBuilder = () => {
    setBuilderOpen(false)
    setFocusId(undefined)
    setDraftTree(null)
  }

  const savedEl = context.workspace ? (
    <SavedSearchesPopover
      workspaceId={context.workspace.id}
      userId={context.user.id}
      role={context.workspace.role}
      q={q}
      search={search}
    />
  ) : null

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {facetsState.active ? (
        <SearchHeader
          active={facetsState.active}
          q={q}
          matchCount={resultsModel.matchCount}
          morePending={resultsModel.morePending}
          shownCount={resultsModel.results.length}
          typeFilterCount={facetsState.typeFilter.length}
          typeTabs={
            <SearchTypeTabs
              search={search}
              facets={resultsModel.facets}
              matchCount={resultsModel.matchCount}
              activeType={facetsState.activeType}
              partial={resultsModel.partial}
            />
          }
        />
      ) : null}
      <SearchControls
        search={search}
        setSearch={setSearch}
        results={resultsModel}
        facetsState={facetsState}
        projectNames={projectNames.data}
        members={members.data}
        meaningAvailable={meaning.meaningAvailable}
        meaningOn={meaningOn}
        onMeaningChange={(on) => {
          setMeaningOn(on)
          writeMeaningPreference(on)
        }}
        controls={{
          draft,
          setDraft,
          builderOpen,
          focusId,
          setFocusId,
          draftTree,
          setDraftTree,
          filterFields,
          draftEncoded,
          draftCount,
          ai,
          closeBuilder,
          openBuilder: () => setBuilderOpen(true),
          toggleBuilder: () =>
            builderOpen ? closeBuilder() : setBuilderOpen(true),
          saved: savedEl,
        }}
      />
      <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
        <SearchResultsSection
          active={facetsState.active}
          q={q}
          search={search}
          results={resultsModel.results}
          query={resultsModel.query}
          suggestions={resultsModel.suggestionQuery.data ?? []}
          facetFilterCount={facetsState.facetFilterCount}
          setSearch={setSearch}
          projectNames={projectNames.data}
          meaning={meaning}
          plugins={plugins}
        />
      </div>
    </div>
  )
}
