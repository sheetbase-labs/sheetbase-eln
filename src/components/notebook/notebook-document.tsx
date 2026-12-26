import { useRecordUnderReview } from './record-actions'
import { usePluginBlockMenu } from '#/components/extensions/plugin-places'
import { t } from '#/copy'
import {
  usePaneContext,
  usePaneReadOnly,
} from '#/components/workspace/workspace-navigation'
import * as React from 'react'
import { z } from 'zod'

import { QueryClientContext } from '@tanstack/react-query'

import { cn } from '#/lib/utils'
import { parseNotebookBlockPayload } from '#/lib/notebook-data'
import type {
  NotebookBlock as NotebookBlockData,
  NotebookRecord,
} from '#/lib/notebook-data'
import type { ActionBlockContext } from '#/lib/notebook-action-blocks'
import { NotebookAiProvider } from './notebook-ai-context'
import { plateRunBlockHasRun } from './plate-run-block-data'
import { recordDestination } from '#/lib/navigation'
import {
  CALCULATOR_PICKER_TYPE,
  isEditableBlockType,
} from '#/lib/blocks/registry'
import {
  isEmptyRichText,
  isRichTextPayload,
  richTextToPlainText,
} from '#/lib/blocks'
import {
  joinProsePayloads,
  proseBackspaceAction,
  proseRunMembers,
} from '#/lib/notebook-prose-runs'
import { Button } from '#/components/ui/button'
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
import { EmptyState } from '#/components/ui/empty-state'
import {
  NotebookBlockHandle,
  NotebookBlockList,
  NotebookBlockRow,
} from './notebook-block-reorder'
import type { NotebookBlockProps, NotebookBlockState } from './notebook-block'
import { moveTargetIndex, neighboursForTarget } from './block-reorder-targets'
import { BlockPreview } from './block-preview'
import type { MakeSheetRequest } from './make-sheet-from-file'
import { BlockEditor } from './block-editor'
import type { AutosaveStatus, SaveResult } from './block-editor'
import { isCanonicalSheetBlock } from '#/lib/sheet-block'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'
import type { SheetCellSelection } from '#/components/sheet/canonical-sheet-workspace'
import {
  collapsedSectionBlockIds,
  collapsedSectionNodeIndexes,
  notebookOutline,
  notebookSectionSpans,
  sectionHiddenCounts,
} from '#/lib/notebook-outline'
import { BenchCalculatorDialog } from '#/components/calculators/bench-calculator-dialog'
import type { CalculatorInsert } from '#/components/calculators/bench-calculator-dialog'
import { AddBlockControl, PLUGIN_BLOCK_PREFIX } from './add-block-menu'
import { HelpText } from '#/components/ui/help-text'
import { NotebookSheetBlock } from './notebook-sheet-block'
import {
  NotebookSignedSection,
  NotebookViewerActions,
} from './notebook-viewer-actions'
import { ScientificWorkbookProvider } from './scientific-workbook-provider'
import { LiveBlockComments } from '#/components/notebook/live-block-comments'
import { GateDialog, useGates } from '#/components/notebook/gates'
import type { GateDraft } from '#/components/notebook/gates'
import { hasCapability } from '#/lib/capability'
import { PresenceSync } from '#/components/collaboration/use-set-presence'
import { BlockCoEditBadge } from '#/components/collaboration/presence-co-editing'
import {
  useRegisterShortcuts,
  useShortcutScope,
} from '#/components/shortcuts/shortcut-provider'
import { notebookShortcuts } from '#/lib/shortcut-scopes'
import { holdTypeAhead } from '#/components/notebook/type-ahead-hold'
import { blockTypeLabel } from './block-labels'
import { Card } from '#/components/ui/card'

export type { AutosaveStatus, SaveResult } from './block-editor'

export interface NotebookDocumentProps {
  record: NotebookRecord
  blocks: NotebookBlockData[]

  onSaveBlock: (
    block: NotebookBlockData,
    payload: NotebookBlockData['payload'],
  ) => Promise<SaveResult<NotebookBlockData['payload']>>

  offline?: boolean

  onUnsavedWorkChange?: (hasUnsavedWork: boolean) => void

  onInsertBlock: (
    type: string,
    afterBlockId?: string,
    options?: {
      datasetSchemaId?: string
      payload?: NotebookBlockData['payload']
    },
  ) => Promise<string | undefined>

  onPinProtocol?: (
    block: NotebookBlockData,
    protocolRecordId: string,
  ) => Promise<void>

  onAttachFile?: (block: NotebookBlockData, file: File) => Promise<void>

  onMakeSheet?: (
    block: NotebookBlockData,
    request: MakeSheetRequest,
  ) => Promise<void>

  onFreezeChart?: (block: NotebookBlockData) => Promise<void>

  onFreezeAnalysis?: (block: NotebookBlockData) => Promise<void>

  onUnfreezeAnalysis?: (block: NotebookBlockData) => Promise<void>

  onUnfreezeChart?: (block: NotebookBlockData) => Promise<void>

  onDuplicateBlock: (block: NotebookBlockData) => Promise<string | undefined>

  onDeleteBlock: (block: NotebookBlockData) => Promise<void>

  onUndoDelete?: (
    type: string,
    payload: NotebookBlockData['payload'],
    destination: {
      afterBlockId: string | null
      beforeBlockId: string | null
    },
  ) => Promise<{ id: string } | undefined>

  onMoveBlock?: (
    block: NotebookBlockData,
    destination: {
      afterBlockId: string | null
      beforeBlockId: string | null
    },
  ) => Promise<void>

  onReplaceBlock?: (
    block: NotebookBlockData,
    type: string,
    options?: {
      datasetSchemaId?: string
      payload?: NotebookBlockData['payload']
    },
  ) => Promise<string | undefined>
  readOnly?: boolean

  partLocked?: boolean

  collapsedSections?: ReadonlySet<string>

  onToggleSection?: (anchorId: string) => void
  frozenSheetEvidence?: Map<string, FrozenSheetEvidence>

  onCellSelectionChange?: (selection: SheetCellSelection | null) => void

  collaborationWorkspaceId?: string

  collaborationRole?: string

  actionBlockContext?: ActionBlockContext

  initialBlockHash?: string

  onBlockHashChange?: (hash: string) => void

  renderBlock?: (block: NotebookBlockData) => React.ReactNode | null

  /** Items at the end of a block's menu, for a block the page draws itself. */
  blockMenu?: (block: NotebookBlockData) => React.ReactNode

  /** For a block whose title is typed over where it stands. */
  onRenameBlock?: (block: NotebookBlockData, title: string) => void

  /** What an empty document says, when it is not a notebook. */
  emptyText?: { title: string; description: string }
  className?: string
}

