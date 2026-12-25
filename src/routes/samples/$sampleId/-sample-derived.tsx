import { Link } from '@tanstack/react-router'

import { Section } from '#/components/ui/layout'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { sampleStatus } from '#/components/samples/samples-data'
import { groupDerivedSamples } from '#/lib/samples'
import type { DerivedDisplayEntry, DerivedSample } from '#/lib/samples'
import { t } from '#/copy'

export function DerivedSamplesSection({
  derived,
  sampleId,
}: {
  derived: DerivedSample[] | undefined
  sampleId: string
}) {
  const columns: RegistryColumn<DerivedDisplayEntry>[] = [
    {
      id: 'identifier',
      header: t('library.samples.summary.id'),
      cell: ({ row }) => (
        <span
          className="mono"
          style={row.original.depth > 0 ? { marginLeft: 2 } : undefined}
        >
          {row.original.depth > 0 ? '↳ ' : ''}
          {row.original.recordId ? (
            <ObjectLink kind="sample" id={row.original.recordId}>
              {row.original.identifier}
            </ObjectLink>
          ) : (
            row.original.identifier
          )}
        </span>
      ),
    },
    {
      id: 'name',
      header: t('library.samples.summary.name'),
      cell: ({ row }) => row.original.title,
    },
    {
      id: 'relation',
      accessorFn: (entry) => entry.relation,
      header: t('library.samples.summary.relation'),
      cell: ({ row }) => row.original.relation ?? '—',
    },
    {
      id: 'status',
      header: t('library.samples.summary.status'),
      cell: ({ row }) => {
        const status = row.original.status
          ? sampleStatus(row.original.status)
          : null

        return status ? <Status tone={status.tone}>{status.label}</Status> : '—'
      },
    },
  ]

  // Nothing derived yet: the Lineage tab still shows the tree.
  if (!derived?.length) return null

  return (
    <Section
      title={t('library.samples.summary.derivedSamples')}
      count={derived.length}
      action={
        <Link
          to="/samples/$sampleId/lineage"
          params={{ sampleId }}
          className="text-caption text-link"
        >
          {t('library.samples.summary.showAsTree')}
        </Link>
      }
    >
      <TableBox>
        <RegistryGrid
          label={t('library.samples.summary.derivedSamples')}
          rows={groupDerivedSamples(derived)}
          columns={columns}
          getRowId={(entry) => entry.linkIds.join(',')}
          selectable={false}
          phoneRows
        />
      </TableBox>
    </Section>
  )
}
