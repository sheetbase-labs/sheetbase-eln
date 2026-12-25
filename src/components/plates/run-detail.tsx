import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { PlateMap } from '#/components/viz/plate-map'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import { assayDesignKeys } from '#/lib/plate-assay-setup'
import {
  HIT_DIRECTIONS,
  HIT_RULE_KINDS,
  NORMALISATIONS,
} from '#/lib/plate-assay'
import type {
  PlateAnalysis,
  PlateAssayConfig,
  SampleCurve,
  SampleGroupResult,
} from '#/lib/plate-assay'
import {
  analyseAndSavePlateRun,
  archivePlateRun,
  fetchPlateRun,
  messageOf,
  plateRunKeys,
  plateRunReference,
  updatePlateRun,
} from '#/lib/plate-runs'
import type { PlateRunRow } from '#/lib/plate-runs'

import { DoseResponsePlot } from './dose-response-plot'
import {
  PublishMeasurementsButton,
  QuantifyResultsTab,
  StandardCurvePanel,
  StandardCurveTab,
} from './quantify-tabs'
import { PlateQualityLine, QcCard } from './plate-quality'
import { useRememberFromRun } from './run-remember-setup'
import { RunExperimentLink } from './run-experiment-link'
import { fmt, mapModel, qcTone, qualityLabel } from './plates-shared'
import type { MapModel, MapView } from './plates-shared'
import { WorklistBuilderDialog } from './worklist-dialogs'
import { RecordPage } from '#/components/record-page/record-page'
import type { RecordPageProps } from '#/components/record-page/record-page'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { DropdownMenuItem } from '#/components/ui/dropdown-menu'
import { SectionHeading } from '#/components/ui/section-heading'
import { ChoiceCheckbox } from '#/components/ui/choice'

const client = notebookDataClient

type DetailTab = 'plate' | 'curves' | 'standards'

function optionOf<Option extends string>(
  options: readonly Option[],
  value: string,
): Option | null {
  return options.find((option) => option === value) ?? null
}

const MAP_VIEWS: readonly MapView[] = ['normalised', 'raw', 'hits', 'roles']

const DETAIL_TABS: readonly DetailTab[] = ['plate', 'curves', 'standards']

const EFFECT_DIRECTIONS = ['inhibition', 'activation'] as const

const CURVE_MODELS = ['4pl', '5pl'] as const

/** Whether an analysed plate read anything off its curve to give the samples. */
function isPublishable(run: PlateRunRow): boolean {
  return Boolean(
    run.results?.quantify?.samples.some((sample) => sample.result !== null),
  )
}

/**
 * The one next step: analyse the plate, then give what it read to the samples.
 * The rest is in the menu.
 */
function RunActions({
  run,
  analysing,
  onAnalyse,
}: {
  run: PlateRunRow
  analysing: boolean
  onAnalyse: () => void
}) {
  if (isPublishable(run)) return <PublishMeasurementsButton runId={run.id} />

  return (
    <Button
      variant={run.results ? 'secondary' : 'primary'}
      disabled={analysing}
      onClick={onAnalyse}
    >
      {run.results ? t('plates.run.reanalyse') : t('plates.run.analyse')}
    </Button>
  )
}

function RunSide({ run, canWrite }: { run: PlateRunRow; canWrite: boolean }) {
  return (
    <RecordSide
      properties={
        <RecordProperties
          items={[
            {
              label: t('plates.run.createdLabel'),
              value: formatDate(run.created_at),
            },
            {
              label: t('plates.run.analysedLabel'),
              value: run.analysed_at ? formatDate(run.analysed_at) : null,
            },
          ]}
        />
      }
      extra={<RunExperimentLink run={run} canWrite={canWrite} />}
    />
  )
}

function RunOverlays({
  run,
  reference,
  settings,
  onSettings,
  worklist,
  onWorklist,
  archiving,
  archivePending,
  onArchiving,
  onArchive,
}: {
  run: PlateRunRow
  reference: string
  settings: boolean
  onSettings: (open: boolean) => void
  worklist: boolean
  onWorklist: (open: boolean) => void
  archiving: boolean
  archivePending: boolean
  onArchiving: (open: boolean) => void
  onArchive: () => void
}) {
  return (
    <>
      <SettingsDialog run={run} open={settings} onOpenChange={onSettings} />
      <WorklistBuilderDialog
        run={run}
        open={worklist}
        onOpenChange={onWorklist}
      />
      <ArchiveDialog
        reference={reference}
        open={archiving}
        pending={archivePending}
        onOpenChange={onArchiving}
        onArchive={onArchive}
      />
    </>
  )
}

