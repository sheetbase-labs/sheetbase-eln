import type { UseQueryResult } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Section } from '#/components/ui/layout'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import type {
  SheetDefinition,
  SheetDefinitionVersion,
} from '#/lib/sheet-definition-data'
import { t } from '#/copy'

type Parameter = SheetDefinitionVersion['configuration']['parameters'][number]

type Column = SheetDefinitionVersion['configuration']['columns'][number]

function kindLabel(kind: string): string {
  switch (kind) {
    case 'scalar':
      return t('notebook.sheetDefinitionPage.kindScalar')
    case 'integer':
    case 'decimal':
      return t('notebook.sheetDefinitionPage.kindNumber')
    case 'text':
      return t('notebook.sheetDefinitionPage.kindText')
    case 'reference':
      return t('notebook.sheetDefinitionPage.kindReference')
    case 'boolean':
      return t('notebook.sheetDefinitionPage.kindBoolean')
    case 'date':
      return t('notebook.sheetDefinitionPage.kindDate')
    case 'category':
      return t('notebook.sheetDefinitionPage.kindCategory')
    default:
      return kind
  }
}

function sourceLabel(kind: string): string {
  switch (kind) {
    case 'declared':
      return t('notebook.sheetDefinitionPage.sourceDeclared')
    case 'bound':
      return t('notebook.sheetDefinitionPage.sourceBound')
    case 'calculated':
      return t('notebook.sheetDefinitionPage.sourceCalculated')
    default:
      return kind
  }
}

const PARAMETER_COLUMNS: RegistryColumn<Parameter>[] = [
  {
    id: 'input',
    header: t('notebook.sheetDefinitionPage.input'),
    accessorFn: (parameter) => parameter.label,
    cell: ({ row }) => (
      <span className="font-medium">{row.original.label}</span>
    ),
  },
  {
    id: 'type',
    header: t('notebook.sheetDefinitionPage.type'),
    accessorFn: (parameter) => kindLabel(parameter.type.kind),
  },
  {
    id: 'requirement',
    header: t('notebook.sheetDefinitionPage.requirement'),
    accessorFn: (parameter) => (parameter.required ? 1 : 0),
    cell: ({ row }) =>
      row.original.required
        ? t('common.states.required')
        : t('common.states.optional'),
  },
]

const COLUMN_COLUMNS: RegistryColumn<Column>[] = [
  {
    id: 'column',
    header: t('notebook.sheetDefinitionPage.column'),
    accessorFn: (column) => column.field.label,
    cell: ({ row }) => (
      <span className="font-medium">{row.original.field.label}</span>
    ),
  },
  {
    id: 'type',
    header: t('notebook.sheetDefinitionPage.type'),
    accessorFn: (column) => kindLabel(column.field.logicalType),
  },
  {
    id: 'storageUnit',
    header: t('notebook.sheetDefinitionPage.storageUnit'),
    accessorFn: (column) => column.field.quantity?.storageUnit ?? '—',
  },
  {
    id: 'source',
    header: t('notebook.sheetDefinitionPage.source'),
    accessorFn: (column) => sourceLabel(column.source.kind),
  },
]

