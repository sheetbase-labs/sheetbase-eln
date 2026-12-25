import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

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
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Input, Field } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { isUuid } from '#/lib/field-value-validation'
import { fetchModelKinds } from '#/lib/model-fields'
import {
  configureModelRelationshipRule,
  modelRelationshipQueryKeys,
  modelRelationshipsDataClient,
  MODEL_LINK_TYPES,
  removeModelRelationshipRule,
  useModelRelationshipRules,
} from '#/lib/model-relationships'
import { t } from '#/copy'

export const Route = createFileRoute('/models/$modelId/relations')({
  component: ModelRelations,
})

/** Link types are stored in lower case; people read them as words. */
function linkTypeLabel(linkType: string): string {
  return linkType.charAt(0).toUpperCase() + linkType.slice(1)
}

function ModelRelations() {
  const { modelId } = Route.useParams()

  if (isUuid(modelId)) {
    return (
      <div className="px-4 py-6 md:px-6">
        <EmptyState
          icon="schema"
          title={t('library.models.relations.relationsApplyToRecordModels')}
          description={t('library.models.relations.thisIsADatasetSchema')}
        />
      </div>
    )
  }

  return <RecordModelRelations modelKey={modelId} />
}

function useRelationshipAuthoring(modelKey: string) {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''
  const queryClient = useQueryClient()

  const { rules, isSuccess } = useModelRelationshipRules(modelKey)

  const kindsQuery = useQuery({
    queryKey: ['ui-port', 'model-relations', 'record-kinds'] as const,
    queryFn: () => fetchModelKinds(modelRelationshipsDataClient),
    staleTime: 60_000,
  })

  const targetKinds = (kindsQuery.data ?? []).filter(
    (kind) => kind.identityTable === 'api.records',
  )

  const [linkType, setLinkType] = useState('')
  const [targetModelKey, setTargetModelKey] = useState('')
  const [minLinks, setMinLinks] = useState('0')
  const [maxLinks, setMaxLinks] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)

  const [removeTarget, setRemoveTarget] = useState<{
    id: string
    description: string
  } | null>(null)

  const target = targetModelKey
  const minValue = Number(minLinks)
  const minValid = Number.isInteger(minValue) && minValue >= 0
  const maxValue = maxLinks.trim() === '' ? null : Number(maxLinks)

  const maxValid =
    maxValue === null || (Number.isInteger(maxValue) && maxValue >= minValue)

  const canSubmit =
    Boolean(workspaceId) &&
    linkType.length > 0 &&
    target.length > 0 &&
    minValid &&
    maxValid &&
    !busy

  function startAdd() {
    setLinkType('')
    setTargetModelKey('')
    setMinLinks('0')
    setMaxLinks('')
    setLabel('')
    setError(null)
    setFormOpen(true)
  }

  async function refresh() {
    await queryClient.invalidateQueries({
      queryKey: modelRelationshipQueryKeys.rulesFor(modelKey),
    })
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()

    if (!canSubmit) return
    setBusy(true)
    setError(null)

    try {
      await configureModelRelationshipRule(modelRelationshipsDataClient, {
        workspaceId,
        sourceModelKey: modelKey,
        linkType,
        targetModelKey: target,
        minLinks: minValue,
        maxLinks: maxValue,
        label: label.trim() === '' ? null : label.trim(),
      })
      await refresh()
      setFormOpen(false)
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t('library.models.relations.couldNotSaveRule'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function remove(ruleId: string) {
    setBusy(true)
    setRemoveError(null)
    setRemoveTarget(null)

    try {
      await removeModelRelationshipRule(modelRelationshipsDataClient, ruleId)
      await refresh()
    } catch (caught) {
      setRemoveError(
        caught instanceof Error
          ? caught.message
          : t('library.models.relations.couldNotRemoveRule'),
      )
    } finally {
      setBusy(false)
    }
  }

  return {
    rules,
    loaded: isSuccess,
    formOpen,
    setFormOpen,
    startAdd,
    removeError,
    targetKinds,
    linkType,
    setLinkType,
    target,
    setTargetModelKey,
    minLinks,
    setMinLinks,
    maxLinks,
    setMaxLinks,
    label,
    setLabel,
    busy,
    error,
    removeTarget,
    setRemoveTarget,
    canSubmit,
    submit,
    remove,
  }
}

type RelationshipAuthoring = ReturnType<typeof useRelationshipAuthoring>

function RecordModelRelations({ modelKey }: { modelKey: string }) {
  const authoring = useRelationshipAuthoring(modelKey)

  const {
    rules,
    loaded,
    startAdd,
    removeError,
    targetKinds,
    busy,
    removeTarget,
    setRemoveTarget,
    remove,
  } = authoring

  const targetLabel = (key: string) =>
    targetKinds.find((kind) => kind.key === key)?.label ?? key

  const columns: RegistryColumn<(typeof rules)[number]>[] = [
    {
      id: 'linkType',
      header: t('library.models.relations.linkType'),
      cell: ({ row }) => (
        <span className="font-medium">
          {linkTypeLabel(row.original.linkType)}
        </span>
      ),
    },
    {
      id: 'target',
      header: t('library.models.relations.targetModel'),
      cell: ({ row }) => (
        <span>{targetLabel(row.original.targetModelKey)}</span>
      ),
    },
    {
      id: 'min',
      header: t('library.models.relations.min'),
      cell: ({ row }) => row.original.minLinks,
      meta: { cellClassName: 'num' },
    },
    {
      id: 'max',
      header: t('library.models.relations.max'),
      cell: ({ row }) => row.original.maxLinks ?? '∞',
      meta: { cellClassName: 'num' },
    },
    {
      id: 'label',
      header: t('library.models.relations.label'),
      cell: ({ row }) => row.original.label ?? '—',
      meta: { cellClassName: 'text-fg-muted' },
    },
    {
      id: 'actions',
      header: () => (
        <span className="sr-only">{t('library.models.relations.actions')}</span>
      ),
      cell: ({ row }) => (
        <Button
          variant="quiet"
          size="sm"
          disabled={busy}
          onClick={() =>
            setRemoveTarget({
              id: row.original.id,
              description: `${linkTypeLabel(row.original.linkType)} → ${targetLabel(row.original.targetModelKey)}`,
            })
          }
        >
          {t('common.actions.remove')}
        </Button>
      ),
    },
  ]

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-auto px-4 py-4 md:px-6">
      {removeError ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {removeError}
        </p>
      ) : null}
      {rules.length ? (
        <Section
          title={t('library.models.relations.relations')}
          count={rules.length}
          action={
            <Button icon="plus" onClick={startAdd}>
              {t('library.models.relations.addRelation')}
            </Button>
          }
        >
          <TableBox>
            <RegistryGrid
              label={t('library.models.relations.modelRelations')}
              rows={rules}
              columns={columns}
              getRowId={(rule) => rule.id}
              selectable={false}
              fit={false}
            />
          </TableBox>
        </Section>
      ) : loaded ? (
        <EmptyState
          icon="link"
          title={t('library.models.relations.noRelationsYet')}
          description={t('library.models.relations.firstRelationLimitsLinks')}
          action={
            <Button variant="primary" icon="plus" onClick={startAdd}>
              {t('library.models.relations.addRelation')}
            </Button>
          }
        />
      ) : null}

      <RelationshipDialog authoring={authoring} />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('library.models.relations.removeThisRelation')}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {removeTarget
                ? t('library.models.relations.isDeletedFromThisModels', {
                    description: removeTarget.description,
                  })
                : ''}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel disabled={busy}>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              variant="danger-fill"
              disabled={busy}
              onClick={() => {
                if (!removeTarget) return
                void remove(removeTarget.id)
              }}
            >
              {busy
                ? t('library.models.relations.removing')
                : t('library.models.relations.removeRelation')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  )
}

