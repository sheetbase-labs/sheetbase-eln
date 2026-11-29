import { t } from '#/copy'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { CanonicalSheetWorkspace } from '#/components/sheet/canonical-sheet-workspace'
import type { SheetCellSelection } from '#/components/sheet/canonical-sheet-workspace'
import { useUnsyncedCellState } from '#/components/offline/offline-edits'
import { Icon } from '#/components/icons'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { sheetInstanceEmbedErrorMessage } from './sheet-embed-error'
import { frozenSheetGridFromEvidence } from '#/lib/frozen-sheet-grid'
import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import {
  fetchSheetInstanceNotebookEmbeddings,
  notebookTemplateDataClient,
} from '#/lib/notebook-template-data'
import { sheetBlockInstanceId } from '#/lib/sheet-block'
import {
  fetchSheetDefinition,
  fetchSheetDefinitionVersion,
  sheetDefinitionDataClient,
} from '#/lib/sheet-definition-data'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'
import {
  sheetCommentAnchorSchema,
  sheetCommentCells,
} from '#/lib/sheet-comment-anchor'
import type {
  SheetCommentAnchor,
  SuggestedEdit,
} from '#/lib/sheet-comment-anchor'
import {
  fetchSheetInstance,
  sheetInstanceDataClient,
} from '#/lib/sheet-instance-data'

