import { ModelFieldValueText } from '#/components/models/person-names'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useBulkSelection } from '#/components/inventory/bulk-selection'
import { useListView } from '#/lib/list-views'
import { ListToolbar, MobileList } from '#/components/inventory/list'
import { useColumnFilter } from '#/components/inventory/column-filter'
import { useListArrange } from '#/components/inventory/list-arrange'
import { pickerStatus } from '#/components/record-picker/record-picker-data'
import { displayModelFieldValue } from '#/lib/model-fields'
import { downloadTextFile } from '#/lib/download'
import { toast } from '#/components/ui/sonner'
import { HelpText } from '#/components/ui/help-text'
import { Icon } from '#/components/icons'
import { SpecVerdictBadge } from '#/components/results/spec-verdict'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  fetchFieldLimits,
  fetchKindResults,
  qualityKeys,
  useQualityOptions,
  worstVerdict,
} from '#/lib/result-quality'
import type { SpecVerdict } from '#/lib/result-quality'
import {
  filterRecordModelRecords,
  recordFieldValue,
  recordModelCsv,
  useRecordModelFields,
  useRecordModelRecords,
  useWorkspaceRecordModel,
} from './models-data'
import type { RecordModelRecord } from './models-data'
import { SubtypeObjects } from './model-subtype-ui'
import {
  PluginActionBar,
  usePluginTableHooks,
} from '#/components/extensions/table-hooks'
import { CellDisplayView } from '#/components/extensions/cell-display'
import { PluginCell } from '#/components/extensions/plugin-cell-renderer'
import { RecordBoard } from '#/components/inventory/record-board'
import type { ListLayout } from '#/components/inventory/list-layout'
import { LayoutSwitch, useListLayout } from '#/components/inventory/list-layout'
import { hasCapability } from '#/lib/capability'
import { t } from '#/copy'

export function RecordModelRecords({
  modelKey,
  role,
}: {
  modelKey: string

  role?: string | null
}) {
  const model = useWorkspaceRecordModel(modelKey)

  if (model.data?.parent_key) return <SubtypeObjects modelKey={modelKey} />

  return <RecordModelRecordList modelKey={modelKey} role={role} />
}

