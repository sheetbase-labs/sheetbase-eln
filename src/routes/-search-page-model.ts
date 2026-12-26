import { useMemo } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import type { SemanticHit } from '#/lib/ai-embeddings'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import {
  getSemanticSettingsFn,
  hybridSearchFn,
  pluginSearchFn,
} from '#/lib/semantic-search-actions'
import {
  executeSearch,
  fetchSearchFacets,
  summariseSearchFacets,
  filterSearchResults,
  searchDidYouMean,
  searchQueryKeys,
  searchResultGroup,
  SEARCH_PAGE_SIZE,
  SEARCH_RESULT_GROUPS,
  urlFiltersToSearchFilters,
} from '#/lib/search'
import type { SearchResultGroup } from '#/lib/search'
import { notebookDataClient } from '#/lib/notebook-data'
import { typeSearchFields } from '#/lib/search-fields'
import { countConditions, decodeFilter } from '#/lib/search-filter'
import type { FilterParam, SearchSort } from '#/lib/search-filter'
import type { GroupNode } from '@sheetbase-labs/sheetbase-shared'

export interface SearchPageSearch {
  q?: string
  type?: string[]
  project?: string[]
  updated?: 'any' | '7d'
  owner?: string
  from?: string
  to?: string
  archived?: boolean

  filter?: FilterParam
  sort?: SearchSort

  builder?: boolean
}

const MEANING_KEY = 'sheetbase.search.byMeaning'

export function readMeaningPreference(): boolean {
  try {
    return window.localStorage.getItem(MEANING_KEY) !== 'off'
  } catch {
    return true
  }
}

export function writeMeaningPreference(on: boolean): void {
  try {
    window.localStorage.setItem(MEANING_KEY, on ? 'on' : 'off')
  } catch {
    // The choice just won't be remembered.
  }
}

export function searchMatchCount(
  loadedCount: number,
  shownCount: number,
  total: number | undefined,
): number {
  return total !== undefined && loadedCount === shownCount ? total : shownCount
}

