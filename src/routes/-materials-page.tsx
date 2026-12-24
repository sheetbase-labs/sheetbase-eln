import { usePageCreate } from '#/components/shell/page-create'

import { useEffect } from 'react'

import { Outlet, getRouteApi, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import type { DataClient } from '#/lib/data-client'

import { useOpenRow } from '#/components/workspace/workspace-navigation'
import { reagentPath } from '#/lib/navigation'
import { useRowFocus } from '#/components/inventory/registry-grid'
import { ReagentOrdersPanel } from '#/components/materials/reagent-orders'
import { SpendReportPanel } from '#/components/materials/spend-report'
import { materialListQueryKeys } from '#/components/materials/materials-data'
import type { MaterialListRow } from '#/components/materials/materials-data'

import { isMaterialPanelTab, materialsTab } from './-materials-page-model'
import {
  useMaterialsDialogs,
  useMaterialsListModel,
  useMaterialsReads,
  useMaterialLotActions,
  useMaterialLotReads,
} from './-materials-page-data'
import { useMaterialColumns } from './-materials-page-columns'
import {
  MaterialInspector,
  MaterialsBody,
  MaterialsHeader,
} from './-materials-page-panels'
import { MaterialsDialogs } from './-materials-page-dialogs'

export { ReplacementForm } from './-materials-page-dialogs'

export { stockOfTotal } from './-materials-page-model'

export type { MaterialTab } from './-materials-page-model'

const Route = getRouteApi('/materials')

export function MaterialsRoute({
  client,
  projects,
}: {
  client?: DataClient
  projects?: Map<string, string>
} = {}) {
  const isIndex = useRouterState({
    select: (state) => state.location.pathname === '/materials',
  })

  return isIndex ? (
    <MaterialsList client={client} projects={projects} />
  ) : (
    <Outlet />
  )
}

function MaterialsList({
  client,
  projects,
}: {
  client?: DataClient
  projects?: Map<string, string>
}) {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const reads = useMaterialsReads(search.tab, client)

  const tab = materialsTab({
    requested: search.tab,
    canPlaceOrders: reads.canPlaceOrders,
  })

  const panelTab = isMaterialPanelTab(tab)
  const dialogs = useMaterialsDialogs()
  const { setRegisterOpen } = dialogs

  usePageCreate('materialLot', () => setRegisterOpen(true), reads.canWrite)

  const model = useMaterialsListModel({ reads, tab, search })
  const columns = useMaterialColumns(reads.safetyByLot.data)
  const rowFocus = useRowFocus(model.sel?.uuid ?? null, model.setSelected)

  const openMaterial = useOpenRow<MaterialListRow>(
    navigate,
    (row) => reagentPath(row.uuid),
    (row) => row.name,
  )

  const lotReads = useMaterialLotReads(model.sel, client)

  useEffect(() => {
    if (!search.new) return
    setRegisterOpen(true)
    void navigate({
      to: '/materials',
      search: (current) => ({ ...current, new: undefined }),
      replace: true,
    })
  }, [search.new, navigate, setRegisterOpen])

  const { linkedTab } = model

  useEffect(() => {
    if (!linkedTab) return
    void navigate({
      to: '/materials',
      search: (s) => ({
        ...s,
        tab: linkedTab === 'instock' ? undefined : linkedTab,
        q: undefined,
      }),
      replace: true,
    })
  }, [linkedTab, navigate])

  const actions = useMaterialLotActions({
    sel: model.sel,
    client,
    queryClient,
    closeReplacement: () => dialogs.setReplacementOpen(false),
    closeRegister: () => {
      dialogs.setReceiveOpen(false)
      dialogs.setRegisterOpen(false)
    },
    reopenQuarantine: (reason) => {
      dialogs.setQuarantineReason(reason)
      dialogs.setQuarantineOpen(true)
    },
    reopenReceive: (input) => {
      dialogs.setReceiveDraft(input)
      dialogs.setReceiveOpen(true)
    },
    onRegistered: (created) => {
      void navigate({
        to: '/materials',
        search: { selected: created.id },
        replace: true,
      })
    },
  })

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <MaterialsHeader
          canWrite={reads.canWrite}
          canPlaceOrders={reads.canPlaceOrders}
          page={reads.page}
          orders={reads.orders}
          archivedCount={reads.archivedCount}
          counts={model.counts}
          searchQuery={search.q}
          tab={tab}
          onSolution={() => dialogs.setSolutionOpen(true)}
          onReceive={() => dialogs.setReceiveOpen(true)}
        />
        {tab === 'orders' ? (
          <ReagentOrdersPanel
            canPlace={reads.canPlaceOrders}
            canWrite={reads.canWrite}
          />
        ) : null}
        {tab === 'spend' ? <SpendReportPanel /> : null}
        <MaterialsBody
          tab={tab}
          panelTab={panelTab}
          searchQuery={search.q}
          counts={model.counts}
          visible={model.visible}
          sel={model.sel}
          view={reads.view}
          bulk={reads.bulk}
          columns={columns}
          rowFocus={rowFocus}
          page={reads.page}
          hasProjectAccess={reads.hasProjectAccess}
          canWrite={reads.canWrite}
          onRegister={() => dialogs.setRegisterOpen(true)}
          onSearch={(next) =>
            void navigate({
              to: '/materials',
              search: (s) => ({ ...s, q: next || undefined }),
              replace: true,
            })
          }
          onBulkChanged={() => {
            void queryClient.invalidateQueries({
              queryKey: materialListQueryKeys.page,
            })
          }}
          onOpenMaterial={openMaterial}
        />
      </div>

      {model.sel ? (
        <MaterialInspector
          sel={model.sel}
          safetyPictograms={
            reads.safetyByLot.data?.get(model.sel.uuid)?.pictograms
          }
          openOrder={model.openOrder}
          canWrite={reads.canWrite}
          certificate={lotReads.certificate.data}
          replacementLink={lotReads.replacementLink.data}
          usage={lotReads.usage.data ?? []}
          restoring={false}
          quarantining={false}
          onReceive={() => dialogs.setReceiveOpen(true)}
          onRegisterReplacement={() => dialogs.setReplacementOpen(true)}
          onRequestReorder={() => dialogs.setReorderOpen(true)}
          onRestore={() => {
            if (model.sel) void actions.restore.run({ id: model.sel.uuid })
          }}
          onQuarantine={() => dialogs.setQuarantineOpen(true)}
        />
      ) : null}

      <MaterialsDialogs
        sel={model.sel}
        lots={model.rows.filter((row) => !row.tabs.includes('archived'))}
        projects={projects ?? reads.projects.data ?? new Map()}
        reorderOpen={dialogs.reorderOpen}
        onReorderOpenChange={dialogs.setReorderOpen}
        receiveOpen={dialogs.receiveOpen}
        receiveBusy={false}
        receiveDraft={dialogs.receiveDraft}
        onReceive={(input) => {
          dialogs.setReceiveOpen(false)
          dialogs.setRegisterOpen(false)
          dialogs.setReceiveDraft(null)
          void actions.receive.run({
            id: input.lot.uuid,
            quantity: input.quantity,
            reason: input.reason,
          })
        }}
        solutionOpen={dialogs.solutionOpen}
        onSolutionOpenChange={dialogs.setSolutionOpen}
        registerOpen={dialogs.registerOpen}
        onRegisterOpenChange={dialogs.setRegisterOpen}
        onReceiveOpenChange={dialogs.setReceiveOpen}
        registerBusy={actions.register.isPending}
        onRegister={(input) => actions.register.mutate(input)}
        replacementOpen={dialogs.replacementOpen}
        onReplacementOpenChange={dialogs.setReplacementOpen}
        replacementBusy={actions.replacement.isPending}
        onReplacement={(input) => actions.replacement.mutate(input)}
        quarantineOpen={dialogs.quarantineOpen}
        onQuarantineOpenChange={dialogs.setQuarantineOpen}
        quarantineReason={dialogs.quarantineReason}
        onQuarantineReasonChange={dialogs.setQuarantineReason}
        quarantineBusy={false}
        onQuarantine={() => {
          if (!model.sel) return

          const reason = dialogs.quarantineReason

          dialogs.closeQuarantine()
          void actions.quarantine.run({ id: model.sel.uuid, reason })
        }}
      />
    </div>
  )
}