export function NotebookDocument(props: NotebookDocumentProps) {
  return (
    <ScientificWorkbookProvider>
      <NotebookAiProvider
        value={{
          recordId: props.record.id,
          title: props.record.title,
          deepLink: recordDestination(props.record.kind, props.record.id),
          blocks: props.blocks,
        }}
      >
        <NotebookDocumentContent {...props} />
      </NotebookAiProvider>
    </ScientificWorkbookProvider>
  )
}

const NOTE02_EMPTY_COLLAPSED_SECTIONS: ReadonlySet<string> = new Set<string>()

const SCROLL_TICK_MS = 120
const SETTLED_TICKS = 4
const SCROLL_GIVE_UP_MS = 6000

function useNotebookDocument({
  record,
  blocks,
  onSaveBlock,
  onUnsavedWorkChange,
  onInsertBlock,
  onDuplicateBlock,
  onDeleteBlock,
  onUndoDelete,
  onMoveBlock,
  onReplaceBlock,
  readOnly,
  partLocked = false,
  initialBlockHash = '',
  onBlockHashChange,

  collapsedSections,
  onToggleSection,
}: NotebookDocumentProps) {
  const documentRef = React.useRef<HTMLDivElement>(null)
  const enterAtEndPendingRef = React.useRef(false)
  const emptyStartRef = React.useRef<HTMLButtonElement>(null)
  const selectionHashRef = React.useRef<string | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [activeId, setActiveId] = React.useState<string | null>(null)
  const [selectionBlocks, setSelectionBlocks] = React.useState(blocks)

  if (selectionBlocks !== blocks) {
    setSelectionBlocks(blocks)

    if (
      selectedId &&
      selectionBlocks.some((block) => block.id === selectedId) &&
      !blocks.some((block) => block.id === selectedId)
    ) {
      setSelectedId(null)
      setActiveId(null)
    }
  }

  const committedSelectionRef = React.useRef<string | null>(null)

  const [caretHint, setCaretHint] = React.useState<{
    blockId: string
    to: 'start' | 'end'
  } | null>(null)

  const [errorById, setErrorById] = React.useState<Record<string, string>>({})

  const [confirmDelete, setConfirmDelete] =
    React.useState<NotebookBlockData | null>(null)

  const [pendingDelete, setPendingDelete] = React.useState(false)

  const [undo, setUndo] = React.useState<{
    type: string
    payload: NotebookBlockData['payload']
    afterBlockId: string | null
    beforeBlockId: string | null
    label: string

    message?: string

    restorePayload?: { blockId: string; payload: NotebookBlockData['payload'] }
  } | null>(null)

  const [optimisticOrder, setOptimisticOrder] = React.useState<string[] | null>(
    null,
  )

  const [movingId, setMovingId] = React.useState<string | null>(null)
  const [draggingId, setDraggingId] = React.useState<string | null>(null)

  const [moveError, setMoveError] = React.useState<{
    blockId: string
    message: string
    stale: boolean
  } | null>(null)

  const [unsavedBlockIds, setUnsavedBlockIds] = React.useState<Set<string>>(
    new Set(),
  )

  const statusByIdRef = React.useRef<Map<string, AutosaveStatus>>(new Map())

  const handleStatusChange = React.useCallback(
    (blockId: string, status: AutosaveStatus) => {
      const map = statusByIdRef.current

      if (status === 'clean') {
        map.delete(blockId)
      } else {
        map.set(blockId, status)
      }

      const next = new Set(map.keys())
      setUnsavedBlockIds((prev) => {
        if (prev.size === next.size && [...prev].every((id) => next.has(id))) {
          return prev
        }

        return next
      })
    },
    [],
  )

  const updateBlockHash = React.useCallback(
    (blockId: string | null) => {
      const hash = blockId ? `block-${blockId}` : ''
      selectionHashRef.current = hash
      onBlockHashChange?.(hash)
    },
    [onBlockHashChange],
  )

  React.useLayoutEffect(() => {
    const currentIds = new Set(blocks.map((block) => block.id))
    const map = statusByIdRef.current
    let changed = false

    for (const id of map.keys()) {
      if (!currentIds.has(id)) {
        map.delete(id)
        changed = true
      }
    }

    if (changed) setUnsavedBlockIds(new Set(map.keys()))

    const previousSelection = committedSelectionRef.current
    committedSelectionRef.current = selectedId

    if (
      previousSelection &&
      selectedId === null &&
      !currentIds.has(previousSelection) &&
      selectionHashRef.current !== ''
    ) {
      updateBlockHash(null)
    }
  }, [blocks, selectedId, updateBlockHash])

  const hasUnsavedWork = unsavedBlockIds.size > 0
  const unsavedWorkChangeRef = React.useRef(onUnsavedWorkChange)

  React.useEffect(() => {
    unsavedWorkChangeRef.current = onUnsavedWorkChange
  }, [onUnsavedWorkChange])

  React.useLayoutEffect(() => {
    unsavedWorkChangeRef.current?.(hasUnsavedWork)
  }, [hasUnsavedWork])

  React.useEffect(() => {
    if (!hasUnsavedWork) return

    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }

    window.addEventListener('beforeunload', handler)

    return () => window.removeEventListener('beforeunload', handler)
  }, [hasUnsavedWork])

  React.useEffect(() => {
    const hash = initialBlockHash
    const fromSelection = selectionHashRef.current === hash
    selectionHashRef.current = null

    if (fromSelection || !hash.startsWith('block-')) return

    let settled = 0
    let scrolledOnce = false

    const bringIntoView = () => {
      const el = documentRef.current?.querySelector<HTMLElement>(
        `[id="${hash}"]`,
      )

      if (!el) return

      const { top } = el.getBoundingClientRect()

      if (scrolledOnce && top >= 0 && top < window.innerHeight * 0.6) {
        settled += 1

        if (settled >= SETTLED_TICKS) window.clearInterval(timer)

        return
      }

      settled = 0
      scrolledOnce = true
      el.scrollIntoView({ block: 'start' })
    }

    const timer = window.setInterval(bringIntoView, SCROLL_TICK_MS)

    bringIntoView()

    const stop = window.setTimeout(
      () => window.clearInterval(timer),
      SCROLL_GIVE_UP_MS,
    )

    return () => {
      window.clearInterval(timer)
      window.clearTimeout(stop)
    }
  }, [initialBlockHash])

  function selectBlock(block: NotebookBlockData) {
    setSelectedId(block.id)
    updateBlockHash(block.id)
  }

  const gates = useGates()

  const [gateTarget, setGateTarget] = React.useState<{
    afterBlockId?: string
    replace?: NotebookBlockData
  } | null>(null)

  async function handleGateInsert(draft: GateDraft) {
    const target = gateTarget

    if (!target) return

    const payload = parseNotebookBlockPayload({
      mode: draft.mode,
      conditions: draft.conditions,
    })

    if (draft.label.trim()) payload.label = draft.label.trim()

    try {
      const newId =
        target.replace && onReplaceBlock
          ? await onReplaceBlock(target.replace, 'gate', { payload })
          : await onInsertBlock('gate', target.afterBlockId, { payload })

      if (newId) selectAndFocus(newId)
      setUndo(null)
      setGateTarget(null)
    } catch (err) {
      setGateTarget(null)
      setErrorById((prev) => ({
        ...prev,
        __insert:
          err instanceof Error
            ? err.message
            : t('notebook.notebookDocument.couldNotInsertThe'),
      }))
    }
  }

  const [calculatorTarget, setCalculatorTarget] = React.useState<{
    afterBlockId?: string
    replace?: NotebookBlockData
  } | null>(null)

  async function handleCalculatorInsert(insert: CalculatorInsert) {
    const target = calculatorTarget

    if (!target) return
    const payload = { ...insert }

    if (target.replace && onReplaceBlock) {
      try {
        const newId = await onReplaceBlock(target.replace, 'metric', {
          payload,
        })

        if (newId) selectAndFocus(newId)
        setUndo(null)
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : t('notebook.notebookDocument.couldNotInsertThe')

        setErrorById((prev) => ({ ...prev, __insert: message }))
      }

      return
    }

    await handleInsert('metric', target.afterBlockId, { payload })
  }

  async function handleInsert(
    type: string,
    afterBlockId?: string,
    options?: { payload?: NotebookBlockData['payload'] },
  ) {
    if (type === CALCULATOR_PICKER_TYPE) {
      setCalculatorTarget({ afterBlockId })

      return undefined
    }

    if (type === 'gate') {
      setGateTarget({ afterBlockId })

      return undefined
    }

    if (type.startsWith(PLUGIN_BLOCK_PREFIX)) {
      const [plugin, block] = type.slice(PLUGIN_BLOCK_PREFIX.length).split('/')

      return handleInsert('plugin', afterBlockId, {
        payload: { plugin, block },
      })
    }

    try {
      const newId = options
        ? await onInsertBlock(type, afterBlockId, options)
        : await onInsertBlock(type, afterBlockId)

      if (newId) selectAndFocus(newId)
      setUndo(null)

      return newId
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotInsertThe')

      setErrorById((prev) => ({ ...prev, __insert: message }))

      return undefined
    }
  }

  async function handleDuplicate(block: NotebookBlockData) {
    try {
      const duplicateId = await onDuplicateBlock(block)

      if (duplicateId) selectAndFocus(duplicateId)
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotDuplicateThe')

      setErrorById((prev) => ({ ...prev, [block.id]: message }))
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return
    const index = orderedIds.indexOf(confirmDelete.id)
    const afterBlockId = index > 0 ? (orderedIds[index - 1] ?? null) : null

    const beforeBlockId =
      index >= 0 && index < orderedIds.length - 1
        ? (orderedIds[index + 1] ?? null)
        : null

    const focusAfterDelete = beforeBlockId ?? afterBlockId
    setPendingDelete(true)

    try {
      await onDeleteBlock(confirmDelete)
      setUndo({
        type: confirmDelete.type,
        payload: confirmDelete.payload,
        afterBlockId,
        beforeBlockId,
        label: t('notebook.notebookDocument.blockNamed', {
          label: confirmDelete.type,
        }),
      })
      setConfirmDelete(null)

      if (focusAfterDelete) {
        selectAndFocus(focusAfterDelete)
      } else {
        setSelectedId(null)
        setActiveId(null)
        updateBlockHash(null)
        focusEmptyNotebook()
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotDeleteThe')

      setErrorById((prev) => ({ ...prev, [confirmDelete.id]: message }))
    } finally {
      setPendingDelete(false)
    }
  }

  async function handleUndo() {
    if (!undo || !onUndoDelete) return

    try {
      if (undo.restorePayload) {
        const target = blockById.get(undo.restorePayload.blockId)

        if (target) {
          const restored = await onSaveBlock(
            target,
            undo.restorePayload.payload,
          )

          if (!restored.ok) {
            setUndo(null)

            return
          }
        }
      }

      const result = await onUndoDelete(undo.type, undo.payload, {
        afterBlockId: undo.afterBlockId,
        beforeBlockId: undo.beforeBlockId,
      })

      if (!result) {
        setUndo(null)

        return
      }

      setUndo(null)
      selectAndFocus(result.id)
    } catch {
      setUndo(null)
    }
  }

  const paneReadOnly = usePaneReadOnly()
  const { makePrimary, editingPane } = usePaneContext()
  const isReadOnly = readOnly || paneReadOnly || record.archivedAt !== null

  const isSigned = record.lockedAt !== null

  const underReview = useRecordUnderReview()

  // While it is under review the page's own line says why it is read-only.
  const viewerActions =
    isReadOnly &&
    !underReview &&
    record.archivedAt === null &&
    !isSigned &&
    !partLocked

  const hasQueryClient = React.useContext(QueryClientContext) !== undefined

  const committedInsert = React.useRef(handleInsert)
  React.useLayoutEffect(() => {
    committedInsert.current = handleInsert
  })
  useShortcutScope('notebook')
  useRegisterShortcuts(
    React.useMemo(() => {
      const selectedBlock = () =>
        (documentRef.current?.contains(document.activeElement)
          ? document.activeElement?.closest('[id^="block-"]')
          : null) ??
        (selectedId
          ? documentRef.current?.querySelector(`[id="block-${selectedId}"]`)
          : null)

      const commentButton = () =>
        selectedBlock()?.querySelector<HTMLButtonElement>(
          '[data-sheet-comment-selection]:not(:disabled)',
        ) ??
        selectedBlock()?.querySelector<HTMLButtonElement>(
          '[aria-label^="Comments on this block"]:not(:disabled)',
        )

      return notebookShortcuts({
        insertBlock: !isReadOnly
          ? () => {
              void committedInsert.current('rich_text', selectedId ?? undefined)
            }
          : undefined,
        commentSelection: () => commentButton()?.click(),
      }).map((definition) => ({
        ...definition,
        when: (event: KeyboardEvent) =>
          definition.id === 'notebook-comment-selection'
            ? Boolean(commentButton()) &&
              !(
                event.target instanceof HTMLElement &&
                event.target.closest('[role="grid"]')
              )
            : !(
                event.target instanceof HTMLElement &&
                event.target.closest('[role="grid"]')
              ),
      }))
    }, [isReadOnly, selectedId]),
  )

  const sectionCollapsed = collapsedSections ?? NOTE02_EMPTY_COLLAPSED_SECTIONS
  const outlineEntries = React.useMemo(() => notebookOutline(blocks), [blocks])

  const sectionSpans = React.useMemo(
    () => notebookSectionSpans(blocks),
    [blocks],
  )

  const hiddenBlockIds = React.useMemo(
    () => collapsedSectionBlockIds(sectionSpans, sectionCollapsed),
    [sectionSpans, sectionCollapsed],
  )

  const hiddenNodeIndexesByBlockId = React.useMemo(
    () => collapsedSectionNodeIndexes(sectionSpans, sectionCollapsed),
    [sectionSpans, sectionCollapsed],
  )

  const hiddenCounts = React.useMemo(
    () => sectionHiddenCounts(sectionSpans, sectionCollapsed),
    [sectionSpans, sectionCollapsed],
  )

  const collapsedAnchorByBlockId = React.useMemo(() => {
    const map = new Map<string, string>()

    if (!onToggleSection) return map

    const byAnchor = new Map(
      outlineEntries.map((entry) => [entry.anchorId, entry]),
    )

    for (const anchor of sectionCollapsed) {
      const entry = byAnchor.get(anchor)

      if (entry) map.set(entry.blockId, anchor)
    }

    return map
  }, [onToggleSection, outlineEntries, sectionCollapsed])

  const orderedIds = React.useMemo(() => {
    if (!optimisticOrder) return blocks.map((b) => b.id)

    return optimisticOrder
  }, [blocks, optimisticOrder])

  const blockById = React.useMemo(() => {
    const map = new Map<string, NotebookBlockData>()

    for (const b of blocks) map.set(b.id, b)

    return map
  }, [blocks])

  const canMove = !isReadOnly && !!onMoveBlock && blocks.length > 1

  function moveByOne(block: NotebookBlockData, direction: 'up' | 'down') {
    if (!canMove) return
    const target = moveTargetIndex(orderedIds, block.id, direction)

    if (target === null) return
    void performMove(block, target)
  }

  const proseRuns = React.useMemo(
    () =>
      proseRunMembers(
        orderedIds.map((id) => ({
          id,
          type: blockById.get(id)?.type ?? '',
        })),
      ),
    [orderedIds, blockById],
  )

  function focusBlockAnchor(blockId: string) {
    requestAnimationFrame(() => {
      const el = documentRef.current?.querySelector<HTMLElement>(
        `[id="block-${blockId}"]`,
      )

      if (!el) return

      if (el.contains(document.activeElement)) {
        el.scrollIntoView({ block: 'nearest' })

        return
      }

      el.focus()
    })
  }

  function focusEmptyNotebook() {
    requestAnimationFrame(() => {
      emptyStartRef.current?.focus()
    })
  }

  async function performMove(block: NotebookBlockData, targetIndex: number) {
    if (!onMoveBlock) return
    const baseline = orderedIds
    const destination = neighboursForTarget(baseline, block.id, targetIndex)

    const currentIdx = baseline.indexOf(block.id)

    if (
      currentIdx >= 0 &&
      destination.afterBlockId ===
        (currentIdx > 0 ? (baseline[currentIdx - 1] ?? null) : null) &&
      destination.beforeBlockId ===
        (currentIdx < baseline.length - 1
          ? (baseline[currentIdx + 1] ?? null)
          : null)
    ) {
      return
    }

    const without = baseline.filter((id) => id !== block.id)
    const clamped = Math.max(0, Math.min(targetIndex, without.length))
    const nextOrder = [...without]
    nextOrder.splice(clamped, 0, block.id)
    setOptimisticOrder(nextOrder)
    setMovingId(block.id)
    setMoveError(null)

    try {
      await onMoveBlock(block, destination)

      setOptimisticOrder(null)
    } catch (err) {
      setOptimisticOrder(null)

      const stale =
        err instanceof Error && /stale|version|changed/i.test(err.message)

      const message = stale
        ? t('notebook.notebookDocument.theNotebookChangedElsewhere')
        : err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotMoveThe')

      setMoveError({ blockId: block.id, message, stale })
    } finally {
      setMovingId(null)

      setSelectedId(block.id)
      focusBlockAnchor(block.id)
    }
  }

  function selectAndFocus(blockId: string) {
    setSelectedId(blockId)
    setActiveId(blockId)
    updateBlockHash(blockId)
    requestAnimationFrame(() => {
      const el = documentRef.current?.querySelector<HTMLElement>(
        `[id="block-${blockId}"]`,
      )

      if (el?.contains(document.activeElement)) return

      el?.focus()
    })
  }

  async function handleSlashCommand(block: NotebookBlockData, type: string) {
    if (type === 'rich_text') return

    if (type === CALCULATOR_PICKER_TYPE) {
      setCalculatorTarget({ afterBlockId: block.id, replace: block })

      return
    }

    if (type === 'gate') {
      setGateTarget({ afterBlockId: block.id, replace: block })

      return
    }

    let kind = type
    let options: { payload: NotebookBlockData['payload'] } | undefined

    if (type.startsWith(PLUGIN_BLOCK_PREFIX)) {
      const [plugin, pluginBlock] = type
        .slice(PLUGIN_BLOCK_PREFIX.length)
        .split('/')

      kind = 'plugin'
      options = { payload: { plugin, block: pluginBlock } }
    }

    try {
      const newId = onReplaceBlock
        ? options
          ? await onReplaceBlock(block, kind, options)
          : await onReplaceBlock(block, kind)
        : options
          ? await onInsertBlock(kind, block.id, options)
          : await onInsertBlock(kind, block.id)

      if (newId) selectAndFocus(newId)
      setUndo(null)
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotInsertThe')

      setErrorById((prev) => ({ ...prev, __insert: message }))
    }
  }

  async function handleEnterAtEnd(block: NotebookBlockData) {
    if (enterAtEndPendingRef.current) return
    enterAtEndPendingRef.current = true

    const root = documentRef.current
    const hold = root ? holdTypeAhead(root) : null
    let newId: string | undefined

    try {
      newId = await onInsertBlock('rich_text', block.id)

      if (newId) selectAndFocus(newId)
      setUndo(null)
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotCreateA')

      setErrorById((prev) => ({ ...prev, [block.id]: message }))
    } finally {
      enterAtEndPendingRef.current = false

      void hold?.release(
        newId
          ? () =>
              documentRef.current?.querySelector<HTMLElement>(
                `[id="block-${newId}"]`,
              ) ?? null
          : null,
      )
    }
  }

  async function handleBackspaceAtStart(block: NotebookBlockData) {
    const idx = orderedIds.indexOf(block.id)
    const prevId = idx > 0 ? orderedIds[idx - 1] : null

    const nextId =
      idx >= 0 && idx < orderedIds.length - 1 ? orderedIds[idx + 1] : null

    const previous = prevId ? blockById.get(prevId) : null

    const currentIsEmpty =
      block.type === 'rich_text' &&
      isRichTextPayload(block.payload) &&
      richTextToPlainText(block.payload).trim() === ''

    const joined =
      previous && !currentIsEmpty
        ? joinProsePayloads(previous.payload, block.payload)
        : null

    const action = proseBackspaceAction({ currentIsEmpty, joined })

    if (action === 'join' && previous && joined) {
      const previousPayload = previous.payload
      let saved = false

      try {
        saved = (await onSaveBlock(previous, parseNotebookBlockPayload(joined)))
          .ok
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : t('notebook.notebookDocument.couldNotJoinThe')

        setErrorById((prev) => ({ ...prev, [block.id]: message }))

        return
      }

      if (!saved) {
        setErrorById((prev) => ({
          ...prev,
          [previous.id]: t('notebook.notebookDocument.couldNotJoinThe2'),
        }))

        return
      }

      try {
        await onDeleteBlock(block)
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : t('notebook.notebookDocument.theParagraphsWereJoined')

        setErrorById((prev) => ({ ...prev, [block.id]: message }))
        selectAndFocus(previous.id)

        return
      }

      setUndo({
        type: block.type,
        payload: block.payload,
        afterBlockId: prevId,
        beforeBlockId: nextId,
        label: t('notebook.notebookDocument.blockNamed', { label: block.type }),
        message: t('notebook.notebookDocument.message'),
        restorePayload: { blockId: previous.id, payload: previousPayload },
      })
      selectAndFocus(previous.id)

      return
    }

    if (action === 'none') {
      return
    }

    const focusAfterDelete = prevId ?? nextId

    try {
      await onDeleteBlock(block)
      setUndo({
        type: block.type,
        payload: block.payload,
        afterBlockId: prevId,
        beforeBlockId: nextId,
        label: t('notebook.notebookDocument.blockNamed', { label: block.type }),
      })

      if (focusAfterDelete) {
        selectAndFocus(focusAfterDelete)
      } else {
        setSelectedId(null)
        setActiveId(null)
        updateBlockHash(null)
        focusEmptyNotebook()
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('notebook.notebookDocument.couldNotDeleteThe')

      setErrorById((prev) => ({ ...prev, [block.id]: message }))
    }
  }

  function handleArrowUpFromStart(block: NotebookBlockData) {
    const idx = orderedIds.indexOf(block.id)

    if (idx <= 0) return
    const target = orderedIds[idx - 1]
    setCaretHint({ blockId: target, to: 'end' })
    selectAndFocus(target)
  }

  function handleArrowDownFromEnd(block: NotebookBlockData) {
    const idx = orderedIds.indexOf(block.id)

    if (idx < 0 || idx >= orderedIds.length - 1) return
    const target = orderedIds[idx + 1]
    setCaretHint({ blockId: target, to: 'start' })
    selectAndFocus(target)
  }

  function handleRowKeyDown(
    e: React.KeyboardEvent<HTMLDivElement>,
    block: NotebookBlockData,
  ) {
    const idx = orderedIds.indexOf(block.id)

    if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp') {
      e.preventDefault()
      const previousId = idx > 0 ? orderedIds[idx - 1] : null

      if (previousId) selectAndFocus(previousId)

      return
    }

    if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowDown') {
      e.preventDefault()
      const nextId = idx >= 0 ? orderedIds[idx + 1] : null

      if (nextId) selectAndFocus(nextId)

      return
    }

    if (e.altKey && e.key === 'Enter' && !isReadOnly) {
      e.preventDefault()
      void handleInsert('rich_text', block.id)

      return
    }

    if (
      (e.ctrlKey || e.metaKey) &&
      e.key === 'Backspace' &&
      e.target === e.currentTarget &&
      !isReadOnly
    ) {
      e.preventDefault()
      setConfirmDelete(block)

      return
    }

    if (!canMove) return

    if (e.altKey && e.key === 'ArrowUp') {
      e.preventDefault()
      moveByOne(block, 'up')
    } else if (e.altKey && e.key === 'ArrowDown') {
      e.preventDefault()
      moveByOne(block, 'down')
    }
  }

  return {
    documentRef,
    emptyStartRef,
    selectedId,
    activeId,
    setActiveId,
    selectBlock,
    caretHint,
    setCaretHint,
    unsavedBlockIds,
    handleStatusChange,
    viewerActions,
    paneReadOnly,
    editingPane,
    makePrimary,
    hasQueryClient,
    isReadOnly,
    isSigned,
    orderedIds,
    blockById,
    proseRuns,
    gates,
    canMove,
    draggingId,
    setDraggingId,
    movingId,
    moveError,
    setMoveError,
    performMove,
    moveByOne,
    hiddenBlockIds,
    hiddenNodeIndexesByBlockId,
    collapsedAnchorByBlockId,
    hiddenCounts,
    errorById,
    undo,
    handleInsert,
    handleDuplicate,
    handleUndo,
    handleRowKeyDown,
    handleSlashCommand,
    handleEnterAtEnd,
    handleBackspaceAtStart,
    handleArrowUpFromStart,
    handleArrowDownFromEnd,
    gateTarget,
    setGateTarget,
    handleGateInsert,
    calculatorTarget,
    setCalculatorTarget,
    handleCalculatorInsert,
    confirmDelete,
    setConfirmDelete,
    pendingDelete,
    handleConfirmDelete,
  }
}