function RunNotFound({ onBack }: { onBack: () => void }) {
  return (
    <div className="p-6">
      <Notice tone="bad" title={t('plates.run.notFound')}>
        <Button variant="quiet" onClick={onBack}>
          {t('plates.back')}
        </Button>
      </Notice>
    </div>
  )
}

// Before a plate is read its layout is all there is to see; before it is
// analysed, the raw readings.
function defaultMapView(run: PlateRunRow | null): MapView {
  if (run?.results) return run.results.quantify ? 'raw' : 'normalised'

  return run && Object.keys(run.readout).length > 0 ? 'raw' : 'roles'
}

function deriveRunView(
  analysis: PlateAnalysis | null,
  pick: { onlyHits: boolean; selectedCurve: string | null; tab: DetailTab },
) {
  const samples = (analysis?.samples ?? [])
    .filter((s) => !pick.onlyHits || s.hit)
    .sort((a, b) => Number(b.hit) - Number(a.hit))

  const sampleColumns = SAMPLE_COLUMNS.filter(
    (column) => !emptySampleColumn(column.id ?? '', samples),
  )

  const curves = analysis?.curves ?? []

  const curve: SampleCurve | undefined =
    curves.find((c) => c.key === pick.selectedCurve) ?? curves.at(0)

  // The plate, its quality and its results share the first tab. An assay read
  // off standards has a standard curve beside it, any other has dose curves.
  const own: DetailTab = analysis?.quantify ? 'standards' : 'curves'

  const shown: DetailTab = analysis && pick.tab === own ? own : 'plate'

  return { samples, sampleColumns, curves, curve, shown }
}

function useRunMutations(
  runId: string,
  data: PlateRunRow | null,
  onArchived: () => void,
) {
  const queryClient = useQueryClient()

  const analyse = useMutation({
    mutationFn: async () => {
      if (!data) throw new Error(t('plates.run.notFound'))

      return analyseAndSavePlateRun(client, data)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: plateRunKeys.all })
      toast.success(t('plates.run.analysed'))
    },
    onError: (e) => toast.error(messageOf(e, t('plates.run.couldNotAnalyse'))),
  })

  const archive = useMutation({
    mutationFn: async () => {
      await archivePlateRun(client, runId)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: plateRunKeys.all })

      if (data)
        toast.success(
          t('plates.run.archived', {
            reference: plateRunReference(data.number),
          }),
        )
      onArchived()
    },
    onError: (e) => toast.error(messageOf(e, '')),
  })

  return { analyse, archive }
}

function runTabs(
  analysis: PlateAnalysis | null,
  shown: DetailTab,
  onTab: (tab: DetailTab) => void,
): RecordPageProps['tabs'] {
  if (!analysis) return undefined

  return {
    mode: 'state',
    label: t('plates.title'),
    value: shown,
    onValueChange: (value) => {
      const next = optionOf(DETAIL_TABS, value)

      if (next) onTab(next)
    },
    items: runTabItems(analysis, analysis.curves.length),
  }
}

function CurveTab(props: React.ComponentProps<typeof CurvesTab>) {
  const { quantify } = props.analysis

  return quantify ? (
    <StandardCurveTab result={quantify} />
  ) : (
    <CurvesTab {...props} />
  )
}

