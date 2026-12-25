import { Button } from '#/components/ui/button'
import { LoadMore } from '#/components/ui/load-more'
import { Notice } from '#/components/ui/alert'
import { TableSkeleton } from '#/components/ui/page-skeleton'
import { EmptyState } from '#/components/ui/empty-state'
import type { SearchResult } from '#/lib/search'
import { t } from '#/copy'

import { MeaningSection, PluginsSection } from './-search-hits'
import { searchPageParts } from './-search-page-model'
import type {
  SearchPageSearch,
  useSearchMeaning,
  useSearchPlugins,
  useSearchResults,
} from './-search-page-model'
import { NoResults } from './-search-no-results'
import { SearchResultsTable } from './-search-results-table'

type ResultsQuery = ReturnType<typeof useSearchResults>['query']

type MeaningModel = ReturnType<typeof useSearchMeaning>

type PluginsModel = ReturnType<typeof useSearchPlugins>

export function SearchResultsSection({
  active,
  q,
  search,
  results,
  query,
  suggestions,
  facetFilterCount,
  setSearch,
  projectNames,
  meaning,
  plugins,
}: {
  active: boolean
  q: string
  search: SearchPageSearch
  results: SearchResult[]
  query: ResultsQuery
  suggestions: { kind: string; identifier: string; title: string }[]
  facetFilterCount: number
  setSearch: (patch: Partial<SearchPageSearch>) => void
  projectNames: ReadonlyMap<string, string> | undefined
  meaning: MeaningModel
  plugins: PluginsModel
}) {
  if (!active) {
    return (
      <div className="px-4 md:px-6">
        <EmptyState
          icon="search"
          title={t('projects.searchPage.empty.title')}
          description={t('projects.searchPage.empty.body')}
        />
      </div>
    )
  }

  const pluginHits = plugins.pluginQuery.data?.hits ?? []
  const pluginProblems = plugins.pluginQuery.data?.problems ?? []

  const parts = searchPageParts({
    missed:
      !query.isError &&
      !query.isLoading &&
      results.length === 0 &&
      !query.hasNextPage,
    plugins: {
      on: plugins.showPlugins,
      pending: plugins.pluginQuery.isPending,
      hits: pluginHits.length,
      problems: pluginProblems.length,
    },
    meaning: {
      on: meaning.showMeaning,
      pending: meaning.meaningQuery.isPending,
      hits: meaning.meaningExtras.length,
    },
  })

  return (
    <>
      <SearchErrorNotice query={query} />

      {parts.waiting ? <TableSkeleton /> : null}

      {parts.noMatches ? (
        <SearchMissState
          q={q}
          search={search}
          suggestions={suggestions}
          facetFilterCount={facetFilterCount}
          setSearch={setSearch}
        />
      ) : null}

      <SearchWordResults
        results={results}
        query={query}
        q={q}
        projectNames={projectNames}
        showMeaning={meaning.showMeaning}
      />

      <LoadMore
        label={t('projects.searchPage.resultsLabel')}
        className="my-4 px-4 md:px-6"
        hasMore={query.hasNextPage}
        loading={query.isFetchingNextPage}
        onLoadMore={() => void query.fetchNextPage()}
      />

      {parts.meaning ? (
        <MeaningSection
          pending={meaning.meaningQuery.isPending}
          extras={meaning.meaningExtras}
          used={meaning.meaningQuery.data?.meaning.used}
          message={
            meaning.meaningQuery.data?.meaning.used === false
              ? meaning.meaningQuery.data.meaning.message
              : undefined
          }
        />
      ) : null}

      {parts.plugins ? (
        <PluginsSection hits={pluginHits} problems={pluginProblems} />
      ) : null}
    </>
  )
}

function SearchErrorNotice({ query }: { query: ResultsQuery }) {
  if (!query.isError) return null

  return (
    <Notice
      tone="bad"
      title={t('projects.searchPalette.error.title')}
      className="mx-4 mt-3 md:mx-6"
      action={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void query.refetch()}
        >
          {t('common.actions.tryAgain')}
        </Button>
      }
    >
      {t('projects.searchPage.errorBody')}
    </Notice>
  )
}

function SearchMissState({
  q,
  search,
  suggestions,
  facetFilterCount,
  setSearch,
}: {
  q: string
  search: SearchPageSearch
  suggestions: { kind: string; identifier: string; title: string }[]
  facetFilterCount: number
  setSearch: (patch: Partial<SearchPageSearch>) => void
}) {
  return (
    <div className="px-4 md:px-6">
      <NoResults
        q={q}
        archived={Boolean(search.archived)}
        filtered={facetFilterCount > 0}
        suggestions={suggestions.filter(
          (s) => s.identifier.toLowerCase() !== q.trim().toLowerCase(),
        )}
        onArchivedChange={(on) => setSearch({ archived: on || undefined })}
        onClear={() =>
          setSearch({
            type: undefined,
            project: undefined,
            updated: undefined,
            owner: undefined,
            from: undefined,
            to: undefined,
            filter: undefined,
          })
        }
      />
    </div>
  )
}

function SearchWordResults({
  results,
  query,
  q,
  projectNames,
  showMeaning,
}: {
  results: SearchResult[]
  query: ResultsQuery
  q: string
  projectNames: ReadonlyMap<string, string> | undefined
  showMeaning: boolean
}) {
  if (!results.length && !query.isLoading) return null

  return (
    <div
      // The set height is the table's. Phone rows are taller, so there the
      // list takes the room it needs and the sections below start after it.
      className={
        showMeaning ? 'shrink-0 max-md:h-auto! md:mb-4' : 'min-h-0 flex-1'
      }
      style={
        showMeaning
          ? {
              height: Math.min(results.length * 33 + 52, 420),
            }
          : undefined
      }
    >
      <SearchResultsTable
        results={results}
        q={q}
        projectNames={projectNames}
        isLoading={query.isLoading}
      />
    </div>
  )
}
