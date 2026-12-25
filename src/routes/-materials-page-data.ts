import { useMemo, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { useHasCapability } from '#/lib/use-capability'
import { useWritableProjectNames } from '#/components/samples/samples-data'
import { useHasProjectAccess } from '#/components/projects/project-access'
import {
  fetchAllMaterialSafety,
  materialSafetyKeys,
} from '#/lib/material-safety'
import {
  materialListQueryKeys,
  toMaterialListRow,
  useArchivedReagentCount,
  useReagentPage,
} from '#/components/materials/materials-data'
import type { MaterialListRow } from '#/components/materials/materials-data'
import {
  createReagent,
  fetchCertificateFile,
  fetchReplacementLot,
  fetchReagentUsage,
  recordReagentMovement,
  registerReplacementLot,
  toReagentFromWire,
} from '#/lib/reagent-data'
import type { Reagent } from '#/lib/reagent-data'
import {
  reagentEntity,
  reagentGuess,
} from '#/components/materials/material-instant'
import { DataClientError } from '#/lib/data-client'
import { useInstantRows, useInstantSave } from '#/lib/instant'
import { openOrderFor } from '#/components/materials/reagent-order-model'
import { useReagentOrders } from '#/components/materials/reagent-orders'
import { useListView } from '#/lib/list-views'
import { useBulkSelection } from '#/components/inventory/bulk-selection'
import { notebookDataClient } from '#/lib/notebook-data'
import type { DataClient } from '#/lib/data-client'
import { requireBuiltInModel } from '#/lib/built-in-models'
import type { ModelFieldRecordValues } from '#/lib/model-fields'
import { saveNewObjectFields } from '#/lib/model-subtypes'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

import {
  failureMessage,
  linkedMaterialTab,
  materialTabCounts,
  sortReagentsByExpiry,
  visibleMaterials,
} from './-materials-page-model'
import type { MaterialTab } from './-materials-page-model'

const MATERIAL_MODEL = requireBuiltInModel('material')

export interface RegisterLotInput {
  projectId: string | null
  title: string
  supplier?: string
  catalogNo?: string
  lot?: string
  expiry?: string
  quantity: number
  unit?: string
  storage?: string
  customFields?: ModelFieldRecordValues['customFields']
  typeKey?: string | null
  typeFields?: ModelFieldRecordValues['customFields']
}

export interface ReplacementLotInput {
  lot: string
  expiry: string
  quantity: number
  unit?: string
  reason?: string
}

export function useMaterialsReads(
  tab: MaterialTab | undefined,
  client: DataClient = notebookDataClient,
) {
  const canWrite = useHasCapability('record.create')
  const canPlaceOrders = useHasCapability('schema.edit')
  const orders = useReagentOrders()
  const page = useReagentPage(client)
  const archivedPage = useReagentPage(client, true, tab === 'archived')
  const archivedCount = useArchivedReagentCount(client)
  const view = useListView('materials')
  const bulk = useBulkSelection()
  const projects = useWritableProjectNames(client)
  const hasProjectAccess = useHasProjectAccess(client)

  const safetyByLot = useQuery({
    queryKey: materialSafetyKeys.all(),
    queryFn: () => fetchAllMaterialSafety(client),
    staleTime: 30_000,
  })

  return {
    canWrite,
    canPlaceOrders,
    orders,
    page,
    archivedPage,
    archivedCount,
    view,
    bulk,
    projects,
    hasProjectAccess,
    safetyByLot,
  }
}

export type MaterialsReads = ReturnType<typeof useMaterialsReads>

// The lots as shown now: the fetched ones with any save still in flight
// drawn over them.
export function useMaterialRows(
  page: MaterialsReads['page'],
  archivedPage: MaterialsReads['archivedPage'],
): MaterialListRow[] {
  const fetched = useMemo(
    () => [...(page.data?.rows ?? []), ...(archivedPage.data?.rows ?? [])],
    [page.data, archivedPage.data],
  )

  const shown = useInstantRows(reagentEntity, fetched)

  return useMemo(
    () => sortReagentsByExpiry(shown ?? []).map(toMaterialListRow),
    [shown],
  )
}

export function useMaterialLotReads(
  sel: MaterialListRow | undefined,
  client: DataClient = notebookDataClient,
) {
  const usage = useQuery({
    queryKey: ['ui-port', 'materials', 'usage', sel?.id ?? ''],
    queryFn: () => fetchReagentUsage(client, sel!.id),
    enabled: Boolean(sel),
    staleTime: 15_000,
  })

  const replacementLink = useQuery({
    queryKey: ['ui-port', 'materials', 'replacement', sel?.id ?? ''],
    queryFn: () => fetchReplacementLot(client, sel!.id),
    enabled: Boolean(sel),
    staleTime: 15_000,
  })

  const certificate = useQuery({
    queryKey: ['ui-port', 'materials', 'certificate', sel?.uuid ?? ''],
    queryFn: () => fetchCertificateFile(client, sel!.uuid),
    enabled: Boolean(sel),
    staleTime: 15_000,
  })

  return { usage, replacementLink, certificate }
}

export interface MovementInput {
  id: string
  quantity?: number
  reason?: string
}

const MOVEMENT_FAILED = {
  quarantine: 'library.materials.page.couldNotQuarantineLot',
  restore: 'library.materials.page.couldNotRestoreLot',
  receive: 'library.materials.page.couldNotReceiveLot',
} as const

function describeMovementError(
  error: Error,
  fallback: (typeof MOVEMENT_FAILED)[keyof typeof MOVEMENT_FAILED],
): string {
  if (
    error instanceof DataClientError &&
    (error.code === 'stale_version' || error.code === 'SB001')
  )
    return t('library.materials.page.changedWhileSaving')

  return failureMessage(error, t(fallback))
}

// A lot movement on the shared save path: the lot changes on screen at once,
// and a refused one is put back with the reason.
function useMovement(
  client: DataClient,
  operation: keyof typeof MOVEMENT_FAILED,
  draft: (lot: Reagent, input: MovementInput) => void,
  onFailed?: (input: MovementInput) => void,
  onSaved?: () => void,
) {
  return useInstantSave(reagentEntity, {
    key: (input: MovementInput) => input.id,
    apply: draft,
    save: (input, confirmed) =>
      recordReagentMovement(client, {
        recordId: input.id,
        operation,
        quantityDelta: input.quantity ?? 0,
        reason: input.reason?.trim() || undefined,
        expectedMetadataVersion: confirmed.metadataVersion,
      }),
    row: (result) => toReagentFromWire(result.record),
    describeError: (error) =>
      describeMovementError(error, MOVEMENT_FAILED[operation]),
    onFailed: (_error, input) => onFailed?.(input),
    onSaved: () => onSaved?.(),
  })
}

export function useMaterialLotActions({
  sel,
  queryClient,
  closeReplacement,
  closeRegister,
  reopenQuarantine,
  reopenReceive,
  onRegistered,
  client = notebookDataClient,
}: {
  sel: MaterialListRow | undefined
  queryClient: QueryClient

  closeReplacement: () => void
  closeRegister: () => void

  // A refused move opens its dialog again with what was typed.
  reopenQuarantine: (reason: string) => void
  reopenReceive: (input: MovementInput) => void

  onRegistered: (created: { id: string; identifier: string }) => void
  client?: DataClient
}) {
  const quarantine = useMovement(
    client,
    'quarantine',
    (lot) => reagentGuess.quarantine(lot),
    (input) => reopenQuarantine(input.reason ?? ''),
  )

  const restore = useMovement(client, 'restore', (lot) =>
    reagentGuess.restore(lot),
  )

  const receive = useMovement(
    client,
    'receive',
    (lot, input) => reagentGuess.receive(lot, input.quantity ?? 0),
    (input) => reopenReceive(input),
    () => toast(t('library.materials.page.lotReceived')),
  )

  const replacement = useMutation({
    mutationFn: (input: ReplacementLotInput) =>
      registerReplacementLot(client, {
        recordId: sel!.uuid,
        lot: input.lot,
        expiry: input.expiry,
        quantity: input.quantity,
        unit: input.unit ?? sel!.unit,
        reason: input.reason,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: materialListQueryKeys.page,
      })
      toast(t('library.materials.page.replacementLotRegistered'))
      closeReplacement()
    },
    onError: (error) =>
      toast(
        failureMessage(
          error,
          t('library.materials.page.couldNotRegisterTheReplacement'),
        ),
      ),
  })

  const register = useMutation({
    mutationFn: async (input: RegisterLotInput) => {
      const created = await createReagent(client, {
        projectId: input.projectId,
        title: input.title,
        properties: {
          supplier: input.supplier ?? null,
          catalogNo: input.catalogNo ?? null,
          lot: input.lot ?? null,
          expiry: input.expiry ?? null,
          quantity: input.quantity,
          unit: input.unit ?? null,
          storage: input.storage ?? null,
        },
        customFields: input.customFields,
      })

      if (!input.typeKey) return created

      const typed = await saveNewObjectFields(
        client,
        MATERIAL_MODEL,
        created.id,
        input.typeKey,
        input.typeFields ?? {},
      )

      return { ...created, identifier: typed.identifier ?? created.identifier }
    },
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: materialListQueryKeys.page,
      })
      toast(
        t('library.materials.page.lotRegistered', {
          identifier: created.identifier,
        }),
      )
      closeRegister()
      onRegistered(created)
    },
    onError: (error) =>
      toast(
        failureMessage(error, t('library.materials.page.couldNotRegisterLot')),
      ),
  })

  return { quarantine, restore, replacement, register, receive }
}

