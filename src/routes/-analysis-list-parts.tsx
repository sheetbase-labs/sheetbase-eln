import { Link, useNavigate } from '@tanstack/react-router'
import type React from 'react'

import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { Status } from '#/components/ui/status'
import { Muted } from '#/components/ui/layout'
import { MobileList, ReadOnlyNote } from '#/components/inventory/list'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { t } from '#/copy'

import { ANALYSIS_MODES, kindLabel } from './-analysis-list-model'
import type { AnalysisEmptyCopy, AnalysisRow } from './-analysis-list-model'
import { SectionHeading } from '#/components/ui/section-heading'

type GridSelection = React.ComponentProps<
  typeof RegistryGrid<AnalysisRow>
>['rowSelection']

type GridSelectionChange = React.ComponentProps<
  typeof RegistryGrid<AnalysisRow>
>['onRowSelectionChange']

export function AnalysisReadOnlyNote({ canWrite }: { canWrite: boolean }) {
  if (canWrite) return null

  return (
    <ReadOnlyNote>
      {t('common.readOnly.cannotAdd', {
        things: t('common.readOnly.things.analyses'),
      })}
    </ReadOnlyNote>
  )
}

export function AnalysisListBody({
  failure,
  onRetry,
  isPending,
  visible,
  grid,
  columns,
  rowSelection,
  onRowSelectionChange,
  openAnalysis,
  datasetName,
  emptyCopy,
  needle,
  tab,
}: {
  failure: Error | null
  onRetry: () => void
  isPending: boolean
  visible: AnalysisRow[]
  grid: ListArrange<AnalysisRow>['grid']
  columns: RegistryColumn<AnalysisRow>[]
  rowSelection: GridSelection
  onRowSelectionChange: GridSelectionChange
  openAnalysis: (row: AnalysisRow, event?: React.MouseEvent) => void
  datasetName: (id: string | undefined) => string
  emptyCopy: AnalysisEmptyCopy
  needle: string
  tab: 'mine' | 'cited' | 'drafts' | undefined
}) {
  const navigate = useNavigate()

  return (
    <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
      {failure ? (
        <ListLoadError
          list={t('common.lists.analyses')}
          error={failure}
          onRetry={onRetry}
        />
      ) : isPending ? (
        <LoadingBlock label={t('data.analysisList.loadingAnalyses')} />
      ) : visible.length === 0 ? (
        <div role="status" className="flex justify-center px-4 py-5 md:px-6">
          <EmptyState
            icon="chart"
            title={emptyCopy.title}
            description={emptyCopy.body}
            action={
              needle ? (
                <Button
                  onClick={() =>
                    void navigate({
                      to: '/analysis',
                      search: { tab },
                      replace: true,
                    })
                  }
                >
                  {t('data.analysisList.clearSearch')}
                </Button>
              ) : (
                <div className="flex flex-wrap justify-center gap-2">
                  {ANALYSIS_MODES.map((m) => (
                    <Button
                      key={m.mode}
                      nativeButton={false}
                      render={
                        <Link to="/analysis/new" search={{ mode: m.mode }} />
                      }
                    >
                      {m.start}
                    </Button>
                  ))}
                </div>
              )
            }
          />
        </div>
      ) : (
        <>
          <RegistryGrid
            phoneRows={false}
            className="max-md:hidden"
            label={t('data.analysisList.savedAnalyses')}
            {...grid}
            columns={columns}
            getRowId={(view) => view.id}
            rowSelection={rowSelection}
            onRowSelectionChange={onRowSelectionChange}
            onRowClick={openAnalysis}
            selectable={false}
          />
          <MobileList
            label={t('data.analysisList.savedAnalyses')}
            items={visible.map((view) => ({
              key: view.id,
              id: view.identifier,
              title: view.name,
              sub: `${kindLabel(view)} · ${datasetName(view.datasetId)}`,
              link: {
                to: '/analysis/$analysisId',
                params: { analysisId: view.id },
                onClick: (event: React.MouseEvent) => openAnalysis(view, event),
              },
            }))}
          />
        </>
      )}
    </div>
  )
}

export function AnalysisInspector({
  selected,
  datasetName,
}: {
  selected: AnalysisRow | null
  datasetName: (id: string | undefined) => string
}) {
  if (!selected) return null

  return (
    <aside
      aria-label={`${selected.name} details`}
      className="hidden w-[320px] shrink-0 flex-col gap-4 overflow-auto border-l border-border bg-surface p-4 xl:flex"
    >
      <div className="flex flex-col gap-1">
        <span className="mono text-label text-fg-muted">
          {selected.identifier}
        </span>
        <Link
          to="/analysis/$analysisId"
          params={{ analysisId: selected.id }}
          className="font-heading text-doc font-semibold text-fg underline-offset-2 hover:underline"
        >
          {selected.name}
        </Link>
        <Status tone="analysis">{kindLabel(selected)}</Status>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button
          size="sm"
          nativeButton={false}
          render={
            <Link
              to="/analysis/new"
              search={{
                mode: 'chart',
                dataset: selected.datasetId,
              }}
            />
          }
        >
          {t('data.analysisList.newFromData')}
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <SectionHeading as="h3" level="small" className="text-fg-muted">
          {t('data.analysisList.source')}
        </SectionHeading>
        <span className="text-body">{datasetName(selected.datasetId)}</span>
      </div>
      <Muted>{t('data.analysisList.eachSaveAddsVersion')}</Muted>
    </aside>
  )
}
