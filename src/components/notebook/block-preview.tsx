import { Stat, StatList } from '#/components/ui/stat-list'
import { ReactionPreview, StructurePreview } from './chemistry-block'
import { t } from '#/copy'
import * as React from 'react'
import { useStepNumber } from '#/lib/step-numbers'
import { useQueries, useQuery } from '@tanstack/react-query'
import type { UseQueryResult } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { cn } from '#/lib/utils'
import {
  openBesideOnAlt,
  useWorkspaceNavigation,
} from '#/components/workspace/workspace-navigation'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import { RichTextContent, isRichTextPayload } from '#/lib/blocks'
import { isBlockType } from '#/lib/blocks/registry'
import {
  CONCLUSION_VERDICT_LABELS,
  conclusionVerdictOf,
} from '#/lib/conclusion-block'
import type { ConclusionVerdict } from '#/lib/conclusion-block'
import { CALLOUT_STYLES, calloutVariantOf } from './callout-styles'
import {
  formatNotebookDateTime,
  notebookDataClient,
  notebookQueryKeys,
  fetchFileObjectByRecordId,
} from '#/lib/notebook-data'
import { fetchRecordById } from '#/lib/scientific-records'
import { materialAlerts } from '#/lib/protocol-materials'
import { materialItems } from './material-payload'
import {
  HazardPictograms,
  SignalWordBadge,
} from '#/components/materials/material-safety'
import {
  fetchMaterialSafetyFor,
  isHazardous,
  materialSafetyKeys,
} from '#/lib/material-safety'
import type { MaterialSafety } from '#/lib/material-safety'
import {
  formatFileSize,
  formatCellValue,
  formatMetricValue,
} from '#/lib/format-numbers'
import { Badge } from '#/components/ui/badge'
import { Status } from '#/components/ui/status'
import { statusTone, statusWord } from '#/lib/status-words'
import { SequenceFileViewer } from '#/components/sequence'
import { isSequenceFileName } from '#/lib/sequence'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { StepTimerControl } from './step-timer'
import { PluginFilePreview } from '#/components/plugins/plugin-file-preview'
import { OfficeFileBlock } from './office-preview/office-file-block'
import { formatDuration, stepDurationSeconds } from '#/lib/step-timers'
import { AnnotatedImage } from './annotated-image'
import { renderAnnotatedPng } from './image-annotation-rendering'
import { OfficeEditButton } from './office-editor'
import { readAnnotations } from '#/lib/image-annotations'
import { isInlinePreviewableImage } from '#/lib/file-policy'
import { linkedRecordDestination } from './linked-record-destination'
import { readOnlyEntries } from './read-only-entries'
import {
  datasetPath,
  datasetVersionPath,
  recordDestination,
  sheetPath,
} from '#/lib/navigation'
import { PipelineOutputBlockPreview } from './pipeline-output-block-preview'
import { CodeCellBlockPreview } from './code-cell-block'
import { DatasetImportBlockPreview } from './dataset-import-block'
import {
  CorrectiveActionsPreview,
  SignatureRequestPreview,
} from './action-block-previews'
import type { ActionBlockContext } from '#/lib/notebook-action-blocks'
import { useUnsyncedBlock } from '#/components/offline/offline-edits'
import { UnsyncedMark } from '#/components/offline/unsynced-changes'
import { sheetInstanceEmbedErrorMessage } from './sheet-embed-error'
import {
  resolveDatasetRef,
  fetchFrozenAnalysisRows,
  frozenPinsDatasetVersion,
  materialiseFrozenChart,
  materialiseFrozenFacets,
  materialiseLiveChart,
  reconstructFrozenVisualisation,
  sciDataClient,
  useFrozenPinnedRows,
  useLiveChartDataset,
} from '#/lib/chart-data'
import { keepsFirstSeriesLook } from '#/lib/chart-series-style'
import { CHART_SPEC_VERSION } from '#/lib/chart-spec'
import type { ChartBlockPayload, ChartSpec } from '#/lib/chart-spec'
import { PluginBlockView } from '#/components/extensions/plugin-block'
import { analysisBlockParts, runAnalysis } from '#/lib/analysis-definition'
import type { LimitNote } from '#/lib/censored-value'
import type {
  AnalysisBlockDefinition,
  AnalysisDefinition,
} from '#/lib/analysis-definition'
import type { DatasetRowInput } from '#/lib/dataset-product'
import type { FrozenAnalysis } from '#/lib/analysis-block'
import {
  analysisDefinition,
  chartSpec,
  frozenAnalysis,
  frozenChart,
  plateSpec,
} from './scientific-payload'
import {
  frozenAnalysisMethodMismatch,
  frozenAnalysisMethodVersion,
} from '#/lib/analysis-block'
import {
  analysisDefinitionQueryKeys,
  fetchAnalysisDefinition,
} from '#/lib/analysis-definitions-data'
import { AnalysisBlockResult } from './analysis-block-result'
import { RecordedStatistic } from './recorded-statistic'
import {
  RecordedAnalysesContext,
  storedNumbersFor,
} from '#/lib/recorded-analysis-context'
import type { ColumnLabel } from './analysis-block-result'
import { ChartRenderer } from '#/components/viz/chart-renderer'
import { RepresentationFrame } from '#/components/viz/representation-frame'
import {
  chartToRepresentationHandle,
  plateMapToRepresentationHandle,
} from '#/lib/representations'
import { PlateMap } from '#/components/viz/plate-map'
import { PlateRunBlockPreview } from './plate-run-block'
import type {
  PlateWell,
  PlateMapRoleLegendEntry,
} from '#/components/viz/plate-map'
import {
  PLATE_MAP_SPEC_VERSION,
  ROLE_STYLES,
  liveSampleObservationFromQuery,
  resolveWellSample,
  wellSelectionContext,
} from '#/lib/plate-map'
import type {
  LiveSampleObservation,
  WellAssignment,
  WellSampleResolution,
  WellSelectionContext,
} from '#/lib/plate-map'
import {
  fetchSheetInstance,
  sheetInstanceDataClient,
} from '#/lib/sheet-instance-data'
import { GateBlockView, StepWaitNote } from '#/components/notebook/gates'
import { sheetBlockInstanceId } from '#/lib/sheet-block'
import { useDatasetNames } from '#/components/pipelines/pipelines-data'
import { Card } from '#/components/ui/card'
import { Notice } from '#/components/ui/alert'

export interface BlockPreviewProps {
  block: NotebookBlock
  className?: string

  hiddenNodeIndexes?: ReadonlySet<number>

  frozen?: boolean

  actionContext?: ActionBlockContext
}

const stringValue = z.string().nullable().catch(null)
const asString = stringValue.parse.bind(stringValue)
const numberValue = z.number().nullable().catch(null)
const asNumber = numberValue.parse.bind(numberValue)
const arrayValue = z.array(z.json()).nullable().catch(null)
const asArray = arrayValue.parse.bind(arrayValue)
const objectValue = z.record(z.string(), z.json()).nullable().catch(null)
const asObject = objectValue.parse.bind(objectValue)

const checklistItems = z
  .array(
    z.object({
      text: z.string().catch(''),
      checked: z.boolean().catch(false),
      id: z.string().optional().catch(undefined),
      durationSeconds: z.number().optional().catch(undefined),
    }),
  )
  .nullable()
  .catch(null)

export function OpenLink({
  to,
  children,
  className = 'text-caption text-link underline underline-offset-2',
}: {
  to: string
  children: React.ReactNode
  className?: string
}) {
  const workspace = useWorkspaceNavigation()

  return (
    <Link
      to={to}
      className={className}
      onClick={(event) => {
        event.stopPropagation()
        openBesideOnAlt(workspace, to, event)
      }}
    >
      {children}
    </Link>
  )
}

export function BlockPreview({
  block,
  className,
  hiddenNodeIndexes,
  frozen = false,
  actionContext,
}: BlockPreviewProps) {
  const { type, payload } = block

  const unsynced = useUnsyncedBlock(block.id)

  const body = renderPayload(
    type,
    payload,
    `section-${block.id}`,
    hiddenNodeIndexes,
    frozen,
    actionContext,
    block.recordId,
    block.id,
  )

  return (
    <div className={cn('text-prose leading-6', className)}>
      {unsynced ? <UnsyncedMark className="mb-1" /> : null}
      {body}
    </div>
  )
}

