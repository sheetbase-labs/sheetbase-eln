import { z } from 'zod'
import { toJson } from '#/lib/json'
import { ObjectLink } from '#/components/ui/object-link'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { t } from '#/copy'
import { looksLikeHeaderRow } from '#/lib/sheet-paste-header'
import { newSheetRowKey } from '#/lib/sheet-row-key'
import { FILE_MODEL_KEY, FILE_RELATIONSHIP } from '#/lib/file-field'
import { uploadProjectFile } from '#/lib/file-attach'
import { usePaneReadOnly } from '#/components/workspace/workspace-navigation'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouteContext } from '@tanstack/react-router'

import { SheetFiltersButton } from './sheet-filters-popover'
import { SheetCompositionPanel } from './sheet-composition-panel'
import { useGridScrollbarHeight } from './use-grid-scrollbar-height'
import { useHeaderRename } from './use-header-rename'
import { useSelectableCells } from './use-selectable-cells'
import { useCellWriteMarks } from './sheet-write-marks'
import {
  useMatrixWithUnsavedCells,
  useUntilDrawn,
} from './canonical-workspace-unsaved'
import { gridStoredText } from './grid-client-values'
import { SheetbaseTableGrid } from '#/components/sheet/sheetbase-grid'
import { usePluginGridCellDisplays } from '#/components/extensions/table-hooks'
import { useRegisterShortcuts } from '#/components/shortcuts/shortcut-provider'
import { SheetKeyboardShortcuts } from '#/components/shortcuts/sheet-keyboard-shortcuts'
import { notebookShortcuts } from '#/lib/shortcut-scopes'
import { CommentPanel } from '#/components/comments/comment-panel'
import type {
  SheetbaseCellState,
  SheetbaseGridCellChange,
  SheetbaseGridCellValue,
  SheetbaseGridColumn,
  SheetbaseGridFilter,
  SheetbaseGridHandle,
  SheetbaseGridMenuEntry,
  SheetbaseGridRecordEditor,
  SheetbaseGridRow,
  SheetbaseGridSelection,
  SheetbaseGridSort,
  SheetbaseGridWriteSource,
} from '#/components/sheet/sheetbase-grid'
import { SheetRecordPicker } from '#/components/sheet/sheet-record-picker'
import { PromoteRejected } from '#/components/sheet/promote-rejected'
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
import { listInstanceColumnPromotions } from '#/lib/schema-evolution'
import { SheetPasteData } from '#/components/sheet/sheet-paste-data'
import { SheetColumnType } from '#/components/sheet/sheet-column-type'
import { SheetRenameColumn } from '#/components/sheet/sheet-rename-column'
import { SheetPromote } from '#/components/sheet/sheet-promote'
import type { SheetPromoteLocalField } from '#/components/sheet/sheet-promote'
import { BenchCalculatorDialog } from '#/components/calculators/bench-calculator-dialog'
import { ComposedSheetRecordToolbar } from '#/components/sheet/composed-sheet-record-toolbar'
import { sheetChartBlockPayload } from '#/lib/chart-sheet-source'
import { useSaveSheetAsDataset } from '#/components/sheet/use-save-sheet-as-dataset'
import { CanonicalSheetLifecyclePanel } from '#/components/sheet/canonical-sheet-lifecycle-panel'
import { CellConflictPanel } from '#/components/sheet/cell-conflict-panel'
import {
  ModelFieldInput,
  UploadFileButton,
} from '#/components/scientific/model-field-input'
import {
  usePeopleOptions,
  usePersonNames,
} from '#/components/models/person-names'
import { Button } from '#/components/ui/button'
import { BoardButton } from '#/features/pipelines/board/board'
import { Icon } from '#/components/icons'
import {
  SheetMoreMenu,
  SheetSaveStatus,
  SheetToolbarRule,
  SheetToolbarSwitch,
  usePhoneToolbar,
} from '#/components/sheet/sheet-toolbar-parts'
import { SheetBenchEntry } from '#/components/sheet/sheet-bench-entry'
import {
  benchInputText,
  benchRangeBreach,
  outOfRange,
} from '#/components/sheet/sheet-bench-fields'
import {
  cellDisplayText,
  useSheetChanges,
} from '#/components/sheet/sheet-changes'
import {
  SheetCellHistory,
  SheetChangeList,
} from '#/components/sheet/sheet-changes-panel'
import type { SheetChangeRow } from '#/components/sheet/sheet-changes-panel'
import { formatTime } from '#/lib/format-date'
import type {
  SheetMoreItem,
  SheetSaveState,
} from '#/components/sheet/sheet-toolbar-parts'
import { Input, Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { explainSheetWriteBack } from '#/lib/assist-explain'
import { AiExplainPanel } from '#/components/assist/ai-explain-panel'
import { createDataClient } from '#/lib/data-client'
import {
  applySheetPresentation,
  canonicalSheetGridMatrix,
  parseSheetStoredCell,
  sheetWriteError,
} from '#/lib/canonical-sheet-grid'
import type {
  CanonicalSheetGridColumn,
  CanonicalSheetGridMatrix,
} from '#/lib/canonical-sheet-grid'
import type { ComposedSheetSnapshot } from '#/lib/sheet-composition-data'
import {
  sheetInstanceDataClient,
  updateSheetInstance,
} from '#/lib/sheet-instance-data'
import { sheetInstanceQuery } from '#/lib/sheet-instance-query'
import type { SheetPresentation } from '#/lib/sheet-instance'
import {
  hasSavedSheetView,
  loadSheetView,
  sanitizeSheetPresentation,
  saveSheetView,
} from '#/lib/sheet-presentation-view'
import { workItemsQueryKeys } from '#/lib/work-items/data'
import { downloadExport } from '#/components/export/download-export'
import { ObjectHistoryDialog } from '#/components/audit'
import type {
  BoundColumnProvenance,
  BoundValueState,
} from '#/lib/sheet-bound-columns'
import type { SheetInstance } from '#/lib/sheet-instance-data'
import { pastedCellValue, pastedColumnKind } from '#/lib/sheet-paste'
import type { PastedTable } from '#/lib/sheet-paste'
import {
  createAdHocTextField,
  mutateSheetInstanceCalculations,
  mutateSheetLocalState,
} from '#/lib/sheet-local-data'
import type { LocalFieldChange } from '#/lib/sheet-local-data'
import { resolveSheetRecordActions } from '#/lib/sheet-record-actions'
import {
  commitSheetRecordBatch,
  composedSheetRecordLinkBatchRows,
  createAndLinkSheetRecord,
  enrichSheetRecordWriteTarget,
} from '#/lib/sheet-record-commit'
import type { SheetLocalField } from '#/lib/sheet-column-type'
import {
  buildSheetCalculationExpression,
  inferCalculationQuantity,
} from '#/lib/sheet-calculation'
import { calculationQuantityEdits } from '#/lib/sheet-calculation-quantities'
import { typedFormulaSource } from '#/lib/sheet-typed-formula'
import {
  searchSheetRecords,
  sheetRecordSearchHitsAsNotebookRecords,
} from '#/lib/sheet-record-search'
import { linkSheetRecordReference } from '#/lib/sheet-record-link'
import { RECORD_REFERENCE_CELL_FORMAT } from '#/lib/record-reference-cell'
import { linkedRecordIds, useRecordLinkLabels } from '#/lib/record-link-labels'
import {
  nextSheetRecordGridError,
  sheetRecordGridErrorsFromValidation,
} from '#/lib/sheet-record-grid-errors'
import { fetchModelFields } from '#/lib/model-fields'
import { validateSheetRecordBatch } from '#/lib/sheet-record-mapping'
import {
  resolveSheetWriteTarget,
  SheetBatchValidationError,
  SheetMixedAuthorityWriteError,
  sheetCellWriteError,
  writeSheetCells,
} from '#/lib/sheet-write-back'
import { sheetRecordTargetModelKey } from '#/lib/sheet-record-target'
import type { CurrentContext } from '#/lib/current-user'
import { useOfflineEdits } from '#/components/offline/offline-edits'
import { isOfflineReplayOverlap } from '#/lib/offline/replay'
import { overlayOfflineSheetEdits } from '#/lib/offline/sheet-overlay'
import { requestBackgroundSync } from '#/lib/offline/service-worker'
import type { OfflineJsonValue } from '#/lib/offline/store'
import {
  sheetCommentAnchorSchema,
  sheetCommentCells,
} from '#/lib/sheet-comment-anchor'
import type { SheetCommentAnchor } from '#/lib/sheet-comment-anchor'
import {
  promotableLocalField,
  recordPickerTargetModelKey,
  canonicalWorkspaceGridColumn,
} from './canonical-workspace-fields'
import { useCanonicalWorkspaceCalculations } from './canonical-workspace-calculations'
import { useCanonicalWorkspaceConflicts } from './canonical-workspace-conflicts'
import { useCanonicalWorkspaceComposition } from './canonical-workspace-composition'
import { useCanonicalWorkspaceComments } from './canonical-workspace-comments'
import { prepareCanonicalWorkspaceWrite } from './canonical-workspace-write-policy'
import { Tabs } from '#/components/ui/tabs'

const client = createDataClient()

const LOCAL_COLUMN_TYPES = [
  'text',
  'decimal',
  'boolean',
  'time',
  'duration',
  'well',
  'person',
  'file',
] as const

type LocalColumnType = (typeof LOCAL_COLUMN_TYPES)[number]

function clampColumnWidth(width: number): number {
  return Math.min(2_000, Math.max(40, Math.round(width)))
}

export interface SheetCellSelection {
  column: CanonicalSheetGridColumn

  value: unknown

  valueState: BoundValueState | null

  sheetName: string

  rowNumber: number

  rowKey: string
}

export type SheetCellStateResolver = (cell: {
  instanceId: string
  rowId: string
  columnId: string
}) => SheetbaseCellState | undefined

export function CanonicalSheetWorkspace({
  instanceId,
  projectId,
  readOnly = false,
  commentId,
  openPasteOnLoad = false,
  cellState,
  onCellSelectionChange,
  heading,
  headingAside,
  onChart,
}: {
  instanceId: string
  projectId: string | null
  readOnly?: boolean

  heading?: ReactNode

  headingAside?: ReactNode

  /** Puts a chart of this sheet beside it, where the page can hold one. */
  onChart?: (payload: ReturnType<typeof sheetChartBlockPayload>) => void
  commentId?: string

  openPasteOnLoad?: boolean

  cellState?: SheetCellStateResolver

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  const { auth } = useRouteContext({ from: '__root__' })

  const instanceQuery = useQuery(sheetInstanceQuery(instanceId))

  if (instanceQuery.isPending) {
    return (
      <p className="p-3 text-prose text-fg-muted" role="status">
        {t('notebook.canonicalSheetWorkspace.loadingSheet')}
      </p>
    )
  }

  if (instanceQuery.error || !instanceQuery.data) {
    return (
      <p className="p-3 text-prose text-danger-text" role="alert">
        {t('notebook.canonicalSheetWorkspace.thisSheetCouldNot')}
      </p>
    )
  }

  return (
    <CanonicalSheetEditor
      key={instanceQuery.data.id}
      instance={instanceQuery.data}
      projectId={projectId}
      readOnly={readOnly}
      commentActor={auth}
      commentId={commentId}
      openPasteOnLoad={openPasteOnLoad}
      cellState={cellState}
      onCellSelectionChange={onCellSelectionChange}
      heading={heading}
      headingAside={headingAside}
      onChart={onChart}
    />
  )
}

function WriteBackExplain({
  failure,
}: {
  failure: {
    errors: Array<{ code: string; rowId?: string; fieldId?: string }>
    mixedAuthority: boolean
  }
}) {
  const [showExplain, setShowExplain] = useState(false)
  const explanation = explainSheetWriteBack(failure)

  if (!explanation) return null

  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="secondary"
        aria-expanded={showExplain}
        onClick={() => setShowExplain((value) => !value)}
      >
        {showExplain
          ? t('notebook.canonicalSheetWorkspace.hideExplanation')
          : t('notebook.canonicalSheetWorkspace.explain')}
      </Button>
      {showExplain ? <AiExplainPanel explanation={explanation} /> : null}
    </span>
  )
}

function useCanonicalWorkspaceSession({
  instance: savedInstance,
  projectId,
  readOnly = false,
  commentActor = null,
  commentId,
  openPasteOnLoad = false,
  cellState,
  onCellSelectionChange,
  heading,
  headingAside,
  onChart,
}: {
  instance: SheetInstance

  heading?: ReactNode

  headingAside?: ReactNode

  /** Puts a chart of this sheet beside it, where the page can hold one. */
  onChart?: (payload: ReturnType<typeof sheetChartBlockPayload>) => void
  projectId: string | null
  readOnly?: boolean
  commentActor?: Pick<CurrentContext, 'user' | 'workspace'> | null
  commentId?: string
  openPasteOnLoad?: boolean

  cellState?: SheetCellStateResolver

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void
}) {
  const queryClient = useQueryClient()
  const paneReadOnly = usePaneReadOnly()

  const canWrite =
    Boolean(projectId) &&
    !readOnly &&
    !paneReadOnly &&
    savedInstance.lifecycle === 'active'

  // Someone who can't change the sheet can still sort, filter and arrange it
  // for themselves. That view is theirs until they leave, and is never saved.
  const [readerView, setReaderView] = useState<Partial<SheetPresentation>>({})

  const instance = useMemo(
    () =>
      canWrite
        ? savedInstance
        : {
            ...savedInstance,
            state: {
              ...savedInstance.state,
              presentation: {
                ...savedInstance.state.presentation,
                ...readerView,
              },
            },
          },
    [canWrite, readerView, savedInstance],
  )

  const instanceRef = useRef(instance)

  useLayoutEffect(() => {
    instanceRef.current = instance
  }, [instance])
  const composed = Boolean(instance.sourceDefinitionVersionId)

  const gridContainerRef = useRef<HTMLDivElement | null>(null)

  const notifySelection = useRef<
    (selection: SheetCellSelection | null) => void
  >(() => undefined)

  const [gridHandle, setGridHandle] = useState<SheetbaseGridHandle | null>(null)
  const [activeInput, setActiveInput] = useState('')

  const [commentSelection, setCommentSelection] =
    useState<SheetbaseGridSelection | null>(null)

  const { commentDraft, setCommentDraft, canComment, comments } =
    useCanonicalWorkspaceComments({
      instance,
      actor: commentActor,
      commentId,
      client,
    })

  const [columnLabel, setColumnLabel] = useState('')
  const [columnType, setColumnType] = useState<LocalColumnType>('text')
  const [calculatorOpen, setCalculatorOpen] = useState(false)

  const [pasteOpen, setPasteOpen] = useState(
    openPasteOnLoad && canWrite && instance.state.localFields.length === 0,
  )

  const [pasting, setPasting] = useState(false)

  const [sheetTool, setSheetTool] = useState<
    'column' | 'calculation' | 'view' | null
  >(null)

  const [details, setDetailsState] = useState(() =>
    readSheetPreference(SHEET_DETAILS_KEY),
  )

  const setDetails = useCallback((next: boolean) => {
    setDetailsState(next)
    writeSheetPreference(SHEET_DETAILS_KEY, next)
  }, [])

  const [historyOpen, setHistoryOpen] = useState(false)

  const [reuse, setReuse] = useState(false)

  const [benchEntry, setBenchEntryState] = useState(() =>
    readSheetPreference(SHEET_BENCH_KEY),
  )

  const setBenchEntry = useCallback((next: boolean) => {
    setBenchEntryState(next)
    writeSheetPreference(SHEET_BENCH_KEY, next)
  }, [])

  const [benchRow, setBenchRow] = useState<number | null>(null)

  const [formula, setFormula] = useState('')
  const [formulaLabel, setFormulaLabel] = useState('Calculated')
  const [formulaQuantityColumn, setFormulaQuantityColumn] = useState('')

  const [selected, setSelected] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  })

  const [promoteField, setPromoteField] =
    useState<SheetPromoteLocalField | null>(null)

  const [renamingColumn, setRenamingColumn] = useState<string | null>(null)
  const [typingColumn, setTypingColumn] = useState<string | null>(null)
  const renameInFlight = useRef(false)

  const [pendingDestructive, setPendingDestructive] = useState<{
    title: string
    description: string
    confirmLabel: string
    run: () => void
  } | null>(null)

  const [keptLocalFields, setKeptLocalFields] = useState<ReadonlySet<string>>(
    () => new Set(),
  )

  const [writeStatus, setWriteStatus] = useState<string | null>(null)

  const [writeBackFailure, setWriteBackFailure] = useState<{
    errors: Array<{ code: string; rowId?: string; fieldId?: string }>
    mixedAuthority: boolean
  } | null>(null)

  const [savedViewExists, setSavedViewExists] = useState(() =>
    hasSavedSheetView(instance.id),
  )

  const [picker, setPicker] = useState<{
    modelKey: string
    cell: { row: number; col: number } | null

    editor?: SheetbaseGridRecordEditor
  } | null>(null)

  const recordLabelsRef = useRef<
    Record<string, { identifier: string; title: string } | undefined>
  >({})

  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [custom, setCustom] = useState<Record<string, string | boolean>>({})
  const [query, setQuery] = useState('')

  const [pendingValues, setPendingValues] = useState<
    Record<string, Record<string, SheetbaseGridCellValue>>
  >({})

  const [errors, setErrors] = useState(() =>
    sheetRecordGridErrorsFromValidation({ rows: [] }),
  )

  const [errorCursor, setErrorCursor] = useState<
    (typeof errors)[number] | null
  >(null)

  const [pageCount, setPageCount] = useState(1)

  const composition = useCanonicalWorkspaceComposition({
    instanceId: instance.id,
    pageCount,
    enabled: composed,
    client,
  })

  const composedSnapshot = composition.data?.snapshot ?? null

  const calculations = useCanonicalWorkspaceCalculations({
    instance,
    composedSnapshot,
    canWrite,
    client,
  })

  const offlineEdits = useOfflineEdits()
  const offlineEditsRef = useRef(offlineEdits)
  useLayoutEffect(() => {
    offlineEditsRef.current = offlineEdits
  }, [offlineEdits])

  const storedMatrix = useMemo(
    () =>
      overlayOfflineSheetEdits(
        canonicalSheetGridMatrix({
          instance,
          composition: composedSnapshot,
          calculationResults: calculations.data?.mapped,
        }),
        instance.id,
        offlineEdits.edits,
      ),
    [instance, composedSnapshot, calculations.data, offlineEdits.edits],
  )

  // Rows the database or this device's offline queue already holds.
  const storedMatrixRef = useRef(storedMatrix)
  useLayoutEffect(() => {
    storedMatrixRef.current = storedMatrix
  }, [storedMatrix])

  const writeMarks = useCellWriteMarks()
  const trackWrite = writeMarks.track

  const canonicalMatrix = useMatrixWithUnsavedCells(
    storedMatrix,
    writeMarks.pending,
  )

  const presentation = instance.state.presentation

  const matrix = useMemo(
    () => applySheetPresentation(canonicalMatrix, presentation),
    [canonicalMatrix, presentation],
  )

  const matrixRef = useRef(matrix)
  useLayoutEffect(() => {
    matrixRef.current = matrix
  }, [matrix])

  const hasPersonColumn = matrix.columns.some(
    (column) => column.field?.logicalType === 'person',
  )

  const people = usePersonNames(hasPersonColumn)
  const peopleOptions = usePeopleOptions(hasPersonColumn)

  const peopleChoices = useMemo(
    () => peopleOptions.map((option) => option.label),
    [peopleOptions],
  )

  const peopleRef = useRef(people)
  useLayoutEffect(() => {
    peopleRef.current = people
  }, [people])

  const linkedIds = useMemo(
    () =>
      linkedRecordIds(
        matrix.columns.flatMap((column, index) =>
          column.presentation.kind === 'record-picker'
            ? matrix.data.map((row) => row[index])
            : [],
        ),
      ),
    [matrix],
  )

  const linkedLabels = useRecordLinkLabels(linkedIds).data
  const [labelsVersion, setLabelsVersion] = useState(0)

  const selectionRef = useRef<SheetbaseGridSelection | null>(null)
  const compositionRef = useRef<ComposedSheetSnapshot | null>(composedSnapshot)
  useLayoutEffect(() => {
    compositionRef.current = composedSnapshot
  }, [composedSnapshot])

  const modelKey = sheetRecordTargetModelKey(
    composedSnapshot?.definitionConfiguration,
  )

  const fields = useQuery({
    queryKey: ['model-fields', modelKey],
    queryFn: () => fetchModelFields(client, modelKey!),
    enabled: Boolean(modelKey) && createOpen,
  })

  const search = useQuery({
    queryKey: ['sheet-record-search', picker?.modelKey, query],
    queryFn: () =>
      searchSheetRecords({ modelKey: picker!.modelKey, query }, client),
    enabled: picker !== null && Boolean(picker.modelKey),
  })

  const actions = resolveSheetRecordActions(
    composedSnapshot?.definitionConfiguration ?? null,
  )

  const selectedColumn = matrix.columns.at(selected.col)
  const selectedRowKey = matrix.rowKeys.at(selected.row)

  const promotions = useQuery({
    queryKey: [
      'column-promotions',
      instance.id,
      selectedColumn?.origin === 'local' ? selectedColumn.id : '',
    ],
    queryFn: () => listInstanceColumnPromotions(client, instance.id),
    enabled: selectedColumn?.origin === 'local',
  })

  const openPromotion = promotions.data?.find(
    (promotion) =>
      promotion.field_id === selectedColumn?.id &&
      (promotion.state === 'pending' || promotion.state === 'approved'),
  )

  const provenance =
    composedSnapshot?.boundProjection?.rows.find(
      (row) => row.rowKey === selectedRowKey,
    )?.values[selectedColumn?.id ?? ''] ?? null

  const selectedCellValue = matrix.data[selected.row]?.[selected.col] ?? null
  useEffect(() => {
    notifySelection.current = onCellSelectionChange ?? (() => undefined)

    if (!onCellSelectionChange) return

    notifySelection.current(
      commentSelection && selectedColumn
        ? {
            column: selectedColumn,
            value: selectedCellValue,
            valueState: provenance,
            sheetName: instance.name,
            rowNumber: selected.row + 1,
            rowKey: selectedRowKey ?? '',
          }
        : null,
    )

    return () => notifySelection.current(null)
  }, [
    onCellSelectionChange,
    commentSelection,
    selectedColumn,
    selectedCellValue,
    provenance,
    instance.name,
    selected.row,
    selectedRowKey,
  ])

  const { openConflicts, selectedConflict, setResolvedConflictIds } =
    useCanonicalWorkspaceConflicts({
      instanceId: instance.id,
      hasSelection: Boolean(commentSelection),
      selectedRowKey,
      selectedColumnId: selectedColumn?.id,
      client,
    })

  function revealFirstConflict() {
    const first = openConflicts.at(0)

    if (!first) return
    const rowIndex = matrixRef.current.rowKeys.indexOf(first.row_key)

    const columnIndex = matrixRef.current.columns.findIndex(
      (column) => column.id === first.field_id,
    )

    if (rowIndex < 0 || columnIndex < 0) return
    gridHandle?.selectCell(rowIndex, columnIndex)
  }

  const untilDrawn = useUntilDrawn(instance)

  const localMutate = useMutation({
    mutationKey: ['sheet-save', instance.id],
    mutationFn: (input: Parameters<typeof mutateSheetLocalState>[0]) =>
      mutateSheetLocalState(input, client),
    onSuccess: (next) => {
      queryClient.setQueryData(['sheet-instance', instance.id], next)
    },
  })

  const mutateLocalAsync = localMutate.mutateAsync

  const refreshInstanceForRetry = useCallback(async (): Promise<boolean> => {
    const fresh = await queryClient.fetchQuery({
      ...sheetInstanceQuery(instance.id),
      staleTime: 0,
    })

    if (!fresh) return false
    instanceRef.current = fresh

    return true
  }, [instance.id, queryClient])

  const keepCellsOnDevice = useCallback(
    async (
      cells: Array<{
        rowKey: string
        fieldId: string
        value: SheetbaseGridCellValue
      }>,
      extra?: {
        fieldChanges?: LocalFieldChange[]
        rows?: Parameters<typeof mutateSheetLocalState>[0]['rows']
      },
    ): Promise<boolean> => {
      const offline = offlineEditsRef.current

      if (!offline.canQueue || typeof navigator === 'undefined') return false

      if (navigator.onLine) return false

      if (extra?.fieldChanges?.length || cells.length === 0) {
        throw new Error(t('notebook.offlineEdits.needsConnection'))
      }

      const sheet = {
        instanceId: instanceRef.current.id,
        revision: instanceRef.current.revision,
      }

      const known = new Set(storedMatrixRef.current.rowKeys)
      const fresh = new Map<string, Record<string, OfflineJsonValue>>()

      const existing: Array<{
        rowId: string
        columnId: string
        value: OfflineJsonValue
      }> = []

      for (const cell of cells) {
        const value = toJson(cell.value)

        if (known.has(cell.rowKey)) {
          existing.push({ rowId: cell.rowKey, columnId: cell.fieldId, value })
        } else {
          const values = fresh.get(cell.rowKey) ?? {}
          values[cell.fieldId] = value
          fresh.set(cell.rowKey, values)
        }
      }

      await Promise.all(
        [...fresh].map(([rowKey, values]) =>
          offline.queueSheetRow(sheet, { rowKey, values }),
        ),
      )

      if (existing.length > 0) await offline.queueSheetCells(sheet, existing)
      void requestBackgroundSync()

      return true
    },
    [],
  )

  const persistLocalCellsNow = useCallback(
    async (
      cells: Array<{
        rowKey: string
        fieldId: string
        value: SheetbaseGridCellValue
      }>,
      extra?: {
        fieldChanges?: LocalFieldChange[]
        rows?: Parameters<typeof mutateSheetLocalState>[0]['rows']
      },
      attempt = 0,
    ): Promise<SheetInstance> => {
      const current = instanceRef.current

      if (await keepCellsOnDevice(cells, extra)) return current
      const rows = new Map((extra?.rows ?? []).map((row) => [row.rowKey, row]))

      for (const { rowKey } of cells) {
        if (rows.has(rowKey)) continue

        if (rowKey.startsWith('sb-row-v1:')) {
          const snapshot = compositionRef.current

          const row = snapshot?.rows.find(
            (candidate) => candidate.rowKey === rowKey,
          )

          if (!row || !snapshot)
            throw new Error(
              t('notebook.canonicalSheetWorkspace.theComposedRowIs'),
            )
          rows.set(rowKey, {
            kind: 'composed',
            rowKey,
            identityValues: row.identityValues,
            compositionOffset: row.compositionOffset ?? snapshot.offset,
          })
        } else {
          rows.set(rowKey, { kind: 'local', rowKey })
        }
      }

      try {
        const next = await mutateLocalAsync({
          instanceId: current.id,
          expectedRevision: current.revision,
          retryToken: crypto.randomUUID(),
          fieldChanges: extra?.fieldChanges,
          rows: [...rows.values()],
          cells,
        })

        instanceRef.current = next

        return next
      } catch (error) {
        if (
          error instanceof TypeError &&
          offlineEditsRef.current.canQueue &&
          !extra?.fieldChanges?.length &&
          cells.length > 0
        ) {
          const sheet = {
            instanceId: current.id,
            revision: current.revision,
          }

          const known = new Set(storedMatrixRef.current.rowKeys)
          const existing = cells.filter((cell) => known.has(cell.rowKey))

          await Promise.all(
            cells.flatMap((cell) =>
              known.has(cell.rowKey)
                ? []
                : [
                    offlineEditsRef.current.queueSheetRow(sheet, {
                      rowKey: cell.rowKey,
                      values: {
                        [cell.fieldId]: toJson(cell.value),
                      },
                    }),
                  ],
            ),
          )

          if (existing.length > 0) {
            await offlineEditsRef.current.queueSheetCells(
              sheet,
              existing.map((cell) => ({
                rowId: cell.rowKey,
                columnId: cell.fieldId,
                value: toJson(cell.value),
              })),
            )
          }

          void requestBackgroundSync()

          return current
        }

        if (attempt === 0 && isOfflineReplayOverlap(error)) {
          if (await refreshInstanceForRetry()) {
            return persistLocalCellsNow(cells, extra, attempt + 1)
          }
        }

        throw error
      }
    },
    [keepCellsOnDevice, mutateLocalAsync, refreshInstanceForRetry],
  )

  const localWrites = useRef<Promise<unknown> | null>(null)

  const persistLocalCells = useCallback(
    (
      cells: Parameters<typeof persistLocalCellsNow>[0],
      extra?: Parameters<typeof persistLocalCellsNow>[1],
    ): Promise<SheetInstance> => {
      const write = () => persistLocalCellsNow(cells, extra)
      const run = localWrites.current?.then(write, write) ?? write()
      localWrites.current = run.catch(() => undefined)

      return run
    },
    [persistLocalCellsNow],
  )

  const persistPresentation = useCallback(
    async (
      patch: Partial<SheetPresentation>,
      attempt = 0,
    ): Promise<boolean> => {
      if (!canWrite) {
        setReaderView((view) => ({ ...view, ...patch }))

        return true
      }

      const current = instanceRef.current

      try {
        const next = await updateSheetInstance(
          current.id,
          current.revision,
          {
            ...current.state,
            presentation: { ...current.state.presentation, ...patch },
          },
          sheetInstanceDataClient,
        )

        if (next.revision >= instanceRef.current.revision) {
          instanceRef.current = next
          queryClient.setQueryData(['sheet-instance', instance.id], next)
        }

        return true
      } catch (error) {
        if (
          attempt === 0 &&
          error instanceof Error &&
          /stale/i.test(error.message)
        ) {
          if (await refreshInstanceForRetry()) {
            return persistPresentation(patch, attempt + 1)
          }
        }

        setWriteStatus(
          (error instanceof Error && error.message) ||
            t('notebook.canonicalSheetWorkspace.theWorkingViewCould'),
        )

        return false
      }
    },
    [canWrite, instance.id, queryClient, refreshInstanceForRetry],
  )

  async function addColumn() {
    const activeFields = instance.state.localFields.filter(
      (field) => field.lifecycle === 'active',
    )

    const base = createAdHocTextField(
      columnLabel,
      activeFields.map((item) => item.key),
    )

    const field =
      columnType === 'file'
        ? {
            ...base,
            logicalType: 'reference' as const,
            relationship: FILE_RELATIONSHIP,
          }
        : { ...base, logicalType: columnType }

    await persistLocalCells([], {
      fieldChanges: [{ operation: 'add', field }],
    })
    setColumnLabel('')
    // The column is there; the box that made it gets out of the way.
    setSheetTool(null)
  }

  async function renameColumn(fieldId: string, label: string) {
    if (renameInFlight.current) return

    const field = instance.state.localFields.find(
      (item) => item.fieldId === fieldId,
    )

    if (!field) return

    // A name that did not change has nothing to save.
    if (field.label !== label) {
      renameInFlight.current = true

      try {
        await persistLocalCells([], {
          fieldChanges: [{ operation: 'edit', field: { ...field, label } }],
        })
      } finally {
        renameInFlight.current = false
      }
    }

    setRenamingColumn(null)
  }

  async function changeColumn(next: SheetLocalField) {
    const updated = await persistLocalCells([], {
      fieldChanges: [{ operation: 'edit', field: next }],
    })

    // Calculated columns that read this one answer in its unit.
    const edits = calculationQuantityEdits(updated.state)

    if (edits.length > 0)
      queryClient.setQueryData(
        ['sheet-instance', updated.id],
        await mutateSheetInstanceCalculations(
          {
            instanceId: updated.id,
            expectedRevision: updated.revision,
            retryToken: crypto.randomUUID(),
            changes: edits.map((calculation) => ({
              operation: 'edit' as const,
              calculation,
            })),
          },
          client,
        ),
      )

    setTypingColumn(null)
  }

  async function addRow() {
    const activeFields = instance.state.localFields.filter(
      (field) => field.lifecycle === 'active',
    )

    const fieldChanges: LocalFieldChange[] = []
    const existing = activeFields.at(0)

    const field =
      existing ??
      createAdHocTextField(
        columnLabel,
        activeFields.map((item) => item.key),
      )

    if (!existing) fieldChanges.push({ operation: 'add', field })
    const rowKey = newSheetRowKey()
    await persistLocalCells([{ rowKey, fieldId: field.fieldId, value: null }], {
      fieldChanges,
      rows: [{ kind: 'local', rowKey }],
    })
    setColumnLabel('')
  }

  async function pasteTable(table: PastedTable) {
    setPasting(true)

    try {
      const keys = instanceRef.current.state.localFields
        .filter((field) => field.lifecycle === 'active')
        .map((field) => field.key)

      const kinds = table.headers.map((_, column) =>
        pastedColumnKind(table.rows.map((row) => row[column] ?? '')),
      )

      const pastedFields = table.headers.map((label, column) => {
        const field = createAdHocTextField(label, keys, kinds[column])
        keys.push(field.key)

        return field
      })

      const perGroup = Math.max(
        1,
        Math.min(200, Math.floor(1_000 / pastedFields.length)),
      )

      const groups = Array.from(
        { length: Math.ceil(table.rows.length / perGroup) },
        (_, groupIndex) => {
          const start = groupIndex * perGroup
          const group = table.rows.slice(start, start + perGroup)

          const rows = group.map(() => ({
            kind: 'local' as const,
            rowKey: newSheetRowKey(),
          }))

          const cells = group.flatMap((values, rowIndex) =>
            values.map((value, column) => ({
              rowKey: rows[rowIndex].rowKey,
              fieldId: pastedFields[column].fieldId,
              value: pastedCellValue(value, kinds[column]),
            })),
          )

          return { start, cells, rows }
        },
      )

      await groups.reduce<Promise<void>>(
        (previous, { start, cells, rows }) =>
          previous.then(async () => {
            await persistLocalCells(cells, {
              fieldChanges:
                start === 0
                  ? pastedFields.map((field) => ({
                      operation: 'add' as const,
                      field,
                    }))
                  : undefined,
              rows,
            })
          }),
        Promise.resolve(),
      )

      setPasteOpen(false)
      setWriteStatus(
        t('notebook.canonicalSheetWorkspace.pasted', {
          rows: t('common.counts.rows', { count: table.rows.length }),
          columns: t('notebook.canonicalSheetWorkspace.newLocalColumns', {
            count: pastedFields.length,
          }),
        }),
      )
    } catch (error) {
      setWriteStatus(
        (error instanceof Error ? error.message : null) ??
          t('notebook.canonicalSheetWorkspace.thePastedDataCould'),
      )
    } finally {
      setPasting(false)
    }
  }

  async function removeLocalRows(chosen: readonly string[]) {
    // A new row the server refused is only on this screen.
    const refused = new Set(
      writeMarks.pending
        .filter((write) => write.state === 'failed')
        .map((write) => write.rowKey),
    )

    const stored = new Set(storedMatrixRef.current.rowKeys)

    const rowKeys = chosen.filter(
      (rowKey) => stored.has(rowKey) || !refused.has(rowKey),
    )

    // One save takes at most 200 rows. Saves queue, so these land in turn.
    const batches = Array.from(
      { length: Math.ceil(rowKeys.length / 200) },
      (_, index) => rowKeys.slice(index * 200, (index + 1) * 200),
    )

    try {
      await Promise.all(
        batches.map((batch) =>
          persistLocalCells([], {
            rows: batch.map((rowKey) => ({
              kind: 'local' as const,
              rowKey,
              remove: true as const,
            })),
          }),
        ),
      )
      writeMarks.forgetRows(chosen)
    } catch (error) {
      setWriteStatus(
        (error instanceof Error ? error.message : null) ??
          t('notebook.canonicalSheetWorkspace.theLocalRowCould'),
      )
    }
  }

  function askToDeleteRows(rowKeys: readonly string[]) {
    const local = new Set(
      matrix.rowKeys.filter((_, index) => matrix.rowKinds[index] === 'local'),
    )

    if (rowKeys.length === 0) return

    if (rowKeys.some((rowKey) => !local.has(rowKey))) {
      setWriteStatus(t('notebook.canonicalSheetWorkspace.onlyLocalRowsDelete'))

      return
    }

    const count = rowKeys.length
    setPendingDestructive({
      title: t('notebook.canonicalSheetWorkspace.title', { count }),
      description: t('notebook.canonicalSheetWorkspace.description'),
      confirmLabel: t('notebook.canonicalSheetWorkspace.confirmLabel', {
        count,
      }),
      run: () => {
        void removeLocalRows(rowKeys)
      },
    })
  }

  function askToDeleteSelectedRows() {
    const rowKey = matrix.rowKeys[selected.row]
    const chosen = selectionRef.current?.rowIds ?? []

    if (!rowKey) return
    askToDeleteRows(chosen.includes(rowKey) ? chosen : [rowKey])
  }

  async function deleteSelectedColumn() {
    const column = matrix.columns.at(selected.col)

    if (
      !column ||
      column.origin === 'bound' ||
      !instanceRef.current.state.localFields.some(
        (field) => field.fieldId === column.id,
      )
    )
      return
    await persistLocalCells([], {
      fieldChanges: [{ operation: 'retire', fieldId: column.id }],
    })
  }

  function saveView() {
    saveSheetView(instance.id, instanceRef.current.state.presentation)
    setSavedViewExists(true)
    setWriteStatus(t('notebook.canonicalSheetWorkspace.workingViewSavedOn'))
  }

  function restoreView() {
    const raw = loadSheetView(instance.id)

    const columnIds = new Set(
      canonicalMatrix.columns.map((column) => column.id),
    )

    const restored = raw ? sanitizeSheetPresentation(raw, columnIds) : null

    if (!restored) {
      setWriteStatus(t('notebook.canonicalSheetWorkspace.noUsableSavedView'))

      return
    }

    void persistPresentation(restored).then((saved) => {
      if (!saved) return
      setWriteStatus(t('notebook.canonicalSheetWorkspace.workingViewRestored'))
    })
  }

  function resetView() {
    void persistPresentation({
      columnOrder: [],
      hiddenColumnIds: [],
      columnWidths: {},
      frozenColumnCount: 0,
      filters: [],
      sorts: [],
    }).then((saved) => {
      if (!saved) return
      setWriteStatus(t('notebook.canonicalSheetWorkspace.workingViewResetTo'))
    })
  }

  const addCalculation = useMutation({
    mutationKey: ['sheet-save', instance.id],
    mutationFn: async (typed?: { source: string; label: string }) => {
      const id = crypto.randomUUID()
      const calculationSource = typed?.source ?? formula
      const calculationLabel = typed?.label ?? formulaLabel

      const keyBase = calculationLabel
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40)

      const key = /^[a-z]/.test(keyBase) ? keyBase || 'calc' : `calc_${keyBase}`

      const quantityColumn = matrix.columns.find(
        (column) => column.id === formulaQuantityColumn,
      )

      if (!typed && formulaQuantityColumn && !quantityColumn?.field?.quantity) {
        throw new Error(
          t('notebook.canonicalSheetWorkspace.chooseAnAvailableCalculation'),
        )
      }

      if (!typed) {
        const reading = typedFormulaSource({
          text: calculationSource,
          rowNumber: 1,
          columnIds: matrix.columns.map((column) => column.id),
        })

        if (!reading.ok && reading.reason !== 'empty')
          throw new Error(
            t(
              reading.reason === 'other_row'
                ? 'notebook.canonicalSheetWorkspace.typedFormulaOtherRow'
                : 'notebook.canonicalSheetWorkspace.typedFormulaUnknownColumn',
            ),
          )
      }

      const expression = buildSheetCalculationExpression({
        source: calculationSource,
        columns: matrix.columns,
      })

      const outputField = {
        fieldId: id,
        key,
        label:
          calculationLabel.trim() ||
          t('notebook.canonicalSheetWorkspace.label'),
        description: null,
        logicalType: 'decimal' as const,
        nullable: true,
        defaultValue: null,
        cardinality: 'one' as const,
        quantity:
          !typed && formulaQuantityColumn
            ? (quantityColumn?.field?.quantity ?? null)
            : inferCalculationQuantity({
                source: calculationSource,
                columns: matrix.columns,
              }),
        validation: {},
        category: null,
        relationship: null,
        computation: { mode: 'computed' as const, expressionId: id },
        lifecycle: 'active' as const,
      }

      return mutateSheetInstanceCalculations(
        {
          instanceId: instance.id,
          expectedRevision: instance.revision,
          retryToken: crypto.randomUUID(),
          changes: [
            {
              operation: 'add',
              calculation: {
                id,
                key,
                label: outputField.label,
                lifecycle: 'active',
                outputField,
                dependencies: expression.dependencies,
                expression: {
                  language: 'sheetbase-formula-v1',
                  source: expression.source,
                },
              },
            },
          ],
        },
        client,
      )
    },
    onSuccess: (next, typed) => {
      queryClient.setQueryData(['sheet-instance', instance.id], next)

      if (typed) {
        setWriteStatus(
          t('notebook.canonicalSheetWorkspace.typedFormulaAdded', {
            label: typed.label,
          }),
        )

        return
      }

      setFormula('')
      setFormulaLabel('')
      setFormulaQuantityColumn('')
      setSheetTool(null)
    },
  })

  const writeBack = useMutation({
    mutationKey: ['sheet-save', instance.id],
    mutationFn: async () => {
      const snapshot = compositionRef.current

      if (!snapshot) return

      const cells = Object.entries(pendingValues).flatMap(
        ([rowKey, rowCells]) =>
          Object.entries(rowCells).map(([columnId, value]) => ({
            rowKey,
            columnId,
            value,
          })),
      )

      if (cells.length === 0) return

      if (
        offlineEditsRef.current.canQueue &&
        typeof navigator !== 'undefined' &&
        !navigator.onLine
      ) {
        await offlineEditsRef.current.queueSheetCells(
          {
            instanceId: instanceRef.current.id,
            revision: instanceRef.current.revision,
          },
          cells.map((cell) => ({
            rowId: cell.rowKey,
            columnId: cell.columnId,
            value: toJson(cell.value),
          })),
        )
        void requestBackgroundSync()

        return
      }

      await writeSheetCells(
        {
          composition: snapshot,
          cells,
          retryToken: crypto.randomUUID(),
        },
        client,
      )
    },
    onSuccess: async () => {
      setPendingValues({})
      setWriteStatus(t('notebook.canonicalSheetWorkspace.writeBackSaved'))
      setWriteBackFailure(null)
      await queryClient.invalidateQueries({
        queryKey: ['composed-sheet', instance.id],
      })
      await queryClient.invalidateQueries({
        queryKey: ['sheet-instance', instance.id],
      })
    },
    onError: (error) => {
      if (error instanceof SheetBatchValidationError) {
        setWriteStatus(
          t('notebook.canonicalSheetWorkspace.writeBackRejected', {
            code: error.errors[0]?.code ?? 'validation_failed',
          }),
        )
        setWriteBackFailure({ errors: error.errors, mixedAuthority: false })

        return
      }

      if (error instanceof SheetMixedAuthorityWriteError) {
        setWriteStatus(error.message)
        setWriteBackFailure({ errors: [], mixedAuthority: true })

        return
      }

      setWriteStatus(
        t('notebook.canonicalSheetWorkspace.writeBackSheetcellwriteerror', {
          sheetCellWriteError: sheetCellWriteError(error),
        }),
      )
      setWriteBackFailure(null)
    },
  })

  const link = useMutation({
    mutationFn: async (recordId: string) => {
      const snapshot = composedSnapshot

      const column = matrix.columns.find(
        (item) => item.presentation.kind === 'record-picker' && item.editable,
      )

      if (!snapshot || !column || !selectedRowKey || !modelKey) return

      const resolved = resolveSheetWriteTarget({
        composition: snapshot,
        rowKey: selectedRowKey,
        columnId: column.id,
      })

      return linkSheetRecordReference(
        {
          composition: snapshot,
          rowKey: selectedRowKey,
          columnId: column.id,
          retryToken: crypto.randomUUID(),
          contract: {
            format: RECORD_REFERENCE_CELL_FORMAT,
            targetModelKey: modelKey,
            nullable: true,
            cardinality: 'one',
            readOnly: false,
            writeTarget: { kind: resolved.kind },
          },
          record: {
            recordId,
            modelKey,
            archived: false,
            deleted: false,
          },
        },
        client,
      )
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['composed-sheet', instance.id],
      }),

    onError: (error) =>
      setWriteStatus(
        (error instanceof Error ? error.message : null) ??
          t('notebook.canonicalSheetWorkspace.theRecordCouldNot'),
      ),
  })

  const create = useMutation({
    mutationFn: async () => {
      const snapshot = composedSnapshot

      const column = matrix.columns.find(
        (item) => item.presentation.kind === 'record-picker' && item.editable,
      )

      if (!snapshot || !column || !selectedRowKey || !projectId || !modelKey)
        return

      const resolved = resolveSheetWriteTarget({
        composition: snapshot,
        rowKey: selectedRowKey,
        columnId: column.id,
      })

      return createAndLinkSheetRecord(
        {
          projectId,
          modelKey,
          title,
          customFields: custom,
          writeTarget: enrichSheetRecordWriteTarget(
            snapshot,
            selectedRowKey,
            resolved,
          ),
        },
        client,
      )
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ['composed-sheet', instance.id],
      }),

    onError: (error) =>
      setWriteStatus(
        (error instanceof Error ? error.message : null) ??
          t('notebook.canonicalSheetWorkspace.theRecordCouldNot2'),
      ),
  })

  const addRowRef = useRef(addRow)
  const addColumnRef = useRef(addColumn)
  const deleteRowRef = useRef(askToDeleteSelectedRows)
  const deleteColumnRef = useRef(deleteSelectedColumn)
  const askToDeleteRowsRef = useRef(askToDeleteRows)
  // The grid hands over a split selection one run of rows at a time.
  const rowsToDelete = useRef<string[]>([])
  useLayoutEffect(() => {
    addRowRef.current = addRow
    addColumnRef.current = addColumn
    deleteRowRef.current = askToDeleteSelectedRows
    deleteColumnRef.current = deleteSelectedColumn
    askToDeleteRowsRef.current = askToDeleteRows
  })

  const handleBeforeRowsRemove = useCallback(
    () => (canWrite ? undefined : false),
    [canWrite],
  )

  const handleRowsRemoved = useCallback((rowIndex: number, amount: number) => {
    if (rowsToDelete.current.length === 0) {
      queueMicrotask(() => {
        const rowKeys = rowsToDelete.current
        rowsToDelete.current = []
        askToDeleteRowsRef.current(rowKeys)
      })
    }

    rowsToDelete.current.push(
      ...matrixRef.current.rowKeys.slice(rowIndex, rowIndex + amount),
    )
  }, [])

  const handleRowsInserted = useCallback(
    (_rowIndex: number, amount: number) => {
      for (let index = 0; index < amount; index += 1) void addRowRef.current()
    },
    [],
  )

  const sheetColumns = useMemo(
    () =>
      matrix.columns.map((column) =>
        canonicalWorkspaceGridColumn(
          column,
          canWrite,
          () => recordLabelsRef.current,
          people,
          peopleChoices,
        ),
      ),

    [matrix, canWrite, labelsVersion, people, peopleChoices],
  )

  useEffect(() => {
    if (!linkedLabels) return
    Object.assign(recordLabelsRef.current, linkedLabels)
    setLabelsVersion((version) => version + 1)
  }, [linkedLabels])

  const columnKeys = useMemo(
    () =>
      matrix.columns.flatMap((column) =>
        column.field
          ? [
              {
                id: column.id,
                key: column.field.key,
                logicalType: column.field.logicalType,
              },
            ]
          : [],
      ),
    [matrix],
  )

  const cellDisplays = usePluginGridCellDisplays(columnKeys)

  const sheetRows = useMemo(
    () =>
      matrix.rowKeys.map((rowKey, index) => ({
        id: rowKey,
        cells: matrix.data[index] ?? [],
      })),
    [matrix],
  )

  const sheetChanges = useSheetChanges({
    instanceId: instance.id,
    revision: instance.revision,
    matrix,
    boundRows: composedSnapshot?.boundProjection?.rows,
    gridColumns: sheetColumns,
    selected: commentSelection ? selected : null,
  })

  const { showChanges, cellBefore: recordedBefore } = sheetChanges
  const { writeFor } = writeMarks

  const cellBefore = useMemo(() => {
    if (!showChanges) return undefined

    return (rowIndex: number, columnId: string) => {
      const write = writeFor(matrix.rowKeys[rowIndex], columnId)

      if (write)
        return write.before === write.after ? undefined : write.before || '—'

      return recordedBefore?.(rowIndex, columnId)
    }
  }, [showChanges, recordedBefore, writeFor, matrix.rowKeys])

  const cellMark = useMemo(
    () => (rowIndex: number, columnId: string) => {
      const write = writeFor(matrix.rowKeys[rowIndex], columnId)

      // A refused save is always marked; the other marks are for the changes view.
      if (write?.state === 'failed')
        return {
          state: write.state,
          retry: write.retry,
          reason: write.reason ?? undefined,
        }

      if (!showChanges) return undefined

      if (write) return { state: write.state, retry: write.retry }

      return cellBefore?.(rowIndex, columnId) === undefined
        ? undefined
        : { state: 'saved' as const }
    },
    [showChanges, cellBefore, writeFor, matrix.rowKeys],
  )

  /**
   * A paste wider than the sheet. On a sheet whose remaining columns are all
   * its own (ad hoc), add the missing text columns and write the whole block in
   * one save. On fixed columns, paste what fits and say what was left out.
   */
  const presentationRef = useRef(presentation)
  useLayoutEffect(() => {
    presentationRef.current = presentation
  })

  const handlePasteOverflow = useCallback(
    (info: {
      values: string[][]
      target: { row: number; column: number }
      extraColumns: number
    }): boolean => {
      const current = matrixRef.current

      const viewRestricted =
        presentationRef.current.sorts.length > 0 ||
        presentationRef.current.filters.length > 0

      const owned = current.columns
        .slice(info.target.column)
        .every((column) => column.origin === 'local' && column.editable)

      if (!canWrite || viewRestricted || !owned) {
        setWriteStatus(
          t('notebook.canonicalSheetWorkspace.pasteColumnsLeftOut', {
            count: info.extraColumns,
          }),
        )

        return false
      }

      const keys = instanceRef.current.state.localFields
        .filter((field) => field.lifecycle === 'active')
        .map((field) => field.key)

      // A block pasted into an empty sheet that opens with a row of names
      // names the columns; those cells are not data.
      const named =
        info.target.row === 0 &&
        info.target.column === 0 &&
        current.rowKeys.length === 0 &&
        looksLikeHeaderRow(info.values)

      const header = named ? info.values[0] : []
      const values = named ? info.values.slice(1) : info.values

      const existingColumns = current.columns.slice(info.target.column)

      const renamed = existingColumns.flatMap((column, offset) => {
        const label = header[offset]?.trim()

        const field = instanceRef.current.state.localFields.find(
          (item) => item.fieldId === column.id,
        )

        return label && field
          ? [{ operation: 'edit' as const, field: { ...field, label } }]
          : []
      })

      const addedKinds = Array.from(
        { length: info.extraColumns },
        (_, offset) =>
          pastedColumnKind(
            values.map((row) => row[existingColumns.length + offset] ?? ''),
          ),
      )

      const added = Array.from({ length: info.extraColumns }, (_, offset) => {
        const field = createAdHocTextField(
          header[existingColumns.length + offset]?.trim() ||
            `Column ${current.columns.length + offset + 1}`,
          keys,
          addedKinds[offset],
        )

        keys.push(field.key)

        return field
      })

      const fieldIds = [
        ...current.columns.slice(info.target.column).map((c) => c.id),
        ...added.map((field) => field.fieldId),
      ]

      const rows = values.map((_, index) => {
        const existing = current.rowKeys[info.target.row + index]

        return existing
          ? { rowKey: existing, isNew: false }
          : { rowKey: newSheetRowKey(), isNew: true }
      })

      const cells = values.flatMap((rowValues, rowIndex) =>
        rowValues.map((value, offset) => ({
          rowKey: rows[rowIndex].rowKey,
          fieldId: fieldIds[offset],
          value: pastedCellValue(
            value,
            addedKinds[offset - existingColumns.length] ?? 'text',
          ),
        })),
      )

      const tracked = cells.map((cell) => ({
        rowKey: cell.rowKey,
        columnId: cell.fieldId,
        before: '',
        after: String(cell.value ?? ''),
        value: cell.value,
      }))

      void trackWrite(tracked, () =>
        persistLocalCells(cells, {
          fieldChanges: [
            ...renamed,
            ...added.map((field) => ({
              operation: 'add' as const,
              field,
            })),
          ],
          rows: rows
            .filter((row) => row.isNew)
            .map((row) => ({ kind: 'local' as const, rowKey: row.rowKey })),
        }).then(untilDrawn),
      )
        .then(() =>
          setWriteStatus(
            t('notebook.canonicalSheetWorkspace.pasteAddedColumns', {
              rows: t('common.counts.rows', { count: values.length }),
              count: added.length,
            }),
          ),
        )
        .catch((error) =>
          setWriteStatus(
            (error instanceof Error ? error.message : null) ??
              t('notebook.canonicalSheetWorkspace.thePastedDataCould'),
          ),
        )

      return true
    },
    [canWrite, persistLocalCells, trackWrite, untilDrawn],
  )

  const gridClipboardHooks = useMemo(
    () => ({ onPasteOverflow: handlePasteOverflow }),
    [handlePasteOverflow],
  )

  const addTypedCalculation = addCalculation.mutate

  const handleBeforeCellsChange = useCallback(
    (changes: SheetbaseGridCellChange[], source: SheetbaseGridWriteSource) => {
      const typedFormula = changes.length === 1 ? changes[0] : undefined
      const typedText = z.string().safeParse(typedFormula?.next)

      if (
        source === 'edit' &&
        typedFormula &&
        typedText.success &&
        typedText.data.trimStart().startsWith('=')
      ) {
        // A value in a cell is a value. A formula typed into one becomes a
        // calculated column that reads the same row, so it is never stored as
        // text and never refused as a bad number.
        const columns = matrixRef.current.columns

        const typed = typedFormulaSource({
          text: typedText.data,
          rowNumber: typedFormula.rowIndex + 1,
          columnIds: columns.map((column) => column.id),
        })

        if (!typed.ok) {
          setWriteStatus(
            t(
              typed.reason === 'other_row'
                ? 'notebook.canonicalSheetWorkspace.typedFormulaOtherRow'
                : 'notebook.canonicalSheetWorkspace.typedFormulaUnknownColumn',
            ),
          )

          return false
        }

        const taken = new Set(columns.map((column) => column.label))
        let label = 'Calculated'

        for (let n = 2; taken.has(label); n += 1) label = `Calculated ${n}`
        addTypedCalculation({ source: typed.source, label })

        return false
      }

      const decision = prepareCanonicalWorkspaceWrite({
        columns: matrixRef.current.columns,
        changes,
        source,
        people: peopleRef.current,
      })

      if (decision.status !== null) setWriteStatus(decision.status)

      return decision.result
    },
    [addTypedCalculation],
  )

  const handleCellsChange = useCallback(
    (
      changes: readonly SheetbaseGridCellChange[],
      source: SheetbaseGridWriteSource,
    ) => {
      if (source === 'load' || !canWrite) return
      const currentMatrix = matrixRef.current
      const snapshot = compositionRef.current

      const localCells: Array<{
        rowKey: string
        fieldId: string
        value: SheetbaseGridCellValue
      }> = []

      const tracked: Array<{
        rowKey: string
        columnId: string
        before: string
        after: string
        value: SheetbaseGridCellValue
      }> = []

      const pending: Record<string, Record<string, SheetbaseGridCellValue>> = {}
      const created = new Map<number, string>()

      const columnsById = new Map(
        currentMatrix.columns.map((column) => [column.id, column]),
      )

      const gridColumnsById = new Map(
        sheetColumns.map((column) => [column.id, column]),
      )

      for (const change of changes) {
        const column = columnsById.get(change.columnId)

        if (!column || !column.editable) continue
        let rowKey = change.rowId ?? created.get(change.rowIndex)

        if (!rowKey) {
          rowKey = newSheetRowKey()
          created.set(change.rowIndex, rowKey)
        }

        const value = parseSheetStoredCell(column.field, change.next)

        const invalid = sheetWriteError(column, value)

        if (invalid) {
          setWriteStatus(
            t('notebook.canonicalSheetWorkspace.invalidValueInvalidIn', {
              invalid,
              label: column.label,
            }),
          )
          continue
        }

        if (column.origin === 'bound' && snapshot) {
          pending[rowKey] = { ...pending[rowKey], [column.id]: value }
        } else {
          localCells.push({ rowKey, fieldId: column.id, value })
          tracked.push({
            rowKey,
            columnId: column.id,
            before: cellDisplayText(
              change.previous,
              gridColumnsById.get(column.id),
            ),
            after: cellDisplayText(change.next, gridColumnsById.get(column.id)),
            value,
          })
        }
      }

      if (Object.keys(pending).length > 0) {
        setPendingValues((current) => {
          const next = { ...current }

          for (const [rowKey, cells] of Object.entries(pending)) {
            next[rowKey] = { ...next[rowKey], ...cells }
          }

          return next
        })
      }

      if (localCells.length > 0) {
        const newRows = [...created.values()].map((rowKey) => ({
          kind: 'local' as const,
          rowKey,
        }))

        void trackWrite(tracked, () =>
          persistLocalCells(localCells, {
            rows: newRows.length > 0 ? newRows : undefined,
          }).then(untilDrawn),
        ).catch((error) => {
          setWriteStatus(
            (error instanceof Error ? error.message : null) ??
              t(
                'notebook.canonicalSheetWorkspace.localWriteSheetcellwriteerror',
                { sheetCellWriteError: sheetCellWriteError(error) },
              ),
          )
        })
      }
    },
    [canWrite, persistLocalCells, trackWrite, untilDrawn, sheetColumns],
  )

  const selectionKeyRef = useRef<string | null>(null)

  const handleSelectionChange = useCallback(
    (selection: SheetbaseGridSelection | null) => {
      const key = selection ? JSON.stringify(selection) : null

      if (key === selectionKeyRef.current) return
      selectionKeyRef.current = key
      setCommentSelection(selection)
      selectionRef.current = selection

      if (!selection) return
      setActiveInput(selection.input ?? '')

      setBenchRow(null)

      const columnIndex = matrixRef.current.columns.findIndex(
        (column) => column.id === selection.columnId,
      )

      setSelected({
        row: selection.rowIndex,
        col: columnIndex >= 0 ? columnIndex : 0,
      })
    },
    [],
  )

  const handleColumnResize = useCallback(
    (columnId: string, newSize: number) => {
      const current = instanceRef.current.state.presentation.columnWidths
      void persistPresentation({
        columnWidths: { ...current, [columnId]: clampColumnWidth(newSize) },
      })
    },
    [persistPresentation],
  )

  const handleColumnOrderChange = useCallback(
    (columnIds: string[]) => {
      void persistPresentation({ columnOrder: columnIds })
    },
    [persistPresentation],
  )

  const handleSortsChange = useCallback(
    (sorts: SheetbaseGridSort[]) => {
      if (
        JSON.stringify(sorts) ===
        JSON.stringify(instanceRef.current.state.presentation.sorts)
      )
        return
      void persistPresentation({ sorts })
    },
    [persistPresentation],
  )

  const handleFiltersChange = useCallback(
    (filters: SheetbaseGridFilter[]) => {
      const next = [...filters].sort((a, b) =>
        a.columnId.localeCompare(b.columnId),
      )

      const current = [...instanceRef.current.state.presentation.filters].sort(
        (a, b) => a.columnId.localeCompare(b.columnId),
      )

      if (JSON.stringify(next) === JSON.stringify(current)) return
      void persistPresentation({ filters })
    },
    [persistPresentation],
  )

  const handleOpenRecordPicker = useCallback(
    (
      cell: { rowIndex: number; columnIndex: number; columnId: string },
      editor: SheetbaseGridRecordEditor,
    ) => {
      const column = matrixRef.current.columns.at(cell.columnIndex)
      const targetModelKey = recordPickerTargetModelKey(column?.field ?? null)

      if (
        !column ||
        column.presentation.kind !== 'record-picker' ||
        !column.editable ||
        !targetModelKey
      ) {
        editor.cancel()

        return
      }

      setPicker({
        modelKey: targetModelKey,
        cell: { row: cell.rowIndex, col: cell.columnIndex },
        editor,
      })
    },
    [],
  )

  const handleNothingToClear = useCallback(() => {
    setWriteStatus(t('notebook.canonicalSheetWorkspace.nothingToClearThe'))
  }, [])

  const clearSelectedCells = useCallback(() => {
    const current = matrixRef.current
    const selection = selectionRef.current

    const rowIds = selection?.rowIds?.length
      ? selection.rowIds
      : selection?.rowId
        ? [selection.rowId]
        : []

    const columnIds = selection?.columnIds?.length
      ? selection.columnIds
      : selection?.columnId
        ? [selection.columnId]
        : []

    const changes: SheetbaseGridCellChange[] = []

    const columnIndices = new Map(
      current.columns.map((column, index) => [column.id, index]),
    )

    const rowIndices = new Map(
      current.rowKeys.map((rowKey, index) => [rowKey, index]),
    )

    for (const columnId of columnIds) {
      const columnIndex = columnIndices.get(columnId)

      if (columnIndex === undefined) continue

      const column = current.columns.at(columnIndex)

      if (!column || !column.editable) continue

      for (const rowId of rowIds) {
        const rowIndex = rowIndices.get(rowId)

        if (rowIndex === undefined) continue
        const previous = current.data[rowIndex]?.[columnIndex] ?? null

        if (previous === null || previous === '') continue
        changes.push({ rowIndex, rowId, columnId, previous, next: '' })
      }
    }

    if (changes.length === 0) {
      handleNothingToClear()

      return
    }

    handleCellsChange(changes, 'clear')
  }, [handleCellsChange, handleNothingToClear])

  const columnMenu = useMemo<SheetbaseGridMenuEntry[]>(
    () => [
      'separator',
      {
        id: 'freeze-to-column',
        label: t('notebook.canonicalSheetWorkspace.freezeUpToThisLabel'),
        disabled: () => !canWrite,
        onSelect: (context) => {
          const anchor = context.ranges[0]?.columnIds[0]

          if (!anchor) return

          const index = matrixRef.current.columns.findIndex(
            (column) => column.id === anchor,
          )

          if (index < 0) return
          void persistPresentation({
            frozenColumnCount: Math.min(
              matrixRef.current.columns.length,
              index + 1,
            ),
          })
        },
      },
      {
        id: 'unfreeze-columns',
        label: t('notebook.canonicalSheetWorkspace.unfreezeColumnsLabel'),
        disabled: () => presentation.frozenColumnCount === 0,
        onSelect: () => {
          void persistPresentation({ frozenColumnCount: 0 })
        },
      },
      'separator',
      {
        id: 'hide-columns',
        label: t('notebook.canonicalSheetWorkspace.hideSelectedColumnsLabel'),
        disabled: () => !canWrite,
        onSelect: (context) => {
          const range = context.ranges.at(0)

          if (!range || range.columnIds.length === 0) return

          const hidden = new Set(
            instanceRef.current.state.presentation.hiddenColumnIds,
          )

          for (const columnId of range.columnIds) hidden.add(columnId)
          void persistPresentation({ hiddenColumnIds: [...hidden] })
        },
      },

      {
        id: 'rename-column',
        label: t('notebook.canonicalSheetWorkspace.renameColumnLabel'),
        disabled: () => !canWrite,
        onSelect: (context) => {
          const anchor = context.ranges[0]?.columnIds[0]

          const field = instanceRef.current.state.localFields.find(
            (item) => item.fieldId === anchor,
          )

          if (field) setRenamingColumn(field.fieldId)
        },
      },
      {
        id: 'column-type',
        label: t('notebook.canonicalSheetWorkspace.columnTypeLabel'),
        disabled: () => !canWrite,
        onSelect: (context) => {
          const anchor = context.ranges[0]?.columnIds[0]

          const field = instanceRef.current.state.localFields.find(
            (item) => item.fieldId === anchor,
          )

          if (field) setTypingColumn(field.fieldId)
        },
      },
      {
        id: 'promote-column',
        label: t('notebook.canonicalSheetWorkspace.promoteColumnLabel'),
        disabled: () =>
          !canWrite || promotableLocalField(instance, selectedColumn) === null,
        onSelect: (context) => {
          const anchor = context.ranges[0]?.columnIds[0]

          const column = matrixRef.current.columns.find(
            (item) => item.id === anchor,
          )

          const field = promotableLocalField(instanceRef.current, column)

          if (field) setPromoteField(field)
        },
      },
    ],
    [
      canWrite,
      instance,
      presentation.frozenColumnCount,
      selectedColumn,
      persistPresentation,
    ],
  )

  const contextMenu = useMemo<SheetbaseGridMenuEntry[]>(
    () => [
      {
        id: 'insert-row',
        label: t('notebook.canonicalSheetWorkspace.insertRowLabel'),
        disabled: () => !canWrite,
        onSelect: () => {
          void addRowRef.current()
        },
      },
      {
        id: 'insert-column',
        label: t('notebook.canonicalSheetWorkspace.insertColumnLabel'),
        disabled: () => !canWrite,
        onSelect: () => {
          void addColumnRef.current()
        },
      },
      {
        id: 'delete-row',
        label: t('notebook.canonicalSheetWorkspace.deleteLocalRowLabel'),
        disabled: () => !canWrite,

        onSelect: () => deleteRowRef.current(),
      },
      {
        id: 'delete-column',
        label: t('notebook.canonicalSheetWorkspace.retireLocalColumnLabel'),
        disabled: () => !canWrite,

        onSelect: () =>
          setPendingDestructive({
            title: t(
              'notebook.canonicalSheetWorkspace.retireThisLocalColumnTitle',
            ),
            description: t(
              'notebook.canonicalSheetWorkspace.theSheetStopsOfferingDescription',
            ),
            confirmLabel: t('notebook.canonicalSheetWorkspace.confirmLabel2'),
            run: () => {
              void deleteColumnRef.current()
            },
          }),
      },
      'separator',
      'copy',
      'cut',
      'separator',
      {
        id: 'clear-contents',
        label: t('notebook.canonicalSheetWorkspace.clearContentsLabel'),
        disabled: () => !canWrite,

        onSelect: () =>
          setPendingDestructive({
            title: t(
              'notebook.canonicalSheetWorkspace.clearTheSelectedCellsTitle',
            ),
            description: t(
              'notebook.canonicalSheetWorkspace.everyEditableNonEmptyDescription',
            ),
            confirmLabel: t('notebook.canonicalSheetWorkspace.confirmLabel3'),
            run: clearSelectedCells,
          }),
      },
    ],
    [canWrite, clearSelectedCells],
  )

  useEffect(() => {
    if (composition.error) {
      setWriteStatus(t('notebook.canonicalSheetWorkspace.thisSheetCouldNot2'))
    }
  }, [composition.error])

  const staleCalc = calculations.data?.rows.some(
    (row) => row.calculationStatus === 'stale',
  )

  const visualiseDatasetId = composedSnapshot?.rows
    .flatMap((row) => row.sources)
    .find((source) => source.sourceKind === 'dataset')?.datasetId

  function openSelectionComment(kind?: SheetCommentAnchor['targetKind']) {
    if (!canComment || !commentSelection?.rowId) return

    const targetKind =
      kind ??
      ((commentSelection.rowIds?.length ?? 1) > 1 ||
      (commentSelection.columnIds?.length ?? 1) > 1
        ? 'sheet_range'
        : 'sheet_cell')

    const result = sheetCommentAnchorSchema.safeParse({
      targetKind,
      target: {
        instanceId: instance.id,
        rowKeys:
          targetKind === 'sheet_range'
            ? commentSelection.rowIds
            : [commentSelection.rowId],
        fieldIds:
          targetKind === 'sheet_row'
            ? []
            : targetKind === 'sheet_range'
              ? commentSelection.columnIds
              : [commentSelection.columnId],
      },
    })

    if (result.success)
      setCommentDraft({
        anchor: result.data,
        expectedRevision: instance.revision,
      })
  }

  useCommentSelectionShortcut(
    canComment,
    commentSelection,
    openSelectionComment,
  )

  const commentAnnotations = useMemo(() => {
    const notes = new Map<
      string,
      { rowId: string; columnId: string; text: string; count: number }
    >()

    for (const comment of comments.data ?? []) {
      if (comment.parent_id !== null) continue

      const anchor = sheetCommentAnchorSchema.safeParse({
        targetKind: comment.target_kind,
        target: comment.target,
      })

      if (!anchor.success) continue

      for (const cell of sheetCommentCells(
        anchor.data,
        instance.id,
        matrix.rowKeys.map((id) => ({ id })),
        matrix.columns,
      )) {
        const rowId = matrix.rowKeys[cell.row]
        const columnId = matrix.columns[cell.column].id
        const key = `${rowId}:${columnId}`
        const text = `${comment.state === 'resolved' ? t('notebook.canonicalSheetWorkspace.resolved') : t('common.actions.open')}: ${comment.body}`
        const previous = notes.get(key)
        notes.set(key, {
          rowId,
          columnId,
          text: previous ? `${previous.text}\n${text}` : text,
          count: (previous?.count ?? 0) + 1,
        })
      }
    }

    return [...notes.values()]
  }, [comments.data, instance.id, matrix.rowKeys, matrix.columns])

  const availableRowKeys = useMemo(
    () => new Set(matrix.rowKeys),
    [matrix.rowKeys],
  )

  const availableColumnIds = useMemo(
    () => new Set(matrix.columns.map((column) => column.id)),
    [matrix.columns],
  )

  const settleLocalWrites = useCallback(
    () => localWrites.current ?? Promise.resolve(),
    [],
  )

  return {
    heading,
    headingAside,
    onChart,
    settleLocalWrites,
    instance,
    projectId,
    readOnly,
    commentActor,
    commentId,
    cellState,
    queryClient,
    instanceRef,
    composed,
    canWrite,
    gridContainerRef,
    gridHandle,
    setGridHandle,
    activeInput,
    commentSelection,
    commentDraft,
    setCommentDraft,
    canComment,
    columnLabel,
    setColumnLabel,
    columnType,
    setColumnType,
    calculatorOpen,
    setCalculatorOpen,
    pasteOpen,
    setPasteOpen,
    pasting,
    sheetTool,
    setSheetTool,
    formula,
    setFormula,
    formulaLabel,
    setFormulaLabel,
    formulaQuantityColumn,
    setFormulaQuantityColumn,
    selected,
    promoteField,
    setPromoteField,
    renamingColumn,
    setRenamingColumn,
    renameColumn,
    typingColumn,
    setTypingColumn,
    changeColumn,
    pendingDestructive,
    setPendingDestructive,
    keptLocalFields,
    setKeptLocalFields,
    writeStatus,
    writeBackFailure,
    savedViewExists,
    picker,
    setPicker,
    recordLabelsRef,
    createOpen,
    setCreateOpen,
    title,
    setTitle,
    custom,
    setCustom,
    setQuery,
    pendingValues,
    errors,
    setErrors,
    errorCursor,
    setErrorCursor,
    setPageCount,
    composition,
    composedSnapshot,
    calculations,
    presentation,
    matrix,
    modelKey,
    fields,
    search,
    actions,
    selectedColumn,
    openPromotion,
    provenance,
    openConflicts,
    selectedConflict,
    setResolvedConflictIds,
    revealFirstConflict,
    localMutate,
    persistPresentation,
    addColumn,
    addRow,
    pasteTable,
    saveView,
    restoreView,
    resetView,
    addCalculation,
    writeBack,
    link,
    create,
    sheetColumns,
    sheetRows,
    cellDisplays,
    handleBeforeRowsRemove,
    handleRowsRemoved,
    handleRowsInserted,
    handleBeforeCellsChange,
    gridClipboardHooks,
    handleCellsChange,
    handleSelectionChange,
    handleColumnResize,
    handleColumnOrderChange,
    handleSortsChange,
    handleFiltersChange,
    handleOpenRecordPicker,
    handleNothingToClear,
    columnMenu,
    contextMenu,
    staleCalc,
    visualiseDatasetId,
    openSelectionComment,
    commentAnnotations,
    availableRowKeys,
    availableColumnIds,
    details,
    setDetails,
    reuse,
    setReuse,
    historyOpen,
    setHistoryOpen,
    benchEntry,
    setBenchEntry,
    benchRow,
    setBenchRow,
    ...sheetChanges,
    cellBefore,
    writeMarks,
    cellMark,
  }
}