function useRecordList(modelKey: string) {
  const model = useWorkspaceRecordModel(modelKey)
  const fieldsQuery = useRecordModelFields(modelKey)
  const recordsQuery = useRecordModelRecords(modelKey)

  const fields = useMemo(() => fieldsQuery.data ?? [], [fieldsQuery.data])
  const records = useMemo(() => recordsQuery.data ?? [], [recordsQuery.data])

  const [q, setQ] = useState('')
  const [results, setResults] = useState<'' | 'out'>('')

  const quality = useQualityOptions(model.data?.workspace_id)

  const limitsQuery = useQuery({
    queryKey: qualityKeys.limits(modelKey),
    queryFn: () => fetchFieldLimits(notebookDataClient, modelKey),
    enabled: quality.specLimits,
  })

  const judged = quality.specLimits && (limitsQuery.data?.length ?? 0) > 0

  const outOfSpec = useQuery({
    queryKey: qualityKeys.kindResults(modelKey),
    queryFn: () => fetchKindResults(notebookDataClient, modelKey),
    enabled: judged,
  })

  const verdictByRecord = useMemo(() => {
    const grouped = new Map<string, { verdict: SpecVerdict }[]>()

    for (const r of outOfSpec.data ?? []) {
      grouped.set(r.recordId, [
        ...(grouped.get(r.recordId) ?? []),
        { verdict: r.verdict },
      ])
    }

    return new Map(
      [...grouped].map(([id, list]) => [id, worstVerdict(list)] as const),
    )
  }, [outOfSpec.data])

  const searched = useMemo(() => {
    const matching = filterRecordModelRecords(records, fields, { q })

    return judged && results === 'out'
      ? matching.filter((record) => {
          const verdict = verdictByRecord.get(record.id)

          return verdict === 'fail' || verdict === 'alert'
        })
      : matching
  }, [records, fields, q, judged, results, verdictByRecord])

  const bulk = useBulkSelection()
  const view = useListView(`model-records:${modelKey}`)

  const plugin = usePluginTableHooks({
    modelKey,
    fields,
    records,
    ready: !fieldsQuery.isLoading && !recordsQuery.isLoading,
  })

  const columns = useMemo<RegistryColumn<RecordModelRecord>[]>(() => {
    const base: RegistryColumn<RecordModelRecord>[] = [
      {
        id: 'identifier',
        header: t('library.models.recordModelRecords.id'),
        accessorFn: (record) => record.identifier,
        cell: ({ row }) => (
          <span className="mono">{row.original.identifier}</span>
        ),
      },
      {
        id: 'title',
        header: t('library.models.recordModelRecords.name'),
        accessorFn: (record) => record.title,
        cell: ({ row }) => (
          <Link to="/records/$recordId" params={{ recordId: row.original.id }}>
            {row.original.title}
          </Link>
        ),
        meta: { cellClassName: 'min-w-[180px]' },
      },
    ]

    const statusColumn: RegistryColumn<RecordModelRecord> = {
      id: 'status',
      meta: { cellClassName: 'min-w-[120px]!' },
      header: t('library.models.recordModelRecords.status'),
      accessorFn: (record) => record.status,
      cell: ({ row }) => {
        const mapped = pickerStatus(row.original.status)

        return <Status tone={mapped.tone}>{mapped.label}</Status>
      },
    }

    const judgedColumns: RegistryColumn<RecordModelRecord>[] = judged
      ? [
          {
            id: 'result',
            header: t('quality.limits.column'),
            accessorFn: (record) => verdictByRecord.get(record.id) ?? '',
            cell: ({ row }) => {
              const verdict = verdictByRecord.get(row.original.id)

              return verdict ? (
                <SpecVerdictBadge verdict={verdict} short />
              ) : (
                <span className="text-fg-faint">—</span>
              )
            },
          },
        ]
      : []

    return [
      ...base,
      ...fields.map<RegistryColumn<RecordModelRecord>>((field) => ({
        id: `field:${field.fieldName}`,
        header: field.label,
        accessorFn: (record) =>
          displayModelFieldValue(
            field,
            recordFieldValue(record, field.fieldName),
          ),
        cell: ({ row }) => {
          const renderer = plugin.cellRenderer(field)

          if (renderer)
            return (
              <PluginCell
                extensionKey={renderer.extensionKey}
                itemId={renderer.itemId}
                value={recordFieldValue(row.original, field.fieldName)}
              />
            )
          const display = plugin.cellDisplay(field)

          return display ? (
            <CellDisplayView
              spec={display}
              value={recordFieldValue(row.original, field.fieldName)}
            />
          ) : (
            <span className="block max-w-[240px] truncate">
              <ModelFieldValueText
                field={field}
                value={recordFieldValue(row.original, field.fieldName)}
              />
            </span>
          )
        },
        meta: { cellClassName: 'max-w-[240px]' },
      })),
      statusColumn,
      ...judgedColumns,
      ...plugin.columns,
    ]
  }, [fields, modelKey, judged, verdictByRecord, plugin])

  const { filter, rows: visible } = useColumnFilter(columns, searched, records)
  const arrange = useListArrange({ rows: visible, columns, view })

  const selected = useMemo(
    () => visible.filter((record) => bulk.has(record.id)),
    [visible, bulk],
  )

  const exportCsv = () => {
    const csv = recordModelCsv(visible, fields)

    try {
      downloadTextFile(
        `${model.data?.key ?? modelKey}-records.csv`,
        csv,
        'text/csv;charset=utf-8',
      )
    } catch (error) {
      toast.error(
        t('library.models.recordModelRecords.couldNotExportRecords'),
        {
          description:
            error instanceof Error
              ? error.message
              : t('library.models.recordModelRecords.theDownloadFailed'),
        },
      )
    }
  }

  const loading =
    model.isLoading || fieldsQuery.isLoading || recordsQuery.isLoading

  return {
    model,
    fields,
    q,
    setQ,
    filter,
    arrange,
    results,
    setResults,
    judged,
    visible,
    selected,
    bulk,
    view,
    plugin,
    columns,
    exportCsv,
    loading,
  }
}

function RecordListToolbar({
  modelKey,
  list,
  layout,
}: {
  modelKey: string
  list: ReturnType<typeof useRecordList>
  layout: React.ReactNode
}) {
  const {
    model,
    q,
    setQ,
    filter,
    arrange,
    results,
    setResults,
    judged,
    visible,
    exportCsv,
  } = list

  return (
    <ListToolbar
      q={q}
      onSearch={setQ}
      label={t('library.models.recordModelRecords.searchRecords')}
      placeholder={t('library.models.recordModelRecords.search', {
        name: model.data?.name ?? 'records',
      })}
      layout={layout}
      filter={filter}
      arrange={arrange}
      right={
        <>
          <Button
            size="sm"
            variant="secondary"
            icon="download"
            className="max-md:hidden"
            disabled={!visible.length}
            onClick={exportCsv}
          >
            {t('library.models.recordModelRecords.exportCsv')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            nativeButton={false}
            render={
              <Link
                to="/models/$modelId/records/new"
                params={{ modelId: modelKey }}
              />
            }
          >
            {t('common.actions.new')}
            <span className="max-md:hidden">
              {' '}
              {model.data?.name ?? 'record'}
            </span>
          </Button>
        </>
      }
    >
      {judged ? (
        <Select
          aria-label={t('quality.limits.filter')}
          size="sm"
          className="h-8"
          value={results}
          onChange={(event) =>
            setResults(event.target.value === 'out' ? 'out' : '')
          }
        >
          <option value="">{t('quality.limits.filterAll')}</option>
          <option value="out">{t('quality.limits.filterOut')}</option>
        </Select>
      ) : null}
    </ListToolbar>
  )
}

function RecordModelRecordList({
  modelKey,
  role,
}: {
  modelKey: string
  role?: string | null
}) {
  const list = useRecordList(modelKey)
  const [layout, setLayout] = useListLayout(`model-${modelKey}`)

  const { model, fields, selected, plugin } = list

  if (!model.isLoading && !model.data)
    return <ModelNotFound modelKey={modelKey} />

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto px-4 py-4 md:px-6">
      <p className="m-0 mb-3 flex items-center gap-1.5 text-label text-fg-muted">
        <Icon name="schema" size={12} />
        <span>
          <HelpText>
            {t('library.models.recordModelRecords.columnsAreThisModelsFields', {
              name: model.data?.name ?? 'record',
            })}
          </HelpText>
        </span>
      </p>
      <PluginActionBar
        actions={plugin.actions}
        selected={selected}
        fields={fields}
        runner={plugin.runner}
      />
      {plugin.runner.dialog}
      <div className="-mx-4 md:-mx-6">
        <RecordListToolbar
          modelKey={modelKey}
          list={list}
          layout={<LayoutSwitch value={layout} onChange={setLayout} />}
        />
      </div>
      <RecordModelBody
        layout={layout}
        modelKey={modelKey}
        list={list}
        canWrite={hasCapability(role, 'record.create')}
      />
    </div>
  )
}

