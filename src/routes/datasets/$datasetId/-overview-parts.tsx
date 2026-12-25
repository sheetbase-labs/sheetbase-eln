import { useQuery } from '@tanstack/react-query'

import { DatasetIssueActions } from '#/components/datasets/dataset-inspector'
import { RecordLinkValue } from '#/components/datasets/record-link-value'
import { toDatasetImportRow } from '#/components/datasets/dataset-import-row'
import { datasetValidation } from '#/components/datasets/datasets-data'
import type { DatasetListRow } from '#/components/datasets/datasets-data'
import { formatDatasetValue } from '#/components/datasets/value-action-presentation'
import { usePersonNames } from '#/components/models/person-names'
import { DescriptionList, Muted, Section } from '#/components/ui/layout'
import { Status } from '#/components/ui/status'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import type { DatasetRowValues } from '#/lib/dataset-product'
import { fetchDatasetImports, importQueryKeys } from '#/lib/import/data'
import { notebookDataClient } from '#/lib/notebook-data'
import { linkedRecordIds, useRecordLinkLabels } from '#/lib/record-link-labels'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import { t } from '#/copy'

const PREVIEW_ROWS = 10
const PREVIEW_COLUMNS = 6

/** Blank columns named beside the row count; more than this are counted. */
const NAMED_COLUMNS = 3

interface PreviewField {
  field_id: string
  key: string
  label: string
  logical_type: string
}

interface PreviewPage {
  totalCount: number
  rows: { rowId: string; values: DatasetRowValues }[]
}

function useDatasetPreview(datasetId: string) {
  const schemaVersion = useQuery({
    queryKey: ['ui-port', 'dataset-schema-version', datasetId],
    queryFn: async () => {
      const rows = await notebookDataClient.list<{
        schema_version_id: string
      }>('datasets', `?id=eq.${datasetId}&select=schema_version_id`)

      return rows.at(0)?.schema_version_id ?? null
    },
  })

  const page = useQuery({
    queryKey: ['ui-port', 'dataset-preview-rows', datasetId],
    queryFn: () =>
      notebookDataClient.rpc<PreviewPage>('query_dataset_rows', {
        p_dataset_id: datasetId,
        p_limit: PREVIEW_ROWS,
        p_offset: 0,
      }),
  })

  const fields = useQuery({
    queryKey: ['ui-port', 'dataset-fields', schemaVersion.data],
    queryFn: () =>
      notebookDataClient.list<PreviewField>(
        'dataset_schema_version_fields',
        `?schema_version_id=eq.${schemaVersion.data}&order=display_order.asc&select=field_id,key,label,logical_type`,
      ),
    enabled: Boolean(schemaVersion.data),
  })

  const rows = page.data?.rows ?? []
  const all = fields.data ?? []
  const blank = new Set(all.filter((field) => !hasValues(rows, [field])))
  const filled = all.filter((field) => !blank.has(field))

  return {
    page,
    rows,
    columns: (filled.length ? filled : all).slice(0, PREVIEW_COLUMNS),
    // Named beside the row count, so a column left out is never a surprise.
    blank: filled.length ? [...blank] : [],
    planned:
      rows.length > 0 &&
      all.length > 0 &&
      filled.length === 0 &&
      (page.data?.totalCount ?? 0) <= rows.length,
  }
}

function rowCountLine(
  shown: number,
  total: number,
  blank: readonly PreviewField[],
): string {
  if (blank.length === 0)
    return t('data.datasetOverview.firstRowsCount', { shown, total })

  return blank.length > NAMED_COLUMNS
    ? t('data.datasetOverview.firstRowsBlankMany', {
        shown,
        total,
        count: blank.length,
      })
    : t('data.datasetOverview.firstRowsBlank', {
        shown,
        total,
        columns: blank.map((field) => field.label).join(', '),
      })
}

function readsLeft(logicalType: string): boolean {
  return logicalType === 'text' || logicalType === 'reference'
}

function hasValues(
  rows: PreviewPage['rows'],
  columns: readonly PreviewField[],
): boolean {
  return rows.some((row) =>
    columns.some((f) => {
      const value = row.values[f.field_id]

      return Array.isArray(value)
        ? value.length > 0
        : value !== null && value !== undefined && value !== ''
    }),
  )
}