const SHEET_DETAILS_KEY = 'sheetbase.sheet.details'
const SHEET_BENCH_KEY = 'sheetbase.sheet.bench'

function readSheetPreference(key: string): boolean {
  try {
    return globalThis.localStorage.getItem(key) === 'on'
  } catch {
    return false
  }
}

function writeSheetPreference(key: string, on: boolean): void {
  try {
    if (on) globalThis.localStorage.setItem(key, 'on')
    else globalThis.localStorage.removeItem(key)
  } catch {
    // Storage can be off (private windows); the choice then lasts the visit.
  }
}

function sheetSaveState(input: {
  canWrite: boolean
  readOnly: boolean
  pending: boolean
  failed: boolean
}): SheetSaveState | null {
  if (input.readOnly) return 'read-only'

  if (!input.canWrite) return null

  if (input.pending) return 'saving'

  return input.failed ? 'failed' : 'saved'
}

const CanonicalWorkspaceContext = createContext<ReturnType<
  typeof useCanonicalWorkspaceSession
> | null>(null)

function useCanonicalWorkspace() {
  const session = useContext(CanonicalWorkspaceContext)

  if (!session) throw new Error('Canonical workspace session is unavailable')

  return session
}

export function CanonicalSheetEditor(
  props: Parameters<typeof useCanonicalWorkspaceSession>[0],
) {
  return <CanonicalWorkspaceSession key={props.instance.id} {...props} />
}