export function NotebookSheetBlock({
  block,
  record,
  readOnly = false,
  frozenEvidence,
  onCellSelectionChange,
}: {
  block: NotebookBlock
  record: NotebookRecord
  readOnly?: boolean
  /** null means historical evidence was expected but is unavailable. */
  frozenEvidence?: FrozenSheetEvidence | null
  /**
   * EXP-04.4: the live Sheet's selected cell, lifted to the host so the
   * Notebook inspector can describe it. Absent on frozen evidence.
   */
  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  if (frozenEvidence) {
    return <FrozenSheetEvidencePanel evidence={frozenEvidence} />
  }

  if (frozenEvidence === null || record.lockedAt) {
    return (
      <p className="p-3 text-sm text-fg-muted" role="status">
        {t('notebook.notebookSheetBlock.frozenSheetEvidenceIs')}
      </p>
    )
  }

  const instanceId = sheetBlockInstanceId(block.payload)

  if (!instanceId) {
    return (
      <p className="p-3 text-sm text-fg-muted" role="status">
        {t('notebook.notebookSheetBlock.thisBlockHasNo')}
      </p>
    )
  }

  return (
    <NotebookInstanceSheetEmbed
      instanceId={instanceId}
      projectId={record.projectId}
      recordId={record.id}
      readOnly={readOnly}
      onCellSelectionChange={onCellSelectionChange}
    />
  )
}

type FrozenSheetSelection = {
  start: { row: number; column: number }
  end: { row: number; column: number }
}

/** Translate view coordinates into canonical evidence identities before enabling comments. */
function frozenCommentTarget({
  instanceId,
  grid,
  selection,
  targetKind,
}: {
  instanceId: string
  grid: ReturnType<typeof frozenSheetGridFromEvidence>
  selection: FrozenSheetSelection | null
  targetKind: SheetCommentAnchor['targetKind']
}) {
  return selection && grid.rowKeys
    ? sheetCommentAnchorSchema.safeParse({
        targetKind,
        target: {
          instanceId,
          rowKeys:
            targetKind === 'sheet_range'
              ? grid.rowKeys
                  .slice(
                    Math.min(selection.start.row, selection.end.row),
                    Math.max(selection.start.row, selection.end.row) + 1,
                  )
                  .sort()
              : [grid.rowKeys[selection.end.row]],
          fieldIds:
            targetKind === 'sheet_row'
              ? []
              : targetKind === 'sheet_range'
                ? grid.columns
                    .slice(
                      Math.min(selection.start.column, selection.end.column),
                      Math.max(selection.start.column, selection.end.column) +
                        1,
                    )
                    .map((column) => column.id)
                    .sort()
                : [grid.columns[selection.end.column]?.id],
        },
      })
    : null
}

// react-doctor-disable-next-line react-doctor/no-high-complexity-react-function -- one frozen sheet and its selection; the compact reading-room mode only chooses which controls show beside the same grid.
export function FrozenSheetEvidencePanel({
  evidence,
  onCommentTarget,
  compact = false,
}: {
  evidence: FrozenSheetEvidence
  onCommentTarget?: (
    anchor: SheetCommentAnchor,
    suggest?: SuggestedEdit,
  ) => void
  /**
   * The reading room: the grid alone, with one Comment button once a cell or a
   * range is selected, instead of the provenance lines and the target picker.
   */
  compact?: boolean
}) {
  const grid = frozenSheetGridFromEvidence(evidence)
  const [selection, setSelection] = useState<FrozenSheetSelection | null>(null)

  const [pickedKind, setTargetKind] =
    useState<SheetCommentAnchor['targetKind']>('sheet_cell')

  // Reading room: a single cell is a cell comment, a dragged range is a range.
  const targetKind: SheetCommentAnchor['targetKind'] =
    compact && selection
      ? selection.start.row === selection.end.row &&
        selection.start.column === selection.end.column
        ? 'sheet_cell'
        : 'sheet_range'
      : pickedKind

  const target = frozenCommentTarget({
    instanceId: evidence.instanceId,
    grid,
    selection,
    targetKind,
  })

  // The reading room also comments on the whole row the selection ends in.
  const rowTarget = frozenCommentTarget({
    instanceId: evidence.instanceId,
    grid,
    selection,
    targetKind: 'sheet_row',
  })

  const singleCell =
    selection !== null &&
    selection.start.row === selection.end.row &&
    selection.start.column === selection.end.column

  const selectedCells = new Set(
    target?.success
      ? sheetCommentCells(
          target.data,
          evidence.instanceId,
          (grid.rowKeys ?? []).map((id) => ({ id })),
          grid.columns,
        ).map(({ row, column }) => `${row}:${column}`)
      : [],
  )

  const origin =
    evidence.sourceDefinitionVersionId === null
      ? t('notebook.notebookSheetBlock.adHocSheet')
      : t('notebook.notebookSheetBlock.sheetDefinition')

  const bindingCount = evidence.datasetBindings.length

  const frozenRows = grid.rows.map((cells, index) => ({ index, cells }))

  const frozenColumns: RegistryColumn<(typeof frozenRows)[number]>[] =
    grid.columns.map((column, cellIndex) => ({
      id: column.id,
      header: column.label,
      accessorFn: (row) => row.cells[cellIndex] ?? '',
      cell: ({ row: { original } }) => {
        const cell = original.cells[cellIndex]
        const rowIndex = original.index

        return onCommentTarget && grid.rowKeys ? (
          <button
            type="button"
            className="w-full rounded px-1 py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-selection aria-pressed:ring-1 aria-pressed:ring-ring"
            aria-label={t(
              'notebook.notebookSheetBlock.selectLabelRowRowindexAriaLabel',
              {
                label: column.label,
                rowIndex: rowIndex + 1,
              },
            )}
            aria-pressed={selectedCells.has(`${rowIndex}:${cellIndex}`)}
            onClick={(event) => {
              const position = { row: rowIndex, column: cellIndex }

              setSelection((current) => ({
                start: event.shiftKey && current ? current.start : position,
                end: position,
              }))
            }}
          >
            {cell || '—'}
          </button>
        ) : (
          cell || '—'
        )
      },
    }))

  return (
    <div
      className={compact ? 'space-y-2' : 'space-y-3 p-3'}
      role="region"
      aria-label={t('notebook.notebookSheetBlock.ariaLabel')}
    >
      {compact ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-medium" role="status">
            {t('notebook.notebookSheetBlock.frozenSubmittedSheetEvidence')}
          </p>
          <Badge variant="add" className="text-xs">
            {t('notebook.notebookSheetBlock.readOnly')}
          </Badge>
        </div>
      )}
      {compact ? null : (
        <p className="text-xs text-fg-muted">
          {t('notebook.notebookSheetBlock.reconstructed')} {origin}
          {bindingCount > 0
            ? ` · ${t('notebook.notebookSheetBlock.datasetBindings', { count: bindingCount })}`
            : ''}
          {evidence.instanceRevision > 0
            ? t('notebook.notebookSheetBlock.revisionInstancerevision', {
                instanceRevision: evidence.instanceRevision,
              })
            : ''}
          .
        </p>
      )}
      {compact && onCommentTarget && grid.rowKeys && target?.success ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onCommentTarget(target.data)}
          >
            <Icon name="comment" size={12} aria-hidden="true" />
            {targetKind === 'sheet_cell'
              ? t('projects.reviewRoom.cellComment')
              : t('projects.reviewRoom.rangeComment')}
          </Button>
          {rowTarget?.success ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onCommentTarget(rowTarget.data)}
            >
              <Icon name="comment" size={12} aria-hidden="true" />
              {t('projects.reviewRoom.rowComment')}
            </Button>
          ) : null}
          {singleCell && selection ? (
            <Button
              size="sm"
              variant="quiet"
              onClick={() =>
                onCommentTarget(target.data, {
                  quote:
                    grid.rows[selection.end.row]?.[selection.end.column] ?? '',
                })
              }
            >
              <Icon name="edit" size={12} aria-hidden="true" />
              {t('projects.reviewRoom.suggestion.suggestCell')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {onCommentTarget && !compact ? (
        <FrozenCommentControls
          hasRowKeys={Boolean(grid.rowKeys)}
          targetKind={targetKind}
          onTargetKindChange={setTargetKind}
          target={target?.success ? target.data : null}
          onCommentTarget={onCommentTarget}
        />
      ) : null}
      {grid.columns.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('notebook.notebookSheetBlock.noLocalColumnsWere')}
        </p>
      ) : (
        <TableBox className="rounded-md border">
          <RegistryGrid
            label={t('notebook.notebookSheetBlock.frozenSheetAriaLabel')}
            rows={frozenRows}
            columns={frozenColumns}
            getRowId={(row) => String(row.index)}
            selectable={false}
            empty={t('notebook.notebookSheetBlock.noLocalRowsWere')}
          />
        </TableBox>
      )}
    </div>
  )
}