export function RunDetail({
  runId,
  canWrite,
  onBack,
}: {
  runId: string
  canWrite: boolean
  onBack: () => void
}) {
  const run = useQuery({
    queryKey: plateRunKeys.one(runId),
    queryFn: () => fetchPlateRun(client, runId),
    staleTime: 5_000,
  })

  const [pickedView, setView] = useState<MapView | null>(null)
  const [tab, setTab] = useState<DetailTab>('plate')
  const [settings, setSettings] = useState(false)
  const [worklist, setWorklist] = useState(false)
  const [archiving, setArchiving] = useState(false)
  const [selectedCurve, setSelectedCurve] = useState<string | null>(null)
  const [onlyHits, setOnlyHits] = useState(false)

  const data = run.data ?? null
  const analysis = data?.results ?? null

  const view: MapView = pickedView ?? defaultMapView(data)

  const map = useMemo(
    () =>
      data
        ? mapModel(data.format, data.wells, data.readout, analysis, view)
        : null,
    [data, analysis, view],
  )

  const { analyse, archive } = useRunMutations(runId, data, onBack)

  const curveColumns = useMemo(
    () => curveColumnsFor(data?.config.effectDirection),
    [data?.config.effectDirection],
  )

  if (run.isPending) {
    return <div className="p-6 text-fg-muted">…</div>
  }

  if (!data || !map) return <RunNotFound onBack={onBack} />

  const { samples, sampleColumns, curves, curve, shown } = deriveRunView(
    analysis,
    { onlyHits, selectedCurve, tab },
  )

  const reference = plateRunReference(data.number)

  return (
    <RecordPage
      recordId={null}
      trail={[
        { label: t('plates.title'), link: { to: '/plates' } },
        { label: reference, mono: true },
      ]}
      title={data.name}
      identifier={reference}
      detailsInPhoneMenu
      status={{
        tone: qcTone(data.status === 'draft' ? null : data.qc_status),
        label: qualityLabel(data),
      }}
      facts={[{ label: '', value: t(`plates.formats.${data.format}`) }]}
      actions={
        canWrite ? (
          <RunActions
            run={data}
            analysing={analyse.isPending}
            onAnalyse={() => analyse.mutate()}
          />
        ) : null
      }
      more={
        canWrite ? (
          <>
            {isPublishable(data) ? (
              <DropdownMenuItem
                disabled={analyse.isPending}
                onClick={() => analyse.mutate()}
              >
                {t('plates.run.reanalyse')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => setSettings(true)}>
              {t('plates.run.settings')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setWorklist(true)}>
              {t('plates.run.worklist')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setArchiving(true)}>
              {t('plates.run.archive')}
            </DropdownMenuItem>
          </>
        ) : null
      }
      tabs={runTabs(analysis, shown, setTab)}
      sideLabel={t('plates.run.details')}
      side={<RunSide run={data} canWrite={canWrite} />}
      overlays={
        <RunOverlays
          run={data}
          reference={reference}
          settings={settings}
          onSettings={setSettings}
          worklist={worklist}
          onWorklist={setWorklist}
          archiving={archiving}
          archivePending={archive.isPending}
          onArchiving={setArchiving}
          onArchive={() => archive.mutate()}
        />
      }
      flush
    >
      {analysis && shown !== 'plate' ? (
        <CurveTab
          analysis={analysis}
          curves={curves}
          curve={curve}
          columns={curveColumns}
          onSelectCurve={setSelectedCurve}
        />
      ) : (
        <PlatePanel run={data} map={map} view={view} onChangeView={setView}>
          {analysis ? (
            <RunResults
              analysis={analysis}
              samples={samples}
              sampleColumns={sampleColumns}
              onlyHits={onlyHits}
              onOnlyHitsChange={setOnlyHits}
              canWrite={canWrite}
              onPickHits={() => setWorklist(true)}
            />
          ) : null}
        </PlatePanel>
      )}
    </RecordPage>
  )
}

function sampleColumnsFor(): RegistryColumn<SampleGroupResult>[] {
  return [
    {
      id: 'sample',
      header: t('plates.hits.sample'),
      cell: ({ row }) => (
        <span className="truncate font-medium text-fg">
          {row.original.label}
        </span>
      ),
    },
    {
      id: 'dose',
      header: t('plates.hits.dose'),
      size: 130,
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {row.original.concentration !== null
            ? `${fmt(row.original.concentration)} ${row.original.concentrationUnit ?? ''}`.trim()
            : ''}
        </span>
      ),
    },
    {
      id: 'wells',
      header: t('plates.hits.wells'),
      size: 80,
      cell: ({ row }) => <span className="num">{row.original.n}</span>,
    },
    {
      id: 'mean',
      header: t('plates.hits.mean'),
      size: 100,
      cell: ({ row }) => <span className="num">{fmt(row.original.mean)}</span>,
    },
    {
      id: 'sd',
      header: t('plates.hits.sd'),
      size: 100,
      cell: ({ row }) => (
        <span className="num text-fg-muted">{fmt(row.original.sd)}</span>
      ),
    },
    {
      id: 'cv',
      header: t('plates.hits.cv'),
      size: 90,
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {row.original.cv !== null ? `${fmt(row.original.cv, 2)}%` : ''}
        </span>
      ),
    },
    {
      id: 'hit',
      header: t('plates.hits.hit'),
      size: 90,
      cell: ({ row }) =>
        row.original.hit ? (
          <Status tone="bad">{t('plates.hits.yes')}</Status>
        ) : null,
    },
  ]
}