function CanonicalWorkspaceSession(
  props: Parameters<typeof useCanonicalWorkspaceSession>[0],
) {
  const session = useCanonicalWorkspaceSession(props)

  return (
    <CanonicalWorkspaceContext.Provider value={session}>
      <div className="@container/sheet flex h-full w-full min-w-0 flex-1 flex-col">
        <CanonicalWorkspaceToolbar />
        <CanonicalWorkspaceAuthoring />
        <CanonicalWorkspaceBenchEntry />
        <CanonicalWorkspaceRecordToolbar />
        <CanonicalWorkspacePagination />
        <CanonicalWorkspaceGridArea />
        <CanonicalWorkspaceStatus />
        <CanonicalWorkspaceComments />
        <CanonicalWorkspaceDialogs />
        <CanonicalWorkspaceRecords />
      </div>
    </CanonicalWorkspaceContext.Provider>
  )
}

/**
 * What "Chart" does for this sheet: put a chart block beside it in a notebook,
 * or save it as a dataset and open the analysis studio everywhere else.
 */
function useChartThisSheet() {
  const {
    instance,
    instanceRef,
    onChart,
    settleLocalWrites,
    commentActor,
    canWrite,
    matrix,
  } = useCanonicalWorkspace()

  const { save, canSave } = useSaveSheetAsDataset(
    instance,
    commentActor?.user.id ?? null,
  )

  const hasRows = matrix.rowKeys.length > 0 && matrix.columns.length > 0
  const available = canWrite && hasRows && (Boolean(onChart) || canSave)

  async function run() {
    if (!onChart) {
      save.mutate()

      return
    }

    // What was just typed may still be saving, and the grid already shows it.
    // The chart picks its kind from the numbers in the sheet, so it is made
    // from the sheet once those writes have landed, not from the one before.
    await settleLocalWrites()
    onChart(sheetChartBlockPayload(instanceRef.current))
  }

  return { available, run, pending: save.isPending }
}