export function useMaterialsDialogs() {
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [registerOpen, setRegisterOpen] = useState(false)
  const [solutionOpen, setSolutionOpen] = useState(false)
  const [replacementOpen, setReplacementOpen] = useState(false)
  const [quarantineOpen, setQuarantineOpen] = useState(false)
  const [quarantineReason, setQuarantineReason] = useState('')
  const [reorderOpen, setReorderOpen] = useState(false)
  // What was typed into the receive dialog when the server refused it.
  const [receiveDraft, setReceiveDraft] = useState<MovementInput | null>(null)

  return {
    receiveDraft,
    setReceiveDraft,
    receiveOpen,
    setReceiveOpen,
    registerOpen,
    setRegisterOpen,
    solutionOpen,
    setSolutionOpen,
    replacementOpen,
    setReplacementOpen,
    quarantineOpen,
    setQuarantineOpen,
    quarantineReason,
    setQuarantineReason,
    reorderOpen,
    setReorderOpen,

    closeQuarantine: () => {
      setQuarantineOpen(false)
      setQuarantineReason('')
    },
  }
}

export type MaterialsDialogs = ReturnType<typeof useMaterialsDialogs>

export function useMaterialsListModel({
  reads,
  tab,
  search,
}: {
  reads: MaterialsReads
  tab: MaterialTab
  search: { q?: string; selected?: string }
}) {
  const [selected, setSelected] = useState<string | null>(null)

  const rows = useMaterialRows(reads.page, reads.archivedPage)

  const counts = materialTabCounts({
    rows,
    orders: reads.orders.data ?? [],
    archivedCount: reads.archivedCount.data ?? 0,
  })

  const visible = visibleMaterials({ rows, tab, query: search.q ?? '' })

  const sel = visible.find((row) => row.uuid === (selected ?? search.selected))

  const openOrder = sel ? openOrderFor(reads.orders.data, sel.uuid) : undefined

  const linkedTab = linkedMaterialTab({
    rows,
    selected: search.selected,
    tab,
  })

  return {
    selected,
    setSelected,
    rows,
    counts,
    visible,
    sel,
    openOrder,
    linkedTab,
  }
}