export function SheetDefinitionVersionPanels({
  version,
  publishError,
  publishPending,
  publishSucceeded,
}: {
  version: SheetDefinitionVersion
  publishError: string | null
  publishPending: boolean
  publishSucceeded: boolean
}) {
  return (
    <>
      <Notice
        title={t('notebook.sheetDefinitionPage.reusableSheetStructureNotTitle')}
      >
        {t('notebook.sheetDefinitionPage.reviewTheInputsBindings')}
      </Notice>
      <Section
        title={t('notebook.sheetDefinitionPage.inputsTitle')}
        count={version.configuration.parameters.length}
      >
        {version.configuration.parameters.length ? (
          <TableBox>
            <RegistryGrid
              label={t('notebook.sheetDefinitionPage.caption')}
              rows={version.configuration.parameters}
              columns={PARAMETER_COLUMNS}
              getRowId={(parameter) => parameter.id}
              selectable={false}
            />
          </TableBox>
        ) : (
          <p className="m-0 text-body text-fg-muted">
            {t('notebook.sheetDefinitionPage.noParameters')}
          </p>
        )}
      </Section>
      <Section
        title={t('notebook.sheetDefinitionPage.columnsTitle')}
        count={version.configuration.columns.length}
      >
        <TableBox>
          {version.configuration.columns.length ? (
            <RegistryGrid
              label={t('notebook.sheetDefinitionPage.caption2')}
              rows={version.configuration.columns}
              columns={COLUMN_COLUMNS}
              getRowId={(column) => column.id}
              selectable={false}
            />
          ) : (
            <p className="m-0 p-3 text-body text-fg-muted">
              {t('notebook.sheetDefinitionPage.noColumns')}
            </p>
          )}
        </TableBox>
      </Section>
      <Section
        title={t('notebook.sheetDefinitionPage.calculationsTitle')}
        count={version.configuration.calculations.length}
      >
        {version.configuration.calculations.length ? (
          <dl className="m-0 divide-y divide-border-subtle text-body">
            {version.configuration.calculations.map((calculation) => (
              <div
                key={calculation.id}
                className="flex flex-wrap gap-x-4 gap-y-1 py-2"
              >
                <dt className="font-medium">{calculation.label}</dt>
                <dd className="m-0 min-w-0 flex-1 basis-60">
                  <code className="whitespace-pre-wrap break-words">
                    {calculation.expression.source}
                  </code>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="m-0 text-body text-fg-muted">
            {t('notebook.sheetDefinitionPage.noCalculations')}
          </p>
        )}
      </Section>
      {publishError ? (
        <Notice
          tone="bad"
          title={t('notebook.sheetDefinitionPage.couldNotPublishTitle')}
        >
          {publishError}
        </Notice>
      ) : null}
      {publishSucceeded && !publishPending ? (
        <Notice title={t('notebook.sheetDefinitionPage.versionPublishedTitle')}>
          {t('notebook.sheetDefinitionPage.thisVersionIsNow')}
        </Notice>
      ) : null}
    </>
  )
}

export function SheetDefinitionBody({
  definition,
  versions,
  version,
  publishError,
  publishPending,
  publishSucceeded,
  onRetry,
}: {
  definition: UseQueryResult<SheetDefinition | null>
  versions: UseQueryResult<SheetDefinitionVersion[]>
  version: SheetDefinitionVersion | undefined
  publishError: string | null
  publishPending: boolean
  publishSucceeded: boolean
  onRetry: () => void
}) {
  if (definition.isPending || (definition.data && versions.isPending)) {
    return (
      <p role="status">
        {t('notebook.sheetDefinitionPage.loadingSheetDefinition')}
      </p>
    )
  }

  if (definition.isError || versions.isError) {
    return (
      <Notice
        tone="bad"
        title={t('notebook.sheetDefinitionPage.sheetDefinitionCouldNotTitle')}
        action={
          <Button onClick={onRetry}>{t('common.actions.tryAgain')}</Button>
        }
      >
        {t('notebook.sheetDefinitionPage.checkYourWorkspaceAccess')}
      </Notice>
    )
  }

  if (definition.data === null) {
    return (
      <Notice
        tone="warn"
        title={t(
          'notebook.sheetDefinitionPage.sheetDefinitionUnavailableTitle',
        )}
      >
        {t('notebook.sheetDefinitionPage.itMayNotExist')}
      </Notice>
    )
  }

  if (version) {
    return (
      <SheetDefinitionVersionPanels
        version={version}
        publishError={publishError}
        publishPending={publishPending}
        publishSucceeded={publishSucceeded}
      />
    )
  }

  if (versions.isSuccess) {
    return (
      <Notice
        tone="warn"
        title={t('notebook.sheetDefinitionPage.versionUnavailableTitle')}
      >
        {t('notebook.sheetDefinitionPage.theRequestedVersionIs')}
      </Notice>
    )
  }

  return null
}