function SheetChartButton({ iconOnly = false }: { iconOnly?: boolean }) {
  const chart = useChartThisSheet()

  if (!chart.available) return null

  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      icon="chart"
      disabled={chart.pending}
      onClick={chart.run}
      aria-label={
        iconOnly ? t('notebook.canonicalSheetWorkspace.chartThis') : undefined
      }
      title={
        iconOnly ? t('notebook.canonicalSheetWorkspace.chartThis') : undefined
      }
    >
      {iconOnly ? null : t('notebook.canonicalSheetWorkspace.chartThis')}
    </Button>
  )
}

function CanonicalWorkspaceToolbar() {
  const {
    heading,
    headingAside,
    matrix,
    showChanges,
    changeCountToday,
    canWrite,
    readOnly,
    localMutate,
    writeBack,
    addCalculation,
  } = useCanonicalWorkspace()

  const phone = usePhoneToolbar()

  const saveState = sheetSaveState({
    canWrite,
    readOnly,
    pending:
      localMutate.isPending || writeBack.isPending || addCalculation.isPending,
    failed: localMutate.isError || writeBack.isError,
  })

  const failure = localMutate.error?.message ?? writeBack.error?.message

  return (
    <div
      role="toolbar"
      aria-label={t('notebook.canonicalSheetWorkspace.ariaLabel')}
      className="pb-scope tx-bh @container flex-wrap gap-y-1 py-1.5 max-md:px-2"
    >
      {heading ? (
        <div className="flex min-w-0 shrink items-center gap-2 max-md:basis-full">
          <Icon
            name="table"
            size={14}
            aria-hidden="true"
            className="shrink-0 text-fg-muted"
          />
          {heading}
          <span className="shrink-0 text-label text-fg-muted">
            {showChanges
              ? t('notebook.sheetChanges.changesToday', {
                  count: changeCountToday,
                })
              : t('notebook.sheetToolbar.rows', {
                  count: matrix.rowKeys.length,
                })}
          </span>
          {headingAside}
        </div>
      ) : null}
      <span className="flex-1" />
      <SheetSaveStatus state={saveState} detail={failure} />
      {canWrite && matrix.columns.length > 0 && !phone ? (
        <SheetToolbarRule />
      ) : null}
      <SheetChartButton iconOnly={phone} />
      <SheetEntryModeSwitch />
      <SheetToolbarChips />
      {phone ? <SheetFilters compact /> : <SheetViewSwitches />}
      <CanonicalWorkspaceMoreMenu phone={phone} />
    </div>
  )
}

