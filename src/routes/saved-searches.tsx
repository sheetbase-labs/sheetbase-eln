import { useMemo, useState } from 'react'
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router'

import { ListHeader, ListToolbar } from '#/components/inventory/list'
import { useListArrange } from '#/components/inventory/list-arrange'
import { ownerColumn } from '#/components/inventory/list-columns'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useSavedSearches } from '#/components/search/use-saved-searches'
import { EmptyState } from '#/components/ui/empty-state'
import { Tabs } from '#/components/ui/tabs'
import { formatDate } from '#/lib/format-date'
import { savedQueryToSearch } from '#/lib/search'
import type { SavedQuery } from '#/lib/search'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'
import {
  DeleteSavedSearchDialog,
  RenameSavedSearchDialog,
  SavedSearchActions,
} from './-saved-search-parts'

export const Route = createFileRoute('/saved-searches')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: SavedSearchesPage,
})

const WHO_OPTIONS = ['all', 'shared', 'mine'] as const

type Who = (typeof WHO_OPTIONS)[number]

function parseWho(value: string): Who {
  return WHO_OPTIONS.find((option) => option === value) ?? 'all'
}

function isFor(search: SavedQuery, who: Who): boolean {
  return (
    who === 'all' || (who === 'shared') === (search.visibility === 'workspace')
  )
}

function whoLabel(who: Who): string {
  if (who === 'all') return t('projects.savedSearches.whoAll')

  return who === 'shared'
    ? t('projects.savedSearches.whoShared')
    : t('projects.savedSearches.whoMine')
}

