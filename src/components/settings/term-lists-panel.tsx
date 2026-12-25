import { SettingsAdd } from '#/components/shell/page-create'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsDetail } from '#/components/settings/settings-detail'
import { SettingsBody } from '#/components/settings/settings-page'
import { ListForm, TermForm } from '#/components/settings/term-list-forms'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Muted } from '#/components/ui/layout'
import { TableBox } from '#/components/ui/table'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { fetchTermLists, termListKeys } from '#/lib/term-lists'
import type { SharedTerm, SharedTermList } from '#/lib/term-lists'
import { SectionHeading } from '#/components/ui/section-heading'
import { t } from '#/copy'

const defaultClient = createDataClient()

type Editing =
  { kind: 'list'; id: string } | { kind: 'term'; key: string } | null

const listColumns: RegistryColumn<SharedTermList>[] = [
  {
    id: 'label',
    header: t('settings.termListsPanel.name'),
    accessorFn: (list) => list.label,
    cell: ({ row }) => (
      <span className="font-medium text-fg">{row.original.label}</span>
    ),
  },
  {
    id: 'key',
    header: t('settings.termListsPanel.key'),
    accessorFn: (list) => list.key,
    cell: ({ row }) => <span className="mono">{row.original.key}</span>,
  },
  {
    id: 'terms',
    header: t('settings.termListsPanel.terms'),
    accessorFn: (list) => list.terms.length,
    cell: ({ row }) => <span className="num">{row.original.terms.length}</span>,
  },
  {
    id: 'status',
    header: t('settings.termListsPanel.status'),
    accessorFn: (list) => list.lifecycle,
    cell: ({ row }) =>
      row.original.lifecycle === 'archived' ? (
        <Badge>{t('settings.termListsPanel.archived')}</Badge>
      ) : (
        <span>{t('settings.termListsPanel.active')}</span>
      ),
  },
]

const termColumns: RegistryColumn<SharedTerm>[] = [
  {
    id: 'label',
    header: t('settings.termListsPanel.termName'),
    accessorFn: (term) => term.label,
    cell: ({ row }) => (
      <span className="font-medium text-fg">{row.original.label}</span>
    ),
  },
  {
    id: 'key',
    header: t('settings.termListsPanel.termKey'),
    accessorFn: (term) => term.key,
    cell: ({ row }) => <span className="mono">{row.original.key}</span>,
  },
  {
    id: 'publicTerm',
    header: t('settings.termListsPanel.publicTerm'),
    accessorFn: (term) =>
      term.ontologyLabel ?? term.shortForm ?? term.iri ?? '',
    cell: ({ row }) =>
      row.original.iri ? (
        <span className="flex items-center gap-1.5">
          {row.original.ontologyLabel ??
            row.original.shortForm ??
            row.original.iri}
          <span className="text-label text-fg-muted">
            {row.original.ontology}
          </span>
        </span>
      ) : (
        <span className="text-fg-muted">—</span>
      ),
  },
  {
    id: 'status',
    header: t('settings.termListsPanel.status'),
    accessorFn: (term) => term.lifecycle,
    cell: ({ row }) =>
      row.original.lifecycle === 'retired' ? (
        <Badge>{t('settings.termListsPanel.retired')}</Badge>
      ) : (
        <span>{t('settings.termListsPanel.offered')}</span>
      ),
  },
]

function TermsSection({
  list,
  editing,
  canManage,
  onEdit,
}: {
  list: SharedTermList
  editing: Editing
  canManage: boolean
  onEdit: (next: Editing) => void
}) {
  const label = t('settings.termListsPanel.termsLabel', { list: list.label })
  const open = editing?.kind === 'term' && editing.key !== 'new'

  return (
    <>
      <div className="flex items-center gap-3">
        <SectionHeading level="group">{label}</SectionHeading>
        {canManage ? (
          <Button
            icon="plus"
            onClick={() => onEdit({ kind: 'term', key: 'new' })}
          >
            {t('settings.termListsPanel.newTerm')}
          </Button>
        ) : null}
      </div>
      {list.terms.length === 0 ? (
        <Muted>{t('settings.termListsPanel.noTerms')}</Muted>
      ) : (
        <TableBox>
          <RegistryGrid
            label={label}
            rows={list.terms}
            columns={termColumns}
            getRowId={(item) => item.key}
            rowSelection={open ? { [editing.key]: true } : {}}
            onRowClick={(item) => onEdit({ kind: 'term', key: item.key })}
          />
        </TableBox>
      )}
    </>
  )
}