function SheetEntryModeSwitch() {
  const { canWrite, matrix, benchEntry, setBenchEntry } =
    useCanonicalWorkspace()

  if (!canWrite || matrix.columns.length === 0) return null

  return (
    <>
      <Tabs
        mode="state"
        variant="segment"
        label={t('notebook.sheetBench.entryModeAriaLabel')}
        value={benchEntry ? 'bench' : 'document'}
        onValueChange={(key) => setBenchEntry(key === 'bench')}
        items={[
          { key: 'document', label: t('notebook.sheetBench.document') },
          { key: 'bench', label: t('notebook.sheetBench.benchEntry') },
        ]}
      />
    </>
  )
}

function SheetToolbarChips() {
  const {
    composed,
    canWrite,
    writeBack,
    pendingValues,
    presentation,
    persistPresentation,
  } = useCanonicalWorkspace()

  return (
    <>
      {/* Only while edits wait to go back to the dataset: an idle sheet
          shows nothing here, as the design draws it. */}
      {composed && canWrite && Object.keys(pendingValues).length > 0 ? (
        <Button
          type="button"
          size="sm"
          disabled={writeBack.isPending}
          onClick={() => writeBack.mutate()}
        >
          {t('notebook.canonicalSheetWorkspace.writeBack')}
        </Button>
      ) : null}
      {presentation.hiddenColumnIds.length > 0 ? (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void persistPresentation({ hiddenColumnIds: [] })}
        >
          {t('notebook.canonicalSheetWorkspace.showHiddenColumns', {
            count: presentation.hiddenColumnIds.length,
          })}
        </Button>
      ) : null}
    </>
  )
}

