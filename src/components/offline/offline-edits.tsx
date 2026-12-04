'use client'

import * as React from 'react'
import {
  blockEditTargetKey,
  cellEditTargetKey,
  offlineEditTargetKey,
  canEditBlockOffline,
  losslessPlainText,
  isConnectionDown,
} from './offline-edit-model'

import {
  useLiveCoordinator,
  useLiveStatus,
} from '#/components/live/live-event-provider'
import type { LiveStatus } from '#/lib/live-events'
import type { NotebookBlock } from '#/lib/notebook-data'
import type {
  OfflineEdit,
  OfflineEditScope,
  OfflineEditStore,
  OfflineJsonValue,
} from '#/lib/offline/store'

export interface OfflineEditsContextValue {
  edits: OfflineEdit[]

  loading: boolean

  unsyncedCount: number

  isUnsynced: (targetKey: string) => boolean

  refresh: () => void

  canQueue: boolean

  queueBlockText: (
    block: { id: string; version: number },
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw editor input is immediately decoded by losslessPlainText through canonical isRichTextPayload acceptance.
    payload: unknown,
  ) => Promise<boolean>

  queueBlockPayload: (
    block: {
      id: string
      type: string
      version: number
      payloadSchemaVersion: number
    },
    payload: NotebookBlock['payload'],
  ) => Promise<boolean>

  queueSheetCells: (
    sheet: { instanceId: string; revision: number },
    cells: Array<{ rowId: string; columnId: string; value: OfflineJsonValue }>,
  ) => Promise<void>

  queueSheetRow: (
    sheet: { instanceId: string; revision: number },
    row: { rowKey: string; values: Record<string, OfflineJsonValue> },
  ) => Promise<void>
}

const EMPTY_OFFLINE_EDITS: OfflineEditsContextValue = {
  edits: [],
  loading: false,
  unsyncedCount: 0,
  isUnsynced: () => false,
  refresh: () => undefined,
  canQueue: false,
  queueBlockText: async () => false,
  queueBlockPayload: async () => false,
  queueSheetCells: async () => undefined,
  queueSheetRow: async () => undefined,
}

const OfflineEditsContext =
  React.createContext<OfflineEditsContextValue | null>(null)

export interface OfflineEditsProviderProps {
  store: OfflineEditStore

  scope: OfflineEditScope

  refreshKey?: unknown
  children: React.ReactNode
}