function ModelNotFound({ modelKey }: { modelKey: string }) {
  return (
    <div className="px-4 py-6 md:px-6">
      <EmptyState
        icon="table"
        title={t('library.models.recordModelRecords.modelNotFound')}
        description={t(
          'library.models.recordModelRecords.noWorkspaceRecordModelWith',
          { modelKey },
        )}
        action={
          <Button
            variant="primary"
            nativeButton={false}
            render={<Link to="/models" />}
          >
            {t('library.models.recordModelRecords.backToModels')}
          </Button>
        }
      />
    </div>
  )
}

function RecordModelBody({
  layout,
  modelKey,
  list,
  canWrite,
}: {
  layout: ListLayout
  modelKey: string
  list: ReturnType<typeof useRecordList>
  canWrite: boolean
}) {
  const { visible, loading } = list

  return (
    <>
      {layout === 'board' ? (
        <div className="-mx-4 md:-mx-6">
          <RecordBoard
            kind={modelKey}
            canWrite={canWrite}
            isLoading={loading}
            cards={visible.map((record) => ({
              id: record.id,
              ref: record.identifier,
              title: record.title,
              status: record.status,
              locked: record.archived_at !== null,
            }))}
          />
        </div>
      ) : (
        <RecordModelTable modelKey={modelKey} list={list} />
      )}
    </>
  )
}

function RecordModelTable({
  modelKey,
  list,
}: {
  modelKey: string
  list: ReturnType<typeof useRecordList>
}) {
  const {
    model,
    q,
    results,
    visible,
    bulk,
    arrange,
    fields,
    plugin,
    columns,
    loading,
  } = list

  return (
    <>
      {visible.length === 0 ? (
        <p className="m-0 text-label text-fg-muted" role="status">
          {loading
            ? t('library.models.recordModelRecords.loadingRecords')
            : q || list.filter.tree !== undefined || results
              ? t('library.models.recordModelRecords.noRecordsMatchTheCurrent')
              : t('library.models.recordModelRecords.noRecordsYet')}
        </p>
      ) : (
        <>
          <div className="-mx-4 max-md:hidden md:-mx-6">
            <RegistryGrid
              label={t('library.models.shared.nameRecords', {
                name:
                  model.data?.name ??
                  t('library.models.recordModelRecords.model'),
              })}
              {...arrange.grid}
              columns={columns}
              getRowId={(record) => record.id}
              rowLabel={(record) => record.identifier}
              selectable={false}
              bulk={plugin.actions.length > 0 ? bulk : undefined}
              exportName={`${model.data?.key ?? modelKey}-records`}
            />
          </div>
          <div className="-mx-4">
            <MobileList
              label={t('library.models.shared.nameRecords', {
                name:
                  model.data?.name ??
                  t('library.models.recordModelRecords.model'),
              })}
              items={visible.map((record) => {
                const mapped = pickerStatus(record.status)

                return {
                  key: record.id,
                  id: record.identifier,
                  title: record.title,
                  sub: fields
                    .slice(0, 2)
                    .map((field) =>
                      displayModelFieldValue(
                        field,
                        recordFieldValue(record, field.fieldName),
                      ),
                    )
                    .filter(Boolean)
                    .join(' · '),
                  status: <Status tone={mapped.tone}>{mapped.label}</Status>,
                  link: {
                    to: '/records/$recordId',
                    params: { recordId: record.id },
                  },
                }
              })}
            />
          </div>
        </>
      )}
    </>
  )
}