function SheetFilters({ compact = false }: { compact?: boolean }) {
  const { sheetColumns, presentation, handleFiltersChange } =
    useCanonicalWorkspace()

  if (sheetColumns.length === 0) return null

  return (
    <SheetFiltersButton
      compact={compact}
      columns={sheetColumns}
      filters={presentation.filters}
      onChange={handleFiltersChange}
    />
  )
}

function SheetViewSwitches() {
  const { matrix, sheetTool, setSheetTool, showChanges, setShowChanges } =
    useCanonicalWorkspace()

  return (
    <>
      <SheetToolbarSwitch
        on={showChanges}
        label={t('notebook.sheetChanges.toggle')}
        title={t('notebook.sheetChanges.toggleHint')}
        onChange={setShowChanges}
      />
      <SheetToolbarRule />
      <SheetFilters />
      {matrix.columns.length > 0 ? (
        <BoardButton
          size="sm"
          title={t('notebook.sheetToolbar.columnsHint')}
          aria-expanded={sheetTool === 'view'}
          onClick={() => setSheetTool(sheetTool === 'view' ? null : 'view')}
        >
          {t('notebook.sheetToolbar.columns')}
        </BoardButton>
      ) : null}
    </>
  )
}

function useSaveSheetItems(
  instance: SheetInstance,
  userId: string | null,
): SheetMoreItem[] {
  const { save, canSave } = useSaveSheetAsDataset(instance, userId)

  if (!canSave) return []

  return [
    {
      id: 'save-as-dataset',
      label: t('notebook.canonicalSheetWorkspace.saveAsDataset'),
      icon: 'chart' as const,
      disabled: save.isPending,
      onSelect: () => save.mutate(),
    },
  ]
}

function CanonicalWorkspaceMoreMenu({ phone }: { phone: boolean }) {
  const {
    canWrite,
    localMutate,
    addRow,
    sheetTool,
    setSheetTool,
    setPasteOpen,
    matrix,
    setCalculatorOpen,
    calculatorOpen,
    commentActor,
    canComment,
    commentSelection,
    openSelectionComment,
    visualiseDatasetId,
    instance,
    details,
    setDetails,
    reuse,
    setReuse,
    historyOpen,
    setHistoryOpen,
    showChanges,
    setShowChanges,
  } = useCanonicalWorkspace()

  const navigate = useNavigate()

  const saveItems = useSaveSheetItems(instance, commentActor?.user.id ?? null)

  const exportPath = `/api/export/sheet-instance/${instance.id}`

  const addItems: SheetMoreItem[] = canWrite
    ? [
        {
          id: 'add-row',
          label: t('notebook.canonicalSheetWorkspace.addRow'),
          icon: 'plus',
          disabled: localMutate.isPending,
          onSelect: () => void addRow(),
        },
        {
          id: 'new-column',
          label: t('notebook.canonicalSheetWorkspace.newColumn'),
          icon: 'table',
          onSelect: () => setSheetTool('column'),
        },
        {
          id: 'new-calculation',
          label: t('notebook.canonicalSheetWorkspace.newCalculation'),
          icon: 'sigma',
          onSelect: () => setSheetTool('calculation'),
        },
        {
          id: 'paste',
          label: t('notebook.canonicalSheetWorkspace.pasteData'),
          icon: 'clipboardList',
          disabled: localMutate.isPending,
          onSelect: () => setPasteOpen(true),
        },
      ]
    : []

  const reuseItem: SheetMoreItem = {
    id: 'reuse',
    label: t('notebook.sheetToolbar.reuse'),
    icon: 'copy',
    onSelect: () => setReuse(!reuse),
  }

  const toolItems: SheetMoreItem[] = [
    ...(canWrite ? [reuseItem] : []),
    {
      id: 'calculator',
      label: t('calculators.open'),
      icon: 'calculator',
      onSelect: () => setCalculatorOpen(true),
    },
    ...(commentActor
      ? [
          {
            id: 'comment',
            label: t('notebook.canonicalSheetWorkspace.commentOnSelection'),
            icon: 'comment' as const,
            disabled: !canComment || !commentSelection?.rowId,
            onSelect: () => openSelectionComment(),
          },
        ]
      : []),
    ...(canWrite ? saveItems : []),
    ...(visualiseDatasetId
      ? [
          {
            id: 'visualise',
            label: t('notebook.canonicalSheetWorkspace.visualise'),
            icon: 'chart' as const,
            onSelect: () =>
              void navigate({
                to: '/analysis/new',
                search: { dataset: visualiseDatasetId },
              }),
          },
        ]
      : []),
    {
      id: 'history',
      label: t('notebook.sheetToolbar.history'),
      icon: 'history',
      onSelect: () => setHistoryOpen(true),
    },
  ]

  const detailsItem: SheetMoreItem = {
    id: 'details',
    label: details
      ? t('notebook.sheetToolbar.hideDetails')
      : t('notebook.sheetToolbar.details'),
    icon: 'info',
    onSelect: () => setDetails(!details),
  }

  const viewItems: SheetMoreItem[] = phone
    ? [
        ...(matrix.columns.length > 0
          ? [
              {
                id: 'columns',
                label: t('notebook.sheetToolbar.columns'),
                icon: 'table' as const,
                onSelect: () =>
                  setSheetTool(sheetTool === 'view' ? null : 'view'),
              },
            ]
          : []),
        detailsItem,
        {
          id: 'changes',
          label: showChanges
            ? t('notebook.sheetChanges.hide')
            : t('notebook.sheetChanges.toggle'),
          icon: 'history',
          onSelect: () => setShowChanges(!showChanges),
        },
      ]
    : [detailsItem]

  const downloadItems: SheetMoreItem[] = [
    {
      id: 'export-xlsx',
      label: t('notebook.canonicalSheetWorkspace.xlsxLocalGridLabel'),
      icon: 'download',
      onSelect: () => downloadExport(exportPath, 'xlsx'),
    },
    {
      id: 'export-csv',
      label: t('notebook.canonicalSheetWorkspace.csvLocalGridLabel'),
      icon: 'download',
      onSelect: () => downloadExport(exportPath, 'csv'),
    },
    {
      id: 'export-json',
      label: t('notebook.canonicalSheetWorkspace.jsonFullStateLabel'),
      icon: 'download',
      onSelect: () => downloadExport(exportPath, 'json'),
    },
  ]

  return (
    <>
      <SheetMoreMenu
        groups={[
          { id: 'view', items: viewItems },
          {
            id: 'add',
            label: t('notebook.sheetToolbar.addGroup'),
            items: addItems,
          },
          {
            id: 'tools',
            label: t('notebook.sheetToolbar.toolsGroup'),
            items: toolItems,
          },
          {
            id: 'download',
            label: t('notebook.sheetToolbar.downloadGroup'),
            items: downloadItems,
          },
        ]}
      />
      <BenchCalculatorDialog
        open={calculatorOpen}
        onOpenChange={setCalculatorOpen}
      />
      <ObjectHistoryDialog
        objectId={instance.id}
        objectLabel={t('notebook.canonicalSheetWorkspace.objectLabel')}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
      />
    </>
  )
}

function CanonicalWorkspaceBenchEntry() {
  const {
    canWrite,
    benchEntry,
    benchRow,
    setBenchRow,
    matrix,
    sheetColumns,
    commentSelection,
    gridHandle,
    localMutate,
    handleBeforeCellsChange,
    handleCellsChange,
  } = useCanonicalWorkspace()

  if (!benchEntry || !canWrite || matrix.columns.length === 0) return null

  const rowCount = matrix.rowKeys.length

  const selectedIndex = commentSelection?.rowId
    ? matrix.rowKeys.indexOf(commentSelection.rowId)
    : -1

  const rowIndex = Math.min(
    benchRow ??
      (selectedIndex >= 0 ? selectedIndex : Math.max(rowCount - 1, 0)),
    rowCount,
  )

  return (
    <SheetBenchEntry
      columns={matrix.columns}
      gridColumns={sheetColumns}
      rowIndex={rowIndex}
      rowCount={rowCount}
      values={matrix.data[rowIndex] ?? []}
      canWrite={canWrite}
      saving={localMutate.isPending}
      onMove={(next) => {
        setBenchRow(next)

        if (next < rowCount) gridHandle?.scrollCellIntoView(next, 0)
      }}
      onSave={(changes) => {
        const rowId = matrix.rowKeys[rowIndex]

        const gridChanges: SheetbaseGridCellChange[] = changes.map(
          (change) => ({
            rowIndex,
            rowId,
            columnId: change.columnId,
            previous: change.previous,
            next: change.next,
          }),
        )

        if (handleBeforeCellsChange(gridChanges, 'edit') === false) return
        handleCellsChange(gridChanges, 'edit')

        if (rowIndex >= rowCount) setBenchRow(rowCount + 1)
      }}
    />
  )
}

function CanonicalWorkspaceAuthoring() {
  const {
    canWrite,
    sheetTool,
    columnLabel,
    setColumnLabel,
    columnType,
    setColumnType,
    localMutate,
    addColumn,
    formula,
    setFormula,
    formulaLabel,
    setFormulaLabel,
    formulaQuantityColumn,
    setFormulaQuantityColumn,
    matrix,
    addCalculation,
    presentation,
    persistPresentation,
    saveView,
    savedViewExists,
    restoreView,
    resetView,
  } = useCanonicalWorkspace()

  return (
    <>
      {canWrite && sheetTool === 'column' ? (
        <div
          role="group"
          aria-label={t(
            'notebook.canonicalSheetWorkspace.localColumnsAndRowsAriaLabel',
          )}
          className="flex flex-wrap items-end gap-2 border-b px-2 py-2"
        >
          <Field label={t('notebook.canonicalSheetWorkspace.newColumn2')}>
            <Input
              autoFocus
              value={columnLabel}
              onChange={(event) => setColumnLabel(event.target.value)}
              onKeyDown={(event) =>
                pressEnter(event, () => {
                  if (!localMutate.isPending) void addColumn()
                })
              }
              placeholder={t('notebook.canonicalSheetWorkspace.placeholder')}
              className="h-8 w-40"
            />
          </Field>
          <Select
            aria-label={t(
              'notebook.canonicalSheetWorkspace.newColumnTypeAriaLabel',
            )}
            className="h-8 w-28"
            value={columnType}
            onChange={(event) =>
              setColumnType(
                LOCAL_COLUMN_TYPES.find(
                  (type) => type === event.target.value,
                ) ?? 'text',
              )
            }
          >
            <option value="text">
              {t('notebook.canonicalSheetWorkspace.text')}
            </option>
            <option value="decimal">
              {t('notebook.canonicalSheetWorkspace.number')}
            </option>
            <option value="boolean">
              {t('notebook.canonicalSheetWorkspace.yesOrNo')}
            </option>
            <option value="time">
              {t('notebook.canonicalSheetWorkspace.time')}
            </option>
            <option value="duration">
              {t('notebook.canonicalSheetWorkspace.duration')}
            </option>
            <option value="well">
              {t('notebook.canonicalSheetWorkspace.well')}
            </option>
            <option value="person">
              {t('notebook.canonicalSheetWorkspace.person')}
            </option>
            <option value="file">
              {t('notebook.canonicalSheetWorkspace.file')}
            </option>
          </Select>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={localMutate.isPending}
            onClick={() => void addColumn()}
          >
            {t('notebook.canonicalSheetWorkspace.addColumn')}
          </Button>
        </div>
      ) : null}
      {canWrite && sheetTool === 'calculation' ? (
        <div
          role="group"
          aria-label={t(
            'notebook.canonicalSheetWorkspace.calculationsAriaLabel',
          )}
          className="flex flex-wrap items-end gap-2 border-b px-2 py-2"
        >
          <Field label={t('notebook.canonicalSheetWorkspace.formula')}>
            <Input
              value={formula}
              onChange={(event) => setFormula(event.target.value)}
              onKeyDown={(event) =>
                pressEnter(event, () => {
                  if (!addCalculation.isPending && !localMutate.isPending)
                    addCalculation.mutate()
                })
              }
              placeholder="=A1*2"
              className="h-8 w-32"
              aria-label={t(
                'notebook.canonicalSheetWorkspace.calculationFormulaAriaLabel',
              )}
            />
          </Field>
          <Input
            value={formulaLabel}
            onChange={(event) => setFormulaLabel(event.target.value)}
            onKeyDown={(event) =>
              pressEnter(event, () => {
                if (!addCalculation.isPending && !localMutate.isPending)
                  addCalculation.mutate()
              })
            }
            placeholder={t('notebook.canonicalSheetWorkspace.labelPlaceholder')}
            className="h-8 w-28"
            aria-label={t(
              'notebook.canonicalSheetWorkspace.calculationLabelAriaLabel',
            )}
          />
          <SearchableSelect
            noun="column"
            aria-label={t(
              'notebook.canonicalSheetWorkspace.calculationQuantityAriaLabel',
            )}
            className="h-8 w-56"
            value={formulaQuantityColumn}
            onValueChange={(value) => setFormulaQuantityColumn(value)}
          >
            <option value="">
              {t('notebook.canonicalSheetWorkspace.unitlessResult')}
            </option>
            {matrix.columns
              .filter((column) => column.field?.quantity)
              .map((column) => (
                <option key={column.id} value={column.id}>
                  {t(
                    'notebook.canonicalSheetWorkspace.sameAsLabelStorageunit',
                    {
                      label: column.field?.label ?? '',
                      storageUnit: column.field?.quantity?.storageUnit ?? '',
                    },
                  )}
                </option>
              ))}
          </SearchableSelect>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={addCalculation.isPending || localMutate.isPending}
            onClick={() => addCalculation.mutate()}
          >
            {t('notebook.canonicalSheetWorkspace.addCalculation')}
          </Button>
        </div>
      ) : null}
      {canWrite && sheetTool === 'view' && matrix.columns.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-2 border-b px-2 py-1 text-caption"
          role="group"
          aria-label={t(
            'notebook.canonicalSheetWorkspace.workingViewControlsAriaLabel',
          )}
        >
          <span className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label={t(
                'notebook.canonicalSheetWorkspace.freezeOneFewerColumnAriaLabel',
              )}
              disabled={presentation.frozenColumnCount === 0}
              onClick={() =>
                void persistPresentation({
                  frozenColumnCount: Math.max(
                    0,
                    presentation.frozenColumnCount - 1,
                  ),
                })
              }
            >
              −
            </Button>
            <span aria-live="polite">
              {presentation.frozenColumnCount} frozen
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              aria-label={t(
                'notebook.canonicalSheetWorkspace.freezeOneMoreColumnAriaLabel',
              )}
              disabled={presentation.frozenColumnCount >= matrix.columns.length}
              onClick={() =>
                void persistPresentation({
                  frozenColumnCount: Math.min(
                    matrix.columns.length,
                    presentation.frozenColumnCount + 1,
                  ),
                })
              }
            >
              +
            </Button>
          </span>
          <span className="ml-auto flex items-center gap-2">
            <Button type="button" size="sm" variant="quiet" onClick={saveView}>
              {t('notebook.canonicalSheetWorkspace.saveView')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              disabled={!savedViewExists}
              onClick={restoreView}
            >
              {t('notebook.canonicalSheetWorkspace.restoreView')}
            </Button>
            <Button type="button" size="sm" variant="quiet" onClick={resetView}>
              {t('notebook.canonicalSheetWorkspace.resetView')}
            </Button>
          </span>
        </div>
      ) : null}
    </>
  )
}

