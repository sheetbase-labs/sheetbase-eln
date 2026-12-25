import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { Icon } from '#/components/icons'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { datasetOption } from '#/components/record-picker/entity-options'
import { Badge } from '#/components/ui/badge'
import { Button, buttonVariants } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { Skeleton } from '#/components/ui/skeleton'
import { Spinner } from '#/components/ui/spinner'
import { Tabs } from '#/components/ui/tabs'
import { AnalysisPanel } from '#/components/viz/analysis-panel'
import { CompareView } from '#/components/viz/compare-view'
import { SnapshotSourceBanner } from '#/components/viz/snapshot-source-banner'
import { SourceComparison } from '#/components/viz/source-comparison'
import { t } from '#/copy'
import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import type { ChartSpec } from '#/lib/chart-spec'
import type {
  CanonicalDatasetSource,
  useLiveChartDataset,
} from '#/lib/chart-data'
import type { ComparativeViewConfig } from '#/lib/comparative-view'
import type { CanonicalDatasetWire } from '#/lib/dataset-explorer-data'
import { returnLabel } from '#/lib/return-to'
import {
  STUDIO_MODE_LABEL,
  STUDIO_MODES,
  studioModeSchema,
} from './-analysis-studio-modes'
import type { StudioMode } from './-analysis-studio-modes'
import { Card } from '#/components/ui/card'
import { Notice } from '#/components/ui/alert'
import { Toolbar } from '#/components/ui/toolbar'
import { PageHeader } from '#/components/ui/layout'

interface AnalysisStudioHeaderProps {
  datasets: CanonicalDatasetWire[]
  loading: boolean
  error: unknown
  selectedDatasetId: string | null
  onSelect: (id: string) => void

  returnTo?: string
}

export function AnalysisStudioHeader({
  datasets,
  loading,
  error,
  selectedDatasetId,
  onSelect,
  returnTo,
}: AnalysisStudioHeaderProps) {
  const id = useId()

  return (
    <PageHeader
      title={t('data.analysisStudio.analysisStudio')}
      actions={
        <>
          {returnTo ? (
            <Link
              to={returnTo}
              className={buttonVariants({ size: 'sm', variant: 'quiet' })}
            >
              {returnLabel(returnTo)}
            </Link>
          ) : null}
          {error ? (
            <Badge variant="del">
              {t('data.analysisStudio.couldLoadDatasets')}
            </Badge>
          ) : loading ? (
            <Skeleton className="h-7 w-48" />
          ) : datasets.length === 0 ? (
            <Badge variant="kind">{t('data.analysisStudio.noDatasets')}</Badge>
          ) : (
            <>
              <label className="sr-only" htmlFor={`${id}-source`}>
                {t('data.analysisStudio.dataSource')}
              </label>
              <PickerSelect
                noun="dataset"
                id={`${id}-source`}
                aria-label={t('data.analysisStudio.ariaSelectDataSource')}
                value={selectedDatasetId ?? ''}
                onChange={(next) => onSelect(next)}
                size="sm"
                className="w-64 bg-surface max-md:w-48"
                options={datasets.map((d) =>
                  datasetOption({
                    id: d.id,
                    name: d.name,
                    model: d.dataset_schema?.slug,
                  }),
                )}
              />
            </>
          )}
        </>
      }
    />
  )
}

export function EmptyAnalysisState({
  loading,
  error,
}: {
  loading: boolean
  error: unknown
}) {
  if (error) {
    return (
      <Notice tone="bad">
        {t('data.analysisStudio.couldLoadDatasetsCheck')}
      </Notice>
    )
  }

  return (
    <Card
      padding="none"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center"
    >
      {loading ? (
        <Skeleton className="h-8 w-48" />
      ) : (
        <>
          <Icon
            name="database"
            size={32}
            className="text-fg-muted"
            aria-hidden="true"
          />
          <p className="max-w-md text-prose text-fg-muted">
            {t('data.analysisStudio.createDatasetFirstThen')}
          </p>
          <Button
            render={<Link to="/datasets" search={{ dataset: '' }} />}
            nativeButton={false}
            variant="secondary"
            size="sm"
          >
            {t('data.analysisStudio.openDatasets')}
          </Button>
        </>
      )}
    </Card>
  )
}