export function OfflineEditsProvider({
  store,
  scope,
  refreshKey,
  children,
}: OfflineEditsProviderProps) {
  const [edits, setEdits] = React.useState<OfflineEdit[]>([])
  const [loading, setLoading] = React.useState(true)
  const [nonce, setNonce] = React.useState(0)
  const refresh = React.useCallback(() => setNonce((value) => value + 1), [])

  React.useEffect(() => {
    let active = true
    setLoading(true)
    store
      .listEdits({ userId: scope.userId, recordId: scope.recordId })
      .then((next) => {
        if (!active) return
        setEdits(next)
        setLoading(false)
      })
      .catch(() => {
        if (!active) return
        setEdits([])
        setLoading(false)
      })

    return () => {
      active = false
    }
  }, [store, scope.userId, scope.recordId, refreshKey, nonce])

  const keys = React.useMemo(
    () => new Set(edits.map((edit) => offlineEditTargetKey(edit))),
    [edits],
  )

  const queueBlockText = React.useCallback<
    OfflineEditsContextValue['queueBlockText']
  >(
    async (block, payload) => {
      const text = losslessPlainText(payload)

      if (text === null) return false
      const scopeKey = { userId: scope.userId, recordId: scope.recordId }

      const earlier = (await store.listEdits(scopeKey)).filter(
        (edit) => edit.kind === 'block_text' && edit.blockId === block.id,
      )

      const expectedRevision = earlier.length
        ? Math.min(...earlier.map((edit) => edit.expectedRevision))
        : block.version

      if (earlier.length) {
        await store.removeEdits(
          scopeKey,
          earlier.map((edit) => edit.id),
        )
      }

      await store.putEdit(scopeKey, {
        kind: 'block_text',
        blockId: block.id,
        text,
        expectedRevision,
      })
      refresh()

      return true
    },
    [store, scope.userId, scope.recordId, refresh],
  )

  const queueBlockPayload = React.useCallback<
    OfflineEditsContextValue['queueBlockPayload']
  >(
    async (block, payload) => {
      if (!canEditBlockOffline(block.type)) return false
      const scopeKey = { userId: scope.userId, recordId: scope.recordId }

      const earlier = (await store.listEdits(scopeKey)).filter(
        (edit) =>
          (edit.kind === 'block_text' || edit.kind === 'block_payload') &&
          edit.blockId === block.id,
      )

      const expectedRevision = earlier.length
        ? Math.min(...earlier.map((edit) => edit.expectedRevision))
        : block.version

      if (earlier.length) {
        await store.removeEdits(
          scopeKey,
          earlier.map((edit) => edit.id),
        )
      }

      await store.putEdit(scopeKey, {
        kind: 'block_payload',
        blockId: block.id,
        blockType: block.type,
        payloadSchemaVersion: block.payloadSchemaVersion,

        // oxlint-disable anti-slop/require-safety-comment-for-type-assertion -- Only this unchecked legacy transport cast; post-clone validation still belongs to the store.
        // react-doctor-disable-next-line no-json-parse-stringify-clone -- Preserve toJSON, omission and native serialization failures before the store validates.
        payload: JSON.parse(JSON.stringify(payload)) as Record<
          string,
          OfflineJsonValue
        >,
        // oxlint-enable anti-slop/require-safety-comment-for-type-assertion
        expectedRevision,
      })
      refresh()

      return true
    },
    [store, scope.userId, scope.recordId, refresh],
  )

  const queueSheetCells = React.useCallback<
    OfflineEditsContextValue['queueSheetCells']
  >(
    async (sheet, cells) => {
      const scopeKey = { userId: scope.userId, recordId: scope.recordId }
      const existing = await store.listEdits(scopeKey)

      for (const cell of cells) {
        const row = existing.find(
          (edit) =>
            edit.kind === 'row' &&
            edit.sheetInstanceId === sheet.instanceId &&
            edit.rowKey === cell.rowId,
        )

        if (row && row.kind === 'row') {
          // react-doctor-disable-next-line async-await-in-loop -- Removal and insertion share one ordered queue; failure must stop all later writes.
          await store.removeEdits(scopeKey, [row.id])
          await store.putEdit(scopeKey, {
            kind: 'row',
            sheetInstanceId: sheet.instanceId,
            rowKey: row.rowKey,
            values: { ...row.values, [cell.columnId]: cell.value },
            expectedRevision: row.expectedRevision,
            id: row.id,
            createdAt: row.createdAt,
          })
          continue
        }

        const earlier = existing.find(
          (edit) =>
            edit.kind === 'cell' &&
            edit.sheetInstanceId === sheet.instanceId &&
            edit.rowId === cell.rowId &&
            edit.columnId === cell.columnId,
        )

        if (earlier) await store.removeEdits(scopeKey, [earlier.id])
        await store.putEdit(scopeKey, {
          kind: 'cell',
          sheetInstanceId: sheet.instanceId,
          rowId: cell.rowId,
          columnId: cell.columnId,
          value: cell.value,
          expectedRevision: earlier?.expectedRevision ?? sheet.revision,
        })
      }

      refresh()
    },
    [store, scope.userId, scope.recordId, refresh],
  )

  const queueSheetRow = React.useCallback<
    OfflineEditsContextValue['queueSheetRow']
  >(
    async (sheet, row) => {
      const scopeKey = { userId: scope.userId, recordId: scope.recordId }
      await store.putEdit(scopeKey, {
        kind: 'row',
        sheetInstanceId: sheet.instanceId,
        rowKey: row.rowKey,
        values: row.values,
        expectedRevision: sheet.revision,
      })
      refresh()
    },
    [store, scope.userId, scope.recordId, refresh],
  )

  const value = React.useMemo<OfflineEditsContextValue>(
    () => ({
      edits,
      loading,
      unsyncedCount: edits.length,
      isUnsynced: (targetKey: string) => keys.has(targetKey),
      refresh,
      canQueue: true,
      queueBlockText,
      queueBlockPayload,
      queueSheetCells,
      queueSheetRow,
    }),
    [
      edits,
      loading,
      keys,
      refresh,
      queueBlockText,
      queueBlockPayload,
      queueSheetCells,
      queueSheetRow,
    ],
  )

  return (
    <OfflineEditsContext.Provider value={value}>
      {children}
    </OfflineEditsContext.Provider>
  )
}

export function useOfflineEdits(): OfflineEditsContextValue {
  return React.useContext(OfflineEditsContext) ?? EMPTY_OFFLINE_EDITS
}

export function useUnsyncedBlock(blockId: string): boolean {
  const { isUnsynced } = useOfflineEdits()

  return isUnsynced(blockEditTargetKey(blockId))
}

export function useUnsyncedCellState(
  sheetInstanceId: string,
): (rowId: string, columnId: string) => 'unsynced' | undefined {
  const { isUnsynced } = useOfflineEdits()

  return React.useCallback(
    (rowId: string, columnId: string) =>
      isUnsynced(cellEditTargetKey(sheetInstanceId, rowId, columnId))
        ? ('unsynced' as const)
        : undefined,
    [isUnsynced, sheetInstanceId],
  )
}

export function useIsOnline(status?: LiveStatus): boolean {
  const coordinator = useLiveCoordinator()
  const live = useLiveStatus()

  if (status) return !isConnectionDown(status.status)

  if (!coordinator) return true

  return !isConnectionDown(live.status)
}

export function useLastSyncedAt(status: LiveStatus): string | null {
  const [lastSyncedAt, setLastSyncedAt] = React.useState<string | null>(null)
  const live = status.status === 'live'
  const seq = status.lastAppliedSeq
  React.useEffect(() => {
    if (!live && seq === 0) return
    setLastSyncedAt(new Date().toISOString())
  }, [live, seq])

  return lastSyncedAt
}