function CanonicalWorkspaceRecordToolbar() {
  const {
    composed,
    canWrite,
    actions,
    errors,
    setPicker,
    modelKey,
    setCreateOpen,
    projectId,
    composedSnapshot,
    pendingValues,
    setErrors,
    setErrorCursor,
    queryClient,
    instance,
    errorCursor,
  } = useCanonicalWorkspace()

  return (
    <>
      {composed && canWrite ? (
        <ComposedSheetRecordToolbar
          actions={actions}
          errors={errors}
          onLink={() => setPicker({ modelKey: modelKey ?? '', cell: null })}
          onCreate={() => setCreateOpen(true)}
          onValidate={async () => {
            if (!projectId || !composedSnapshot || !modelKey) return

            const rows = composedSheetRecordLinkBatchRows(
              composedSnapshot,
              pendingValues,
            )

            if (rows.length === 0) {
              setErrors([])
              setErrorCursor(null)

              return
            }

            const result = await validateSheetRecordBatch(
              { projectId, modelKey, rows },
              client,
            )

            const next = sheetRecordGridErrorsFromValidation(result)

            setErrors(next)
            setErrorCursor(next[0] ?? null)
          }}
          onCommit={async () => {
            if (!projectId || !composedSnapshot || !modelKey) return

            const rows = composedSheetRecordLinkBatchRows(
              composedSnapshot,
              pendingValues,
            )

            if (rows.length === 0) return
            await commitSheetRecordBatch(
              {
                projectId,
                modelKey,
                rows,
                idempotencyKey: crypto.randomUUID(),
              },
              client,
            )
            await queryClient.invalidateQueries({
              queryKey: ['composed-sheet', instance.id],
            })
          }}
          onNextError={() =>
            setErrorCursor(nextSheetRecordGridError(errors, errorCursor))
          }
        />
      ) : null}
    </>
  )
}

function CanonicalWorkspacePagination() {
  const { composed } = useCanonicalWorkspace()

  return <>{composed ? <CanonicalWorkspacePageStatus /> : null}</>
}

function CanonicalWorkspacePageStatus() {
  const { composition, composedSnapshot, matrix, setPageCount } =
    useCanonicalWorkspace()

  if (
    !composition.isLoading &&
    !composedSnapshot?.hasMore &&
    !composition.data?.notice
  )
    return null

  return (
    <>
      <div
        className="flex flex-wrap items-center gap-2 border-b px-2 py-1 text-caption text-fg-muted"
        role="status"
        aria-live="polite"
      >
        {composition.isLoading ? (
          <span>
            {t('notebook.canonicalSheetWorkspace.loadingComposedRows')}
          </span>
        ) : (
          <>
            <span>
              {composedSnapshot?.hasMore
                ? t('notebook.canonicalSheetWorkspace.showingCountRowsMore', {
                    count: matrix.rowKeys.length,
                  })
                : t('notebook.canonicalSheetWorkspace.showingAllCountRows', {
                    count: matrix.rowKeys.length,
                  })}
            </span>
            {composition.data?.notice ? (
              <span>{composition.data.notice}</span>
            ) : null}
          </>
        )}
        {composedSnapshot?.hasMore ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={composition.isFetching}
            onClick={() => setPageCount((count) => count + 1)}
          >
            {composition.isFetching
              ? t('notebook.canonicalSheetWorkspace.loadingMore')
              : t('notebook.canonicalSheetWorkspace.loadMore')}
          </Button>
        ) : null}
      </div>
    </>
  )
}

function bindingMode(
  bindings: readonly { policy: { mode: string } }[],
): 'live' | 'pinned' | null {
  if (bindings.some((b) => b.policy.mode === 'live')) return 'live'

  return bindings.some((b) => b.policy.mode === 'version') ? 'pinned' : null
}

function CanonicalWorkspaceGridArea() {
  const {
    showChanges,
    changeRows,
    changesToday,
    selectedChangeKey,
    selectedCellHistory,
    changeCellPosition,
    gridHandle,
    writeMarks,
    matrix,
    details,
    instance,
    canWrite,
    selectedColumn,
    setPromoteField,
  } = useCanonicalWorkspace()

  const { provenance, resolvedRowIdentity } = instance.state

  const datasetBindings = instance.state.bindings.flatMap((binding) =>
    binding.kind === 'dataset' ? [binding] : [],
  )

  const rowsMatchedOn =
    resolvedRowIdentity && resolvedRowIdentity.kind !== 'local'
      ? resolvedRowIdentity.columnIds.flatMap(
          (id) =>
            matrix.columns.find((column) => column.id === id)?.label ?? [],
        )
      : []

  const from =
    provenance.createdFrom === 'definition_version'
      ? t('notebook.sheetComposition.fromDefinition')
      : provenance.createdFrom === 'duplicate'
        ? t('notebook.sheetComposition.fromDuplicate')
        : t('notebook.sheetComposition.fromAdHoc')

  const addToDataset = (columns: readonly CanonicalSheetGridColumn[]) => {
    const preferred = columns.find((column) => column.id === selectedColumn?.id)

    const field = [preferred, ...columns]
      .map((column) => promotableLocalField(instance, column))
      .find((candidate) => candidate !== null)

    if (field) setPromoteField(field)
  }

  const rows = useMemo(() => {
    if (writeMarks.pending.length === 0) return changeRows

    const rowIndex = new Map(matrix.rowKeys.map((key, index) => [key, index]))

    const columnLabel = new Map(
      matrix.columns.map((column) => [column.id, column.label]),
    )

    const pending = writeMarks.pending.map<SheetChangeRow>((write) => ({
      id: `pending-${write.key}`,
      cellKey: write.key,
      who: t('notebook.sheetChanges.you'),
      when: formatTime(write.at),
      cell: t('notebook.sheetChanges.cellLabel', {
        row: (rowIndex.get(write.rowKey) ?? 0) + 1,
        column: columnLabel.get(write.columnId) ?? '',
      }),
      before: write.before,
      after: write.after,
      beforeKnown: true,
      reason: null,
      save: write.state,
      onRetry: write.retry,
    }))

    return [...pending, ...changeRows]
  }, [writeMarks.pending, changeRows, matrix])

  return (
    <div className="flex min-h-0 shrink-0 flex-initial max-md:flex-col max-md:overflow-y-auto @max-3xl/sheet:flex-col @max-3xl/sheet:overflow-y-auto">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col max-md:flex-none @max-3xl/sheet:flex-none">
        <CanonicalWorkspaceGrid />
        {showChanges ? (
          <SheetChangeList
            rows={rows}
            todayCount={changesToday}
            selectedCellKey={selectedChangeKey}
            onSelect={(row) => {
              const at = changeCellPosition(row.cellKey)

              if (at) gridHandle?.selectCell(at.row, at.col)
            }}
          />
        ) : null}
      </div>
      {showChanges ? (
        <SheetCellHistory cell={selectedCellHistory} />
      ) : details ? (
        <SheetCompositionPanel
          columns={matrix.columns}
          rowsMatchedOn={rowsMatchedOn}
          from={from}
          mode={bindingMode(datasetBindings)}
          onAddToDataset={canWrite ? addToDataset : undefined}
        />
      ) : null}
    </div>
  )
}

const GRID_ROW_PX = 28

const GRID_HEADER_PX = 31

const GRID_BOX_EXTRA_PX = 2

function useCommentSelectionShortcut(
  canComment: boolean | undefined,
  selection: { rowId?: string } | null | undefined,
  open: () => void,
) {
  const ready = Boolean(canComment && selection?.rowId)
  const latest = useRef(open)

  useEffect(() => {
    latest.current = open
  })

  const definitions = useMemo(
    () =>
      notebookShortcuts({ commentSelection: () => latest.current() }).map(
        (definition) => ({ ...definition, when: () => ready }),
      ),
    [ready],
  )

  useRegisterShortcuts(definitions)
}

function gridBandHeight(
  columns: readonly { group?: string; groupDescription?: string }[],
): number {
  if (!columns.some((column) => column.group !== undefined)) return 0

  return columns.some((column) => column.groupDescription) ? 40 : 20
}

function gridBoxHeight(rowCount: number, bandHeight: number): number {
  return (
    bandHeight + GRID_HEADER_PX + rowCount * GRID_ROW_PX + GRID_BOX_EXTRA_PX
  )
}

function filterMatches(text: string, filter: SheetbaseGridFilter): boolean {
  const same =
    text.trim().toLowerCase() ===
    String(filter.value ?? '')
      .trim()
      .toLowerCase()

  switch (filter.operator) {
    case 'equals':
      return same
    case 'not-equals':
      return !same
    case 'is-empty':
      return text.trim() === ''
    case 'is-not-empty':
      return text.trim() !== ''
  }
}

function shownRowCount(
  rows: readonly SheetbaseGridRow[],
  columns: readonly SheetbaseGridColumn[],
  filters: readonly SheetbaseGridFilter[],
): number {
  const active = filters.flatMap((filter) => {
    const index = columns.findIndex((column) => column.id === filter.columnId)

    return index === -1 ? [] : [{ filter, index }]
  })

  if (active.length === 0) return rows.length

  return rows.filter((row) =>
    active.every(({ filter, index }) =>
      filterMatches(gridStoredText(row.cells[index]), filter),
    ),
  ).length
}

function pressEnter(event: React.KeyboardEvent, run: () => void) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
  event.preventDefault()
  run()
}

function CanonicalWorkspaceGrid() {
  const {
    matrix,
    composition,
    gridContainerRef,
    gridHandle,
    canWrite,
    setSheetTool,
    setRenamingColumn,
    activeInput,
    sheetRows,
    sheetColumns,
    cellDisplays,
    commentAnnotations,
    instanceRef,
    presentation,
    columnMenu,
    contextMenu,
    handleBeforeCellsChange,
    gridClipboardHooks,
    handleCellsChange,
    handleSelectionChange,
    setGridHandle,
    cellState,
    instance,
    handleColumnResize,
    handleColumnOrderChange,
    handleSortsChange,
    handleFiltersChange,
    handleOpenRecordPicker,
    handleNothingToClear,
    handleBeforeRowsRemove,
    handleRowsRemoved,
    handleRowsInserted,
    cellBefore,
    cellMark,
  } = useCanonicalWorkspace()

  const scrollbarHeight = useGridScrollbarHeight(gridContainerRef)
  useSelectableCells(gridContainerRef)

  const renamable = useMemo(
    () =>
      canWrite ? matrix.columns.filter((item) => item.origin === 'local') : [],
    [canWrite, matrix.columns],
  )

  useHeaderRename(gridContainerRef, renamable, setRenamingColumn)

  return (
    <>
      {matrix.columns.length === 0 ? (
        <div
          className="flex flex-wrap items-center gap-3 p-3 text-prose text-fg-muted"
          role="status"
        >
          <p>{t('notebook.canonicalSheetWorkspace.thisSheetHasNo')}</p>
          {canWrite ? (
            <Button size="sm" onClick={() => setSheetTool('column')}>
              {t('notebook.canonicalSheetWorkspace.newColumn')}
            </Button>
          ) : null}
        </div>
      ) : composition.isLoading ? (
        <p className="p-3 text-prose text-fg-muted" role="status">
          {t('notebook.canonicalSheetWorkspace.loadingComposedSheet')}
        </p>
      ) : (
        <div
          ref={gridContainerRef}
          className="mx-3.5 my-3 max-h-[var(--sheet-grid-max-h,70vh)] shrink overflow-hidden rounded-md border border-border max-md:mx-2 max-md:my-2"

          style={{
            height:
              gridBoxHeight(
                shownRowCount(sheetRows, sheetColumns, presentation.filters) +
                  (canWrite ? 1 : 0),
                gridBandHeight(sheetColumns),
              ) + scrollbarHeight,
          }}
        >
          <SheetKeyboardShortcuts
            handle={gridHandle}
            containerRef={gridContainerRef}
            readOnly={!canWrite}
            activeInput={activeInput}
            rowCount={sheetRows.length + (canWrite ? 1 : 0)}
            columnCount={sheetColumns.length}
          />
          <SheetbaseTableGrid
            ariaLabel={t('notebook.canonicalSheetWorkspace.sheetAriaLabel')}
            columns={sheetColumns}
            cellDisplays={cellDisplays}
            rows={sheetRows}
            annotations={commentAnnotations}
            rowHeaders
            stretch="all"
            height="fill"
            spareRows={canWrite ? 1 : 0}

            appendRow={canWrite}
            columnWidth={(columnId) =>
              instanceRef.current.state.presentation.columnWidths[columnId]
            }
            reorderable
            resizable
            resetColumnOrderOnChange
            sorting
            sorts={presentation.sorts}
            filtering
            filters={presentation.filters}
            frozenColumns={presentation.frozenColumnCount}
            columnMenuItems={columnMenu}
            contextMenuItems={contextMenu}
            beforeCellsChange={handleBeforeCellsChange}
            clipboard={gridClipboardHooks}
            onCellsChange={handleCellsChange}
            onSelectionChange={handleSelectionChange}
            onReady={setGridHandle}

            cellState={(rowIndex, columnId) => {
              const hosted = cellState?.({
                instanceId: instance.id,
                rowId: matrix.rowKeys[rowIndex] ?? '',
                columnId,
              })

              if (hosted) return hosted

              const index = matrix.columns.findIndex(
                (column) => column.id === columnId,
              )

              return outOfRange(
                matrix.columns[index],
                matrix.data[rowIndex]?.[index],
              )
                ? 'flagged'
                : undefined
            }}
            cellBefore={cellBefore}
            cellMark={cellMark}
            onColumnResize={handleColumnResize}
            onColumnOrderChange={handleColumnOrderChange}
            onSortsChange={handleSortsChange}
            onFiltersChange={handleFiltersChange}
            onOpenRecordPicker={handleOpenRecordPicker}
            onNothingToClear={handleNothingToClear}
            onBeforeRowsRemove={handleBeforeRowsRemove}
            onRowsRemoved={handleRowsRemoved}
            onRowsInserted={handleRowsInserted}
          />
        </div>
      )}
    </>
  )
}

function CanonicalWorkspacePromotionStatus() {
  const {
    openConflicts,
    revealFirstConflict,
    openPromotion,
    keptLocalFields,
    selectedColumn,
    instance,
    setKeptLocalFields,
    canWrite,
    setPromoteField,
  } = useCanonicalWorkspace()

  return (
    <>
      {openConflicts.length > 0 ? (
        <p className="flex flex-wrap items-center gap-2" role="status">
          <span>
            {t('notebook.canonicalSheetWorkspace.openConflicts', {
              count: openConflicts.length,
            })}
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={revealFirstConflict}
          >
            {t('notebook.canonicalSheetWorkspace.reviewFirstConflict')}
          </Button>
        </p>
      ) : null}
      {/* SHEET-02.3/QA-153: the promotion against the selected column is
        announced whenever it has something to say — a request still waiting on
        a reviewer, one already approved and waiting to be applied, or a
        returned one, which is the banner below. Anything acknowledged with
        "Keep local" stays silent for the rest of the session. */}
      {openPromotion && !keptLocalFields.has(openPromotion.field_id) ? (
        <p role="status">
          {openPromotion.state === 'pending'
            ? t('notebook.canonicalSheetWorkspace.promotionRequestedASchema')
            : t('notebook.canonicalSheetWorkspace.promotionApprovedTheColumn')}
        </p>
      ) : null}
      {selectedColumn &&
      selectedColumn.origin === 'local' &&
      !keptLocalFields.has(selectedColumn.id) ? (
        <PromoteRejected
          instanceId={instance.id}
          fieldId={selectedColumn.id}
          client={client}
          onKeepLocal={() =>
            setKeptLocalFields((current) =>
              new Set(current).add(selectedColumn.id),
            )
          }
          onEditAndResubmit={
            canWrite
              ? () => {
                  const field = promotableLocalField(instance, selectedColumn)

                  if (field) setPromoteField(field)
                }
              : undefined
          }
        />
      ) : null}
    </>
  )
}

function selectedBreach(
  matrix: CanonicalSheetGridMatrix,
  selected: { row: number; col: number },
): string | null {
  const column = matrix.columns.at(selected.col)

  if (!column) return null

  return benchRangeBreach(
    column,
    benchInputText(matrix.data[selected.row]?.[selected.col]),
  )
}

