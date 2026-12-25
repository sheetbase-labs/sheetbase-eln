import { RegistrySettingsDialog } from '#/components/registry/registry-settings'
import { SupplierListDialog } from '#/components/materials/supplier-list'
import { ModelQualityDialog } from '#/components/results/model-quality-dialog'
import { useQualityOptions } from '#/lib/result-quality'
import { RequestSettingsDialog } from '#/components/requests/request-settings'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useMatchRoute,
} from '@tanstack/react-router'

import type { Crumb } from '#/components/ui/breadcrumb'
import { PageHeader } from '#/components/ui/layout'
import { TitleLoading } from '#/components/ui/title-loading'
import { EmptyState } from '#/components/ui/empty-state'
import { Tabs } from '#/components/ui/tabs'
import { Status } from '#/components/ui/status'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import {
  BUILT_IN_KIND_SURFACES,
  modelStatus,
  useBuiltInModelKind,
  useModelDefinition,
  useModelDatasets,
  useModelFields,
  useModelVersions,
  useWorkspaceRecordModel,
} from '#/components/models/models-data'
import {
  useRecordModelRecordCount,
  useRecordModelVersionList,
} from '#/components/models/record-model-data'
import { ContractStatusBadge } from '#/components/contracts/contract-status'
import { useContractForTarget } from '#/components/contracts/contract-data'
import { LifecycleMenu } from '#/components/models/lifecycle-menu'
import {
  restoreDatasetSchemaDefinition,
  retireDatasetSchemaDefinition,
} from '#/lib/dataset-schema-definition-rpc'
import { notebookDataClient } from '#/lib/notebook-data'
import { BuiltInModelLayout } from '#/components/models/built-in-model-layout'
import {
  BasedOnDialog,
  NewSubtypeDialog,
  SubtypeOf,
  SubtypesList,
  useTypedObjects,
} from '#/components/models/model-subtype-ui'
import {
  NewTableSubtypeDialog,
  TableBasedOnDialog,
  TableSubtypeOf,
  TableSubtypesList,
} from '#/components/models/dataset-subtype-ui'
import { builtInModel } from '#/lib/built-in-models'
import { hasCapability } from '#/lib/capability'
import { isUuid } from '#/lib/field-value-validation'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { rich, t } from '#/copy'

export const Route = createFileRoute('/models/$modelId')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ModelLayout,
})

function ModelLayout() {
  const { modelId } = Route.useParams()
  const matchRoute = useMatchRoute()

  const onEdit = Boolean(
    matchRoute({ to: '/models/$modelId/edit', fuzzy: true }),
  )

  const onRecord = Boolean(
    matchRoute({ to: '/models/$modelId/records/$recordId' }),
  )

  const { context } = Route.useRouteContext()

  if (onEdit || (onRecord && !isUuid(modelId))) return <Outlet />
  const builtIn = builtInModel(modelId)

  if (builtIn)
    return (
      <BuiltInModelLayout
        model={builtIn}
        role={context.workspace?.role}
        workspaceId={context.workspace?.id ?? null}
      />
    )

  return isUuid(modelId) ? (
    <DatasetModelLayout modelId={modelId} role={context.workspace?.role} />
  ) : (
    <RecordModelLayout
      modelKey={modelId}
      role={context.workspace?.role}
      workspaceId={context.workspace?.id ?? null}
    />
  )
}

