import { z } from 'zod'
import { createContext, useContext, useMemo, useState } from 'react'
import type * as React from 'react'

import { Icon } from '#/components/icons'
import { FieldChangeList } from '#/components/models/field-changes'
import {
  DescriptionList,
  Inspector,
  InspectorSection,
  Muted,
} from '#/components/ui/layout'
import { LinkedText } from '#/components/ui/linked-text'
import { TableBox } from '#/components/ui/table'
import { AddSheetColumnButton } from './add-sheet-column'
import { ChangeColumnListDialog } from './change-column-list'
import { Button } from '#/components/ui/button'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { formatDate } from '#/lib/notebook-data'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import type { NotebookTemplatePlacement } from '#/lib/notebook-template'
import { useUserNames } from '#/lib/user-names'
import {
  useSheetDefinitions,
  useTemplateUsers,
} from '#/components/templates/templates-data'
import {
  diffTemplatePlacements,
  modelLabel,
  placementName,
  sheetColumnRows,
} from './template-structure'
import { t } from '#/copy'
import { formatTime } from '#/lib/format-date'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

export function useTemplateVersionFacts(
  version: NotebookTemplateVersion,
  versions: NotebookTemplateVersion[],
) {
  const sheets = useSheetDefinitions(versions)
  const users = useTemplateUsers(versions.map((v) => v.id))

  const names = useUserNames(
    [version.updatedByUserId, version.publishedByUserId].filter(
      (id): id is string => Boolean(id),
    ),
  )

  const previous = useMemo(
    () =>
      [...versions]
        .filter((v) => v.lifecycle !== 'draft' && v.version < version.version)
        .sort((a, b) => b.version - a.version)
        .at(0) ?? null,
    [versions, version.version],
  )

  const changes = useMemo(
    () =>
      diffTemplatePlacements(
        previous?.configuration.placements ?? null,
        version.configuration.placements,
        sheets.versionsById,
      ),
    [previous, version.configuration.placements, sheets.versionsById],
  )

  const recordCounts = useMemo(() => {
    const counts = new Map<string, number>()

    for (const record of users.data ?? []) {
      const id = record.source_notebook_template_version_id

      if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
    }

    return counts
  }, [users.data])

  const olderInUse = [...versions]
    .filter((v) => v.lifecycle === 'published' && v.version < version.version)
    .filter((v) => (recordCounts.get(v.id) ?? 0) > 0)
    .sort((a, b) => b.version - a.version)
    .slice(0, 2)
    .reverse()

  const protocolEntry = version.configuration.placements.find(
    (p) => p.kind === 'narrative' && p.blockType === 'protocol_reference',
  )

  const protocolPayload =
    protocolEntry?.kind === 'narrative' ? protocolEntry.payload : undefined

  const protocolName = z.string().safeParse(protocolPayload?.protocol).data

  const protocolLabel = protocolName
    ? `${protocolName} v${z.string().safeParse(protocolPayload?.version).data ?? ''}`.trim()
    : null

  const referencedModels = useMemo(() => {
    const labels = new Set<string>()

    for (const placement of version.configuration.placements) {
      if (placement.kind !== 'sheet') continue
      const sheet = sheets.versionsById.get(placement.definitionVersionId)

      for (const column of sheet?.configuration.columns ?? []) {
        const target = column.field.relationship?.target

        if (target?.kind === 'model') labels.add(target.modelKey)
      }
    }

    return [...labels]
  }, [version.configuration.placements, sheets.versionsById])

  const editedBy = version.updatedByUserId
    ? names.userLabel(version.updatedByUserId)
    : null

  const editedAt = version.updatedAt ? formatTime(version.updatedAt) : null

  return {
    sheets,
    users,
    previous,
    changes,
    recordCounts,
    olderInUse,
    protocolLabel,
    referencedModels,
    editedBy,
    editedAt,
  }
}