function NotebookDocumentContent(props: NotebookDocumentProps) {
  const { record, readOnly, collaborationWorkspaceId, className } = props
  const notebook = useNotebookDocument(props)

  const {
    documentRef,
    emptyStartRef,
    selectedId,
    viewerActions,
    paneReadOnly,
    editingPane,
    makePrimary,
    hasQueryClient,
    isReadOnly,
    orderedIds,
    blockById,
    setDraggingId,
    setMoveError,
    performMove,
    handleInsert,
  } = notebook

  return (
    <div ref={documentRef} className={cn('pt-2', className)}>
      {/* COLLAB-01: broadcast which block I am editing. Awareness only —
          this never gates or locks editing for anyone. PresenceSync is
          null until the enclosing CollaborationRoom has mounted. */}
      <PresenceSync
        activeBlockId={selectedId}
        mode={selectedId ? 'editing' : 'viewing'}
      />
      {viewerActions ? (
        <NotebookViewerActions
          referenceCopy={paneReadOnly && !readOnly}
          editingPane={editingPane}
          onEditHere={makePrimary}
          projectId={record.projectId}
          commentEnabled={hasQueryClient && Boolean(collaborationWorkspaceId)}
          selectedBlockId={selectedId}
          documentRef={documentRef}
        />
      ) : null}
      {orderedIds.length === 0 && !isReadOnly ? (
        <EmptyState
          className="mx-auto my-8 w-full max-w-3xl items-center rounded-lg border border-dashed bg-surface-muted/20 px-6 text-center"
          title={props.emptyText?.title ?? t('notebook.notebookDocument.title')}
          description={
            props.emptyText?.description ??
            t('notebook.notebookDocument.description')
          }
          action={
            <>
              <Button
                ref={emptyStartRef}
                type="button"
                variant="primary"
                onClick={() => void handleInsert('rich_text')}
              >
                {t('notebook.notebookDocument.startWriting')}
              </Button>
              <AddBlockControl
                onInsert={(type) => void handleInsert(type)}
                label={t('notebook.notebookDocument.label')}
                className="sm:w-44"
              />
            </>
          }
        />
      ) : null}
      <NotebookBlockList
        ids={orderedIds}
        onMove={(blockId, targetIndex) => {
          const block = blockById.get(blockId)

          if (block) void performMove(block, targetIndex)
        }}
        onDraggingChange={(draggedId) => {
          setDraggingId(draggedId)

          if (draggedId) setMoveError(null)
        }}
      >
        {orderedIds.map((id, index) => (
          <NotebookDocumentBlockRow
            key={id}
            id={id}
            index={index}
            notebook={notebook}
            options={props}
          />
        ))}
      </NotebookBlockList>
      <NotebookDocumentFooter notebook={notebook} options={props} />
    </div>
  )
}