function SelectedCellLine({
  label,
  breach,
  comments,
}: {
  label: string
  breach: string | null
  comments: number
}) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-medium text-fg">{label}</span>
      {breach ? (
        <span className="inline-flex items-center gap-1 text-danger-text">
          <Icon name="warn" size={12} aria-hidden="true" />
          {breach}
        </span>
      ) : null}
      {comments > 0 ? (
        <span className="ml-auto">
          {t('notebook.sheetToolbar.comments', { count: comments })}
        </span>
      ) : null}
    </p>
  )
}

function SelectedCellFoot() {
  const {
    selectedColumn,
    selected,
    matrix,
    commentAnnotations,
    commentSelection,
  } = useCanonicalWorkspace()

  if (!selectedColumn || !commentSelection) return null

  const note = commentAnnotations.find(
    (entry) =>
      entry.rowId === matrix.rowKeys[selected.row] &&
      entry.columnId === matrix.columns[selected.col]?.id,
  )

  const breach = selectedBreach(matrix, selected)

  // The Properties panel already names the cell; the foot speaks only when a
  // rule is broken or the cell has comments.
  if (!breach && !note?.count) return null

  return (
    <SelectedCellLine
      label={t('notebook.sheetChanges.cellLabel', {
        row: selected.row + 1,
        column: selectedColumn.label,
      })}
      breach={breach}
      comments={note?.count ?? 0}
    />
  )
}

function CanonicalWorkspaceStatus() {
  const {
    staleCalc,
    readOnly,
    calculations,
    writeStatus,
    writeBackFailure,
    localMutate,
    addCalculation,
    errorCursor,
    details,
  } = useCanonicalWorkspace()

  const error =
    localMutate.error?.message ??
    addCalculation.error?.message ??
    calculations.error?.message

  return (
    <div className="space-y-1 border-t border-border-subtle bg-surface-muted px-3.5 py-2 text-caption text-fg-muted empty:hidden max-md:px-2">
      {details ? null : <SelectedCellFoot />}
      <CanonicalWorkspacePromotionStatus />
      {staleCalc ? (
        <p role="status" className="flex flex-wrap items-center gap-2">
          {t('notebook.canonicalSheetWorkspace.calculationStale')}
          {readOnly ? null : (
            <Button
              size="sm"
              disabled={calculations.isFetching}
              onClick={() => void calculations.refetch()}
            >
              {calculations.isFetching
                ? t('notebook.canonicalSheetWorkspace.recalculating')
                : t('notebook.canonicalSheetWorkspace.recalculate')}
            </Button>
          )}
        </p>
      ) : null}
      {writeStatus && writeStatus !== error ? (
        <p role="status">{writeStatus}</p>
      ) : null}
      {writeBackFailure ? (
        <WriteBackExplain failure={writeBackFailure} />
      ) : null}
      {error ? (
        <p className="text-danger-text" role="alert">
          {error}
        </p>
      ) : null}
      {errorCursor ? (
        <p role="status">
          {errorCursor.rowKey}: {errorCursor.message}
        </p>
      ) : null}
    </div>
  )
}

function CanonicalWorkspaceComments() {
  const {
    commentDraft,
    commentActor,
    openSelectionComment,
    setCommentDraft,
    commentId,
    canComment,
    availableRowKeys,
    availableColumnIds,
    instance,
  } = useCanonicalWorkspace()

  return (
    <>
      {commentDraft && commentActor ? (
        <aside
          className="space-y-3 border-t p-3"
          aria-label={t(
            'notebook.canonicalSheetWorkspace.sheetCommentsInspectorAriaLabel',
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-prose font-medium">
              {t('notebook.canonicalSheetWorkspace.sheetComments')}
            </span>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => openSelectionComment('sheet_cell')}
            >
              {t('notebook.canonicalSheetWorkspace.cell')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => openSelectionComment('sheet_row')}
            >
              {t('notebook.canonicalSheetWorkspace.row')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => openSelectionComment('sheet_range')}
            >
              {t('notebook.canonicalSheetWorkspace.range')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="quiet"
              onClick={() => setCommentDraft(null)}
            >
              {t('notebook.canonicalSheetWorkspace.closeComments')}
            </Button>
          </div>
          <p className="text-caption text-fg-muted">
            {t('notebook.canonicalSheetWorkspace.newCommentTarget', {
              kind: commentDraft.anchor.targetKind.replace('sheet_', ''),
              rows: t('common.counts.rows', {
                count: commentDraft.anchor.target.rowKeys.length,
              }),
              fields:
                commentDraft.anchor.targetKind === 'sheet_row'
                  ? ''
                  : ` · ${t('notebook.commentThread.fields', {
                      count: commentDraft.anchor.target.fieldIds.length,
                    })}`,
            })}
          </p>
          <CommentPanel
            sheet={commentDraft}
            focusCommentId={commentId}
            currentUserId={commentActor.user.id}
            currentUserName={commentActor.user.name}
            canComment={canComment}
            canCreate={
              commentDraft.anchor.target.rowKeys.every((id) =>
                availableRowKeys.has(id),
              ) &&
              commentDraft.anchor.target.fieldIds.every((id) =>
                availableColumnIds.has(id),
              )
            }
            isTargetAvailable={(comment) => {
              const anchor = sheetCommentAnchorSchema.safeParse({
                targetKind: comment.target_kind,
                target: comment.target,
              })

              return (
                anchor.success &&
                anchor.data.target.instanceId === instance.id &&
                anchor.data.target.rowKeys.every((id) =>
                  availableRowKeys.has(id),
                ) &&
                anchor.data.target.fieldIds.every((id) =>
                  availableColumnIds.has(id),
                )
              )
            }}
          />
        </aside>
      ) : null}
    </>
  )
}

function CanonicalWorkspaceDialogs() {
  const {
    selectedConflict,
    commentActor,
    selectedColumn,
    selected,
    setResolvedConflictIds,
    queryClient,
    instance,
    pendingDestructive,
    setPendingDestructive,
    pasteOpen,
    setPasteOpen,
    pasting,
    pasteTable,
    promoteField,
    setPromoteField,
    renamingColumn,
    setRenamingColumn,
    renameColumn,
    typingColumn,
    setTypingColumn,
    changeColumn,
    localMutate,
    canWrite,
    reuse,
  } = useCanonicalWorkspace()

  const chart = useChartThisSheet()

  const datasetSave = useSaveSheetAsDataset(
    instance,
    commentActor?.user.id ?? null,
  )

  return (
    <>
      {selectedConflict ? (
        <CellConflictPanel
          conflict={selectedConflict}
          currentUserId={commentActor?.user.id ?? null}
          cellLabel={
            selectedColumn
              ? t('notebook.canonicalSheetWorkspace.rowRowLabel', {
                  row: selected.row + 1,
                  label: selectedColumn.label,
                })
              : undefined
          }
          unit={selectedColumn?.field?.quantity?.storageUnit}
          client={client}
          onResolved={(resolved) => {
            setResolvedConflictIds((current) =>
              new Set(current).add(resolved.id),
            )
            void queryClient.invalidateQueries({
              queryKey: ['sheet-instance', instance.id],
            })
            void queryClient.invalidateQueries({
              queryKey: workItemsQueryKeys.list(),
            })
          }}
        />
      ) : null}
      {pendingDestructive ? (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingDestructive(null)
          }}
        >
          <ConfirmDialogContent>
            <ConfirmDialogHeader>
              <ConfirmDialogTitle>
                {pendingDestructive.title}
              </ConfirmDialogTitle>
              <ConfirmDialogDescription>
                {pendingDestructive.description}
              </ConfirmDialogDescription>
            </ConfirmDialogHeader>
            <ConfirmDialogFooter>
              <ConfirmDialogCancel>
                {t('common.actions.cancel')}
              </ConfirmDialogCancel>
              <ConfirmDialogAction
                variant="danger-fill"
                onClick={() => {
                  pendingDestructive.run()
                  setPendingDestructive(null)
                }}
              >
                {pendingDestructive.confirmLabel}
              </ConfirmDialogAction>
            </ConfirmDialogFooter>
          </ConfirmDialogContent>
        </ConfirmDialog>
      ) : null}
      {renamingColumn ? (
        <SheetRenameColumn
          label={
            instance.state.localFields.find(
              (field) => field.fieldId === renamingColumn,
            )?.label ?? ''
          }
          busy={localMutate.isPending}
          onOpenChange={(next) => {
            if (!next) setRenamingColumn(null)
          }}
          onRename={(label) => void renameColumn(renamingColumn, label)}
        />
      ) : null}
      {typingColumn
        ? (() => {
            const field = instance.state.localFields.find(
              (item) => item.fieldId === typingColumn,
            )

            return field ? (
              <SheetColumnType
                field={field}
                values={Object.values(instance.state.localValues).map(
                  (row) => row[field.fieldId],
                )}
                busy={localMutate.isPending}
                onOpenChange={(next) => {
                  if (!next) setTypingColumn(null)
                }}
                onApply={(next) => void changeColumn(next)}
              />
            ) : null
          })()
        : null}
      <SheetPasteData
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        busy={pasting}
        onApply={(table) => void pasteTable(table)}
      />
      {promoteField ? (
        <SheetPromote
          instanceId={instance.id}
          field={promoteField}
          client={client}
          expectedRevision={instance.revision}
          open
          trigger={false}
          onOpenChange={(next) => {
            if (!next) setPromoteField(null)
          }}
          onSubmitted={() => {
            void queryClient.invalidateQueries({
              queryKey: ['column-promotions'],
            })

            void queryClient.invalidateQueries({
              queryKey: ['ui-port', 'column-promotions'],
            })
            void queryClient.invalidateQueries({ queryKey: ['work-items'] })
          }}
        />
      ) : null}
      {canWrite && reuse ? (
        <CanonicalSheetLifecyclePanel
          instance={instance}
          chart={chart}
          dataset={{
            available: datasetSave.canSave,
            run: () => datasetSave.save.mutate(),
            pending: datasetSave.save.isPending,
          }}
          onInstance={(next) =>
            queryClient.setQueryData(['sheet-instance', instance.id], next)
          }
        />
      ) : null}
    </>
  )
}

function SheetCellFileUpload({
  projectId,
  onUploaded,
}: {
  projectId: string
  onUploaded: (uploaded: {
    fileRecordId: string
    identifier: string
    displayName: string
  }) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setBusy(true)
    setError(null)

    try {
      onUploaded(await uploadProjectFile({ projectId, file }))
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message
          ? caught.message
          : t('notebook.modelFieldInput.uploadFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
      <UploadFileButton upload={{ busy, onFile: upload }} replace={false} />
      {error ? (
        <span role="alert" className="text-label text-danger-text">
          {error}
        </span>
      ) : null}
    </div>
  )
}

function CanonicalWorkspaceRecords() {
  const {
    canWrite,
    picker,
    search,
    projectId,
    setQuery,
    recordLabelsRef,
    link,
    setPicker,
    createOpen,
    modelKey,
    create,
    setCreateOpen,
    title,
    setTitle,
    fields,
    custom,
    setCustom,
  } = useCanonicalWorkspace()

  return (
    <>
      {canWrite && picker && picker.modelKey ? (
        <div className="max-h-[45%] shrink-0 overflow-y-auto border-t">
          {picker.modelKey === FILE_MODEL_KEY && projectId ? (
            <SheetCellFileUpload
              projectId={projectId}
              onUploaded={(uploaded) => {
                recordLabelsRef.current[uploaded.fileRecordId] = {
                  identifier: uploaded.identifier,
                  title: uploaded.displayName,
                }

                if (picker.cell) picker.editor?.commit(uploaded.fileRecordId)
                else link.mutate(uploaded.fileRecordId)

                setPicker(null)
              }}
            />
          ) : null}
          <SheetRecordPicker
            modelKey={picker.modelKey}
            results={sheetRecordSearchHitsAsNotebookRecords(
              search.data ?? [],
              projectId ?? '',
            )}
            loading={search.isLoading}
            error={search.error}
            onSearch={setQuery}
            onSelect={(result) => {
              recordLabelsRef.current[result.id] = {
                identifier: result.identifier,
                title: result.title,
              }

              if (picker.cell) {
                picker.editor?.commit(result.id)
              } else {
                link.mutate(result.id)
              }

              setPicker(null)
            }}
          />
        </div>
      ) : null}
      {canWrite && createOpen && modelKey ? (
        <form
          className="space-y-2 border-t px-3 py-2"
          onSubmit={(event) => {
            event.preventDefault()
            create.mutate()
            setCreateOpen(false)
          }}
        >
          <label>
            {t('notebook.canonicalSheetWorkspace.name')}
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          {(fields.data ?? [])
            .filter((field) => field.lifecycle === 'active')
            .map((field) => (
              <ModelFieldInput
                key={field.id}
                definition={field}
                projectId={projectId}
                value={custom[field.fieldName] ?? ''}
                onChange={(value) =>
                  setCustom((current) => ({
                    ...current,
                    [field.fieldName]: value,
                  }))
                }
              />
            ))}
          <Button type="submit">
            {t('notebook.canonicalSheetWorkspace.createAndLink')}
          </Button>
        </form>
      ) : null}
    </>
  )
}

function editWhere(input: {
  columnOrigin: 'bound' | 'local' | 'calculation'
  provenance: SheetProvenance
  canWrite: boolean
  editable: boolean
  nextRevision?: number
  sourceLabel?: string
}): string {
  if (input.columnOrigin === 'calculation')
    return t('notebook.sheetEditLine.calculation')

  if (!input.canWrite) return t('notebook.sheetEditLine.viewOnly')

  if (input.columnOrigin === 'local')
    return input.nextRevision === undefined
      ? t('notebook.sheetEditLine.localNext')
      : t('notebook.sheetEditLine.local', { revision: input.nextRevision })

  if (input.provenance?.kind !== 'present')
    return t('notebook.sheetEditLine.unmatched')

  if (input.provenance.provenance.sourceKind === 'record')
    return input.editable
      ? t('notebook.sheetEditLine.record')
      : t('notebook.sheetEditLine.recordReadOnly')

  const dataset = input.sourceLabel ?? t('notebook.sheetEditLine.theDataset')

  return input.editable
    ? t('notebook.sheetEditLine.dataset', { dataset })
    : t('notebook.sheetEditLine.datasetReadOnly', { dataset })
}

type SheetProvenance =
  | { kind: 'present'; provenance: BoundColumnProvenance }
  | { kind: 'unmatched'; provenance: unknown }
  | null

export function SheetProvenanceLine({
  columnLabel,
  columnOrigin,
  provenance,
  rowNumber,
  canWrite = true,
  editable = true,
  nextRevision,
  sourceLabel,
}: {
  columnLabel: string
  columnOrigin: 'bound' | 'local' | 'calculation'
  provenance: SheetProvenance

  rowNumber?: number
  canWrite?: boolean
  editable?: boolean

  nextRevision?: number

  sourceLabel?: string
}) {
  const source = provenance?.kind === 'present' ? provenance.provenance : null

  return (
    <p role="status" className="tx-el">
      <Icon name="edit" size={12} />
      <span className="w">
        {rowNumber === undefined
          ? columnLabel
          : t('notebook.sheetEditLine.cell', {
              row: rowNumber,
              column: columnLabel,
            })}
      </span>
      <span>
        {editWhere({
          columnOrigin,
          provenance,
          canWrite,
          editable,
          nextRevision,
          sourceLabel,
        })}
      </span>
      {source?.sourceKind === 'dataset' ? (
        <ObjectLink kind="dataset" id={source.sourceDatasetId}>
          {t('notebook.sheetEditLine.openDataset')}
        </ObjectLink>
      ) : null}
      {source?.sourceKind === 'record' ? (
        <Link
          className="underline underline-offset-2 hover:text-fg"
          to="/records/$recordId"
          params={{ recordId: source.sourceRecordId }}
        >
          {t('notebook.sheetEditLine.openRecord')}
        </Link>
      ) : null}
    </p>
  )
}

export function ComposedSheetWorkspace({
  instanceId,
  projectId,
  readOnly = false,
}: {
  instanceId: string
  projectId: string | null
  readOnly?: boolean
}) {
  return (
    <CanonicalSheetWorkspace
      instanceId={instanceId}
      projectId={projectId}
      readOnly={readOnly}
    />
  )
}