function renderPayload(
  type: string,
  payload: NotebookBlock['payload'],
  anchorPrefix?: string,
  hiddenNodeIndexes?: ReadonlySet<number>,
  frozen?: boolean,
  actionContext?: ActionBlockContext,
  recordId?: string,
  blockId?: string,
): React.ReactNode {
  switch (type) {
    case 'rich_text':
      return renderRichText(payload, anchorPrefix, hiddenNodeIndexes)
    case 'checklist':
      return renderChecklist(payload, blockId)
    case 'callout':
      return renderCallout(payload)
    case 'conclusion':
      return renderConclusion(payload)
    case 'linked_record':
      return renderLinkedRecord(payload)
    case 'procedure_step':
      return renderProcedureStep(payload, blockId)
    case 'gate':
      return (
        <GateBlockView blockId={blockId} payload={asObject(payload) ?? {}} />
      )
    case 'protocol_reference':
      return <ProtocolReferencePreview payload={payload} />
    case 'materials':
      return <MaterialsPreview payload={payload} />
    case 'metric':
      return renderMetric(payload)
    case 'sheet':
      return <SheetBlockPreview payload={payload} />
    case 'table':
      return frozen
        ? renderFrozenTable(payload)
        : renderUnsupported(type, payload)
    case 'chart':
      return <ChartBlockPreview payload={payload} />
    case 'plugin':
      return (
        <PluginBlockView
          payload={payload}
          recordId={recordId}
          blockId={blockId}
        />
      )
    case 'analysis':
      return <AnalysisBlockPreview payload={payload} blockId={blockId} />
    case 'pipeline_output':
      return <PipelineOutputBlockPreview payload={payload} />
    case 'code_cell':
      return <CodeCellBlockPreview payload={payload} recordId={recordId} />
    case 'dataset_import':
      return <DatasetImportBlockPreview payload={payload} recordId={recordId} />
    case 'plate_map':
      return <PlateMapBlockPreview payload={payload} frozen={frozen} />
    case 'plate_run':
      return <PlateRunBlockPreview payload={payload} frozen={frozen} />
    case 'structure':
      return <StructurePreview payload={payload} />
    case 'reaction':
      return <ReactionPreview payload={payload} />
    case 'file':
      return <FileBlockPreview payload={payload} recordId={recordId} />
    case 'signature_request':
      return (
        <SignatureRequestPreview payload={payload} context={actionContext} />
      )
    case 'corrective_actions':
      return (
        <CorrectiveActionsPreview payload={payload} context={actionContext} />
      )
    default:
      return renderUnsupported(type, payload)
  }
}

function renderRichText(
  payload: NotebookBlock['payload'],
  anchorPrefix?: string,
  hiddenNodeIndexes?: ReadonlySet<number>,
): React.ReactNode {
  return isRichTextPayload(payload) ? (
    <RichTextContent
      payload={payload}
      anchorPrefix={anchorPrefix}
      hiddenNodeIndexes={hiddenNodeIndexes}
    />
  ) : null
}

function renderChecklist(
  payload: NotebookBlock['payload'],
  blockId?: string,
): React.ReactNode {
  const obj = asObject(payload)

  if (!obj) return null
  const items = checklistItems.parse(obj.items)

  if (!items) return null

  return (
    <ul className="space-y-1.5">
      {readOnlyEntries(items, (item) => JSON.stringify(item)).map(
        ({ key, value: item }) => {
          const text = asString(item.text) ?? ''
          const checked = item.checked === true

          return (
            <li
              key={key}
              className="flex flex-wrap items-start gap-2.5 md:flex-nowrap"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'mt-0.5 flex size-[18px] shrink-0 items-center justify-center rounded-sm border transition-colors',
                  checked
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-surface',
                )}
              >
                {checked ? (
                  <Icon name="check" size={14} strokeWidth={3} />
                ) : null}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 text-prose leading-6',
                  checked ? 'text-fg-muted line-through' : 'text-fg',
                )}
              >
                {text}
              </span>
              {blockId &&
              !checked &&
              item.id !== undefined &&
              stepDurationSeconds(item) !== null ? (
                <StepTimerControl
                  blockId={blockId}
                  itemId={item.id}
                  durationSeconds={stepDurationSeconds(item) ?? 0}
                  className="ml-auto max-md:order-last max-md:basis-full max-md:pl-7"
                />
              ) : null}
            </li>
          )
        },
      )}
    </ul>
  )
}

function renderCallout(payload: NotebookBlock['payload']): React.ReactNode {
  const obj = asObject(payload)

  if (!obj) return null
  const text = asString(obj.text) ?? ''
  const variant = calloutVariantOf(obj.variant)
  const styles = CALLOUT_STYLES[variant]

  return (
    <div
      className={cn(
        'flex gap-3 rounded-md px-3.5 py-2 text-prose leading-6',
        styles.container,
      )}
    >
      <Icon
        name={styles.icon}
        size={16}
        className={cn('mt-0.5 shrink-0', styles.iconClass)}
        aria-hidden="true"
      />
      <p className="min-w-0 flex-1">{text}</p>
    </div>
  )
}

const CONCLUSION_VERDICT_STYLES: Record<ConclusionVerdict, string> = {
  supported: 'bg-success/[0.12] text-success-text',
  not_supported: 'bg-destructive/[0.1] text-danger-text',
  inconclusive: 'bg-fg/[0.06] text-fg-muted',
}

function renderConclusion(payload: NotebookBlock['payload']): React.ReactNode {
  const obj = asObject(payload)

  if (!obj) return null
  const text = asString(obj.text) ?? ''
  const basis = asString(obj.basis) ?? ''
  const verdict = conclusionVerdictOf(obj.verdict)

  return (
    <Card className="space-y-1.5 text-prose leading-6">
      <div className="flex items-center gap-2">
        <span className="text-caption font-medium text-fg-muted">
          {t('notebook.blockPreview.conclusion')}
        </span>
        <span
          className={cn(
            'rounded-full px-2 py-0.5 text-caption font-medium',
            CONCLUSION_VERDICT_STYLES[verdict],
          )}
        >
          {CONCLUSION_VERDICT_LABELS[verdict]}
        </span>
      </div>
      <p className="text-fg">
        {text || (
          <span className="text-fg-muted">
            {t('notebook.blockPreview.noConclusionWritten')}
          </span>
        )}
      </p>
      {basis ? (
        <p className="text-caption text-fg-muted">
          <span className="font-medium">
            {t('notebook.blockPreview.basedOn')}
          </span>{' '}
          {basis}
        </p>
      ) : null}
    </Card>
  )
}

function renderLinkedRecord(
  payload: NotebookBlock['payload'],
): React.ReactNode {
  return <LinkedRecordPreview payload={payload} />
}

function LinkedRecordPreview({ payload }: { payload: unknown }) {
  const obj = asObject(payload)

  if (!obj) return null

  const targetKind =
    asString(obj.targetKind) ?? t('notebook.blockPreview.record')

  const targetIdentifier = asString(obj.targetIdentifier) ?? ''
  const label = asString(obj.label) ?? ''
  const linkType = asString(obj.linkType) ?? 'general'
  const targetId = asString(obj.targetId) ?? ''

  const partNumber = z
    .number()
    .min(1)
    .nullable()
    .catch(null)
    .parse(obj.partNumber)

  const datasetVersionId = asString(obj.datasetVersionId)
  const linkedIcon = LINKED_RECORD_ICONS.get(targetKind) ?? 'link'

  const openTo = linkedRecordDestination({
    targetKind,
    targetId,
    datasetVersionId,
    partNumber,
  })

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant="kind" className="gap-1.5 px-2.5 py-1 text-caption">
        <Icon
          name={linkedIcon}
          size={14}
          className="text-fg-muted"
          aria-hidden="true"
        />
        <span className="font-medium text-fg">
          {targetKind}
          {targetIdentifier ? (
            <span className="ml-1 font-mono text-fg-muted">
              {targetIdentifier}
            </span>
          ) : null}
          {partNumber ? (
            <span className="ml-1 text-fg-muted">
              › {t('notebook.parts.partNumber', { number: String(partNumber) })}
            </span>
          ) : null}
        </span>
      </Badge>
      {label ? (
        <span className="text-caption text-fg-muted">{label}</span>
      ) : null}
      {linkType && linkType !== 'general' ? (
        <span className="text-caption text-fg-muted/70">{linkType}</span>
      ) : null}
      {openTo ? (
        <OpenLink to={openTo}>
          {datasetVersionId
            ? t('notebook.blockPreview.openCitedSnapshot')
            : t('common.actions.open')}
        </OpenLink>
      ) : null}
    </div>
  )
}

const LINKED_RECORD_ICONS = new Map<string, IconName>([
  ['experiment', 'flask'],
  ['protocol', 'flask'],
  ['sample', 'box'],
  ['dataset', 'table'],
  ['file', 'download'],
])

function renderProcedureStep(
  payload: NotebookBlock['payload'],
  blockId?: string,
): React.ReactNode {
  return <ProcedureStepView payload={payload} blockId={blockId} />
}