function DetailPane({
  workspaceId,
  lists,
  list,
  editing,
  canManage,
  client,
  onClose,
  onDone,
  onSavedList,
}: {
  workspaceId: string
  lists: SharedTermList[]
  list: SharedTermList | null
  editing: Editing
  canManage: boolean
  client: DataClient
  onClose: () => void
  onDone: () => void
  onSavedList: (key: string) => void
}) {
  const term =
    editing?.kind === 'term' && editing.key !== 'new'
      ? (list?.terms.find((item) => item.key === editing.key) ?? null)
      : null

  return (
    <SettingsDetail
      label={t('settings.termListsPanel.detailsAria')}
      onClose={onClose}
    >
      {editing?.kind === 'list' ? (
        <ListForm
          key={editing.id}
          list={lists.find((item) => item.id === editing.id) ?? null}
          canManage={canManage}
          client={client}
          onSaved={onSavedList}
          onCancel={onDone}
        />
      ) : editing?.kind === 'term' && list ? (
        <TermForm
          key={`${list.id}:${editing.key}`}
          workspaceId={workspaceId}
          list={list}
          term={term}
          canManage={canManage}
          client={client}
          onSaved={onDone}
          onCancel={onDone}
        />
      ) : null}
    </SettingsDetail>
  )
}

function useTermListData(workspaceId: string, client: DataClient) {
  const queryClient = useQueryClient()

  const lists = useQuery({
    queryKey: termListKeys.all(workspaceId),
    queryFn: () => fetchTermLists(client, workspaceId, true),
    enabled: Boolean(workspaceId),
  })

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: termListKeys.all(workspaceId) })

  return { lists, refresh }
}

export function TermListsPanel({
  workspaceId,
  canManage,
  client = defaultClient,
}: {
  workspaceId: string
  canManage: boolean
  client?: DataClient
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<Editing>(null)
  const { lists, refresh } = useTermListData(workspaceId, client)

  if (lists.isError || !lists.data) {
    return (
      <SettingsBody>
        {lists.isError ? (
          <ListLoadError
            list={t('common.lists.termLists')}
            error={lists.error}
            onRetry={() => void lists.refetch()}
            retrying={lists.isFetching}
          />
        ) : (
          <LoadingBlock label={t('settings.termListsPanel.loading')} />
        )}
      </SettingsBody>
    )
  }

  const all = lists.data
  const list = all.find((item) => item.key === selected) ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <SettingsBody className="min-w-0 flex-1">
        {canManage ? (
          <SettingsAdd
            label={t('settings.termListsPanel.newList')}
            onAdd={() => setEditing({ kind: 'list', id: 'new' })}
          />
        ) : null}
        {all.length === 0 ? (
          <EmptyState
            icon="list"
            title={t('settings.termListsPanel.emptyTitle')}
            description={t('settings.termListsPanel.emptyDescription')}
          />
        ) : (
          <TableBox>
            <RegistryGrid
              label={t('settings.termListsPanel.listsLabel')}
              rows={all}
              columns={listColumns}
              getRowId={(item) => item.key}
              rowSelection={selected ? { [selected]: true } : {}}
              onRowClick={(item) => {
                setSelected(item.key)
                setEditing({ kind: 'list', id: item.id })
              }}
            />
          </TableBox>
        )}
        {list ? (
          <TermsSection
            list={list}
            editing={editing}
            canManage={canManage}
            onEdit={setEditing}
          />
        ) : null}
      </SettingsBody>
      <DetailPane
        workspaceId={workspaceId}
        lists={all}
        list={list}
        editing={editing}
        canManage={canManage}
        client={client}
        onClose={() => setEditing(null)}
        onDone={() => {
          void refresh()
          setEditing(null)
        }}
        onSavedList={(key) => {
          void refresh()
          setSelected(key)
          setEditing(null)
        }}
      />
    </div>
  )
}