function DatasetModelLayout({
  modelId,
  role,
}: {
  modelId: string
  role: string | null | undefined
}) {
  const definition = useModelDefinition(modelId)
  const canEdit = hasCapability(role, 'schema.edit')
  const canRetire = hasCapability(role, 'schema.retire')
  const queryClient = useQueryClient()

  const refreshModels = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ui-port', 'models'] })
  }

  const [subtypeOpen, setSubtypeOpen] = useState(false)
  const [basedOnOpen, setBasedOnOpen] = useState(false)
  const versions = useModelVersions(modelId)
  const latest = versions.data?.[0]
  const fields = useModelFields(latest?.id)
  const versionIds = (versions.data ?? []).map((v) => v.id)
  const datasets = useModelDatasets(versionIds)
  const contract = useContractForTarget({ kind: 'dataset_schema', id: modelId })

  const m = definition.data

  if (!m) {
    if (definition.isError) {
      return (
        <div className="flex min-w-0 flex-1 flex-col">
          <PageHeader
            trail={[
              {
                label: t('library.models.overview.models'),
                link: { to: '/models' },
              },
            ]}
            title={t('library.models.overview.modelCouldNotBeLoaded')}
          />
          <div className="px-4 py-6 md:px-6">
            <EmptyState
              icon="warn"
              title={t('library.models.overview.theModelDefinitionCouldNot')}
              description={t('library.models.overview.thisModelCouldNotBe')}
              action={
                <Button onClick={() => void definition.refetch()}>
                  {t('common.actions.tryAgain')}
                </Button>
              }
            />
          </div>
        </div>
      )
    }

    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={[
            {
              label: t('library.models.overview.models'),
              link: { to: '/models' },
            },
          ]}
          title={
            definition.isLoading ? (
              <TitleLoading label={t('library.models.overview.loadingModel')} />
            ) : (
              t('library.models.overview.modelNotFound')
            )
          }
        />
        {definition.isLoading ? null : (
          <div className="px-4 py-6 md:px-6">
            <EmptyState
              icon="warn"
              title={t('library.models.overview.modelNotFound')}
              description={t('library.models.overview.itMayHaveBeenRemoved')}
              action={
                <Button nativeButton={false} render={<Link to="/models" />}>
                  {t('library.models.overview.backToModels')}
                </Button>
              }
            />
          </div>
        )}
      </div>
    )
  }

  const params = { modelId: m.id }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('library.models.overview.models'),
            link: { to: '/models' },
          },
          { label: m.display_id ?? m.name, mono: true },
        ]}
        title={m.name}
        meta={
          <>
            <span className="text-fg">
              <Status tone={modelStatus(m.lifecycle).tone}>
                {modelStatus(m.lifecycle).label}
              </Status>
            </span>
            <span>{t('library.models.overview.key', { key: m.key })}</span>
            <TableSubtypeOf id={m.id} />
            {contract.data ? (
              <span className="inline-flex items-center gap-1.5 text-fg">
                <span className="text-fg-muted">
                  {t('contracts.dataset.status')}
                </span>
                <ContractStatusBadge status={contract.data.lastStatus} />
              </span>
            ) : null}
            <span className="max-lg:hidden">
              {latest
                ? t('library.models.overview.versionV', {
                    version: latest.version,
                  })
                : t('library.models.overview.noVersionYet')}
            </span>
            <TableSubtypesList id={m.id} />
          </>
        }
        actions={
          <>
            {canEdit ? (
              <>
                <Button onClick={() => setBasedOnOpen(true)}>
                  {t('library.models.overview.basedOn')}
                </Button>
                <Button onClick={() => setSubtypeOpen(true)}>
                  {t('library.models.overview.newSubtype')}
                </Button>
              </>
            ) : null}
            <Button
              variant="primary"
              icon="edit"
              nativeButton={false}
              render={<Link to="/models/$modelId/edit" params={params} />}
            >
              {t('library.models.overview.editModel')}
            </Button>
            {canRetire ? (
              <LifecycleMenu
                noun={t('library.models.overview.measurementTableNoun')}
                retired={m.lifecycle === 'retired'}
                consequence={t(
                  'library.models.overview.retireTableConsequence',
                )}
                onRetire={async () => {
                  await retireDatasetSchemaDefinition(notebookDataClient, m.id)
                  await refreshModels()
                }}
                onRestore={async () => {
                  await restoreDatasetSchemaDefinition(notebookDataClient, m.id)
                  await refreshModels()
                }}
              />
            ) : null}
          </>
        }
        tabs={
          <Tabs
            mode="url"
            label={t('library.models.overview.modelSections')}
            items={[
              {
                label: t('library.models.overview.fields'),
                count: fields.data?.length,
                link: {
                  to: '/models/$modelId/fields',
                  params,
                },
              },
              {
                label: t('library.models.overview.versions'),
                count: versions.data?.length,
                link: {
                  to: '/models/$modelId/versions',
                  params,
                },
              },
              {
                label: t('library.models.overview.datasets'),
                count: datasets.data?.length,
                link: {
                  to: '/models/$modelId/datasets',
                  params,
                },
              },
              {
                label: t('features.measurementResults.tab'),
                link: {
                  to: '/models/$modelId/results',
                  params,
                },
              },
              {
                label: t('contracts.tab'),
                link: {
                  to: '/models/$modelId/contract',
                  params,
                },
              },
            ]}
          />
        }
      />
      <div className="flex min-h-0 flex-1">
        <Outlet />
      </div>
      <NewTableSubtypeDialog
        open={subtypeOpen}
        onOpenChange={setSubtypeOpen}
        parent={m}
      />
      {basedOnOpen ? (
        <TableBasedOnDialog open onOpenChange={setBasedOnOpen} table={m} />
      ) : null}
    </div>
  )
}