export function AnalysisStudioSaveActions({
  dirty,
  saving,
  onDiscard,
  onSave,
}: {
  dirty: boolean
  saving: boolean
  onDiscard: () => void
  onSave: () => void
}) {
  return (
    <span
      className="flex items-center gap-1.5"
      role={dirty ? 'group' : undefined}
      aria-label={dirty ? t('data.analysisStudio.unsavedChanges') : undefined}
    >
      {dirty ? (
        <>
          <span className="text-caption text-fg-muted max-md:sr-only">
            {t('data.analysisStudio.unsavedChanges')}
          </span>
          <Button
            type="button"
            size="sm"
            variant="quiet"
            disabled={saving}
            onClick={onDiscard}
          >
            {t('common.actions.discard')}
          </Button>
        </>
      ) : null}
      <Button
        type="button"
        size="sm"
        variant="primary"
        disabled={saving}
        onClick={onSave}
      >
        {saving ? <Spinner size={16} /> : <Icon name="save" />}
        {t('common.actions.save')}
      </Button>
    </span>
  )
}

export function AnalysisStudioEncodingToggle({
  open,
  chartConfigId,
  onToggle,
}: {
  open: boolean
  chartConfigId: string
  onToggle: () => void
}) {
  return (
    <Button
      type="button"
      size="sm"
      variant="quiet"
      aria-expanded={open}
      aria-controls={open ? chartConfigId : undefined}
      onClick={onToggle}
    >
      {open ? (
        <Icon name="panelLeftClose" className="size-4" aria-hidden="true" />
      ) : (
        <Icon name="panelLeft" className="size-4" aria-hidden="true" />
      )}
      {open
        ? t('data.analysisStudio.hideEncodings')
        : t('data.analysisStudio.showEncodings')}
    </Button>
  )
}