function curveColumnsFor(
  effectDirection: PlateAssayConfig['effectDirection'] | undefined,
): RegistryColumn<SampleCurve>[] {
  return [
    {
      id: 'sample',
      header: t('plates.curves.sample'),
      cell: ({ row }) => (
        <span className="truncate font-medium text-fg">
          {row.original.label}
        </span>
      ),
    },
    {
      id: 'ec50',
      header: t(
        effectDirection === 'inhibition'
          ? 'plates.curves.ic50'
          : 'plates.curves.ec50',
      ),
      size: 150,
      cell: ({ row }) => (
        <span className="num">
          {fmt(row.original.ec50)} {row.original.concentrationUnit ?? ''}
        </span>
      ),
    },
    {
      id: 'interval',
      header: t('plates.curves.interval'),
      size: 170,
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {row.original.ec50Ci95
            ? `${fmt(row.original.ec50Ci95.lo)} – ${fmt(row.original.ec50Ci95.hi)}`
            : ''}
        </span>
      ),
    },
    {
      id: 'hill',
      header: t('plates.curves.hill'),
      size: 80,
      cell: ({ row }) => (
        <span className="num text-fg-muted">{fmt(row.original.hill, 2)}</span>
      ),
    },
    {
      id: 'r2',
      header: t('plates.curves.r2'),
      size: 80,
      cell: ({ row }) => (
        <span className="num text-fg-muted">{fmt(row.original.r2, 3)}</span>
      ),
    },
    {
      id: 'flags',
      header: t('plates.curves.flags'),
      cell: ({ row }) => (
        <span className="truncate text-warning-text">
          {row.original.flags
            .map((flag) => t(`plates.curves.flag.${flag}`))
            .join(', ')}
        </span>
      ),
    },
  ]
}

const SAMPLE_COLUMNS = sampleColumnsFor()

function emptySampleColumn(id: string, samples: SampleGroupResult[]): boolean {
  switch (id) {
    case 'dose':
      return samples.every((s) => s.concentration === null)
    case 'sd':
      return samples.every((s) => s.n < 2)
    case 'cv':
      return samples.every((s) => s.cv === null)
    default:
      return false
  }
}

/**
 * The plate with what it says about itself beside it and its results under
 * both. On a narrow pane the results come straight after the plate.
 */
function PlatePanel({
  run,
  map,
  view,
  onChangeView,
  children,
}: {
  run: PlateRunRow
  map: MapModel
  view: MapView
  onChangeView: (view: MapView) => void
  children?: React.ReactNode
}) {
  const analysis = run.results

  return (
    <div className="grid min-w-0 xl:grid-cols-[minmax(0,1fr)_minmax(440px,1fr)]">
      <div className="flex min-w-0 flex-col gap-2 px-6 py-4 max-md:px-4">
        <div className="flex items-center gap-2">
          <span className="text-label text-fg-muted">
            {t('plates.run.viewLabel')}
          </span>
          <Select
            size="sm"
            aria-label={t('plates.run.viewLabel')}
            value={view}
            onChange={(e) => {
              const next = optionOf(MAP_VIEWS, e.target.value)

              if (next) onChangeView(next)
            }}
          >
            {MAP_VIEWS.flatMap((option) =>
              analysis?.quantify &&
              (option === 'hits' || option === 'normalised')
                ? []
                : [
                    <option key={option} value={option}>
                      {t(`plates.run.views.${option}`)}
                    </option>,
                  ],
            )}
          </Select>
        </div>
        {analysis ? null : (
          <p className="m-0 text-label text-fg-muted">
            {t('plates.run.notAnalysed')}
          </p>
        )}
        <div className="overflow-x-auto pb-1">
          <PlateMap
            wells={map.wells}
            rows={map.rows}
            cols={map.cols}
            bands={map.bands}
            roleLegend={map.legend}
            ariaLabel={t(`plates.formats.${run.format}`)}
            readOnly
            selectable
            compact={map.cols > 24}
          />
        </div>
      </div>
      {analysis ? (
        <div className="min-w-0 px-6 py-4 max-xl:order-last max-md:px-4 xl:pl-0">
          {analysis.quantify ? (
            <StandardCurvePanel result={analysis.quantify} />
          ) : (
            <QcCard run={run} />
          )}
        </div>
      ) : null}
      {children}
    </div>
  )
}