function WorkspaceRecordModelLayout({
  m,
  role,
  workspaceId,
}: {
  m: NonNullable<ReturnType<typeof useWorkspaceRecordModel>['data']>
  role: string | null | undefined
  workspaceId: string | null
}) {
  const modelKey = m.key
  const canEdit = hasCapability(role, 'schema.edit')
  const [subtypeOpen, setSubtypeOpen] = useState(false)
  const [basedOnOpen, setBasedOnOpen] = useState(false)
  const [registryOpen, setRegistryOpen] = useState(false)
  const [suppliersOpen, setSuppliersOpen] = useState(false)
  const [qualityOpen, setQualityOpen] = useState(false)
  const quality = useQualityOptions(workspaceId ?? undefined)
  const [requestsOpen, setRequestsOpen] = useState(false)
  const recordCount = useRecordModelRecordCount(modelKey)
  const typed = useTypedObjects(modelKey)
  const recordVersions = useRecordModelVersionList(m.id)

  const publishedVersion = recordVersions.data?.find(
    (v) => v.lifecycle === 'published',
  )

  const draftVersion = recordVersions.data?.find((v) => v.lifecycle === 'draft')

  const contract = useContractForTarget({
    kind: 'record_model',
    key: modelKey,
  })

  const trail: Crumb[] = [
    { label: t('library.models.overview.models'), link: { to: '/models' } },
  ]

  const params = { modelId: m.key }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[...trail, { label: `${m.identifier_prefix}-####`, mono: true }]}
        title={m.name}
        meta={
          <>
            <span className="text-fg">
              <Status tone={modelStatus(m.lifecycle).tone}>
                {modelStatus(m.lifecycle).label}
              </Status>
            </span>
            {draftVersion ? (
              <span>
                <Status tone="stored">
                  {t('library.models.overview.draftV', {
                    version: draftVersion.version,
                  })}
                </Status>
              </span>
            ) : null}
            {contract.data ? (
              <span className="inline-flex items-center gap-1.5 text-fg">
                <span className="text-fg-muted">
                  {t('contracts.dataset.status')}
                </span>
                <ContractStatusBadge status={contract.data.lastStatus} />
              </span>
            ) : null}
            {m.parent_key ? (
              <SubtypeOf modelKey={m.key} />
            ) : (
              <span>{t('library.models.overview.recordModel')}</span>
            )}
            <span>
              {rich('library.models.overview.idPrefix', {
                identifierPrefix: m.identifier_prefix,
                span: (text) => <span className="mono">{text}</span>,
              })}
            </span>
            <SubtypesList modelKey={m.key} />
          </>
        }
        actions={
          <>
            {canEdit ? (
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <IconButton
                        variant="secondary"
                        icon="more"
                        label={t('common.actions.more')}
                      />
                    }
                  />
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setBasedOnOpen(true)}>
                      {t('library.models.overview.basedOn')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSubtypeOpen(true)}>
                      {t('library.models.overview.newSubtype')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setRegistryOpen(true)}>
                      {m.is_registry
                        ? t('registry.settings.buttonOn')
                        : t('registry.settings.button')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setSuppliersOpen(true)}>
                      {t('spend.suppliers.listDialog.button')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setQualityOpen(true)}>
                      {t('quality.limits.button')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setRequestsOpen(true)}>
                      {t('requests.settings.button')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            ) : null}
            <Button
              nativeButton={false}
              render={<Link to="/models/$modelId/edit" params={params} />}
            >
              {draftVersion
                ? t('library.models.overview.editDraftV', {
                    version: draftVersion.version,
                  })
                : t('library.models.overview.editFields')}
            </Button>
          </>
        }
        tabs={
          <Tabs
            mode="url"
            label={t('library.models.overview.modelRecordSections')}
            items={[
              {
                label: t('library.models.overview.records'),
                count: m.parent_key
                  ? typed.objects.data?.length
                  : recordCount.data,
                link: {
                  to: '/models/$modelId/records',
                  params,
                },
              },
              {
                label: t('library.models.overview.fields'),
                count: publishedVersion?.definition.fields.length,
                link: {
                  to: '/models/$modelId/fields',
                  params,
                },
              },
              {
                label: t('library.models.overview.versions'),
                count: recordVersions.data?.filter(
                  (v) => v.lifecycle === 'published',
                ).length,
                link: {
                  to: '/models/$modelId/versions',
                  params,
                },
              },
              {
                label: t('library.models.overview.rules'),
                link: {
                  to: '/models/$modelId/rules',
                  params,
                },
              },
              {
                label: t('library.models.overview.relations'),
                link: {
                  to: '/models/$modelId/relations',
                  params,
                },
              },
              {
                label: t('library.models.overview.usage'),
                link: {
                  to: '/models/$modelId/usage',
                  params,
                },
              },
              {
                label: t('contracts.tab'),
                link: {
                  to: '/models/$modelId/contract',
                  params,
                },
              },
            ]}
          />
        }
      />
      <div className="flex min-h-0 flex-1">
        <Outlet />
      </div>
      <NewSubtypeDialog
        open={subtypeOpen}
        onOpenChange={setSubtypeOpen}
        workspaceId={workspaceId}
        parentKey={m.key}
        parentName={m.name}
      />
      {basedOnOpen ? (
        <BasedOnDialog open onOpenChange={setBasedOnOpen} model={m} />
      ) : null}
      {qualityOpen ? (
        <ModelQualityDialog
          open
          onOpenChange={setQualityOpen}
          model={m}
          specLimitsOn={quality.specLimits}
        />
      ) : null}
      {requestsOpen ? (
        <RequestSettingsDialog open onOpenChange={setRequestsOpen} model={m} />
      ) : null}
      {suppliersOpen ? (
        <SupplierListDialog
          open
          onOpenChange={setSuppliersOpen}
          modelKey={m.key}
        />
      ) : null}
      {registryOpen ? (
        <RegistrySettingsDialog open onOpenChange={setRegistryOpen} model={m} />
      ) : null}
    </div>
  )
}