function RelationshipDialog({
  authoring,
}: {
  authoring: RelationshipAuthoring
}) {
  const {
    formOpen,
    setFormOpen,
    targetKinds,
    linkType,
    setLinkType,
    target,
    setTargetModelKey,
    minLinks,
    setMinLinks,
    maxLinks,
    setMaxLinks,
    label,
    setLabel,
    busy,
    error,
    canSubmit,
    submit,
  } = authoring

  return (
    <Dialog open={formOpen} onOpenChange={setFormOpen}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader title={t('library.models.relations.addARelation')} />
        <DialogBody>
          <form
            id="model-relation-form"
            onSubmit={submit}
            className="flex flex-col gap-3"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Field label={t('library.models.relations.linkType')} required>
                <Select
                  value={linkType}
                  onChange={(event) => setLinkType(event.target.value)}
                  aria-label={t('library.models.relations.linkType')}
                >
                  <option value="" disabled>
                    {t('library.models.relations.selectALinkType')}
                  </option>
                  {MODEL_LINK_TYPES.map((entry) => (
                    <option key={entry} value={entry}>
                      {linkTypeLabel(entry)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('library.models.relations.targetModel')} required>
                <Select
                  value={target}
                  onChange={(event) => setTargetModelKey(event.target.value)}
                  aria-label={t('library.models.relations.targetModel')}
                >
                  <option value="" disabled>
                    {t('library.models.relations.selectATargetModel')}
                  </option>
                  {targetKinds.map((kind) => (
                    <option key={kind.key} value={kind.key}>
                      {kind.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('library.models.relations.minimumLinks')}>
                <Input
                  type="number"
                  min={0}
                  value={minLinks}
                  onChange={(event) => setMinLinks(event.target.value)}
                  aria-label={t('library.models.relations.minimumLinks')}
                />
              </Field>
              <Field label={t('library.models.relations.maximumLinks')}>
                <Input
                  type="number"
                  min={0}
                  value={maxLinks}
                  onChange={(event) => setMaxLinks(event.target.value)}
                  aria-label={t('library.models.relations.maximumLinks')}
                  placeholder={t('library.models.relations.noLimit')}
                />
              </Field>
            </div>

            <Field label={t('library.models.relations.label')}>
              <Input
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                aria-label={t('library.models.relations.relationLabel')}
                placeholder={t('library.models.relations.optionalDisplayName')}
              />
            </Field>

            {error ? (
              <p role="alert" className="m-0 text-label text-danger-text">
                {error}
              </p>
            ) : null}
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            type="submit"
            form="model-relation-form"
            variant="primary"
            disabled={!canSubmit}
          >
            {busy
              ? t('common.states.saving')
              : t('library.models.relations.addRelation')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