function runTabItems(analysis: PlateAnalysis, curveCount: number) {
  return [
    { key: 'plate', label: t('plates.run.tabs.plateResults') },
    analysis.quantify
      ? {
          key: 'standards',
          label: t('features.plateRuns.quantify.tabs.standards'),
        }
      : {
          key: 'curves',
          label: t('plates.run.tabs.curves'),
          count: curveCount,
        },
  ]
}

function RunResults({
  analysis,
  samples,
  sampleColumns,
  onlyHits,
  onOnlyHitsChange,
  canWrite,
  onPickHits,
}: {
  analysis: PlateAnalysis
  samples: SampleGroupResult[]
  sampleColumns: RegistryColumn<SampleGroupResult>[]
  onlyHits: boolean
  onOnlyHitsChange: (onlyHits: boolean) => void
  canWrite: boolean
  onPickHits: () => void
}) {
  const quantify = analysis.quantify ?? null

  return (
    <div className="flex min-w-0 flex-col border-t border-border xl:col-span-2">
      {quantify ? (
        <>
          <div className="border-b border-border px-6 py-2 max-md:px-4">
            <PlateQualityLine analysis={analysis} />
          </div>
          <QuantifyResultsTab result={quantify} />
        </>
      ) : (
        <HitsTab
          analysis={analysis}
          samples={samples}
          columns={sampleColumns}
          onlyHits={onlyHits}
          onOnlyHitsChange={onOnlyHitsChange}
          canWrite={canWrite}
          onPickHits={onPickHits}
        />
      )}
    </div>
  )
}

function HitsTab({
  analysis,
  samples,
  columns,
  onlyHits,
  onOnlyHitsChange,
  canWrite,
  onPickHits,
}: {
  analysis: PlateAnalysis
  samples: SampleGroupResult[]
  columns: RegistryColumn<SampleGroupResult>[]
  onlyHits: boolean
  onOnlyHitsChange: (onlyHits: boolean) => void
  canWrite: boolean
  onPickHits: () => void
}) {
  return (
    <div className="flex flex-col gap-2 py-2">
      <div className="flex items-center gap-3 px-6 text-label text-fg-muted max-md:px-4">
        <span className="flex-1">
          {t('plates.hits.summary', {
            hits: analysis.summary.hitSamples,
            tested: analysis.summary.testedSamples,
          })}
        </span>
        {canWrite && analysis.summary.hitSamples > 0 ? (
          <Button size="sm" variant="primary" onClick={onPickHits}>
            {t('plates.hits.pickToPlate')}
          </Button>
        ) : null}
        <ChoiceCheckbox
          variant="plain"
          title={t('plates.hits.onlyHits')}
          checked={onlyHits}
          onCheckedChange={(checked) => onOnlyHitsChange(checked === true)}
        />
      </div>
      {samples.length > 0 ? (
        <RegistryGrid
          label={t('plates.hits.label')}
          rows={samples}
          columns={columns}
          getRowId={(sample) => sample.key}
        />
      ) : (
        <EmptyState
          className="items-center py-10 text-center"
          icon="flask"
          title={t('plates.hits.empty')}
        />
      )}
    </div>
  )
}