/** Comments address immutable row/field identities, not display coordinates. */
function FrozenCommentControls({
  hasRowKeys,
  targetKind,
  onTargetKindChange,
  target,
  onCommentTarget,
}: {
  hasRowKeys: boolean
  targetKind: SheetCommentAnchor['targetKind']
  onTargetKindChange: (kind: SheetCommentAnchor['targetKind']) => void
  target: SheetCommentAnchor | null
  onCommentTarget: (anchor: SheetCommentAnchor) => void
}) {
  if (!hasRowKeys) {
    return (
      <p className="text-xs text-fg-muted" role="status">
        {t('notebook.notebookSheetBlock.cellCommentsAreNot')}
      </p>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs text-fg-muted">
        {t('notebook.notebookSheetBlock.commentTarget')}
        <select
          aria-label={t(
            'notebook.notebookSheetBlock.frozenCommentTargetAriaLabel',
          )}
          value={targetKind}
          onChange={(event) => {
            const kind = event.target.value

            if (
              kind === 'sheet_cell' ||
              kind === 'sheet_row' ||
              kind === 'sheet_range'
            )
              onTargetKindChange(kind)
          }}
          className="ml-2 rounded border bg-surface px-2 py-1 text-fg"
        >
          <option value="sheet_cell">
            {t('notebook.notebookSheetBlock.cell')}
          </option>
          <option value="sheet_row">
            {t('notebook.notebookSheetBlock.row')}
          </option>
          <option value="sheet_range">
            {t('notebook.notebookSheetBlock.range')}
          </option>
        </select>
      </label>
      <Button
        size="sm"
        disabled={!target}
        onClick={() => {
          if (target) onCommentTarget(target)
        }}
      >
        {t('notebook.notebookSheetBlock.commentOnFrozenSelection')}
      </Button>
      <p className="text-xs text-fg-muted">
        {t('notebook.notebookSheetBlock.selectACellShift')}
      </p>
      {target ? (
        <p className="text-xs text-fg" role="status">
          {targetKind === 'sheet_row'
            ? t('notebook.notebookSheetBlock.selectedRows', {
                rows: t('common.counts.rows', {
                  count: target.target.rowKeys.length,
                }),
              })
            : t('notebook.notebookSheetBlock.selectedRowsFields', {
                rows: t('common.counts.rows', {
                  count: target.target.rowKeys.length,
                }),
                fields: t('notebook.commentThread.fields', {
                  count: target.target.fieldIds.length,
                }),
              })}
        </p>
      ) : null}
    </div>
  )
}

/** Resolve provenance labels independently of the instance workspace's lifecycle. */
function useSheetDefinitionLabel(definitionVersionId: string | null) {
  const definitionVersion = useQuery({
    queryKey: ['sheet-definition-version', definitionVersionId],
    enabled: Boolean(definitionVersionId),
    queryFn: () =>
      fetchSheetDefinitionVersion(
        definitionVersionId!,
        sheetDefinitionDataClient,
      ),
  })

  const definitionId = definitionVersion.data?.definitionId ?? null

  const definition = useQuery({
    queryKey: ['sheet-definition', definitionId],
    enabled: Boolean(definitionId),
    queryFn: () =>
      fetchSheetDefinition(definitionId!, sheetDefinitionDataClient),
  })

  if (!definitionVersionId) return t('notebook.notebookSheetBlock.adHocSheet')

  if (!definition.data) return t('notebook.notebookSheetBlock.sheetDefinition')

  return t('notebook.notebookSheetBlock.definitionVersion', {
    name: definition.data.name,
    version: definitionVersion.data?.version ?? '',
  })
}

function NotebookInstanceSheetEmbed({
  instanceId,
  projectId,
  recordId,
  readOnly,
  onCellSelectionChange,
}: {
  instanceId: string
  projectId: string | null
  recordId: string
  readOnly: boolean
  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  const instance = useQuery({
    queryKey: ['sheet-instance', instanceId],
    queryFn: () => fetchSheetInstance(instanceId, sheetInstanceDataClient),
  })

  // EXP-05.2: paint `unsynced` on cells with a local draft.
  const unsyncedCellState = useUnsyncedCellState(instanceId)

  const embeddings = useQuery({
    queryKey: ['sheet-instance-embeddings', instanceId],
    queryFn: () =>
      fetchSheetInstanceNotebookEmbeddings(
        instanceId,
        notebookTemplateDataClient,
      ),
  })

  const definitionLabel = useSheetDefinitionLabel(
    instance.data?.sourceDefinitionVersionId ?? null,
  )

  if (instance.isPending) {
    return (
      <p className="p-3 text-sm text-fg-muted" role="status">
        {t('notebook.notebookSheetBlock.loadingSheet')}
      </p>
    )
  }

  if (instance.error || !instance.data) {
    return (
      <p className="p-3 text-sm text-destructive" role="alert">
        {sheetInstanceEmbedErrorMessage(instance.error, !instance.data)}
      </p>
    )
  }

  const others =
    embeddings.data?.embeddings.filter((item) => item.recordId !== recordId) ??
    []

  const sharedCount = embeddings.data?.count ?? 0

  return (
    <div className="flex flex-col gap-2">
      {!projectId ? (
        <p className="px-1 text-xs text-fg-muted" role="status">
          {t('notebook.notebookSheetBlock.thisNotebookHasNo')}
        </p>
      ) : null}
      {/* The sheet as one card: its name and tools on top, the grid in its
          own box, the selected cell's line at the foot. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border-strong bg-surface">
        <CanonicalSheetWorkspace
          instanceId={instanceId}
          projectId={projectId}
          readOnly={
            readOnly || !projectId || instance.data.lifecycle !== 'active'
          }
          cellState={({ rowId, columnId }) =>
            unsyncedCellState(rowId, columnId)
          }
          onCellSelectionChange={onCellSelectionChange}
          heading={
            <h3
              className="truncate text-body font-semibold text-fg"
              title={definitionLabel}
            >
              {instance.data.name}
            </h3>
          }
          headingAside={
            <>
              {sharedCount > 1 ? (
                <SharedNotebooksBadge others={others} total={sharedCount} />
              ) : null}
              {instance.data.lifecycle === 'archived' ? (
                <Badge variant="kind" className="text-xs">
                  {t('notebook.notebookSheetBlock.archived')}
                </Badge>
              ) : null}
              {/* NAV-02: the Notebook → Sheet link. The full-page Sheet keeps
              the canonical ?projectId context so it opens with the same write
              affordances as the embed. */}
              <Link
                className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg max-md:ml-auto"
                to="/sheets/$sheetId"
                params={{ sheetId: instanceId }}
                search={{ projectId: projectId ?? undefined }}
                aria-label={t('notebook.notebookSheetBlock.openFullSheet')}
                title={t('notebook.notebookSheetBlock.openFullSheet')}
              >
                <Icon name="maximize" size={14} aria-hidden="true" />
              </Link>
            </>
          }
        />
      </div>
    </div>
  )
}

function SharedNotebooksBadge({
  others,
  total,
}: {
  others: Array<{ identifier: string; title: string; recordId: string }>
  total: number
}) {
  const extra = Math.max(0, total - 1)

  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="inline-flex"
            aria-label={t('notebook.notebookSheetBlock.sharedWith', {
              count: extra,
            })}
          />
        }
      >
        <Badge variant="kind" className="cursor-pointer text-xs">
          {t('notebook.notebookSheetBlock.sharedBadge', { count: extra })}
        </Badge>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <p className="border-b px-3 py-2 text-xs font-medium">
          {t('notebook.notebookSheetBlock.alsoUsedIn')}
        </p>
        <ul className="max-h-64 overflow-y-auto py-1">
          {others.map((item) => (
            <li key={item.recordId} className="px-3 py-1.5 text-sm">
              <span className="font-mono text-xs text-fg-muted">
                {item.identifier}
              </span>
              <span className="mt-0.5 block truncate">{item.title}</span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}