export function DatasetFirstRows({ dataset }: { dataset: DatasetListRow }) {
  const {
    page,
    rows: read,
    columns,
    blank,
    planned,
  } = useDatasetPreview(dataset.uuid)

  // A row with nothing in the columns shown says nothing in a preview.
  const rows = read.filter((row) => hasValues([row], columns))

  const linkIds = linkedRecordIds(
    rows.flatMap((row) =>
      columns
        .filter((f) => f.logical_type === 'reference')
        .map((f) => row.values[f.field_id]),
    ),
  )

  const labels = useRecordLinkLabels(linkIds).data ?? {}

  const general = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
  })

  const people = usePersonNames(
    columns.some((f) => f.logical_type === 'person'),
  )

  // Planned rows with nothing filled in yet are one line, not a table of dashes.
  if (planned)
    return (
      <Section title={t('data.datasetOverview.firstRows')}>
        <Muted>
          {t('data.datasetOverview.rowsNotFilledIn', { count: dataset.rows })}
        </Muted>
      </Section>
    )

  return (
    <Section
      title={t('data.datasetOverview.firstRows')}
      count={
        rows.length ? rowCountLine(rows.length, dataset.rows, blank) : undefined
      }
    >
      {rows.length && columns.length ? (
        <TableBox>
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((field) => (
                  <TableHead
                    key={field.field_id}
                    align={readsLeft(field.logical_type) ? undefined : 'right'}
                  >
                    {field.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.rowId}>
                  {columns.map((field) => (
                    <TableCell
                      key={field.field_id}
                      align={
                        readsLeft(field.logical_type) ? undefined : 'right'
                      }
                      className="num max-w-[240px] truncate"
                    >
                      {field.logical_type === 'reference' ? (
                        <RecordLinkValue
                          value={row.values[field.field_id]}
                          labels={labels}
                        />
                      ) : (
                        formatDatasetValue(
                          field.logical_type,
                          row.values[field.field_id],
                          people,
                          general.data?.numberFormat,
                        )
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableBox>
      ) : page.isPending ? null : (
        <Muted>
          {read.length && columns.length
            ? t('data.datasetOverview.firstRowsAllBlank', {
                count: read.length,
              })
            : t('data.datasetOverview.noRowsYet')}
        </Muted>
      )}
    </Section>
  )
}

function checkItems(
  dataset: DatasetListRow,
): [React.ReactNode, React.ReactNode][] {
  // The header colours the problem from datasetValidation; the checks use the
  // same tone so one problem is never red in one place and amber in another.
  const tone = datasetValidation(dataset).tone

  const flagged = (value: React.ReactNode, none: string) =>
    value ? <Status tone={tone}>{value}</Status> : none

  return [
    [
      t('data.datasetOverview.valueFlags'),
      flagged(dataset.issues, t('data.datasetOverview.noneOpen')),
    ],
    [
      t('data.datasetOverview.outOfLimits'),
      flagged(dataset.outOfRange, t('data.datasetOverview.none')),
    ],
    [
      t('data.datasetOverview.missingUnits'),
      flagged(
        dataset.missingUnitFields.join(', '),
        t('data.datasetOverview.none'),
      ),
    ],
  ]
}

export function DatasetChecks({ dataset }: { dataset: DatasetListRow }) {
  const imports = useQuery({
    queryKey: importQueryKeys.imports(dataset.uuid),
    queryFn: () => fetchDatasetImports(notebookDataClient, dataset.uuid),
  })

  const last = imports.data?.at(0)
  const lastRow = last ? toDatasetImportRow(last) : null

  const clear =
    !dataset.issues &&
    !dataset.outOfRange &&
    dataset.missingUnitFields.length === 0

  // Three rows that all say "None" are one line when nothing needs a look.
  const items = clear ? [] : checkItems(dataset)

  if (lastRow)
    items.push([
      t('data.datasetOverview.lastImport'),
      lastRow.rows > 0
        ? t('data.datasetOverview.lastImportLine', {
            when: lastRow.when,
            count: lastRow.rows,
            result: lastRow.result.label,
          })
        : t('data.datasetOverview.lastImportNoRows', {
            when: lastRow.when,
            result: lastRow.result.label,
          }),
    ])

  return (
    <Section
      title={t('data.datasetOverview.checks')}
      count={dataset.issues || undefined}
    >
      {clear ? <Muted>{t('data.datasetOverview.allClear')}</Muted> : null}
      {items.length ? <DescriptionList items={items} /> : null}
      {dataset.issues ? <DatasetIssueActions dataset={dataset} /> : null}
    </Section>
  )
}