export function AnalysisStudioToolbar({
  datasets,
  loading,
  error,
  selectedDatasetId,
  onSelectDataset,
  returnTo,
  mode,
  onModeChange,
  hasInspector,
  inspectorOpen,
  onToggleInspector,
  chartDirty,
  unsaved,
  saving,
  onDiscard,
  onSave,
  selectedSource,
  spec,
  configOpen,
  chartConfigId,
  onToggleConfig,
}: {
  datasets: CanonicalDatasetWire[]
  loading: boolean
  error: unknown
  selectedDatasetId: string | null
  onSelectDataset: (id: string) => void
  returnTo?: string
  mode: StudioMode
  onModeChange: (mode: StudioMode) => void
  hasInspector: boolean
  inspectorOpen: boolean
  onToggleInspector: () => void
  chartDirty: boolean
  /** The chart has never been saved, so it can be, even as it opened. */
  unsaved: boolean
  saving: boolean
  onDiscard: () => void
  onSave: () => void
  selectedSource: CanonicalDatasetSource | null
  spec: ChartSpec | null
  configOpen: boolean
  chartConfigId: string
  onToggleConfig: () => void
}) {
  return (
    <div className="shrink-0">
      <AnalysisStudioHeader
        datasets={datasets}
        loading={loading}
        error={error}
        selectedDatasetId={selectedDatasetId}
        onSelect={onSelectDataset}
        returnTo={returnTo}
      />
      <Toolbar className="gap-2 max-md:flex-wrap">
        <Tabs
          mode="state"
          variant="segment"
          label={t('data.analysisStudio.studioMode')}
          value={mode}
          onValueChange={(next) => {
            const decoded = studioModeSchema.safeParse(next)

            if (decoded.success) onModeChange(decoded.data)
          }}
          items={STUDIO_MODES.map((value) => ({
            key: value,
            label: STUDIO_MODE_LABEL[value],
          }))}
        />
        {mode === 'chart' && selectedSource && spec ? (
          <AnalysisStudioEncodingToggle
            open={configOpen}
            chartConfigId={chartConfigId}
            onToggle={onToggleConfig}
          />
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          {chartDirty || unsaved ? (
            <AnalysisStudioSaveActions
              dirty={chartDirty}
              saving={saving}
              onDiscard={onDiscard}
              onSave={onSave}
            />
          ) : null}
          {hasInspector ? (
            <Button
              data-local-inspector-trigger
              type="button"
              size="sm"
              icon="settings"
              aria-haspopup="dialog"
              aria-expanded={inspectorOpen}
              onClick={onToggleInspector}
            >
              <span className="max-md:sr-only">
                {t('data.analysisStudio.chartSettings')}
              </span>
            </Button>
          ) : null}
        </div>
      </Toolbar>
    </div>
  )
}

export function AnalysisStudioSnapshotBanner({
  mode,
  spec,
  onUseLive,
}: {
  mode: StudioMode
  spec: ChartSpec | null
  onUseLive: () => void
}) {
  const dataset = spec?.datasets[0]

  if (mode === 'analyse' || !dataset?.datasetVersionId) return null

  return (
    <div className="px-3 pt-3">
      <SnapshotSourceBanner
        datasetId={dataset.datasetId}
        datasetVersionId={dataset.datasetVersionId}
        onUseLive={onUseLive}
      />
    </div>
  )
}

export function AnalysisModeSection({
  sources,
  workspaceId,
  userId,
  selectedDatasetId,
  onDatasetChange,
  activeSnapshotId,
  experimentId,
}: {
  sources: CanonicalDatasetSource[]
  workspaceId: string
  userId: string
  selectedDatasetId: string | null
  onDatasetChange: (id: string) => void
  activeSnapshotId: string | null
  experimentId?: string
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <AnalysisPanel
        datasets={sources}
        workspaceId={workspaceId}
        userId={userId}
        initialDatasetId={selectedDatasetId}
        onDatasetChange={onDatasetChange}
        initialSnapshotId={activeSnapshotId}
        experimentId={experimentId}
      />
    </div>
  )
}

export function CompareModeSection({
  selectedSource,
  datasetQuery,
  compareConfig,
  onPromote,
  onCompareConfigChange,
  sources,
  spec,
  datasetsLoading,
  datasetsError,
}: {
  selectedSource: CanonicalDatasetSource | null
  datasetQuery: ReturnType<typeof useLiveChartDataset>['datasetQuery']
  compareConfig: ComparativeViewConfig | null
  onPromote: (promoted: ChartSpec) => void
  onCompareConfigChange: (config: ComparativeViewConfig) => void
  sources: CanonicalDatasetSource[]
  spec: ChartSpec | null
  datasetsLoading: boolean
  datasetsError: unknown
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      {selectedSource && compareConfig ? (
        <CompareView
          source={selectedSource}
          columns={datasetQuery.data?.source.columns ?? selectedSource.columns}
          rows={datasetQuery.data?.rows ?? []}
          flags={datasetQuery.data?.flags ?? []}
          loading={datasetQuery.isLoading}
          error={datasetQuery.error ? String(datasetQuery.error) : null}
          config={compareConfig}
          onConfigChange={onCompareConfigChange}
          onPromote={onPromote}
        />
      ) : (
        <EmptyAnalysisState loading={datasetsLoading} error={datasetsError} />
      )}
      {selectedSource && datasetQuery.data ? (
        <SourceComparison
          key={`${selectedSource.datasetId}:${spec?.datasets[0]?.datasetVersionId ?? ''}`}
          sourceA={selectedSource}
          rowsA={datasetQuery.data.rows}
          snapshotA={spec?.datasets[0]?.datasetVersionId ?? null}
          sources={sources}
        />
      ) : null}
    </div>
  )
}

export function DeleteAnalysisViewDialog({
  target,
  deleting,
  onDismiss,
  onDelete,
}: {
  target: AnalysisViewWire | null
  deleting: boolean
  onDismiss: () => void
  onDelete: (id: string) => void
}) {
  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(open) => {
        if (!open) onDismiss()
      }}
    >
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('data.analysisStudio.deleteAnalysisView')}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {target
              ? t('data.analysisStudio.vRemovedEveryoneWorkspace', {
                  name: target.name,
                  version: target.version,
                })
              : ''}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction
            variant="danger-fill"
            disabled={deleting}
            onClick={() => {
              if (target) onDelete(target.id)
            }}
          >
            {deleting
              ? t('data.analysisStudio.deleting')
              : t('common.actions.delete')}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
