import { SettingsAdd } from '#/components/shell/page-create'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsDetail } from '#/components/settings/settings-detail'
import { SettingsBody } from '#/components/settings/settings-page'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogContent,
  ConfirmDialogFooter,
} from '#/components/ui/confirm-dialog'
import { DialogClose, DialogHeader } from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Muted } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  EMPTY_UNIT_INPUT,
  baseUnitOf,
  deleteWorkspaceUnit,
  fetchWorkspaceUnits,
  inputFromUnit,
  knownDimensions,
  saveWorkspaceUnit,
  validateUnitInput,
  workspaceUnitKeys,
} from '#/lib/workspace-units'
import type { WorkspaceUnit, WorkspaceUnitInput } from '#/lib/workspace-units'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

const defaultClient = createDataClient()

export function UnitsPanel({
  workspaceId,
  canManage,
  client = defaultClient,
}: {
  workspaceId: string
  canManage: boolean
  client?: DataClient
}) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState<string | null>(null)

  const units = useQuery({
    queryKey: workspaceUnitKeys.all(workspaceId),
    queryFn: () => fetchWorkspaceUnits(client),
    enabled: Boolean(workspaceId),
  })

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: workspaceUnitKeys.all(workspaceId),
    })

  if (units.isError) {
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.units')}
          error={units.error}
          onRetry={() => void units.refetch()}
          retrying={units.isFetching}
        />
      </SettingsBody>
    )
  }

  if (!units.data) {
    return (
      <SettingsBody>
        <LoadingBlock label={t('settings.unitsPanel.loading')} />
      </SettingsBody>
    )
  }

  const list = units.data
  const current = list.find((unit) => unit.id === editing) ?? null

  const columns: RegistryColumn<WorkspaceUnit>[] = [
    {
      id: 'symbol',
      header: t('settings.unitsPanel.symbol'),
      accessorFn: (unit) => unit.symbol,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.symbol}</span>
      ),
    },
    {
      id: 'dimension',
      header: t('settings.unitsPanel.kind'),
      accessorFn: (unit) => unit.dimension,
    },
    {
      id: 'factor',
      header: t('settings.unitsPanel.factor'),
      accessorFn: (unit) => Number(unit.factor) / Number(unit.divisor),
      cell: ({ row }) => (
        <span className="num">
          {Number(row.original.factor) / Number(row.original.divisor)}
        </span>
      ),
    },
    {
      id: 'aliases',
      header: t('settings.unitsPanel.spellings'),
      accessorFn: (unit) => unit.aliases.join(', '),
    },
    {
      id: 'ucum',
      header: t('settings.unitsPanel.ucum'),
      accessorFn: (unit) => unit.ucum ?? '',
      cell: ({ row }) => (
        <span className="mono">{row.original.ucum ?? ''}</span>
      ),
    },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <SettingsBody className="min-w-0 flex-1">
        {canManage ? (
          <SettingsAdd
            label={t('settings.unitsPanel.newUnit')}
            onAdd={() => setEditing('new')}
          />
        ) : null}
        {list.length === 0 ? (
          <EmptyState
            icon="calculator"
            title={t('settings.unitsPanel.emptyTitle')}
            description={t('settings.unitsPanel.emptyDescription')}
          />
        ) : (
          <TableBox>
            <RegistryGrid
              label={t('settings.unitsPanel.gridLabel')}
              rows={list}
              columns={columns}
              getRowId={(unit) => unit.id}
              rowSelection={editing ? { [editing]: true } : {}}
              onRowClick={(unit) => setEditing(unit.id)}
            />
          </TableBox>
        )}
      </SettingsBody>
      <SettingsDetail
        label={t('settings.unitsPanel.detailsAria')}
        onClose={() => setEditing(null)}
      >
        {editing === 'new' || current ? (
          <UnitForm
            key={editing}
            unit={current}
            units={list}
            canManage={canManage}
            client={client}
            onSaved={async (symbol) => {
              await refresh()

              const fresh = queryClient.getQueryData<WorkspaceUnit[]>(
                workspaceUnitKeys.all(workspaceId),
              )

              setEditing(
                fresh?.find((candidate) => candidate.symbol === symbol)?.id ??
                  null,
              )
            }}
            onDeleted={() => {
              void refresh()
              setEditing(null)
            }}
            onCancel={() => setEditing(null)}
          />
        ) : null}
      </SettingsDetail>
    </div>
  )
}