function RecordModelLayout({
  modelKey,
  role,
  workspaceId,
}: {
  modelKey: string
  role: string | null | undefined
  workspaceId: string | null
}) {
  const model = useWorkspaceRecordModel(modelKey)
  const builtIn = useBuiltInModelKind(modelKey)

  const trail: Crumb[] = [
    { label: t('library.models.overview.models'), link: { to: '/models' } },
  ]

  if (model.data) {
    return (
      <WorkspaceRecordModelLayout
        key={model.data.id}
        m={model.data}
        role={role}
        workspaceId={workspaceId}
      />
    )
  }

  if (model.isLoading || builtIn.isLoading) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={trail}
          title={t('library.models.overview.loadingModel')}
        />
      </div>
    )
  }

  const kind = builtIn.data

  if (kind) {
    const surface = BUILT_IN_KIND_SURFACES.get(modelKey)

    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={trail}
          title={kind.label}
          meta={<span>{t('library.models.overview.builtInModelKind')}</span>}
        />
        <div className="px-4 py-6 md:px-6">
          <EmptyState
            icon="table"
            title={t('library.models.overview.isABuiltInModel', {
              label: kind.label,
            })}
            description={t('library.models.overview.builtInKindsKeepTheir')}
            action={
              <Button
                variant="primary"
                nativeButton={false}
                render={<Link to={surface?.to ?? '/models'} />}
              >
                {surface
                  ? t('library.models.overview.open', { label: surface.label })
                  : t('library.models.overview.backToModels2')}
              </Button>
            }
          />
        </div>
      </div>
    )
  }

  if (model.isError || builtIn.isError) {
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          trail={trail}
          title={t('library.models.overview.modelCouldNotBeLoaded')}
        />
        <div className="px-4 py-6 md:px-6">
          <EmptyState
            icon="warn"
            title={t('library.models.overview.modelCouldNotBeRead', {
              modelKey,
            })}
            description={t('library.models.overview.couldNotCheckThisRecord')}
            action={
              <Button
                onClick={() => {
                  void model.refetch()
                  void builtIn.refetch()
                }}
              >
                {t('common.actions.tryAgain')}
              </Button>
            }
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={trail}
        title={t('library.models.overview.modelNotFound')}
      />
      <div className="px-4 py-6 md:px-6">
        <EmptyState
          icon="table"
          title={t('library.models.overview.noModel', { modelKey })}
          description={t('library.models.overview.thisWorkspaceHasNoRecord')}
          action={
            <Button
              variant="primary"
              nativeButton={false}
              render={<Link to="/models" />}
            >
              {t('library.models.overview.backToModels2')}
            </Button>
          }
        />
      </div>
    </div>
  )
}