function SavedSearchesPage() {
  const { context } = Route.useRouteContext()
  const navigate = useNavigate()

  const {
    list,
    saved,
    memberNames,
    remove,
    setVisibility,
    rename,
    failureText,
    canShare,
    canChange,
    markUsed,
  } = useSavedSearches({
    workspaceId: context.workspace?.id ?? '',
    userId: context.user.id,
    role: context.workspace?.role,
  })

  const [q, setQ] = useState('')
  const [who, setWho] = useState<Who>('all')
  const [renaming, setRenaming] = useState<SavedQuery | null>(null)
  const [newName, setNewName] = useState('')
  const [deleting, setDeleting] = useState<SavedQuery | null>(null)

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()

    return saved.filter(
      (s) =>
        isFor(s, who) &&
        (!needle ||
          s.name.toLowerCase().includes(needle) ||
          s.query.toLowerCase().includes(needle)),
    )
  }, [saved, q, who])

  const open = (s: SavedQuery) => {
    markUsed(s)
    void navigate({ to: '/search', search: savedQueryToSearch(s) })
  }

  const owners = useMemo(
    () => new Map(Object.entries(memberNames)),
    [memberNames],
  )

  const columns = useMemo<RegistryColumn<SavedQuery>[]>(
    () => [
      {
        id: 'name',
        header: t('projects.savedSearches.columns.name'),
        size: 240,
        accessorFn: (r) => r.name,
        meta: { grow: true },
        cell: ({ row }) => (
          <span className="truncate text-fg">{row.original.name}</span>
        ),
      },
      {
        id: 'search',
        header: t('projects.savedSearches.columns.search'),
        size: 220,
        accessorFn: (r) => r.facets?.text ?? r.query,
        meta: {
          headerClassName: 'max-md:hidden',
          cellClassName: 'max-md:hidden',
        },
        cell: ({ row }) => (
          <span className="truncate text-fg-muted">
            {row.original.facets?.text ?? row.original.query}
          </span>
        ),
      },
      {
        id: 'visibility',
        header: t('projects.savedSearches.columns.visibility'),
        size: 120,
        accessorFn: (r) =>
          r.visibility === 'workspace'
            ? t('projects.savedSearches.visibilityShared')
            : t('projects.savedSearches.visibilityPrivate'),
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {row.original.visibility === 'workspace'
              ? t('projects.savedSearches.visibilityShared')
              : t('projects.savedSearches.visibilityPrivate')}
          </span>
        ),
      },
      ownerColumn(
        (r) => r.savedBy,
        owners,
        t('projects.savedSearches.columns.savedBy'),
      ),
      {
        id: 'lastUsed',
        header: t('projects.savedSearches.columns.lastUsed'),
        size: 120,
        accessorFn: (r) =>
          r.lastUsed ? new Date(r.lastUsed).toISOString() : '',
        meta: {
          headerClassName: 'max-md:hidden text-right',
          cellClassName: 'max-md:hidden text-right',
        },
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {row.original.lastUsed
              ? formatDate(new Date(row.original.lastUsed).toISOString())
              : '—'}
          </span>
        ),
      },
      {
        id: 'updated',
        header: t('projects.savedSearches.columns.saved'),
        size: 120,
        accessorFn: (r) => new Date(r.ts).toISOString(),
        meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {formatDate(new Date(row.original.ts).toISOString())}
          </span>
        ),
      },
      {
        id: 'actions',
        header: '',
        size: 76,
        meta: { cellClassName: 'text-right' },
        cell: ({ row }) => {
          const s = row.original

          if (!canChange(s)) return null

          return (
            <SavedSearchActions
              search={s}
              canShare={canShare}
              onRename={(search) => {
                setNewName(search.name)
                setRenaming(search)
              }}
              onShare={(search) => {
                setVisibility.mutate({
                  id: search.id,
                  visibility: 'workspace',
                })
              }}
              onStopSharing={(search) => {
                setVisibility.mutate({ id: search.id, visibility: 'private' })
              }}
              onDelete={setDeleting}
            />
          )
        },
      },
    ],
    [owners, canChange, canShare, setVisibility],
  )

  const arrange = useListArrange({ rows, columns })

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('projects.savedSearches.title')}
        tabs={
          <Tabs
            mode="state"
            variant="strip"
            label={t('projects.savedSearches.whoLabel')}
            value={who}
            onValueChange={(value) => setWho(parseWho(value))}
            items={WHO_OPTIONS.map((key) => ({
              key,
              label: whoLabel(key),
              count: list.isPending
                ? undefined
                : saved.filter((s) => isFor(s, key)).length,
            }))}
          />
        }
      />
      <ListToolbar
        q={q}
        onSearch={setQ}
        placeholder={t('projects.savedSearches.filterPlaceholder')}
        label={t('projects.savedSearches.filterLabel')}
        arrange={arrange}
      />
      {failureText ? (
        <p
          role="alert"
          className="m-0 px-4 pt-3 text-body text-danger-text md:px-6"
        >
          {failureText}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
        {list.isError ? (
          <p
            role="alert"
            className="m-0 px-4 pt-3 text-body text-danger-text md:px-6"
          >
            {t('projects.savedSearches.loadFailed')}
          </p>
        ) : !list.isPending && !saved.length ? (
          <div className="px-4 md:px-6">
            <EmptyState
              icon="search"
              title={t('projects.savedSearches.pageEmptyTitle')}
              description={t('projects.savedSearches.pageEmptyBody')}
            />
          </div>
        ) : (
          <RegistryGrid
            label={t('projects.savedSearches.title')}
            {...arrange.grid}
            phoneRows
            columns={columns}
            getRowId={(s) => s.id}
            selectable={false}
            onRowClick={open}
            isLoading={list.isPending}
          />
        )}
      </div>

      <RenameSavedSearchDialog
        search={renaming}
        name={newName}
        pending={rename.isPending}
        onNameChange={setNewName}
        onClose={() => setRenaming(null)}
        onSubmit={(input) =>
          rename.mutate(input, { onSuccess: () => setRenaming(null) })
        }
      />

      <DeleteSavedSearchDialog
        search={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(search) => remove.mutate(search.id)}
      />
    </div>
  )
}