function UnitForm({
  unit,
  units,
  canManage,
  client,
  onSaved,
  onDeleted,
  onCancel,
}: {
  unit: WorkspaceUnit | null
  units: readonly WorkspaceUnit[]
  canManage: boolean
  client: DataClient
  onSaved: (symbol: string) => Promise<void>
  onDeleted: () => void
  onCancel: () => void
}) {
  const [input, setInput] = useState<WorkspaceUnitInput>(() =>
    unit ? inputFromUnit(unit) : EMPTY_UNIT_INPUT,
  )

  const [confirming, setConfirming] = useState(false)

  const set = (patch: Partial<WorkspaceUnitInput>) =>
    setInput({ ...input, ...patch })

  const problem = validateUnitInput(input)
  const base = baseUnitOf(input.dimension, units)

  const save = useMutation({
    mutationFn: () => saveWorkspaceUnit(client, unit, input),
    onSuccess: () => {
      toast.success(t('settings.unitsPanel.saved'))
      void onSaved(input.symbol.trim())
    },
  })

  const remove = useMutation({
    mutationFn: () =>
      unit ? deleteWorkspaceUnit(client, unit) : Promise.resolve(),
    onSuccess: () => {
      toast.success(t('settings.unitsPanel.deleted'))
      onDeleted()
    },
  })

  const error = save.error ?? remove.error

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()

        if (!problem && canManage) save.mutate()
      }}
    >
      <SectionHeading level="group">
        {unit ? unit.symbol : t('settings.unitsPanel.newUnit')}
      </SectionHeading>
      <Field label={t('settings.unitsPanel.symbol')}>
        <Input
          value={input.symbol}
          disabled={!canManage}
          placeholder="vial"
          onChange={(e) => set({ symbol: e.target.value })}
        />
      </Field>
      <Field label={t('settings.unitsPanel.kind')}>
        <Input
          list="unit-kinds"
          value={input.dimension}
          disabled={!canManage}
          placeholder="count"
          onChange={(e) => set({ dimension: e.target.value })}
        />
        <datalist id="unit-kinds">
          {knownDimensions(units).map((kind) => (
            <option key={kind} value={kind} />
          ))}
        </datalist>
      </Field>
      <Field label={t('settings.unitsPanel.factor')}>
        <Input
          inputMode="decimal"
          value={input.factor}
          disabled={!canManage}
          onChange={(e) => set({ factor: e.target.value })}
        />
      </Field>
      {base ? (
        <Muted>
          {t('settings.unitsPanel.factorHint', {
            symbol: input.symbol.trim() || t('settings.unitsPanel.oneUnit'),
            factor: input.factor,
            base,
          })}
        </Muted>
      ) : null}
      <Field label={t('settings.unitsPanel.spellings')}>
        <Input
          value={input.aliases}
          disabled={!canManage}
          placeholder={t('settings.unitsPanel.spellingsPlaceholder')}
          onChange={(e) => set({ aliases: e.target.value })}
        />
      </Field>
      <Field
        label={t('settings.unitsPanel.ucum')}
        hint={t('settings.unitsPanel.ucumHint')}
      >
        <Input
          className="mono"
          value={input.ucum}
          disabled={!canManage}
          placeholder={t('settings.unitsPanel.ucumPlaceholder')}
          onChange={(e) => set({ ucum: e.target.value })}
        />
      </Field>
      {error ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {error instanceof Error
            ? error.message
            : t('settings.unitsPanel.failed')}
        </p>
      ) : null}
      {canManage ? (
        <div className="flex items-center gap-2">
          <Button
            type="submit"
            variant="primary"
            disabled={Boolean(problem) || save.isPending}
          >
            {save.isPending
              ? t('common.states.saving')
              : t('settings.unitsPanel.save')}
          </Button>
          <Button type="button" onClick={onCancel}>
            {t('common.actions.cancel')}
          </Button>
          <span className="flex-1" />
          {unit ? (
            <Button
              type="button"
              variant="danger"
              onClick={() => setConfirming(true)}
            >
              {t('settings.unitsPanel.delete')}
            </Button>
          ) : null}
        </div>
      ) : (
        <Muted>{t('settings.unitsPanel.readOnly')}</Muted>
      )}
      <ConfirmDialog open={confirming} onOpenChange={setConfirming}>
        <ConfirmDialogContent>
          <DialogHeader
            title={t('settings.unitsPanel.deleteTitle', {
              symbol: unit?.symbol ?? '',
            })}
            description={t('settings.unitsPanel.deleteBody')}
          />
          <ConfirmDialogFooter>
            <DialogClose render={<Button />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                setConfirming(false)
                remove.mutate()
              }}
            >
              {t('settings.unitsPanel.delete')}
            </Button>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </form>
  )
}
