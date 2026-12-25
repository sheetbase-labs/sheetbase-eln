import { useState } from 'react'
import { Link, Outlet } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import { PageHeader } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { Tooltip } from '#/components/ui/tooltip'
import { hasCapability } from '#/lib/capability'
import type { BuiltInModel } from '#/lib/built-in-models'
import { useBuiltInModelFields } from './built-in-model-data'
import { BuiltInModelFields } from './built-in-model-fields'
import { NewSubtypeDialog, SubtypesList } from './model-subtype-ui'
import { rich, t } from '#/copy'

const EDIT_DENIED = t(
  'library.models.builtInModelLayout.onlyWorkspaceOwnersAdminsAnd',
)

export function BuiltInModelLayout({
  model,
  role,
  workspaceId,
}: {
  model: BuiltInModel
  role: string | null | undefined
  workspaceId: string | null
}) {
  const fields = useBuiltInModelFields(model.key)
  const [subtypeOpen, setSubtypeOpen] = useState(false)
  const canEdit = hasCapability(role, 'schema.edit')
  const params = { modelId: model.key }

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={[
          {
            label: t('library.models.builtInModelLayout.models'),
            link: { to: '/models' },
          },
          { label: model.name },
        ]}
        title={model.name}
        meta={
          <>
            <span className="text-fg">
              <Status tone="ok">
                {t('library.models.builtInModelLayout.published')}
              </Status>
            </span>
            <span>
              {t('library.models.builtInModelLayout.builtInRecordType')}
            </span>
            <span>
              {rich('library.models.builtInModelLayout.idPrefix', {
                idPrefix: model.idPrefix,
                span: (text) => <span className="mono">{text}</span>,
              })}
            </span>
            <SubtypesList modelKey={model.key} />
          </>
        }
        actions={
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
                <DropdownMenuLinkItem render={<Link to={model.surface.to} />}>
                  {t('library.models.builtInModelLayout.open', {
                    label: model.surface.label,
                  })}
                </DropdownMenuLinkItem>
                {canEdit ? (
                  <DropdownMenuItem onClick={() => setSubtypeOpen(true)}>
                    {t('library.models.builtInModelLayout.newSubtype')}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            {canEdit ? (
              <Button
                variant="primary"
                icon="plus"
                nativeButton={false}
                render={
                  <Link
                    to="/models/$modelId/fields"
                    params={params}
                    search={{ add: true }}
                  />
                }
              >
                {t('library.models.builtInModelLayout.addField')}
              </Button>
            ) : (
              <Tooltip content={EDIT_DENIED}>
                <Button variant="primary" icon="plus" disabled>
                  {t('library.models.builtInModelLayout.addField')}
                </Button>
              </Tooltip>
            )}
          </>
        }
        tabs={
          <Tabs
            mode="url"
            label={t('library.models.builtInModelLayout.modelSections', {
              name: model.name,
            })}
            items={[
              {
                label: t('library.models.builtInModelLayout.fields'),
                count: fields.data
                  ? model.standardFields.length + fields.data.length
                  : undefined,
                link: { to: '/models/$modelId/fields', params },
              },
              {
                label: t('library.models.builtInModelLayout.rules'),
                link: { to: '/models/$modelId/rules', params },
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
        parentKey={model.key}
        parentName={model.name}
      />
    </div>
  )
}

export function BuiltInModelFieldsRoute({
  model,
  workspaceId,
  role,
  addOpen,
  onAddOpenChange,
}: {
  model: BuiltInModel
  workspaceId: string | null
  role: string | null | undefined
  addOpen: boolean
  onAddOpenChange: (open: boolean) => void
}) {
  const canEdit = hasCapability(role, 'schema.edit')

  return (
    <BuiltInModelFields
      model={model}
      workspaceId={workspaceId}
      canEdit={canEdit}
      addOpen={canEdit && addOpen}
      onAddOpenChange={onAddOpenChange}
    />
  )
}