export function useSearchResults({
  search,
  active,
  q,
  treeFilter,
}: {
  search: SearchPageSearch
  active: boolean
  q: string
  treeFilter: GroupNode | undefined
}) {
  const baseFilters = urlFiltersToSearchFilters(
    {
      q,
      type: search.type,
      project: search.project,
      updated: search.updated,
      owner: search.owner,
      from: search.from,
      to: search.to,
      archived: search.archived,
      filter: treeFilter,
      sort: search.sort,
    },
    0,
    SEARCH_PAGE_SIZE,
  )

  const query = useInfiniteQuery({
    queryKey: [...searchQueryKeys.search(baseFilters), search.type ?? []],
    queryFn: ({ pageParam }) =>
      executeSearch(notebookDataClient, { ...baseFilters, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const total = lastPage.at(0)?.totalCount

      // By rows asked for: a page can hold fewer than the search returned.
      const next = allPages.length * SEARCH_PAGE_SIZE

      return total !== undefined && next < total ? next : undefined
    },
    enabled: active,
    staleTime: 10_000,
  })

  const loaded = useMemo(() => query.data?.pages.flat() ?? [], [query.data])

  const totalCount = query.data?.pages.at(-1)?.at(0)?.totalCount

  const results = filterSearchResults(loaded, {
    type: search.type,
    project: search.project,
    updated: search.updated,
    owner: search.owner,
    from: search.from,
    to: search.to,
  })

  // A search that failed, or is still running, has not counted anything.
  const matchCount = query.data
    ? searchMatchCount(loaded.length, results.length, totalCount)
    : undefined

  const facetFilters = {
    ...baseFilters,
    projectId: undefined,
    kind: undefined,
    resultType: undefined,
    limit: undefined,
    offset: undefined,
  }

  const facetQuery = useQuery({
    queryKey: ['search-facets', ...searchQueryKeys.search(facetFilters)],
    queryFn: () => fetchSearchFacets(notebookDataClient, facetFilters),
    enabled: active,
    staleTime: 10_000,
  })

  const serverFacets = useMemo(
    () =>
      facetQuery.data
        ? summariseSearchFacets(facetQuery.data, {
            type: search.type,
            project: search.project,
          })
        : null,
    [facetQuery.data, search.type, search.project],
  )

  const morePending = Boolean(query.hasNextPage)

  const partial = (count: number) =>
    morePending && !serverFacets ? `${count}+` : String(count)

  const suggestionQuery = useQuery({
    queryKey: ['did-you-mean', q],
    queryFn: () => searchDidYouMean(notebookDataClient, q),

    enabled:
      q.trim().length > 0 &&
      results.length === 0 &&
      !query.isLoading &&
      !query.isError,
    staleTime: 30_000,
  })

  const loadedFacets = useMemo(() => {
    const types = new Map<SearchResultGroup, number>()
    const projects = new Map<string, number>()

    for (const r of results) {
      const g = searchResultGroup(r)
      types.set(g, (types.get(g) ?? 0) + 1)

      if (r.projectId)
        projects.set(r.projectId, (projects.get(r.projectId) ?? 0) + 1)
    }

    return { types, projects }
  }, [results])

  const facets = serverFacets ?? loadedFacets

  const searchType = search.type ?? []

  const group =
    searchType.length === 1
      ? z.enum(SEARCH_RESULT_GROUPS).safeParse(searchType[0]).data
      : undefined

  const typeFields = useMemo(
    () => typeSearchFields(loaded, group),
    [loaded, group],
  )

  return {
    baseFilters,
    facetFilters,
    query,
    results,
    matchCount,
    facets,
    partial,
    morePending,
    suggestionQuery,
    typeFields,
  }
}

export function useSearchMeaning({
  workspaceId,
  q,
  filterCount,
  meaningOn,
}: {
  workspaceId: string
  q: string
  filterCount: number

  meaningOn: boolean
}) {
  const semanticSettings = useQuery({
    queryKey: ['semantic-settings', workspaceId],
    queryFn: () => getSemanticSettingsFn({ data: { workspaceId } }),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  })

  const meaningAvailable = semanticSettings.data?.settings.enabled === true

  const showMeaning =
    meaningAvailable && meaningOn && q.trim().length > 0 && filterCount === 0

  const meaningQuery = useQuery({
    queryKey: ['semantic-hits', workspaceId, q.trim()],
    queryFn: () =>
      hybridSearchFn({ data: { workspaceId, query: q.trim(), limit: 20 } }),
    enabled: showMeaning,
    staleTime: 30_000,
  })

  const meaningExtras = useMemo<SemanticHit[]>(
    () =>
      (meaningQuery.data?.hits ?? [])
        .filter((hit) => hit.byMeaning && !hit.byWords)
        .map((hit) => ({
          type: hit.type,
          id: hit.id,
          title: hit.title,
          identifier: hit.identifier,
          kind: hit.kind,
          status: hit.status,
          archived: hit.archived,
          deepLink: hit.deepLink,
          projectId: null,
          parentType: null,
          parentId: null,
          passage: hit.context,
          similarity: hit.similarity ?? 0,
        })),
    [meaningQuery.data],
  )

  return {
    meaningAvailable,
    showMeaning,
    meaningQuery,
    meaningExtras,
  }
}

export function useSearchPlugins({
  workspaceId,
  q,
  filterCount,
}: {
  workspaceId: string
  q: string
  filterCount: number
}) {
  const pluginPoints = useExtensionPoints()

  const showPlugins =
    pluginPoints.data['search-providers'].length > 0 &&
    q.trim().length > 0 &&
    filterCount === 0

  const pluginQuery = useQuery({
    queryKey: ['plugin-search-hits', workspaceId, q.trim()],
    queryFn: () => pluginSearchFn({ data: { workspaceId, query: q.trim() } }),
    enabled: showPlugins && Boolean(workspaceId),
    staleTime: 30_000,
    retry: false,
  })

  return { showPlugins, pluginQuery }
}

/**
 * Which parts of the results page have something to say. A search that only a
 * plugin can answer, such as a drawn structure, must not open with "No matches"
 * and two empty sections above what the plugin found.
 */
export function searchPageParts({
  missed,
  plugins,
  meaning,
}: {
  /** The search by words finished and found nothing. */
  missed: boolean
  plugins: { on: boolean; pending: boolean; hits: number; problems: number }
  meaning: { on: boolean; pending: boolean; hits: number }
}) {
  const waiting = missed && plugins.on && plugins.pending
  const answered = missed && plugins.on && plugins.hits > 0
  const meaningEmpty = meaning.pending || meaning.hits === 0

  return {
    waiting,
    noMatches: missed && !waiting && !answered,
    meaning: meaning.on && !((waiting || answered) && meaningEmpty),
    plugins: plugins.on && plugins.hits + plugins.problems > 0,
  }
}

/**
 * The number on the All tab: everything listed below it, by words and by
 * plugins. Nothing is claimed while a plugin may still add to an empty list.
 */
export function allTabCount(
  matchCount: number | undefined,
  plugins: { on: boolean; pending: boolean; hits: number },
): number | undefined {
  if (matchCount === undefined || !plugins.on) return matchCount

  if (matchCount === 0 && plugins.pending) return undefined

  return matchCount + plugins.hits
}

export function useSearchFacets(search: SearchPageSearch) {
  const treeFilter = useMemo(() => decodeFilter(search.filter), [search.filter])
  const filterCount = treeFilter ? countConditions(treeFilter) : 0
  const sort = search.sort ?? 'relevance'
  const q = search.q ?? ''

  const active = q.trim().length > 0 || filterCount > 0
  const typeFilter = search.type ?? []
  const projectFilter = search.project ?? []
  const updatedFilter = search.updated ?? 'any'

  const dateRangeSet = Boolean(search.from || search.to)

  return {
    q,
    treeFilter,
    filterCount,
    sort,
    active,
    typeFilter,
    projectFilter,
    updatedFilter,
    dateRangeSet,
    activeType: typeFilter.length === 1 ? typeFilter[0] : undefined,
    facetFilterCount:
      filterCount +
      typeFilter.length +
      projectFilter.length +
      (updatedFilter === '7d' ? 1 : 0) +
      (search.owner ? 1 : 0) +
      (dateRangeSet ? 1 : 0),
  }
}