function NotebookDocumentFooter({
  notebook,
  options,
}: {
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  const { record, onUndoDelete } = options

  const {
    isReadOnly,
    isSigned,
    hasQueryClient,
    orderedIds,
    blockById,
    errorById,
    undo,
    handleInsert,
    handleUndo,
  } = notebook

  return (
    <>
      {errorById.__insert ? (
        <p role="alert" className="text-caption text-danger-text">
          {errorById.__insert}
        </p>
      ) : null}

      {!isReadOnly &&
      orderedIds.length > 0 &&
      blockById.get(orderedIds[orderedIds.length - 1] ?? '')?.type !==
        'rich_text' ? (
        <div data-print-hide>
          <Button
            variant="quiet"
            icon="plus"
            onClick={() =>
              void handleInsert('rich_text', orderedIds[orderedIds.length - 1])
            }
          >
            {t('notebook.notebookDocument.addTextBelow')}
          </Button>
        </div>
      ) : null}
      {!isReadOnly && orderedIds.length === 1 ? (
        <p className="text-caption text-fg-muted" data-print-hide>
          <HelpText>{t('notebook.notebookDocument.typeInEmptyText')}</HelpText>
        </p>
      ) : null}
      {undo ? (
        <Card
          padding="sm"
          role="status"
          className="flex items-center gap-3 bg-surface-muted/40 text-caption"
        >
          <span>
            {undo.message ?? t('notebook.notebookDocument.blockDeleted')}
          </span>
          {onUndoDelete ? (
            <button
              type="button"
              onClick={() => void handleUndo()}
              className="font-medium text-primary-text underline"
            >
              {t('notebook.notebookDocument.undo')}
            </button>
          ) : null}
        </Card>
      ) : null}
      {isSigned && hasQueryClient ? (
        <NotebookSignedSection recordId={record.id} />
      ) : null}
      <NotebookDocumentDialogs notebook={notebook} />
    </>
  )
}

function NotebookDocumentDialogs({
  notebook,
}: {
  notebook: ReturnType<typeof useNotebookDocument>
}) {
  const {
    gateTarget,
    gates,
    blockById,
    handleGateInsert,
    setGateTarget,
    calculatorTarget,
    setCalculatorTarget,
    handleCalculatorInsert,
    confirmDelete,
    setConfirmDelete,
    unsavedBlockIds,
    pendingDelete,
    handleConfirmDelete,
  } = notebook

  return (
    <>
      {gateTarget && gates ? (
        <GateDialog
          targets={gates.targetsFor(
            gateTarget.afterBlockId
              ? (blockById.get(gateTarget.afterBlockId)?.order ?? 0) + 0.5
              : undefined,
          )}
          onSave={(draft) => handleGateInsert(draft)}
          onClose={() => setGateTarget(null)}
        />
      ) : null}
      {calculatorTarget ? (
        <BenchCalculatorDialog
          open
          onOpenChange={(open) => {
            if (!open) setCalculatorTarget(null)
          }}
          onInsert={(insert) => void handleCalculatorInsert(insert)}
        />
      ) : null}
      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('notebook.notebookDocument.deleteThisBlock')}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {confirmDelete && unsavedBlockIds.has(confirmDelete.id)
                ? t('notebook.notebookDocument.thisBlockHasEdits')
                : confirmDelete &&
                    confirmDelete.type === 'sheet' &&
                    isCanonicalSheetBlock(confirmDelete.payload)
                  ? t('notebook.notebookDocument.theBlockWillBe')
                  : t('notebook.notebookDocument.theBlockWillBe2')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel disabled={pendingDelete}>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              onClick={() => void handleConfirmDelete()}
              disabled={pendingDelete}
            >
              {pendingDelete
                ? t('notebook.notebookDocument.deleting')
                : t('common.actions.delete')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </>
  )
}

function blockMenuItems(
  block: NotebookBlockData,
  index: number,
  {
    canMove,
    handleInsert,
    handleDuplicate,
    moveByOne,
    orderedIds,
    setConfirmDelete,
  }: ReturnType<typeof useNotebookDocument>,
): NonNullable<NotebookBlockProps['menuItems']> {
  return [
    {
      id: 'insert-below',
      label: t('notebook.notebookDocument.insertTextBelowLabel'),
      onSelect: () => void handleInsert('rich_text', block.id),
      separatorAfter: true,
      movesSelection: true,
    },
    ...(canMove
      ? [
          {
            id: 'move-up',
            label: t('notebook.notebookDocument.moveUpLabel'),
            onSelect: () => moveByOne(block, 'up'),
            disabled: index === 0,
          },
          {
            id: 'move-down',
            label: t('notebook.notebookDocument.moveDownLabel'),
            onSelect: () => moveByOne(block, 'down'),
            disabled: index === orderedIds.length - 1,
            separatorAfter: true,
          },
        ]
      : []),
    {
      id: 'duplicate',
      label: t('common.actions.duplicate'),
      onSelect: () => handleDuplicate(block),
      movesSelection: true,
    },
    {
      id: 'delete',
      label: t('common.actions.delete'),
      onSelect: () => setConfirmDelete(block),
      separatorAfter: true,
    },
  ]
}

function renameOf(
  block: NotebookBlockData,
  title: string,
  isReadOnly: boolean,
  { onRenameBlock }: NotebookDocumentProps,
): ((title: string) => void) | undefined {
  return onRenameBlock && !isReadOnly && title.trim()
    ? (next) => onRenameBlock(block, next)
    : undefined
}

function menuExtraOf(
  block: NotebookBlockData,
  pluginMenu: React.ReactNode,
  isReadOnly: boolean,
  { blockMenu }: NotebookDocumentProps,
): React.ReactNode {
  return blockMenu && !isReadOnly ? (
    <>
      {blockMenu(block)}
      {pluginMenu}
    </>
  ) : (
    pluginMenu
  )
}

function blockStateOf(is: {
  isReadOnly: boolean
  isDragging: boolean
  isEditing: boolean
  isSelected: boolean
}): NotebookBlockState {
  if (is.isReadOnly) return 'read-only'

  if (is.isDragging) return 'dragging'

  if (is.isEditing) return 'editing'

  return is.isSelected ? 'selected' : 'default'
}

function NotebookDocumentBlockRow({
  id,
  index,
  notebook,
  options,
}: {
  id: string
  index: number
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  const {
    selectedId,
    activeId,
    isReadOnly,
    blockById,
    proseRuns,
    canMove,
    draggingId,
  } = notebook

  const block = blockById.get(id)
  const pluginMenu = usePluginBlockMenu(block)

  if (!block) return null
  const editable = isEditableBlockType(block.type) && !isReadOnly
  const isSelected = selectedId === block.id
  const editingSelection = editable && isSelected
  const title = z.string().catch('').parse(block.payload.title)

  const isActive = activeId === block.id
  const isDragging = draggingId === block.id

  const rename = renameOf(block, title, isReadOnly, options)

  const blockState = blockStateOf({
    isReadOnly,
    isDragging,
    isSelected,
    isEditing: isActive && isSelected && (editable || Boolean(rename)),
  })

  const proseRun = proseRuns[block.id]

  return (
    <React.Fragment key={block.id}>
      <NotebookBlockRow
        itemId={block.id}
        enabled={canMove}
        handle={canMove ? <NotebookBlockHandle /> : undefined}
        row={notebookBlockRowAttributes(block, notebook)}
        frame={{
          label: blockLabel(block),
          continuous: !!proseRun,

          toolbarInGutter: block.type === 'sheet',
          title:
            block.type !== 'chart' && block.type !== 'plate_map' && title.trim()
              ? title
              : undefined,
          state: blockState,
          ariaLabel: t('notebook.notebookDocument.blockNamed', {
            label: block.type,
          }),
          onTitleChange: rename,
          menuExtra: menuExtraOf(block, pluginMenu, isReadOnly, options),
          actions: (
            <NotebookDocumentBlockDiscussion
              blockId={block.id}
              active={editingSelection}
              notebook={notebook}
              options={options}
            />
          ),
          menuItems: isReadOnly
            ? undefined
            : blockMenuItems(block, index, notebook),
        }}
      >
        <NotebookDocumentBlockBody
          block={block}
          notebook={notebook}
          options={options}
        />
      </NotebookBlockRow>
      <NotebookDocumentBlockTail
        block={block}
        notebook={notebook}
        onToggleSection={options.onToggleSection}
      />
    </React.Fragment>
  )
}

function NotebookDocumentBlockDiscussion({
  blockId,
  active,
  notebook,
  options,
}: {
  blockId: string
  active: boolean
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  const {
    record,
    collaborationWorkspaceId,
    collaborationRole = 'viewer',
  } = options

  return (
    <>
      <BlockCoEditBadge blockId={blockId} active={active} />
      {notebook.hasQueryClient && collaborationWorkspaceId ? (
        <LiveBlockComments
          workspaceId={collaborationWorkspaceId}
          recordId={record.id}
          blockId={blockId}
          canComment={
            !record.archivedAt &&
            hasCapability(collaborationRole, 'record.create')
          }
        />
      ) : undefined}
    </>
  )
}

function NotebookDocumentBlockTail({
  block,
  notebook,
  onToggleSection,
}: {
  block: NotebookBlockData
  notebook: ReturnType<typeof useNotebookDocument>
  onToggleSection: NotebookDocumentProps['onToggleSection']
}) {
  const {
    isReadOnly,
    moveError,
    proseRuns,
    hiddenBlockIds,
    collapsedAnchorByBlockId,
    hiddenCounts,
    handleInsert,
  } = notebook

  const proseRun = proseRuns[block.id]
  const collapsedHere = collapsedAnchorByBlockId.get(block.id)
  const isHiddenSection = hiddenBlockIds.has(block.id)
  const insideProseRun = Boolean(proseRun && !proseRun.isLast)

  return (
    <>
      {moveError && moveError.blockId === block.id ? (
        <p
          role="alert"
          className="mt-1 px-1 text-caption text-danger-text"
          data-move-error={moveError.stale ? 'stale' : 'generic'}
        >
          {moveError.message}
        </p>
      ) : null}
      {/* Every block carries the insert affordance, including the
                last: hovering below the end of the document is how a block is
                appended, with no button parked under the work. */}
      {!isReadOnly ? (
        <div
          className={cn(
            'group/insert relative',

            insideProseRun ? 'h-0' : 'flex h-4 items-center justify-center',
          )}
          data-insertion-gap={`after-${block.id}`}
          data-prose-run-seam={insideProseRun ? '' : undefined}
          data-print-hide
        >
          <div
            className={cn(
              insideProseRun
                ? 'absolute inset-x-0 -top-2 flex h-4 items-center justify-center pointer-coarse:pointer-events-none'
                : 'contents',
            )}
          >
            <div className="absolute inset-x-0 h-px bg-border opacity-0 transition-opacity group-hover/insert:opacity-100 group-focus-within/insert:opacity-100" />
            <AddBlockControl
              onInsert={(type) => void handleInsert(type, block.id)}
              variant="icon"
              after={blockLabel(block)}
              label={t(
                'notebook.notebookDocument.insertBlockAfterBlocklabelLabel',
                { blockLabel: blockLabel(block) },
              )}
              className="relative z-10 opacity-0 transition-opacity group-hover/insert:opacity-100 group-focus-within/insert:opacity-100"
            />
          </div>
        </div>
      ) : null}
      {collapsedHere && !isHiddenSection ? (
        <CollapsedNotebookSection
          anchorId={collapsedHere}
          count={hiddenCounts.get(collapsedHere) ?? 0}
          onToggle={onToggleSection}
        />
      ) : null}
    </>
  )
}

function CollapsedNotebookSection({
  anchorId,
  count,
  onToggle,
}: {
  anchorId: string
  count: number
  onToggle: NotebookDocumentProps['onToggleSection']
}) {
  return (
    <Card
      padding="sm"
      tone="plain"
      className="mt-1 flex items-center gap-2 border-dashed text-caption text-fg-muted"
      data-testid={`section-collapsed-${anchorId}`}
      data-print-hide
    >
      <span>
        {count > 0
          ? t('notebook.notebookDocument.sectionCollapsedBlocks', { count })
          : t('notebook.notebookDocument.sectionCollapsedContent')}
      </span>
      <button
        type="button"
        className="underline underline-offset-2 hover:text-fg"
        onClick={() => onToggle?.(anchorId)}
      >
        {t('notebook.notebookDocument.show')}
      </button>
    </Card>
  )
}

function notebookBlockRowAttributes(
  block: NotebookBlockData,
  notebook: ReturnType<typeof useNotebookDocument>,
): React.ComponentProps<typeof NotebookBlockRow>['row'] {
  const {
    movingId,
    gates,
    hiddenBlockIds,
    proseRuns,
    isReadOnly,
    canMove,
    activeId,
    selectedId,
    setActiveId,
    selectBlock,
    setCaretHint,
    handleRowKeyDown,
  } = notebook

  const proseRun = proseRuns[block.id]

  return {
    id: `block-${block.id}`,
    className: cn(
      'w-full',
      movingId === block.id && 'opacity-60',
      gates?.held.has(block.id) && 'opacity-45',
      hiddenBlockIds.has(block.id) && 'hidden print:contents',
    ),
    'data-prose-run': proseRun
      ? proseRun.isFirst
        ? 'start'
        : proseRun.isLast
          ? 'end'
          : 'middle'
      : undefined,
    'data-held-by': gates?.held.get(block.id)?.gateId,
    title: gates?.held.has(block.id)
      ? t('notebook.gates.laterHeld')
      : undefined,
    inert: gates?.held.has(block.id) || undefined,
    tabIndex: isReadOnly ? undefined : 0,
    role: isReadOnly ? undefined : 'group',
    'aria-label': canMove
      ? t('notebook.notebookDocument.blockNamedMovable', {
          label: blockLabel(block),
        })
      : t('notebook.notebookDocument.blockNamed', { label: blockLabel(block) }),
    'data-active': activeId === block.id || undefined,
    'data-selected': selectedId === block.id || undefined,
    onFocus: (event) => {
      if (
        event.target instanceof Element &&
        event.target.closest('a[href], [data-keep-preview]')
      )
        return
      setActiveId(block.id)
      selectBlock(block)
    },
    onBlur: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        setActiveId((current) => (current === block.id ? null : current))
      }
    },
    onClick: () => {
      setCaretHint(null)
      selectBlock(block)
    },
    onKeyDown: (event) => handleRowKeyDown(event, block),
  }
}

function NotebookDocumentBlockBody(props: {
  block: NotebookBlockData
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  return (
    props.options.renderBlock?.(props.block) ?? (
      <NotebookBuiltInBlockBody {...props} />
    )
  )
}

function NotebookBuiltInBlockBody({
  block,
  notebook,
  options,
}: {
  block: NotebookBlockData
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  const {
    isReadOnly,
    selectedId,
    unsavedBlockIds,
    orderedIds,
    hiddenNodeIndexesByBlockId,
  } = notebook

  const {
    record,
    onCellSelectionChange,
    frozenSheetEvidence,
    actionBlockContext,
  } = options

  if (block.type === 'sheet') {
    return (
      <NotebookSheetBlock
        block={block}
        record={record}
        readOnly={isReadOnly}
        onCellSelectionChange={onCellSelectionChange}
        onChart={(payload) =>
          void notebook.handleInsert('chart', block.id, { payload })
        }
        frozenEvidence={
          frozenSheetEvidence
            ? (frozenSheetEvidence.get(block.id) ?? null)
            : undefined
        }
      />
    )
  }

  const opensForWriting =
    block.type === 'dataset_import' ||
    (block.type === 'plate_run' && !plateRunBlockHasRun(block.payload)) ||
    (orderedIds.length === 1 &&
      block.type === 'rich_text' &&
      isEmptyRichText(block.payload))

  const showEditor =
    isEditableBlockType(block.type) &&
    !isReadOnly &&
    (selectedId === block.id ||
      unsavedBlockIds.has(block.id) ||
      opensForWriting ||
      block.type === 'plugin')

  if (showEditor)
    return (
      <NotebookDocumentBlockEditor
        block={block}
        notebook={notebook}
        options={options}
      />
    )

  return (
    <BlockPreview
      block={block}
      hiddenNodeIndexes={hiddenNodeIndexesByBlockId.get(block.id)}
      actionContext={actionBlockContext}
    />
  )
}

function NotebookDocumentBlockEditor({
  block,
  notebook,
  options,
}: {
  block: NotebookBlockData
  notebook: ReturnType<typeof useNotebookDocument>
  options: NotebookDocumentProps
}) {
  const {
    onSaveBlock,
    offline,
    onPinProtocol,
    onAttachFile,
    onMakeSheet,
    onFreezeChart,
    onUnfreezeChart,
    onFreezeAnalysis,
    onUnfreezeAnalysis,
  } = options

  const {
    handleInsert,
    hiddenNodeIndexesByBlockId,
    proseRuns,
    handleStatusChange,
    isReadOnly,
    selectedId,
    activeId,
    caretHint,
    handleSlashCommand,
    handleEnterAtEnd,
    handleBackspaceAtStart,
    handleArrowUpFromStart,
    handleArrowDownFromEnd,
  } = notebook

  return (
    <BlockEditor
      block={block}
      onInsertBelow={(type, payload) =>
        void handleInsert(type, block.id, payload ? { payload } : undefined)
      }
      headingAnchorPrefix={`section-${block.id}`}
      hiddenRichTextNodeIndexes={hiddenNodeIndexesByBlockId.get(block.id)}

      placeholder={
        proseRuns[block.id]
          ? undefined
          : t('notebook.notebookDocument.placeholder')
      }
      save={(payload) => onSaveBlock(block, payload)}
      pinProtocol={
        onPinProtocol
          ? (protocolRecordId) => onPinProtocol(block, protocolRecordId)
          : undefined
      }
      onAttachFile={
        onAttachFile ? (file) => onAttachFile(block, file) : undefined
      }
      onMakeSheet={
        onMakeSheet ? (request) => onMakeSheet(block, request) : undefined
      }
      onFreezeChart={onFreezeChart ? () => onFreezeChart(block) : undefined}
      onUnfreezeChart={
        onUnfreezeChart ? () => onUnfreezeChart(block) : undefined
      }
      onFreezeAnalysis={
        onFreezeAnalysis ? () => onFreezeAnalysis(block) : undefined
      }
      onUnfreezeAnalysis={
        onUnfreezeAnalysis ? () => onUnfreezeAnalysis(block) : undefined
      }
      offline={offline}
      onStatusChange={(status) => handleStatusChange(block.id, status)}
      readOnly={isReadOnly}
      autoFocus={selectedId === block.id && activeId === block.id}
      caretHint={caretHint?.blockId === block.id ? caretHint.to : undefined}
      onSlashCommand={(type) => void handleSlashCommand(block, type)}
      onEnterAtEnd={() => void handleEnterAtEnd(block)}
      onBackspaceAtStart={() => void handleBackspaceAtStart(block)}
      onArrowUpFromStart={() => handleArrowUpFromStart(block)}
      onArrowDownFromEnd={() => handleArrowDownFromEnd(block)}
    />
  )
}

function blockLabel(block: NotebookBlockData): string {
  return blockTypeLabel(block.type)
}
