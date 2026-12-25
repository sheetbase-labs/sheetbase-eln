import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'

import { EmptyState } from '#/components/ui/empty-state'
import { ObjectLink } from '#/components/ui/object-link'
import { Muted, Section } from '#/components/ui/layout'
import { TableBox } from '#/components/ui/table'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { fetchModelFieldsWithUsage } from '#/lib/model-fields'
import {
  classifyModelImpactKind,
  countActionableModelImpact,
  discoverModelImpact,
  groupModelImpact,
} from '#/lib/model-impact'
import { fieldTypeName } from '#/components/models/built-in-field-presentation'
import { isUuid } from '#/lib/field-value-validation'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/models/$modelId/usage')({
  component: ModelUsage,
})

function ModelUsage() {
  const { modelId } = Route.useParams()

  if (isUuid(modelId)) {
    return (
      <div className="px-4 py-6 md:px-6">
        <EmptyState
          icon="schema"
          title={t('library.models.usage.usageAppliesToRecordModels')}
          description={t('library.models.usage.thisIsADatasetSchema')}
        />
      </div>
    )
  }

  return <RecordModelUsage modelKey={modelId} />
}

function RecordModelUsage({ modelKey }: { modelKey: string }) {
  const fields = useQuery({
    queryKey: ['ui-port', 'record-models', 'field-usage', modelKey] as const,
    queryFn: () => fetchModelFieldsWithUsage(notebookDataClient, modelKey),
  })

  const impact = useQuery({
    queryKey: ['ui-port', 'record-models', 'impact', modelKey] as const,
    queryFn: () => discoverModelImpact(notebookDataClient, modelKey),
  })

  const fieldRows = fields.data ?? []

  const columns: RegistryColumn<(typeof fieldRows)[number]>[] = [
    {
      id: 'field',
      header: t('library.models.usage.field'),
      meta: { grow: true },
      cell: ({ row }) => (
        <span className="font-medium">{row.original.label}</span>
      ),
    },
    {
      id: 'type',
      header: t('library.models.usage.type'),
      accessorFn: (field) => fieldTypeName(field),
      enableSorting: false,
      cell: ({ row }) => fieldTypeName(row.original),
      meta: { cellClassName: 'text-fg-muted' },
    },
    {
      id: 'values',
      header: t('library.models.usage.values'),
      accessorFn: (field) => field.usageCount,
      enableSorting: false,
      cell: ({ row }) => (
        <>
          <span className="max-md:hidden">{row.original.usageCount}</span>
          <span className="md:hidden">
            {t('library.models.usage.valueCount', {
              count: row.original.usageCount,
            })}
          </span>
        </>
      ),
      meta: {
        ...rightAligned<(typeof fieldRows)[number]>().meta,
        cellClassName: 'num text-right',
      },
    },
  ]

  // The fields have their own table above, with how many values each holds.
  const dependencies = (impact.data?.dependencies ?? []).filter(
    (item) => classifyModelImpactKind(item.kind) !== 'fields',
  )

  const groups = groupModelImpact(dependencies)
  const actionable = countActionableModelImpact(dependencies)

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-auto px-4 py-4 md:px-6">
      <Section
        title={t('library.models.usage.fields')}
        count={fieldRows.length}
      >
        {fieldRows.length ? (
          <TableBox>
            <RegistryGrid
              label={t('library.models.usage.fieldUsage')}
              rows={fieldRows}
              columns={columns}
              getRowId={(field) => field.id}
              selectable={false}
              phoneRows
            />
          </TableBox>
        ) : (
          <Muted>{t('library.models.usage.thisModelHasNoFields')}</Muted>
        )}
      </Section>

      <Section
        title={t('library.models.usage.usedBy')}
        count={dependencies.length}
      >
        <Muted>
          {actionable > 0
            ? t('library.models.usage.dependentsWouldNeedHandlingBefore', {
                count: actionable,
              })
            : t('library.models.usage.noDependentNeedsHandlingBefore')}
        </Muted>
        {groups.length ? (
          <div className="flex flex-col gap-3">
            {groups.map((group) => (
              <div key={group.group} className="flex flex-col gap-1">
                <SectionHeading
                  as="h3"
                  level="small"
                  count={group.items.length}
                >
                  {group.title}
                </SectionHeading>
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
                  {group.items.map((item) => (
                    <li key={`${item.kind}-${item.id}`}>
                      <ObjectLink kind={item.kind} id={item.id}>
                        {item.label}
                      </ObjectLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <Muted>
            {t('library.models.usage.nothingReferencesThisModelYet')}
          </Muted>
        )}
      </Section>
    </div>
  )
}
