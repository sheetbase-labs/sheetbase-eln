import { useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { Tabs } from '#/components/ui/tabs'
import { ListHeader } from '#/components/inventory/list'
import { SavedSearches } from '#/components/search/saved-searches'
import { SEARCH_RESULT_GROUPS, searchResultGroupLabel } from '#/lib/search'
import type { SearchResultGroup } from '#/lib/search'
import { t } from '#/copy'

import type { SearchPageSearch } from './-search-page-model'

export function SearchHeader({
  active,
  q,
  matchCount,
  morePending,
  shownCount,
  typeFilterCount,
  typeTabs,
}: {
  active: boolean
  q: string
  matchCount: number | undefined
  morePending: boolean
  shownCount: number
  typeFilterCount: number
  typeTabs: React.ReactNode
}) {
  return (
    <ListHeader
      title={
        !active
          ? t('projects.searchPage.title')
          : q
            ? t('projects.searchPage.results', { query: q })
            : t('projects.searchFilter.browseTitle')
      }
      subtitle={
        active && morePending && !typeFilterCount && matchCount !== undefined
          ? t('projects.searchPage.shownOfTotal', {
              shown: shownCount,
              total: matchCount,
            })
          : undefined
      }
      tabs={typeTabs}
    />
  )
}

export function SavedSearchesPopover({
  workspaceId,
  userId,
  role,
  q,
  search,
}: {
  workspaceId: string
  userId: string
  role: string
  q: string
  search: SearchPageSearch
}) {
  const navigate = useNavigate()

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="quiet" size="sm" />}>
        {t('projects.savedSearches.title')}
      </PopoverTrigger>
      <PopoverContent
        className="w-[360px] p-3"
        aria-label={t('projects.savedSearches.title')}
      >
        <SavedSearches
          workspaceId={workspaceId}
          userId={userId}
          role={role}
          current={{
            q,
            type: search.type,
            project: search.project,
            updated: search.updated === '7d' ? '7d' : undefined,
            owner: search.owner,
            from: search.from,
            to: search.to,
            archived: search.archived,
            filter: search.filter,
            sort: search.sort,
          }}
          onApply={(next) =>
            void navigate({
              to: '/search',
              search: next,
            })
          }
        />
      </PopoverContent>
    </Popover>
  )
}

export function SearchTypeTabs({
  search,
  facets,
  matchCount,
  activeType,
  partial,
}: {
  search: SearchPageSearch
  facets: { types: Map<SearchResultGroup, number> }
  matchCount: number | undefined
  activeType: string | undefined
  partial: (count: number) => string
}) {
  return (
    <Tabs
      mode="url"
      value={activeType ?? 'all'}
      label={t('projects.searchPage.type')}
      items={[
        {
          key: 'all',
          label: t('projects.searchPage.all'),
          count: matchCount,
          link: { to: '/search', search: { ...search, type: undefined } },
        },
        ...SEARCH_RESULT_GROUPS.filter(
          (g) => facets.types.get(g) || g === activeType,
        ).map((g) => ({
          key: g,
          label: searchResultGroupLabel(g),
          count: partial(facets.types.get(g) ?? 0),
          link: {
            to: '/search' as const,
            search: { ...search, type: [g] },
          },
        })),
      ]}
    />
  )
}