export function TemplateVersionInspector({
  version,
  versions,
  children,
}: {
  version: NotebookTemplateVersion
  versions: NotebookTemplateVersion[]
  children?: React.ReactNode
}) {
  const facts = useTemplateVersionFacts(version, versions)

  return (
    <VersionInspector
      version={version}
      previous={facts.previous}
      changes={facts.changes}
      isDraft={version.lifecycle === 'draft'}
      editedBy={facts.editedBy}
      editedAt={facts.editedAt}
      olderInUse={facts.olderInUse}
      recordCounts={facts.recordCounts}
      referencedModels={facts.referencedModels}
      protocolLabel={facts.protocolLabel}
    >
      {children}
    </VersionInspector>
  )
}

function VersionHeading({
  version,
  previous,
  isDraft,
  editedBy,
  editedAt,
}: {
  version: NotebookTemplateVersion
  previous: NotebookTemplateVersion | null
  isDraft: boolean
  editedBy: string | null
  editedAt: string | null
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <div className="font-heading text-doc font-semibold">
        {isDraft
          ? t('library.templates.templateSectionsBoard.draft')
          : t('library.templates.templateSectionsBoard.published')}{' '}
        v{version.version}
      </div>
      <span className="text-label text-fg-muted">
        {[
          previous
            ? t('library.templates.templateSectionsBoard.basedOnV', {
                version: previous.version,
              })
            : '',
          isDraft && editedBy
            ? t(
                editedAt
                  ? 'library.templates.templateSectionsBoard.editedByAt'
                  : 'library.templates.templateSectionsBoard.editedBy',
                { editedBy, editedAt: editedAt ?? '' },
              )
            : version.publishedAt
              ? t('library.templates.templateSectionsBoard.publishedOn', {
                  date: formatDate(version.publishedAt),
                })
              : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </div>
  )
}

function VersionInspector({
  version,
  previous,
  changes,
  isDraft,
  editedBy,
  editedAt,
  olderInUse,
  recordCounts,
  referencedModels,
  protocolLabel,
  children,
}: {
  version: NotebookTemplateVersion
  previous: NotebookTemplateVersion | null
  changes: ReturnType<typeof diffTemplatePlacements>
  isDraft: boolean
  editedBy: string | null
  editedAt: string | null
  olderInUse: NotebookTemplateVersion[]
  recordCounts: Map<string, number>
  referencedModels: string[]
  protocolLabel: string | null
  children?: React.ReactNode
}) {
  return (
    <Inspector
      label={t('library.templates.templateSectionsBoard.version')}
      width={320}
    >
      <VersionHeading
        version={version}
        previous={previous}
        isDraft={isDraft}
        editedBy={editedBy}
        editedAt={editedAt}
      />
      {children}
      <InspectorSection
        title={
          previous
            ? t('library.templates.templateSectionsBoard.changesSinceV', {
                version: previous.version,
              })
            : t('library.templates.templateSectionsBoard.firstVersion')
        }
      >
        {changes.length && previous ? (
          <FieldChangeList
            changes={changes}
            label={t('library.templates.templateSectionsBoard.changesSinceV', {
              version: previous.version,
            })}
          />
        ) : (
          <Muted>
            {previous
              ? t('library.templates.templateSectionsBoard.nothingChanged')
              : t('library.templates.templateSectionsBoard.everySectionIsNew')}
          </Muted>
        )}
      </InspectorSection>

      {isDraft ? (
        <InspectorSection
          title={t('library.templates.templateSectionsBoard.whenYouPublish')}
        >
          <Muted>
            {t(
              'library.templates.templateSectionsBoard.nothingAlreadyMadeChanges',
            )}{' '}
            {olderInUse.length
              ? t(
                  'library.templates.templateSectionsBoard.areToldVExistsEach',
                  {
                    join: olderInUse
                      .map((v, i) => {
                        const n = recordCounts.get(v.id) ?? 0

                        return t(
                          i === 0
                            ? 'library.templates.templateSectionsBoard.notebooksOnV'
                            : 'library.templates.templateSectionsBoard.countOnV',
                          { count: n, version: v.version },
                        )
                      })
                      .join(' and '),
                    version: version.version,
                  },
                )
              : ''}{' '}
            {t(
              'library.templates.templateSectionsBoard.newNotebooksStartFromV',
              { version: version.version },
            )}
          </Muted>
        </InspectorSection>
      ) : null}

      {protocolLabel || referencedModels.length ? (
        <InspectorSection
          title={t('library.templates.templateSectionsBoard.builtOn')}
        >
          <DescriptionList
            labelWidth={72}
            items={[
              ...(protocolLabel
                ? [
                    [
                      t('library.templates.templateSectionsBoard.protocol'),
                      <LinkedText key="protocol" text={protocolLabel} />,
                    ] satisfies [React.ReactNode, React.ReactNode],
                  ]
                : []),
              ...(referencedModels.length
                ? [
                    [
                      t('library.templates.templateSectionsBoard.models'),
                      referencedModels.map(modelLabel).join(', '),
                    ] satisfies [React.ReactNode, React.ReactNode],
                  ]
                : []),
            ]}
          />
        </InspectorSection>
      ) : null}
    </Inspector>
  )
}

const SOURCE_ICONS = {
  record: 'link',
  dataset: 'database',
  calculated: 'code',
  local: 'edit',
} as const

function SourceChip({ row }: { row: SheetColumnRowData }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-caption text-fg-muted">
      <Icon name={SOURCE_ICONS[row.sourceKind]} size={10} />
      {row.calculated ? <span className="mono">ƒx</span> : row.source}
    </span>
  )
}

type SheetColumnRowData = ReturnType<typeof sheetColumnRows>[number]

type SheetColumnEdit = Omit<
  React.ComponentProps<typeof ChangeColumnListDialog>,
  'open' | 'onOpenChange' | 'columnId' | 'columnLabel' | 'listId' | 'options'
>

/** Asks the table to open the choices dialog for a column. Read by the cell, so the columns stay put. */
const ChangeChoicesContext = createContext<((id: string) => void) | undefined>(
  undefined,
)

const NO_COLUMNS: Set<string> = new Set()

function ChoicesCell({ row }: { row: SheetColumnRowData }) {
  const change = useContext(ChangeChoicesContext)

  return change && row.choices ? (
    <Button
      type="button"
      variant="quiet"
      size="sm"
      onClick={() => change(row.id)}
    >
      {t('library.templates.changeColumnList.button')}
    </Button>
  ) : null
}

const choicesColumn: RegistryColumn<SheetColumnRowData> = {
  id: 'choices',
  header: t('library.templates.templateSectionsBoard.choices'),
  accessorFn: (row) => row.choices?.count ?? 0,
  enableSorting: false,
  cell: ({ row }) => <ChoicesCell row={row.original} />,
}

function SheetColumnsTable({
  name,
  rows,
  previousColumnIds,
  versionNumber,
  showVersionBadge,
  edit,
}: {
  name: string
  rows: SheetColumnRowData[]
  previousColumnIds: Set<string>
  versionNumber: number
  showVersionBadge: boolean
  /** Set on a draft template: choice columns get a way to change their list. */
  edit?: SheetColumnEdit
}) {
  const editable = Boolean(edit)
  const [changing, setChanging] = useState<string | null>(null)
  const target = rows.find((row) => row.id === changing)

  const columns = useMemo<RegistryColumn<SheetColumnRowData>[]>(
    () => [
      {
        id: 'column',
        header: t('library.templates.templateSectionsBoard.column'),
        accessorFn: (row) => row.label,
        cell: ({ row }) => {
          const isNew =
            showVersionBadge &&
            previousColumnIds.size > 0 &&
            !previousColumnIds.has(row.original.id)

          return (
            <>
              {row.original.label}
              {isNew ? (
                <span className="ml-1.5 rounded-sm bg-success-wash px-1 text-caption text-success-text">
                  v{versionNumber}
                </span>
              ) : null}
            </>
          )
        },
      },
      {
        id: 'source',
        header: t('library.templates.templateSectionsBoard.source'),
        accessorFn: (row) => (row.calculated ? 'ƒx' : row.source),
        cell: ({ row }) => <SourceChip row={row.original} />,
        meta: { cellClassName: 'text-label text-fg-muted' },
      },
      {
        id: 'type',
        header: t('library.templates.templateSectionsBoard.type'),
        accessorFn: (row) => row.type,
      },
      {
        id: 'unit',
        header: t('library.templates.templateSectionsBoard.unit'),
        accessorFn: (row) => row.unit ?? '—',
      },
      {
        id: 'required',
        header: t('common.states.required'),
        accessorFn: (row) => (row.required ? 1 : 0),
        cell: ({ row }) =>
          row.original.required
            ? t('library.templates.templateSectionsBoard.yes')
            : '—',
      },
      {
        id: 'rule',
        header: t('library.templates.templateSectionsBoard.rule'),
        accessorFn: (row) =>
          row.calculated ? `= ${row.rule}` : (row.rule ?? '—'),
        meta: { cellClassName: 'min-w-[200px]! whitespace-normal!' },
        cell: ({ row }) =>
          row.original.calculated ? (
            <span className="text-label">= {row.original.rule}</span>
          ) : (
            (row.original.rule ?? '—')
          ),
      },
      ...(editable ? [choicesColumn] : []),
    ],
    [editable, previousColumnIds, showVersionBadge, versionNumber],
  )

  return (
    <ChangeChoicesContext value={edit ? setChanging : undefined}>
      {edit && target?.choices ? (
        <ChangeColumnListDialog
          {...edit}
          key={target.id}
          open
          onOpenChange={(next) => {
            if (!next) setChanging(null)
          }}
          columnId={target.id}
          columnLabel={target.label}
          listId={target.choices.listId}
          options={target.choices.options}
        />
      ) : null}
      <TableBox>
        <RegistryGrid
          label={`${name} columns`}
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          selectable={false}
          // The Choices button is the only way to edit a column's choices, so
          // no column here may be hidden to fit.
          fit={false}
        />
      </TableBox>
    </ChangeChoicesContext>
  )
}

export function TemplateSheetBlock({
  placement,
  sheets,
  draftVersion,
}: {
  placement: Extract<NotebookTemplatePlacement, { kind: 'sheet' }>
  sheets: ReturnType<typeof useSheetDefinitions>

  draftVersion: NotebookTemplateVersion | null
}) {
  const sheet = sheets.versionsById.get(placement.definitionVersionId)

  const definition = sheet
    ? sheets.definitionsById.get(sheet.definitionId)
    : undefined

  const rows = sheet ? sheetColumnRows(sheet.configuration) : []
  const name = placementName(placement)

  return (
    <Card padding="none" className="flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <Icon
          name="table"
          size={14}
          aria-hidden="true"
          className="self-center text-fg-muted"
        />
        <span className="font-semibold">{name}</span>
        <span className="text-label text-fg-muted">
          {t('library.templates.notebook.sheetColumns', {
            count: rows.length,
          })}
        </span>
      </div>
      {definition?.description ? (
        <p className="m-0 text-label text-fg-muted">
          <LinkedText text={definition.description} />
        </p>
      ) : null}
      {rows.length ? (
        <SheetColumnsTable
          name={name}
          rows={rows}
          previousColumnIds={NO_COLUMNS}
          versionNumber={draftVersion?.version ?? 0}
          showVersionBadge={false}
          edit={
            draftVersion && sheet && definition
              ? {
                  templateVersion: draftVersion,
                  placementId: placement.id,
                  sectionName: name,
                  sheet,
                  definition,
                }
              : undefined
          }
        />
      ) : (
        <Muted>{t('library.templates.notebook.sheetLoading')}</Muted>
      )}
      {draftVersion && sheet && definition ? (
        <div>
          <AddSheetColumnButton
            templateVersion={draftVersion}
            placementId={placement.id}
            sectionName={name}
            sheet={sheet}
            definition={definition}
          />
        </div>
      ) : null}
    </Card>
  )
}

export function TemplateSectionBlock({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <SectionHeading>{label}</SectionHeading>
      <Card
        tone="plain"
        padding="none"
        className="border-dashed border-border-strong p-3 text-label text-fg-muted"
      >
        {t(
          'library.templates.templateSectionsBoard.anEmptySectionEachNotebook',
        )}
      </Card>
    </div>
  )
}