function CurvesTab({
  analysis,
  curves,
  curve,
  columns,
  onSelectCurve,
}: {
  analysis: PlateAnalysis
  curves: SampleCurve[]
  curve: SampleCurve | undefined
  columns: RegistryColumn<SampleCurve>[]
  onSelectCurve: (key: string) => void
}) {
  return (
    <div className="flex flex-col gap-3 py-3">
      {curve ? (
        <div className="px-6 max-md:px-4">
          <DoseResponsePlot curve={curve} />
        </div>
      ) : (
        <EmptyState
          className="items-center py-10 text-center"
          icon="chart"
          title={t('plates.curves.empty')}
        />
      )}
      {curves.length > 0 ? (
        <RegistryGrid
          label={t('plates.curves.label')}
          rows={curves}
          columns={columns}
          getRowId={(sample) => sample.key}
          selectable
          onRowClick={(sample) => onSelectCurve(sample.key)}
        />
      ) : null}
      {analysis.unfitted.length > 0 ? (
        <ul className="px-6 text-label text-fg-muted max-md:px-4">
          {analysis.unfitted.map((unfitted) => (
            <li key={unfitted.key}>
              {unfitted.reason === 'too_few_doses'
                ? t('plates.curves.tooFew', { label: unfitted.label })
                : t('plates.curves.fitFailed', { label: unfitted.label })}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function ArchiveDialog({
  reference,
  open,
  pending,
  onOpenChange,
  onArchive,
}: {
  reference: string
  open: boolean
  pending: boolean
  onOpenChange: (open: boolean) => void
  onArchive: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader title={t('plates.run.archiveTitle', { reference })} />
        <DialogBody>
          <p className="text-body text-fg-muted">
            {t('plates.run.archiveBody')}
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="quiet" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button variant="danger" disabled={pending} onClick={onArchive}>
            {t('plates.run.archive')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function numberOrNull(text: string): number | null {
  const n = Number(text)

  return text.trim() === '' || !Number.isFinite(n) ? null : n
}

function SettingsDialog({
  run,
  open,
  onOpenChange,
}: {
  run: PlateRunRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [config, setConfig] = useState<PlateAssayConfig>(run.config)
  const [sb, setSb] = useState('')
  const [cv, setCv] = useState('')
  const [lastOpen, setLastOpen] = useState(false)
  const remembering = useRememberFromRun({ run, open })

  if (open && !lastOpen) {
    setLastOpen(true)
    remembering.reset()
    setConfig(run.config)
    setSb(run.config.qc.signalToBackgroundMin?.toString() ?? '')
    setCv(run.config.qc.controlCvMax?.toString() ?? '')
  } else if (!open && lastOpen) {
    setLastOpen(false)
  }

  const save = useMutation({
    mutationFn: async () => {
      const next: PlateAssayConfig = {
        ...config,
        qc: {
          ...config.qc,
          signalToBackgroundMin: numberOrNull(sb),
          controlCvMax: numberOrNull(cv),
        },
      }

      const updated = await updatePlateRun(
        client,
        run.id,
        { config: next },
        run.metadata_version,
      )

      const analysed = await analyseAndSavePlateRun(client, updated)

      let rememberedOn: string | null = null
      let failed = false

      try {
        rememberedOn = await remembering.remember(next)
      } catch {
        failed = true
      }

      return { analysed, rememberedOn, failed }
    },
    onSuccess: ({ rememberedOn, failed }) => {
      void queryClient.invalidateQueries({ queryKey: plateRunKeys.all })
      void queryClient.invalidateQueries({ queryKey: assayDesignKeys.all })
      toast.success(t('plates.run.saved'))

      if (rememberedOn)
        toast.message(
          t('features.plateRuns.setup.saved', { design: rememberedOn }),
        )
      else if (failed)
        toast.error(t('features.plateRuns.setup.couldNotRemember'))
      onOpenChange(false)
    },
    onError: (e) => toast.error(messageOf(e, t('plates.run.couldNotAnalyse'))),
  })

  const setHit = (patch: Partial<PlateAssayConfig['hit']>) =>
    setConfig((c) => ({ ...c, hit: { ...c.hit, ...patch } }))

  const setQc = (patch: Partial<PlateAssayConfig['qc']>) =>
    setConfig((c) => ({ ...c, qc: { ...c.qc, ...patch } }))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(680px,calc(100vw-32px))]">
        <DialogHeader title={t('plates.settings.title')} />
        <DialogBody>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field label={t('plates.settings.normalisation')}>
              <Select
                value={config.normalisation}
                onChange={(e) => {
                  const next = optionOf(NORMALISATIONS, e.target.value)

                  if (next) setConfig({ ...config, normalisation: next })
                }}
              >
                {NORMALISATIONS.map((n) => (
                  <option key={n} value={n}>
                    {t(`plates.settings.normalisations.${n}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('plates.settings.effect')}>
              <Select
                value={config.effectDirection}
                onChange={(e) => {
                  const next = optionOf(EFFECT_DIRECTIONS, e.target.value)

                  if (next) setConfig({ ...config, effectDirection: next })
                }}
              >
                <option value="inhibition">
                  {t('plates.settings.effects.inhibition')}
                </option>
                <option value="activation">
                  {t('plates.settings.effects.activation')}
                </option>
              </Select>
            </Field>
            <ChoiceCheckbox
              variant="plain"
              title={t('plates.settings.subtractBlank')}
              className="md:col-span-2"
              checked={config.subtractBlank}
              onCheckedChange={(v) =>
                setConfig({ ...config, subtractBlank: v === true })
              }
            />
            <Field
              label={t('plates.settings.hitRule')}
              className="md:col-span-2"
            >
              <Select
                value={config.hit.kind}
                onChange={(e) => {
                  const next = optionOf(HIT_RULE_KINDS, e.target.value)

                  if (next) setHit({ kind: next })
                }}
              >
                {HIT_RULE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`plates.settings.hitKinds.${k}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={t('plates.settings.threshold')}
              hint={t('plates.settings.thresholdHint')}
            >
              <Input
                inputMode="decimal"
                value={String(config.hit.threshold)}
                onChange={(e) => {
                  const n = numberOrNull(e.target.value)

                  if (n !== null) setHit({ threshold: n })
                }}
              />
            </Field>
            <Field label={t('plates.settings.direction')}>
              <Select
                value={config.hit.direction}
                onChange={(e) => {
                  const next = optionOf(HIT_DIRECTIONS, e.target.value)

                  if (next) setHit({ direction: next })
                }}
              >
                {HIT_DIRECTIONS.map((d) => (
                  <option key={d} value={d}>
                    {t(`plates.settings.directions.${d}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('plates.settings.minReplicates')}>
              <Select
                value={String(config.hit.minReplicates)}
                onChange={(e) =>
                  setHit({
                    minReplicates:
                      e.target.value === 'all' ? 'all' : Number(e.target.value),
                  })
                }
              >
                <option value="all">
                  {t('plates.settings.allReplicates')}
                </option>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('plates.settings.curveModel')}>
              <Select
                value={config.curveModel}
                onChange={(e) => {
                  const next = optionOf(CURVE_MODELS, e.target.value)

                  if (next) setConfig({ ...config, curveModel: next })
                }}
              >
                <option value="4pl">
                  {t('plates.settings.curveModels.4pl')}
                </option>
                <option value="5pl">
                  {t('plates.settings.curveModels.5pl')}
                </option>
              </Select>
            </Field>
            <SectionHeading as="h3" level="small" className="md:col-span-2">
              {t('plates.settings.qcLimits')}
            </SectionHeading>
            <Field label={t('plates.settings.zPrimeMin')}>
              <Input
                inputMode="decimal"
                value={String(config.qc.zPrimeMin)}
                onChange={(e) => {
                  const n = numberOrNull(e.target.value)

                  if (n !== null) setQc({ zPrimeMin: n })
                }}
              />
            </Field>
            <Field label={t('plates.settings.zPrimeFail')}>
              <Input
                inputMode="decimal"
                value={String(config.qc.zPrimeFail)}
                onChange={(e) => {
                  const n = numberOrNull(e.target.value)

                  if (n !== null) setQc({ zPrimeFail: n })
                }}
              />
            </Field>
            <Field
              label={t('plates.settings.sbMin')}
              hint={t('plates.settings.optional')}
            >
              <Input
                inputMode="decimal"
                value={sb}
                onChange={(e) => setSb(e.target.value)}
              />
            </Field>
            <Field
              label={t('plates.settings.cvMax')}
              hint={t('plates.settings.optional')}
            >
              <Input
                inputMode="decimal"
                value={cv}
                onChange={(e) => setCv(e.target.value)}
              />
            </Field>
            {remembering.field}
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="quiet" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {t('plates.settings.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