function ProcedureStepView({
  payload,
  blockId,
}: {
  payload: unknown
  blockId?: string
}): React.ReactNode {
  const obj = asObject(payload)
  const number = useStepNumber(blockId, asNumber(obj?.stepNumber))

  if (!obj) return null
  const text = asString(obj.text) ?? ''
  const completed = obj.completed === true
  const note = asString(obj.note)
  const completedAt = asString(obj.completedAt)
  const durationSeconds = stepDurationSeconds(obj)
  const isExecution = z.boolean().safeParse(obj.completed).success

  return (
    <div className="flex items-start gap-3">
      <span
        aria-label={
          completed
            ? t('notebook.blockPreview.ariaLabel')
            : t('notebook.blockPreview.notCompletedAriaLabel')
        }
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-full border text-caption font-semibold tabular-nums',
          completed
            ? 'border-success bg-success text-success-text-foreground'
            : 'border-border bg-surface-muted text-fg-muted',
        )}
      >
        {completed ? <Icon name="check" size={14} strokeWidth={3} /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'whitespace-pre-wrap text-prose leading-6',
            completed ? 'text-fg-muted' : 'text-fg',
          )}
        >
          {text}
        </p>
        {note ? (
          <p className="mt-1 text-caption text-fg-muted">{note}</p>
        ) : null}
        {completed ? null : <StepWaitNote blockId={blockId} />}
        {durationSeconds !== null && isExecution && !completed && blockId ? (
          <StepTimerControl
            blockId={blockId}
            durationSeconds={durationSeconds}
            className="mt-2"
          />
        ) : durationSeconds !== null ? (
          <p className="mt-1 inline-flex items-center gap-1.5 text-caption text-fg-muted">
            <Icon name="clock" size={12} />
            {t('notebook.stepTimers.runsFor', {
              length: formatDuration(durationSeconds),
            })}
          </p>
        ) : null}
        {completedAt ? (
          <p className="mt-1 text-caption text-fg-muted">
            {t('notebook.blockPreview.completedNotebookdatetime', {
              notebookDateTime: formatNotebookDateTime(completedAt, {
                zone: true,
              }),
            })}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function ProtocolReferencePreview({ payload }: { payload: unknown }) {
  const obj = asObject(payload)
  const protocolRecordId = asString(obj?.protocolRecordId)

  const current = useQuery({
    queryKey: notebookQueryKeys.record(
      protocolRecordId ?? 'unresolved-protocol',
    ),
    queryFn: () => fetchRecordById(notebookDataClient, protocolRecordId ?? ''),
    enabled: Boolean(protocolRecordId),
  })

  if (!obj || Object.keys(obj).length === 0) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noProtocolVersionPinned')}
      </p>
    )
  }

  const approvalStatus =
    asString(obj.approvalStatus) ?? t('notebook.blockPreview.unknownApproval')

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pr-16">
      <div className="flex items-start gap-2.5">
        <Icon
          name="flask"
          size={16}
          className="mt-0.5 shrink-0 text-fg-muted"
          aria-hidden="true"
        />
        <div className="min-w-0">
          <p className="font-medium text-fg">
            {asString(obj.protocolTitle) ?? t('notebook.blockPreview.protocol')}
          </p>
          <p className="text-caption text-fg-muted">
            {[
              asString(obj.protocolIdentifier),
              t('notebook.blockPreview.versionAsstring', {
                asString: asString(obj.version) ?? '—',
              }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Status tone={statusTone(approvalStatus)}>
          {statusWord(approvalStatus)}
        </Status>
        <ProtocolAvailability current={current} />
        {/* NOTE-03: open the canonical protocol Record via its stable UUID. */}
        {protocolRecordId ? (
          <OpenLink
            to={recordDestination('protocol_template', protocolRecordId)}
          >
            {t('notebook.blockPreview.openProtocol')}
          </OpenLink>
        ) : null}
      </div>
    </div>
  )
}

function ProtocolAvailability({
  current,
}: {
  current: UseQueryResult<NotebookRecord | null>
}) {
  if (current.isLoading)
    return (
      <span className="text-caption text-fg-muted">
        {t('notebook.blockPreview.checkingCurrentStatus')}
      </span>
    )

  if (current.error)
    return (
      <span className="text-caption text-fg-muted">
        {t('notebook.blockPreview.currentStatusUnavailable')}
      </span>
    )

  if (current.data?.archivedAt)
    return (
      <Badge variant="chg">{t('notebook.blockPreview.protocolArchived')}</Badge>
    )

  if (current.data === null)
    return (
      <Badge variant="del">
        {t('notebook.blockPreview.protocolUnavailable')}
      </Badge>
    )

  return null
}

function MaterialHazards({ safety }: { safety: MaterialSafety | undefined }) {
  if (!isHazardous(safety)) return null

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <HazardPictograms pictograms={safety?.pictograms ?? []} size={20} />
      {safety?.signalWord ? <SignalWordBadge word={safety.signalWord} /> : null}
    </div>
  )
}

function MaterialsPreview({ payload }: { payload: unknown }) {
  const obj = asObject(payload)
  const items = materialItems.parse(obj?.items)

  const records = useQueries({
    queries: items.map((item) => ({
      queryKey: notebookQueryKeys.record(item.materialRecordId),
      queryFn: () => fetchRecordById(notebookDataClient, item.materialRecordId),
    })),
  })

  const loading = records.some((query) => query.isLoading)
  const error = records.some((query) => query.error)
  const materialIds = items.map((item) => item.materialRecordId)

  const safety = useQuery({
    queryKey: materialSafetyKeys.many(materialIds),
    queryFn: () => fetchMaterialSafetyFor(notebookDataClient, materialIds),
    enabled: materialIds.length > 0,
  })

  if (items.length === 0) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noMaterialsLinked')}
      </p>
    )
  }

  return (
    <div aria-busy={loading}>
      {error ? (
        <p role="alert" className="pb-2 text-caption text-danger-text">
          {t('notebook.blockPreview.currentMaterialAvailabilityCould')}
        </p>
      ) : null}
      <div className="divide-y divide-border">
        {items.map((item, index) => {
          const alerts =
            loading || error ? [] : materialAlerts(records[index]?.data ?? null)

          const currentRecord = error ? null : (records[index]?.data ?? null)

          return (
            <div
              key={item.id}
              className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                {/* The name is the link, as it is everywhere else; it stays
                    plain while the record cannot be resolved. */}
                <p className="text-prose font-medium text-fg">
                  {currentRecord ? (
                    <OpenLink
                      to={recordDestination(item.kind, item.materialRecordId)}
                      className="text-fg hover:text-link hover:underline"
                    >
                      {item.title}
                    </OpenLink>
                  ) : (
                    item.title
                  )}
                </p>
                <p className="font-mono text-caption text-fg-muted">
                  {item.identifier}
                </p>
                <MaterialHazards
                  safety={safety.data?.get(item.materialRecordId)}
                />
              </div>
              <div className="flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1">
                <span className="font-mono text-prose tabular-nums text-fg">
                  {item.quantity} {item.unit.symbol}
                </span>
                {loading ? (
                  <span className="text-caption text-fg-muted">
                    {t('notebook.blockPreview.checkingAvailability')}
                  </span>
                ) : null}
                {alerts.map((alert) => (
                  <Badge
                    key={alert.kind}
                    variant={alert.kind === 'unavailable' ? 'del' : 'chg'}
                  >
                    {alert.label}
                  </Badge>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function renderMetric(payload: NotebookBlock['payload']): React.ReactNode {
  const obj = asObject(payload)

  if (!obj) return null
  const label = asString(obj.label) ?? ''
  const unit = asString(obj.unit) ?? ''
  const provenance = asString(obj.provenance) ?? ''

  const numeric = asNumber(obj.value)

  const value =
    provenance && numeric !== null
      ? String(Number(numeric.toPrecision(4)))
      : formatMetricValue(obj.value)

  return (
    <StatList className="grid-cols-1">
      <Stat
        className="flex flex-col gap-0.5"
        size="title"
        label={label || t('notebook.blockPreview.metric')}
        value={
          <>
            <span className="leading-tight">{value}</span>
            {unit ? (
              <span className="ml-1.5 text-prose font-normal text-fg-muted">
                {unit}
              </span>
            ) : null}
            {provenance ? (
              <span className="block font-sans text-caption font-normal tracking-normal text-fg-muted">
                {provenance}
              </span>
            ) : null}
          </>
        }
      />
    </StatList>
  )
}

function renderFrozenTable(payload: NotebookBlock['payload']): React.ReactNode {
  const obj = asObject(payload)

  if (!obj) return null
  const rawColumns = asArray(obj.columns)
  const rows = asArray(obj.rows)

  if (!rawColumns || !rows) return null

  const stringColumns = z.array(z.string()).safeParse(rawColumns)

  const columns = stringColumns.success
    ? stringColumns.data.map((label, i) => ({
        label,
        key: String(i),
      }))
    : rawColumns.map((c, i) => ({
        label:
          asString(asObject(c)?.label) ??
          t('notebook.blockPreview.columnN', { n: i + 1 }),
        key: asString(asObject(c)?.key) ?? String(i),
      }))

  const columnEntries = readOnlyEntries(columns, (column) =>
    stringColumns.success ? column.label : column.key,
  )

  const rowEntries = readOnlyEntries(rows, (row) => JSON.stringify(row))

  const gridColumns: RegistryColumn<(typeof rowEntries)[number]>[] =
    columnEntries.map(({ key: columnKey, value: col }, j) => ({
      id: columnKey,
      header: col.label,
      accessorFn: ({ value: row }) =>
        formatCellValue(Array.isArray(row) ? row[j] : asObject(row)?.[col.key]),
    }))

  return (
    <div>
      <TableBox data-testid="notebook-table-block">
        <RegistryGrid
          label={t('notebook.blockPreview.tableLabel')}
          rows={rowEntries}
          columns={gridColumns}
          getRowId={(entry) => entry.key}
          selectable={false}
        />
      </TableBox>
      <p className="mt-1.5 text-caption text-fg-muted">
        {rows.length} {rows.length === 1 ? 'row' : 'rows'}
      </p>
    </div>
  )
}

function SheetBlockPreview({ payload }: { payload: unknown }) {
  const obj = asObject(payload)
  const instanceId = obj ? sheetBlockInstanceId(obj) : null

  if (instanceId) {
    return <CanonicalSheetBlockPreview instanceId={instanceId} />
  }

  return (
    <p className="p-3 text-prose text-fg-muted" role="status">
      {t('notebook.blockPreview.thisBlockHasNo')}
    </p>
  )
}

function CanonicalSheetBlockPreview({ instanceId }: { instanceId: string }) {
  const instanceQuery = useQuery({
    queryKey: ['sheet-instance', instanceId],
    queryFn: () => fetchSheetInstance(instanceId, sheetInstanceDataClient),
  })

  if (instanceQuery.isLoading) {
    return (
      <Card tone="plain" className="text-prose text-fg-muted">
        {t('notebook.blockPreview.loadingSheet')}
      </Card>
    )
  }

  if (instanceQuery.error || !instanceQuery.data) {
    return (
      <Notice tone="bad" icon={false} className="text-caption" role="alert">
        <p className="font-medium text-fg">
          {t('notebook.blockPreview.sheetUnavailable')}
        </p>
        <p className="mt-1 text-fg-muted">
          {sheetInstanceEmbedErrorMessage(
            instanceQuery.error,
            !instanceQuery.data,
          )}
        </p>
      </Notice>
    )
  }

  const instance = instanceQuery.data

  return (
    <Card tone="plain">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption font-medium text-fg">{instance.name}</p>
        {/* NOTE-03: the read preview carries the same canonical Sheet link
        as the live embed, built from the instance's stable UUID. */}
        <OpenLink to={sheetPath(instanceId)}>
          {t('notebook.blockPreview.openFullSheet')}
        </OpenLink>
      </div>
      <p className="mt-1 text-prose text-fg-muted">
        {instance.sourceDefinitionVersionId
          ? t('notebook.blockPreview.sheetFromADefinition')
          : t('notebook.blockPreview.adHocSheetOpen')}
        {instance.lifecycle === 'archived'
          ? t('notebook.blockPreview.thisSheetIsArchived')
          : ''}
      </p>
    </Card>
  )
}

function renderUnsupported(
  type: string,
  payload: NotebookBlock['payload'],
): React.ReactNode {
  const known = isBlockType(type)

  return (
    <Notice tone="warn" icon={false} className="text-caption">
      <p className="font-medium text-fg">
        {known
          ? t('notebook.blockPreview.unsupportedPayloadVersion')
          : t('notebook.blockPreview.unknownBlockTypeType', { type })}
      </p>
      <p className="mt-1 text-fg-muted">
        {t('notebook.blockPreview.thisKindOfBlock')}
      </p>
      <pre className="mt-2 max-h-40 overflow-auto rounded bg-surface-muted/40 p-2 font-mono text-caption">
        {JSON.stringify(payload, null, 2)}
      </pre>
    </Notice>
  )
}

function FileBlockPreview({
  payload,
  recordId,
}: {
  payload: unknown
  recordId?: string
}) {
  const obj = asObject(payload)
  const fileRecordId = asString(obj?.fileRecordId)

  if (!obj || Object.keys(obj).length === 0) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noFileAttachedSelect')}
      </p>
    )
  }

  if (!fileRecordId) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.thisFileBlockIs')}
      </p>
    )
  }

  return (
    <StoredFilePreview
      payload={obj}
      fileRecordId={fileRecordId}
      recordId={recordId}
    />
  )
}

function StoredFilePreview({
  payload: obj,
  fileRecordId,
  recordId,
}: {
  payload: NotebookBlock['payload']
  fileRecordId: string
  recordId?: string
}) {
  const draftName = asString(obj.displayName) ?? ''
  const draftMediaType = asString(obj.mediaType) ?? ''
  const draftByteSize = asNumber(obj.byteSize)

  const live = useQuery({
    queryKey: notebookQueryKeys.fileObject(fileRecordId),
    queryFn: () => fetchFileObjectByRecordId(notebookDataClient, fileRecordId),
  })

  const name = live.data?.displayName ?? draftName
  const mediaType = live.data?.mediaType ?? draftMediaType
  const byteSize = live.data?.byteSize ?? draftByteSize ?? 0

  return (
    <StoredFileState
      live={live}
      name={name}
      mediaType={mediaType}
      byteSize={byteSize}
      payload={obj}
      fileRecordId={fileRecordId}
      recordId={recordId}
    />
  )
}

function StoredFileState({
  live,
  name,
  mediaType,
  byteSize,
  payload,
  fileRecordId,
  recordId,
}: {
  live: UseQueryResult<Awaited<ReturnType<typeof fetchFileObjectByRecordId>>>
  name: string
  mediaType: string
  byteSize: number
  payload: NotebookBlock['payload']
  fileRecordId: string
  recordId?: string
}) {
  const status = live.data?.status ?? null

  if (live.isLoading) {
    return (
      <div className="flex items-center gap-2.5 text-prose text-fg-muted">
        <FileIcon mediaType={mediaType} />
        <span>{name || t('notebook.blockPreview.loadingFile')}</span>
      </div>
    )
  }

  if (live.error) {
    return (
      <div className="text-prose">
        <p className="font-medium text-fg">
          {name || t('notebook.blockPreview.file')}
        </p>
        <p role="alert" className="mt-1 text-caption text-danger-text">
          {t('notebook.blockPreview.fileStatusCouldNot')}
        </p>
      </div>
    )
  }

  if (status === 'missing' || !live.data) {
    return (
      <div className="text-prose">
        <p className="font-medium text-fg">
          {name || t('notebook.blockPreview.file')}
        </p>
        <p className="mt-1 text-caption text-warning-text">
          {t('notebook.blockPreview.theStorageObjectFor')}
        </p>
        <FileMetaLine mediaType={mediaType} byteSize={byteSize} />
      </div>
    )
  }

  if (status === 'quarantined') {
    return (
      <div className="text-prose">
        <p className="font-medium text-fg">{name}</p>
        <p className="mt-1 text-caption text-warning-text">
          {live.data.statusReason
            ? t('notebook.blockPreview.quarantinedWithReason', {
                reason: live.data.statusReason,
              })
            : t('notebook.blockPreview.quarantined')}
        </p>
        <FileMetaLine mediaType={mediaType} byteSize={byteSize} />
      </div>
    )
  }

  if (status === 'deleted') {
    return (
      <div className="text-prose">
        <p className="font-medium text-fg-muted line-through">{name}</p>
        <p className="mt-1 text-caption text-fg-muted">
          {t('notebook.blockPreview.thisFileIsDeleted')}
        </p>
        <FileMetaLine mediaType={mediaType} byteSize={byteSize} />
      </div>
    )
  }

  return (
    <AvailableFilePreview
      payload={payload}
      fileRecordId={fileRecordId}
      name={name}
      mediaType={mediaType}
      byteSize={byteSize}
      recordId={recordId}
    />
  )
}

function AvailableFilePreview({
  payload,
  fileRecordId,
  name,
  mediaType,
  byteSize,
  recordId,
}: {
  payload: NotebookBlock['payload']
  fileRecordId: string
  name: string
  mediaType: string
  byteSize: number
  recordId?: string
}) {
  const showImage = isInlinePreviewableImage(mediaType)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <FileIcon mediaType={mediaType} />
          <div className="min-w-0">
            <a
              href={`/api/files/${fileRecordId}/download`}
              className="font-medium text-fg underline-offset-2 hover:underline"
              download
            >
              {name}
            </a>
            <FileMetaLine mediaType={mediaType} byteSize={byteSize} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <OfficeEditButton
            fileRecordId={fileRecordId}
            fileName={name}
            recordId={recordId}
          />
          <Badge variant="add">
            <Icon name="check" size={12} aria-hidden="true" />
            {t('notebook.blockPreview.active')}
          </Badge>
        </div>
      </div>
      {showImage ? (
        <ImageWithMarks
          src={`/api/files/${fileRecordId}/download`}
          name={name}
          annotations={readAnnotations(payload)}
        />
      ) : null}
      {isSequenceFileName(name) ? (
        <SequenceToggle fileRecordId={fileRecordId} />
      ) : null}
      <PluginFilePreview fileRecordId={fileRecordId} fileName={name} />
      {!showImage && !isSequenceFileName(name) ? (
        <OfficeFileBlock payload={payload} />
      ) : null}
    </div>
  )
}

function SequenceToggle({ fileRecordId }: { fileRecordId: string }) {
  const [open, setOpen] = React.useState(false)

  return (
    <div className="space-y-2">
      <Button size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        {open ? t('sequences.viewer.hide') : t('sequences.viewer.open')}
      </Button>
      {open ? <SequenceFileViewer fileRecordId={fileRecordId} /> : null}
    </div>
  )
}

function ImageWithMarks({
  src,
  name,
  annotations,
}: {
  src: string
  name: string
  annotations: ReturnType<typeof readAnnotations>
}) {
  const [showMarks, setShowMarks] = React.useState(true)
  const [busy, setBusy] = React.useState(false)
  const marked = annotations.length > 0

  async function download() {
    setBusy(true)

    try {
      const blob = await renderAnnotatedPng(src, annotations)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${name.replace(/\.[^.]+$/, '')}-annotated.png`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2 space-y-2">
      <AnnotatedImage
        src={src}
        alt={
          marked && showMarks
            ? t('notebook.imageAnnotations.imageAlt', { name })
            : name
        }
        annotations={showMarks ? annotations : []}
        imageClassName="max-h-80"
      />
      {marked ? (
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t('notebook.imageAnnotations.viewToggle')}
            className="flex gap-1"
          >
            <Button
              size="sm"
              variant={showMarks ? 'primary' : 'secondary'}
              aria-pressed={showMarks}
              onClick={() => setShowMarks(true)}
            >
              {t('notebook.imageAnnotations.showAnnotated')}
            </Button>
            <Button
              size="sm"
              variant={showMarks ? 'secondary' : 'primary'}
              aria-pressed={!showMarks}
              onClick={() => setShowMarks(false)}
            >
              {t('notebook.imageAnnotations.showOriginal')}
            </Button>
          </div>
          <Button size="sm" icon="download" disabled={busy} onClick={download}>
            {t('notebook.imageAnnotations.downloadAnnotated')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function FileMetaLine({
  mediaType,
  byteSize,
}: {
  mediaType: string
  byteSize: number
}) {
  return (
    <p className="font-mono text-caption text-fg-muted">
      {mediaType || 'unknown'} · {formatFileSize(byteSize)}
    </p>
  )
}

function fileIconForType(mediaType: string): IconName {
  if (mediaType.startsWith('image/')) return 'box'

  if (mediaType === 'application/pdf') return 'download'

  if (mediaType.includes('spreadsheet') || mediaType === 'text/csv') {
    return 'table'
  }

  if (mediaType.includes('wordprocessing')) return 'download'

  return 'download'
}

function FileIcon({ mediaType }: { mediaType: string }) {
  const iconName = fileIconForType(mediaType)

  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-muted text-fg-muted"
    >
      <Icon name={iconName} size={16} />
    </span>
  )
}

function ChartBlockPreview({ payload }: { payload: unknown }) {
  const obj = asObject(payload)

  if (!obj || Object.keys(obj).length === 0) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noChartConfiguredSelect')}
      </p>
    )
  }

  const title = asString(obj.title) ?? t('notebook.blockPreview.chart')
  const provenance = asString(obj.provenance) ?? undefined
  const spec = parseChartSpec(obj.spec)
  const frozen = parseFrozenChart(obj.frozen)

  if (obj.frozen != null && !frozen) {
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.frozenVersionLost')}
      </EvidenceAlert>
    )
  }

  if (!spec && !frozen) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noChartConfiguredSelect')}
      </p>
    )
  }

  const frozenSources = frozen ? chartSourcesFromFrozen(frozen) : []

  const sources =
    frozenSources.length > 0 ? frozenSources : chartSourcesFromSpec(spec)

  const handle = chartToRepresentationHandle({ spec, frozen, title })
  const frameActions = <ChartOpenDatasetActions sources={sources} />

  if (frozen) {
    const body = (
      <PinnedFrozenChartPreview
        title={title}
        provenance={provenance}
        spec={spec}
        frozen={frozen}
        sources={sources}
        hideTitle={handle !== null}
      />
    )

    if (!handle) return body

    return (
      <NamedChartFrame
        title={title}
        handle={handle}
        sources={sources}
        actions={frameActions}
      >
        {body}
      </NamedChartFrame>
    )
  }

  const liveBody = (
    <LiveChartPreview
      title={title}
      provenance={provenance}
      spec={spec}
      sources={chartSourcesFromSpec(spec)}
      hideTitle={handle !== null}
    />
  )

  if (!handle) return liveBody

  return (
    <NamedChartFrame
      title={title}
      handle={handle}
      sources={sources}
      actions={frameActions}
    >
      {liveBody}
    </NamedChartFrame>
  )
}

function NamedChartFrame({
  title,
  handle,
  sources,
  actions,
  children,
}: {
  title: string
  handle: React.ComponentProps<typeof RepresentationFrame>['handle']
  sources: ChartDatasetSource[]
  actions: React.ReactNode
  children: React.ReactNode
}) {
  // A pinned snapshot never re-reads live data, so it doesn't look up the name.
  const source = handle.provenance.frozen ? undefined : sources[0]

  const sheetName = useSheetName(
    source?.kind === 'sheet' ? source.datasetId : '',
  )

  const datasetId = source?.kind === 'sheet' ? undefined : source?.datasetId
  const names = useDatasetNames(datasetId ? [datasetId] : [])

  return (
    <RepresentationFrame
      title={title}
      handle={handle}
      sourceName={
        source?.kind === 'sheet'
          ? sheetName.data
          : datasetId
            ? names.data?.[datasetId]
            : undefined
      }
      actions={actions}
    >
      {children}
    </RepresentationFrame>
  )
}

interface ChartDatasetSource {
  /** The dataset's id, or the sheet's id when `kind` is 'sheet'. */
  datasetId: string
  kind?: 'sheet'
  versionId?: string
}

function useSheetName(sheetId: string) {
  return useQuery({
    queryKey: ['notebook', 'chart-sheet-name', sheetId] as const,
    queryFn: async () => {
      const rows = await notebookDataClient.list<{ name: string }>(
        'sheet_instances',
        `?select=name&id=eq.${encodeURIComponent(sheetId)}&limit=1`,
      )

      return rows.at(0)?.name
    },
    enabled: sheetId.length > 0,
    staleTime: 60_000,
  })
}

function chartSourcesFromSpec(spec: ChartSpec | null): ChartDatasetSource[] {
  return (spec?.datasets ?? [])
    .filter((d) => d.datasetId.length > 0)
    .map((d): ChartDatasetSource => {
      const source: ChartDatasetSource = { datasetId: d.datasetId }

      if (d.sourceKind === 'sheet') source.kind = 'sheet'

      return source
    })
}

function chartSourcesFromFrozen(
  frozen: NonNullable<ChartBlockPayload['frozen']>,
): ChartDatasetSource[] {
  return frozen.datasetProvenance
    .filter((p) => p.datasetId.length > 0)
    .map((p) => ({
      datasetId: p.datasetId,
      versionId:
        p.datasetVersionId && p.datasetVersionId.length > 0
          ? p.datasetVersionId
          : undefined,
    }))
}

function ChartOpenDatasetActions({
  sources,
}: {
  sources: ChartDatasetSource[]
}) {
  if (sources.length === 0) return null
  const multi = sources.length > 1

  return (
    <span className="mr-1 flex flex-wrap items-center gap-x-3">
      {sources.map((source, index) => (
        <Link
          key={
            source.versionId
              ? `${source.datasetId}@${source.versionId}`
              : source.datasetId
          }
          to={
            source.kind === 'sheet'
              ? sheetPath(source.datasetId)
              : source.versionId
                ? datasetVersionPath(source.datasetId, source.versionId)
                : datasetPath(source.datasetId)
          }
          className="text-caption text-fg-muted underline underline-offset-2 hover:text-fg"
        >
          {multi
            ? source.versionId
              ? t('notebook.blockPreview.datasetIndexVersionVersionid', {
                  index: index + 1,
                  versionId: source.versionId.slice(0, 8),
                })
              : t('notebook.blockPreview.datasetIndex', { index: index + 1 })
            : source.kind === 'sheet'
              ? t('notebook.blockPreview.openSheet')
              : t('notebook.blockPreview.openDataset')}
        </Link>
      ))}
    </span>
  )
}

function PinnedFrozenChartPreview({
  title,
  provenance,
  spec,
  frozen,
  sources,
  hideTitle = false,
}: {
  title: string
  provenance?: string
  spec: ChartSpec | null
  frozen: NonNullable<ChartBlockPayload['frozen']>
  sources: ChartDatasetSource[]

  hideTitle?: boolean
}) {
  const versionId = frozenPinsDatasetVersion(frozen)
  const pinned = useFrozenPinnedRows(frozen)
  const openDataset = <ChartOpenDatasetActions sources={sources} />

  const versionSubtitle =
    versionId && sources.length === 1
      ? t('notebook.blockPreview.datasetVersionVersionid', {
          versionId: versionId.slice(0, 8),
        })
      : undefined

  if (versionId && spec) {
    if (pinned.isLoading) {
      return (
        <ChartRenderer
          title={title}
          hideTitle={hideTitle}
          provenance={provenance}
          spec={spec}
          materialised={emptyMaterialised(spec)}
          frozen={frozen}
          loading

          subtitle={versionSubtitle}
          actions={openDataset}
        />
      )
    }

    if (pinned.error || !pinned.data) {
      return (
        <ChartRenderer
          title={title}
          hideTitle={hideTitle}
          provenance={provenance}
          spec={spec}
          materialised={emptyMaterialised(spec)}
          frozen={frozen}
          error={t('notebook.blockPreview.frozenVersionLost')}
          subtitle={versionSubtitle}
          actions={openDataset}
        />
      )
    }

    const reconstructed = reconstructFrozenVisualisation({
      spec,
      frozen,
      rows: pinned.data.rows,
      flags: pinned.data.flags,
    })

    return (
      <ChartRenderer
        title={title}
        hideTitle={hideTitle}
        provenance={provenance}
        spec={spec}
        materialised={reconstructed.chart}
        frozen={frozen}
        facets={reconstructed.facets?.panels}
        facetTotal={reconstructed.facets?.total}
        subtitle={versionSubtitle}
        actions={openDataset}
      />
    )
  }

  const materialised = materialiseFrozenChart(frozen)
  const facets = materialiseFrozenFacets(frozen)

  return (
    <ChartRenderer
      title={title}
      hideTitle={hideTitle}
      provenance={provenance}
      spec={spec}
      materialised={materialised}
      frozen={frozen}
      facets={facets?.panels}
      facetTotal={facets?.total}
      actions={openDataset}
    />
  )
}

function LiveChartPreview({
  title,
  provenance,
  spec,
  sources,
  hideTitle = false,
}: {
  title: string
  provenance?: string
  spec: ChartSpec | null
  sources: ChartDatasetSource[]

  hideTitle?: boolean
}) {
  const { datasetQuery } = useLiveChartDataset(spec)
  const openDataset = <ChartOpenDatasetActions sources={sources} />
  const loading = datasetQuery.isLoading

  if (loading) {
    return (
      <ChartRenderer
        title={title}
        hideTitle={hideTitle}
        provenance={provenance}
        spec={spec}
        materialised={emptyMaterialised(spec)}
        frozen={null}
        loading
        actions={openDataset}
      />
    )
  }

  if (datasetQuery.error) {
    return (
      <ChartRenderer
        title={title}
        hideTitle={hideTitle}
        provenance={provenance}
        spec={spec}
        materialised={emptyMaterialised(spec)}
        frozen={null}
        error={t('notebook.blockPreview.datasetNotLoaded')}
        actions={openDataset}
      />
    )
  }

  const materialised = spec
    ? materialiseLiveChart(spec, datasetQuery.data ?? null)
    : emptyMaterialised(spec)

  return (
    <ChartRenderer
      title={title}
      hideTitle={hideTitle}
      provenance={provenance}
      spec={spec}
      materialised={materialised}
      frozen={null}
      actions={openDataset}
    />
  )
}

function emptyMaterialised(spec: ChartSpec | null) {
  return {
    state: { kind: 'missing_dataset' as const },
    columns: [],
    rows: [],
    series: [],
    xLabel: spec?.display.axes.x.label ?? 'x',
    yLabel: spec?.display.axes.y.label ?? 'y',
    xUnit: spec?.display.axes.x.unit,
    yUnit: spec?.display.axes.y.unit,
    droppedPoints: 0,
  }
}

const previewChartSpec = chartSpec
  .refine((spec) => spec.specVersion === CHART_SPEC_VERSION)
  .nullable()
  .catch(null)

const parseChartSpec = previewChartSpec.parse.bind(previewChartSpec)
const previewFrozenChart = frozenChart.nullable().catch(null)
const parseFrozenChart = previewFrozenChart.parse.bind(previewFrozenChart)

function usePlateSampleObservations(
  spec: ReturnType<typeof parsePlateMapSpec>,
  frozen: boolean,
) {
  const sampleRefs =
    spec?.wells.flatMap((well) => (well.sampleRef ? [well.sampleRef] : [])) ??
    []

  const sampleQueries = useQueries({
    queries: frozen
      ? []
      : sampleRefs.map((ref) => ({
          queryKey: notebookQueryKeys.record(ref.recordId),
          queryFn: () => fetchRecordById(notebookDataClient, ref.recordId),
          staleTime: 30_000,
        })),
  })

  const observations = new Map<string, LiveSampleObservation>()

  if (!frozen) {
    sampleRefs.forEach((ref, i) => {
      const query = sampleQueries.at(i)
      observations.set(
        ref.recordId,
        liveSampleObservationFromQuery({
          data: query?.data ?? null,
          error: query?.error ?? null,
          isLoading: query?.isLoading ?? false,
        }),
      )
    })
  }

  return observations
}

function PlateMapBlockPreview({
  payload,
  frozen = false,
}: {
  payload: unknown
  frozen?: boolean
}) {
  const obj = asObject(payload)
  const isEmpty = !obj || Object.keys(obj).length === 0
  const titleStr = obj ? asString(obj.title) : null
  const title = titleStr ?? t('notebook.blockPreview.plateMap')
  const spec = obj && !isEmpty ? parsePlateMapSpec(obj.spec) : null

  if (isEmpty) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noPlateMapConfigured')}
      </p>
    )
  }

  if (!spec) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.titlePlateMapSpec', { title })}
      </p>
    )
  }

  return <ResolvedPlateMap spec={spec} title={title} frozen={frozen} />
}

function ResolvedPlateMap({
  spec,
  title,
  frozen,
}: {
  spec: NonNullable<ReturnType<typeof parsePlateMapSpec>>
  title: string
  frozen: boolean
}) {
  const [selectedWellCode, setSelectedWellCode] = React.useState<string | null>(
    null,
  )

  const observations = usePlateSampleObservations(spec, frozen)

  const handle = plateMapToRepresentationHandle({ spec, title, frozen })

  const resolutionByWell = new Map<string, WellSampleResolution>()

  for (const w of spec.wells) {
    if (!w.sampleRef) continue

    const resolution = resolveWellSample(
      w,
      observations.get(w.sampleRef.recordId),
    )

    if (resolution) resolutionByWell.set(w.wellCode, resolution)
  }

  const loading = [...observations.values()].some((o) => o.status === 'loading')

  const referenceFailure = [...observations.values()].some(
    (o) => o.status === 'error' || o.status === 'restricted',
  )

  const plateWells: PlateWell[] = spec.wells.map((w) => {
    const roleStyle = ROLE_STYLES[w.role]

    const displayLabel = w.role === 'empty' ? '' : w.wellCode

    return {
      row: w.row,
      col: w.col,
      wellCode: w.wellCode,
      roleClass: roleStyle.cellClass,
      displayLabel,
      label: buildWellLabel(w, resolutionByWell.get(w.wellCode) ?? null),
    }
  })

  const presentRoles = new Set(spec.wells.map((w) => w.role))

  const roleLegend: PlateMapRoleLegendEntry[] = Array.from(presentRoles).map(
    (role) => ({
      label: ROLE_STYLES[role].label,
      className: ROLE_STYLES[role].cellClass,
    }),
  )

  const linkedSamples = Array.from(
    new Map(
      spec.wells
        .filter((w) => w.sampleRef)
        .map((w) => [w.sampleRef!.recordId, w.sampleRef!]),
    ).values(),
  )

  const selection = selectedWellCode
    ? wellSelectionContext(spec, selectedWellCode, observations)
    : null

  const body = (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        {spec.wells.length === 0 ? (
          <span className="text-caption text-fg-muted">
            {t('notebook.blockPreview.noWellsAssigned')}
          </span>
        ) : (
          <span className="text-caption text-fg-muted">
            {spec.wells.length} well{spec.wells.length !== 1 ? 's' : ''} ·{' '}
            {spec.rows}×{spec.cols}
          </span>
        )}
      </div>
      {referenceFailure ? (
        <p role="alert" className="text-caption text-danger-text">
          {t('notebook.blockPreview.someSampleReferencesCould')}
        </p>
      ) : null}
      {loading ? (
        <p className="text-caption text-fg-muted">
          {t('notebook.blockPreview.loadingSampleDetails')}
        </p>
      ) : null}
      <PlateMap
        wells={plateWells}
        rows={spec.rows}
        cols={spec.cols}
        ariaLabel={t('notebook.blockPreview.titleRowsColsPlateAriaLabel', {
          title,
          rows: spec.rows,
          cols: spec.cols,
        })}
        roleLegend={roleLegend}
        readOnly
        selectable
        selectedWellCode={selectedWellCode}
        onSelectWellCode={(code) =>
          setSelectedWellCode((prev) => (prev === code ? null : code))
        }
        compact
      />
      {selection ? <PlateWellSelectionSummary selection={selection} /> : null}
      {linkedSamples.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-caption text-fg-muted">
            {t('notebook.blockPreview.samples')}
          </span>
          {linkedSamples.map((ref) => (
            <OpenLink
              key={ref.recordId}
              to={recordDestination('sample', ref.recordId)}
            >
              {/* Identity is the recordId; an empty identifier label would
                  render an invisible anchor, so fall back to the id. */}
              {ref.identifier.trim() || ref.recordId}
            </OpenLink>
          ))}
        </div>
      ) : null}
    </div>
  )

  if (!handle) return body

  return (
    <RepresentationFrame title={title} handle={handle}>
      {body}
    </RepresentationFrame>
  )
}

function PlateWellSelectionSummary({
  selection,
}: {
  selection: WellSelectionContext
}) {
  const { well, sampleRef, resolution } = selection

  return (
    <Card padding="sm" className="bg-surface-muted/20" aria-live="polite">
      <p className="text-caption font-medium">
        {well
          ? t('notebook.blockPreview.wellWithRole', {
              wellCode: selection.wellCode,
              role: ROLE_STYLES[well.role].label,
            })
          : t('notebook.blockPreview.wellUnassigned', {
              wellCode: selection.wellCode,
            })}
      </p>
      {well?.replicate ? (
        <p className="text-caption text-fg-muted">
          {well.volume
            ? t('notebook.blockPreview.replicateWithVolume', {
                replicate: well.replicate,
                value: well.volume.value,
                unit: well.volume.unit,
              })
            : t('notebook.blockPreview.replicate', {
                replicate: well.replicate,
              })}
        </p>
      ) : well?.volume ? (
        <p className="text-caption text-fg-muted">
          {well.volume.value} {well.volume.unit}
        </p>
      ) : null}
      {sampleRef ? (
        <p className="truncate text-caption text-fg-muted">
          {sampleRef.identifier.trim() || sampleRef.recordId}
          {sampleRef.title ? ` · ${sampleRef.title}` : ''}
          {resolution ? ` · ${describeWellSampleState(resolution)}` : ''}
        </p>
      ) : null}
      {sampleRef && resolution?.state !== 'loading' ? (
        <OpenLink to={recordDestination('sample', sampleRef.recordId)}>
          {t('notebook.blockPreview.openSampleRecord')}
        </OpenLink>
      ) : null}
    </Card>
  )
}

function describeWellSampleState(resolution: WellSampleResolution): string {
  switch (resolution.state) {
    case 'active':
      return resolution.snapshotOnly
        ? t('notebook.blockPreview.activeSnapshot')
        : 'active'
    case 'archived':
      return resolution.snapshotOnly
        ? t('notebook.blockPreview.archivedSnapshot')
        : 'archived'
    case 'loading':
      return t('notebook.blockPreview.loading')
    case 'missing':
      return t('notebook.blockPreview.missingDeletedOrInaccessible')
    case 'restricted':
      return t('notebook.blockPreview.restrictedNoAccess')
    case 'error':
      return t('notebook.blockPreview.referenceCouldNotBe')
    case 'unassigned':
      return 'unassigned'
  }
}

function buildWellLabel(
  w: WellAssignment,
  resolution: WellSampleResolution | null,
): string {
  const parts = [w.wellCode, ROLE_STYLES[w.role].label]

  if (w.sampleRef) {
    parts.push(w.sampleRef.identifier)

    if (w.sampleRef.title) parts.push(w.sampleRef.title)

    if (resolution) parts.push(describeWellSampleState(resolution))
  }

  if (w.replicate)
    parts.push(
      t('notebook.blockPreview.replicateLower', { replicate: w.replicate }),
    )

  if (w.volume) parts.push(`${w.volume.value} ${w.volume.unit}`)

  if (w.notes) parts.push(w.notes)

  return parts.join(' · ')
}

const previewPlateSpec = plateSpec
  .refine((spec) => spec.specVersion === PLATE_MAP_SPEC_VERSION)
  .nullable()
  .catch(null)

const parsePlateMapSpec = previewPlateSpec.parse.bind(previewPlateSpec)

const previewFrozenAnalysis = frozenAnalysis.nullable().catch(null)

const parseFrozenAnalysis = previewFrozenAnalysis.parse.bind(
  previewFrozenAnalysis,
)

export function AnalysisBlockPreview({
  payload,
  blockId,
}: {
  payload: unknown
  blockId?: string
}) {
  const obj = asObject(payload)

  if (!obj || Object.keys(obj).length === 0) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noAnalysisConfiguredSelect')}
      </p>
    )
  }

  const definitionId = asString(obj.definitionId)
  const title = asString(obj.title) ?? t('notebook.blockPreview.analysis')
  const provenance = asString(obj.provenance) ?? undefined
  const frozen = parseFrozenAnalysis(obj.frozen)

  if (obj.frozen != null && !frozen) {
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.frozenVersionLost')}
      </EvidenceAlert>
    )
  }

  if (frozen) {
    return (
      <FrozenAnalysisPreview
        frozen={frozen}
        provenance={provenance}
        title={title}
        blockId={blockId}
      />
    )
  }

  if (!definitionId) {
    return (
      <p className="text-prose text-fg-muted">
        {t('notebook.blockPreview.noAnalysisConfiguredSelect')}
      </p>
    )
  }

  return (
    <LiveAnalysisPreview
      blockId={blockId}
      title={title}
      provenance={provenance}
      definitionId={definitionId}
    />
  )
}

function LiveAnalysisPreview({
  blockId,
  title,
  provenance,
  definitionId,
}: {
  blockId?: string
  title: string
  provenance?: string
  definitionId: string
}) {
  const definitionQuery = useQuery({
    queryKey: analysisDefinitionQueryKeys.detail(definitionId),
    queryFn: () => fetchAnalysisDefinition(sciDataClient, definitionId),
    staleTime: 10_000,
  })

  if (definitionQuery.isLoading)
    return (
      <div role="status" className="text-caption text-fg-muted">
        {t('notebook.blockPreview.loadingAnalysis')}
      </div>
    )

  if (definitionQuery.error || !definitionQuery.data)
    return (
      <div role="alert" className="text-caption text-danger-text">
        {t('notebook.blockPreview.theSavedAnalysisCould')}
      </div>
    )
  const saved = definitionQuery.data
  const parsed = analysisDefinition.safeParse(saved.definition)
  const definition = parsed.success ? parsed.data : null

  if (!definition)
    return (
      <div role="alert" className="text-caption text-danger-text">
        {t('notebook.blockPreview.theSavedAnalysisHas')}
      </div>
    )
  const datasetId = definition.datasets[0]?.datasetId ?? ''

  return (
    <LiveAnalysisExecution
      blockId={blockId}
      title={title}
      provenance={provenance}
      name={saved.name}
      version={saved.version}
      definition={definition}
      datasetId={datasetId}
    />
  )
}

function LiveAnalysisResult({
  stored,
  parts,
  query,
  executed,
}: {
  stored: ReturnType<typeof storedNumbersFor>
  parts: ReturnType<typeof analysisBlockParts>
  query: {
    error: Error | null
    data?: Awaited<ReturnType<typeof resolveDatasetRef>>
  }
  executed: ReturnType<typeof runAnalysis> | null
}) {
  const rows = query.data?.rows ?? []
  const columns = query.data?.source.columns ?? []

  if (stored && parts.statistic)
    return (
      <RecordedStatistic
        statistic={parts.statistic}
        rows={rows}
        columns={columns}
        recorded={stored.recorded}
        recordingFailed={stored.failed}
      />
    )

  return (
    <AnalysisExecutionResult
      error={query.error}
      statistic={parts.statistic}
      rows={rows}
      columns={columns}
      limits={query.data?.limits}
      executed={executed}
    />
  )
}

function LiveAnalysisExecution({
  blockId,
  title,
  provenance,
  name,
  version,
  definition,
  datasetId,
}: {
  blockId?: string
  title: string
  provenance?: string
  name: string
  version: number
  definition: AnalysisBlockDefinition
  datasetId: string
}) {
  const parts = analysisBlockParts(definition)

  // On a submitted notebook the numbers are the stored ones, the same as in the review.
  const stored = storedNumbersFor(
    React.useContext(RecordedAnalysesContext),
    blockId,
  )

  const resolvedQuery = useQuery({
    queryKey: [
      'analysis-block-dataset',
      datasetId,
      definition.datasets[0]?.datasetVersionId,
    ] as const,
    queryFn: () => resolveDatasetRef(sciDataClient, definition.datasets[0]),
    enabled: Boolean(datasetId),
    staleTime: 10_000,
  })

  const executed =
    parts.statistic &&
    !resolvedQuery.isError &&
    resolvedQuery.data &&
    !resolvedQuery.data.truncated
      ? runAnalysis(
          parts.statistic,
          resolvedQuery.data.source.columns,
          resolvedQuery.data.rows,
          resolvedQuery.data.flags,
        )
      : null

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="kind">
          {name} · v{version}
        </Badge>
        {/* NOTE-03: open the canonical Dataset the analysis executes over. */}
        {datasetId && definition.datasets[0]?.sourceKind !== 'sheet' ? (
          <OpenLink
            to={
              definition.datasets[0]?.datasetVersionId
                ? datasetVersionPath(
                    datasetId,
                    definition.datasets[0].datasetVersionId,
                  )
                : datasetPath(datasetId)
            }
          >
            {t('notebook.blockPreview.openDataset')}
          </OpenLink>
        ) : null}
        {resolvedQuery.isFetching ? (
          <span className="text-caption text-fg-muted">
            {t('notebook.blockPreview.loadingRows')}
          </span>
        ) : null}
      </div>
      {parts.chart ? (
        <LiveChartPreview
          title={title}
          spec={parts.chart}
          sources={chartSourcesFromSpec(parts.chart)}
          hideTitle
        />
      ) : null}
      {definition.datasets[0]?.datasetVersionId ? (
        <p className="text-caption text-fg-muted">
          {t('notebook.blockPreview.readingDatasetVersionDatasetversionid', {
            datasetVersionId: definition.datasets[0].datasetVersionId,
          })}
        </p>
      ) : null}
      <LiveAnalysisResult
        stored={stored}
        parts={parts}
        query={resolvedQuery}
        executed={executed}
      />
      {provenance ? (
        <p className="text-caption text-fg-muted">{provenance}</p>
      ) : null}
      <span className="sr-only">{title}</span>
    </div>
  )
}

function AnalysisExecutionResult({
  error,
  statistic,
  rows,
  columns,
  limits,
  executed,
}: {
  error: Error | null
  statistic: AnalysisDefinition | null
  rows: readonly DatasetRowInput[]
  columns: readonly ColumnLabel[]
  limits: readonly LimitNote[] | undefined
  executed: ReturnType<typeof runAnalysis> | null
}) {
  if (error)
    return (
      <div role="alert" className="text-caption text-danger-text">
        {error.message}
      </div>
    )

  if (!statistic) return null

  if (executed?.ok)
    return (
      <AnalysisBlockResult
        statistic={statistic}
        result={executed.result}
        rows={rows}
        columns={columns}
        limits={limits}
      />
    )

  if (executed)
    return (
      <Notice tone="bad" role="alert" className="text-caption text-danger-text">
        {executed.error.code === 'empty_dataset'
          ? t('notebook.blockPreview.theDatasetHasNo')
          : t('notebook.blockPreview.thisAnalysisCannotExecute', {
              code: executed.error.code,
            })}
      </Notice>
    )

  return (
    <div role="status" className="text-caption text-fg-muted">
      {t('notebook.blockPreview.preparingAnalysis')}
    </div>
  )
}

function FrozenAnalysisPreview({
  frozen,
  provenance,
  title,
  blockId,
}: {
  frozen: FrozenAnalysis
  provenance?: string
  title: string
  blockId?: string
}) {
  const pin = frozen.datasetProvenance.at(0)

  const rowsQuery = useQuery({
    queryKey: [
      'analysis-frozen-version-rows',
      pin?.datasetVersionId,
      pin?.rowCount,
      frozen.exclusionPolicy,
    ] as const,
    queryFn: () => {
      if (!pin)
        throw new Error(t('notebook.blockPreview.noPinnedDatasetVersion'))

      return fetchFrozenAnalysisRows(
        sciDataClient,
        pin.datasetVersionId,
        pin.rowCount,
        frozen.exclusionPolicy,
      )
    },
    enabled: Boolean(pin),
    staleTime: 10_000,
  })

  const provenanceParts = frozen.datasetProvenance.map((p) =>
    t('notebook.blockPreview.datasetDatasetidVersionDatasetversionid', {
      datasetId: p.datasetId.slice(0, 8),
      datasetVersionId: p.datasetVersionId.slice(0, 8),
      rowCount: p.rowCount,
      checksum: p.checksum.slice(0, 8),
    }),
  )

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="chg">
          <Icon name="archive" size={12} aria-hidden />
          {t('notebook.blockPreview.frozenSnapshotFrozenat', {
            frozenAt: frozen.frozenAt,
          })}
        </Badge>
        <span className="text-caption text-fg-muted">
          {t('notebook.blockPreview.provenanceProvenanceparts', {
            provenanceParts: provenanceParts.join(', '),
          })}
        </span>
        <span className="text-caption text-fg-muted">
          {frozen.exclusionPolicy === 'exclude_bound_fields'
            ? t('notebook.blockPreview.flagPolicyExcludeRows')
            : t('notebook.blockPreview.flagPolicyIncludeAll')}
        </span>
        {pin ? (
          <OpenLink
            to={datasetVersionPath(pin.datasetId, pin.datasetVersionId)}
          >
            {t('notebook.blockPreview.openDataset')}
          </OpenLink>
        ) : null}
      </div>
      <FrozenAnalysisEvidence
        frozen={frozen}
        title={title}
        blockId={blockId}
        rows={rowsQuery.data}
        isLoading={rowsQuery.isLoading}
        hasError={Boolean(rowsQuery.error)}
      />
      {provenance ? (
        <p className="text-caption text-fg-muted">{provenance}</p>
      ) : null}
      <span className="sr-only">{title}</span>
    </div>
  )
}

function FrozenAnalysisEvidence({
  frozen,
  title,
  blockId,
  rows,
  isLoading,
  hasError,
}: {
  frozen: FrozenAnalysis
  title: string
  blockId?: string
  rows: Awaited<ReturnType<typeof fetchFrozenAnalysisRows>> | undefined
  isLoading: boolean
  hasError: boolean
}) {
  const pin = frozen.datasetProvenance.at(0)
  const recordedAnalyses = React.useContext(RecordedAnalysesContext)

  if (!pin)
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.thisFrozenBlockDoes')}
      </EvidenceAlert>
    )

  if (isLoading)
    return (
      <div role="status" className="text-caption text-fg-muted">
        {t('notebook.blockPreview.rebuildingFromTheFrozen')}
      </div>
    )

  if (hasError)
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.theDatasetVersionThis')}
      </EvidenceAlert>
    )

  if (rows && !rows.matchesProvenance)
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.evidenceMismatchTheDataset', {
          totalCount: rows.totalCount,
          rowCount: pin.rowCount,
        })}
      </EvidenceAlert>
    )

  const methodMismatch = storedNumbersFor(recordedAnalyses, blockId)
    ? null
    : frozenAnalysisMethodMismatch(frozen)

  if (methodMismatch)
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.methodMismatchThisSnapshot', {
          recorded: methodMismatch.recorded,
          current: methodMismatch.current,
        })}
      </EvidenceAlert>
    )

  if (!rows) return null

  const columns = frozen.columns.map((c) => ({
    id: c.fieldId,
    label: c.label,
    logicalType: c.logicalType,
    unit: c.unit,
  }))

  const parts = analysisBlockParts(frozen.definition)

  const chartMaterialised = parts.chart
    ? materialiseLiveChart(
        parts.chart,
        {
          source: {
            datasetId: pin.datasetId,
            name: 'Pinned Dataset Version',
            workspaceId: '',
            schemaVersionId: '',
            schemaVersionNumber: pin.schemaVersionNumber,
            revision: pin.sourceDatasetRevision,
            columns,
          },
          rows: rows.rows,
          flags: rows.flags,
          truncated: false,
          totalCount: pin.rowCount,
        },
        keepsFirstSeriesLook(frozen),
      )
    : null

  return (
    <>
      {parts.chart && chartMaterialised ? (
        <ChartRenderer
          title={title}
          hideTitle
          spec={parts.chart}
          materialised={chartMaterialised}
          frozen={null}
        />
      ) : null}
      <PinnedStatistic
        statistic={parts.statistic}
        rows={rows}
        columns={columns}
        blockId={blockId}
        legacyMethod={frozenAnalysisMethodVersion(frozen) === null}
      />
    </>
  )
}

/**
 * The statistic of a pinned analysis. In a review it is the stored numbers; it
 * is only worked out here when no review provides them.
 */
function PinnedStatistic({
  statistic,
  rows,
  columns,
  blockId,
  legacyMethod,
}: {
  statistic: AnalysisDefinition | null
  rows: Awaited<ReturnType<typeof fetchFrozenAnalysisRows>>
  columns: readonly (ColumnLabel & { logicalType: string })[]
  blockId?: string
  legacyMethod: boolean
}) {
  const stored = storedNumbersFor(
    React.useContext(RecordedAnalysesContext),
    blockId,
  )

  if (!statistic) return null

  if (stored)
    return (
      <RecordedStatistic
        statistic={statistic}
        rows={rows.rows}
        columns={columns}
        recorded={stored.recorded}
        recordingFailed={stored.failed}
      />
    )

  return (
    <FrozenStatisticResult
      statistic={statistic}
      rows={rows.rows}
      columns={columns}
      executed={runAnalysis(statistic, [...columns], rows.rows, rows.flags)}
      legacyMethod={legacyMethod}
    />
  )
}

function FrozenStatisticResult({
  statistic,
  rows,
  columns,
  executed,
  legacyMethod,
}: {
  statistic: AnalysisDefinition | null
  rows: readonly DatasetRowInput[]
  columns: readonly ColumnLabel[]
  executed: ReturnType<typeof runAnalysis> | null
  legacyMethod: boolean
}) {
  if (!executed || !statistic) return null

  if (!executed.ok)
    return (
      <EvidenceAlert>
        {t('notebook.blockPreview.thePinnedInputsNo', {
          code: executed.error.code,
        })}
      </EvidenceAlert>
    )

  return (
    <>
      <AnalysisBlockResult
        statistic={statistic}
        result={executed.result}
        rows={rows}
        columns={columns}
      />
      {legacyMethod ? (
        <p className="text-caption text-fg-muted">
          {t('notebook.blockPreview.thisSnapshotWasTaken')}
        </p>
      ) : null}
    </>
  )
}

function EvidenceAlert({ children }: { children: React.ReactNode }) {
  return (
    <Notice tone="bad" role="alert" className="text-caption text-danger-text">
      {children}
    </Notice>
  )
}
