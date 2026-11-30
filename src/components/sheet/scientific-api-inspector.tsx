import { rich, t } from '#/copy'
import { useState } from 'react'
import { z } from 'zod'
import { buildScientificApiExamples } from './scientific-api-examples'
import { gridStoredText } from './grid-client-values'

import type {
  ScientificColumnWire,
  ScientificTableWire,
} from '#/lib/scientific-sheet-data'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'

const postgresType = {
  text: 'text',
  integer: 'bigint',
  decimal: 'numeric',
  boolean: 'boolean',
  date: 'date',
  timestamp: 'timestamptz',
  time: 'time',
  duration: 'numeric',
  well: 'text',
  person: 'text',
  category: 'uuid',
  reference: 'uuid',
} satisfies Record<ScientificColumnWire['logical_type'], string>

const restType = {
  text: t('notebook.scientificApiInspector.jsonString'),
  integer: t('notebook.scientificApiInspector.jsonInteger'),
  decimal: t('notebook.scientificApiInspector.jsonNumber'),
  boolean: t('notebook.scientificApiInspector.jsonBoolean'),
  date: t('notebook.scientificApiInspector.yyyyMmDdString'),
  timestamp: t('notebook.scientificApiInspector.iso8601String'),
  time: t('notebook.scientificApiInspector.timeString'),
  duration: t('notebook.scientificApiInspector.durationSeconds'),
  well: t('notebook.scientificApiInspector.wellString'),
  person: t('notebook.scientificApiInspector.personUserId'),
  category: t('notebook.scientificApiInspector.optionUuidString'),
  reference: t('notebook.scientificApiInspector.referencedRowUuidString'),
} satisfies Record<ScientificColumnWire['logical_type'], string>

function describeUnit(unit: ScientificColumnWire['unit']) {
  if (!unit) return t('common.states.none')
  const symbol = unit.symbol ?? null
  const parsedCode = z.string().safeParse(unit.code)
  const code = parsedCode.success ? parsedCode.data : null

  return symbol && code && symbol !== code
    ? `${symbol} (${code})`
    : (symbol ?? code ?? t('common.states.none'))
}

function describeValidation(column: ScientificColumnWire) {
  const rules = Object.entries(column.validation)
    .map(
      ([key, value]) =>
        `${key}: ${value === null ? 'null' : gridStoredText(value)}`,
    )
    .join(', ')

  if (column.logical_type === 'category')
    return `${column.options.length} allowed option${column.options.length === 1 ? '' : 's'}`

  return (
    rules || t('notebook.scientificApiInspector.databaseTypeValidationOnly')
  )
}

interface ScientificApiInspectorProps {
  table: ScientificTableWire
  selectedRowId?: string
  selectedRowVersion?: number
  selectedColumnId?: string
}

function ScientificApiIdentity({
  table,
  selectedRowId,
  selectedRowVersion,
  selectedColumnId,
}: ScientificApiInspectorProps) {
  const selectedColumn = table.columns.find(
    (column) => column.id === selectedColumnId,
  )

  return (
    <section aria-labelledby={`api-identity-${table.id}`}>
      <h3 id={`api-identity-${table.id}`} className="font-semibold">
        {t('notebook.scientificApiInspector.sheetIdentity')}
      </h3>
      <dl className="mt-2 grid grid-cols-[8rem_1fr] gap-2">
        <dt className="text-muted-foreground">
          {t('notebook.scientificApiInspector.displayName')}
        </dt>
        <dd>{table.name}</dd>
        <dt className="text-muted-foreground">
          {t('notebook.scientificApiInspector.restResource')}
        </dt>
        <dd className="break-all font-mono">/api/db/{table.resource_name}</dd>
        <dt className="text-muted-foreground">
          {t('notebook.scientificApiInspector.stableTableId')}
        </dt>
        <dd className="break-all font-mono">{table.id}</dd>
        <dt className="text-muted-foreground">
          {t('notebook.scientificApiInspector.schemaVersion')}
        </dt>
        <dd>{table.schema_version}</dd>
        {selectedRowId ? (
          <>
            <dt className="text-muted-foreground">
              {t('notebook.scientificApiInspector.selectedRow')}
            </dt>
            <dd className="break-all font-mono">
              {t(
                'notebook.scientificApiInspector.selectedrowidVersionSelectedrowversion',
                {
                  selectedRowId,
                  selectedRowVersion: selectedRowVersion ?? '',
                },
              )}
            </dd>
          </>
        ) : null}
        {selectedColumn ? (
          <>
            <dt className="text-muted-foreground">
              {t('notebook.scientificApiInspector.selectedColumn')}
            </dt>
            <dd>
              {selectedColumn.label} ·{' '}
              <span className="font-mono">{selectedColumn.field_name}</span> ·{' '}
              <span className="font-mono">{selectedColumn.id}</span>
            </dd>
          </>
        ) : null}
      </dl>
    </section>
  )
}

function ScientificApiFields({
  table,
}: Pick<ScientificApiInspectorProps, 'table'>) {
  return (
    <section aria-labelledby={`api-fields-${table.id}`}>
      <h3 id={`api-fields-${table.id}`} className="font-semibold">
        {t('notebook.scientificApiInspector.fields')}
      </h3>
      <TableBox className="mt-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                {t('notebook.scientificApiInspector.gridApiIdentity')}
              </TableHead>
              <TableHead>
                {t('notebook.scientificApiInspector.types')}
              </TableHead>
              <TableHead>{t('notebook.scientificApiInspector.unit')}</TableHead>
              <TableHead>
                {t('notebook.scientificApiInspector.rules')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.columns.map((column) => (
              <TableRow key={column.id}>
                <TableCell className="align-top">
                  <span className="block font-medium">{column.label}</span>
                  <span className="block font-mono">{column.field_name}</span>
                  <span className="block break-all text-muted-foreground">
                    {column.id}
                  </span>
                </TableCell>
                <TableCell className="align-top">
                  <span className="block">
                    {t(
                      'notebook.scientificApiInspector.postgresqlPostgrestype',
                      { postgresType: postgresType[column.logical_type] },
                    )}
                  </span>
                  <span className="block text-muted-foreground">
                    {t('notebook.scientificApiInspector.restResttype', {
                      restType: restType[column.logical_type],
                    })}
                  </span>
                </TableCell>
                <TableCell className="align-top">
                  {describeUnit(column.unit)}
                </TableCell>
                <TableCell className="align-top">
                  {column.nullable
                    ? t('notebook.scientificApiInspector.mayBeEmpty')
                    : t('common.states.required')}{' '}
                  · {describeValidation(column)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableBox>
    </section>
  )
}

function ScientificApiAuthentication({
  table,
}: Pick<ScientificApiInspectorProps, 'table'>) {
  return (
    <section aria-labelledby={`api-access-${table.id}`}>
      <h3 id={`api-access-${table.id}`} className="font-semibold">
        {t('notebook.scientificApiInspector.authentication')}
      </h3>
      <p className="mt-2">
        {rich('notebook.scientificApiInspector.browserCode', {
          resource: table.resource_name,
          code: (text) => <code>{text}</code>,
        })}
      </p>
      <p className="mt-1 text-muted-foreground">
        {rich('notebook.scientificApiInspector.externalIntegrations', {
          code: (text) => <code>{text}</code>,
        })}
      </p>
    </section>
  )
}

function ScientificApiExamples({
  table,
  selectedRowId,
  selectedRowVersion,
}: Pick<
  ScientificApiInspectorProps,
  'table' | 'selectedRowId' | 'selectedRowVersion'
>) {
  const [copied, setCopied] = useState<string | null>(null)

  const examples = buildScientificApiExamples(table, {
    rowId: selectedRowId,
    rowVersion: selectedRowVersion,
  })

  const copy = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value)
    setCopied(id)
  }

  return (
    <section aria-labelledby={`api-examples-${table.id}`}>
      <h3 id={`api-examples-${table.id}`} className="font-semibold">
        {t('notebook.scientificApiInspector.authenticatedRequestExamples')}
      </h3>
      <div className="mt-2 space-y-3">
        {examples.map((example) => (
          <div key={example.id} className="rounded border bg-background p-2">
            <div className="mb-2 flex items-center justify-between gap-2">
              <strong>{example.title}</strong>
              <button
                type="button"
                onClick={() => void copy(example.id, example.code)}
              >
                {copied === example.id
                  ? t('common.states.copied')
                  : t('common.actions.copy')}
              </button>
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs">
              {example.code}
            </pre>
          </div>
        ))}
      </div>
    </section>
  )
}

function ScientificApiFormulas({
  table,
}: Pick<ScientificApiInspectorProps, 'table'>) {
  return (
    <section aria-labelledby={`api-formulas-${table.id}`}>
      <h3 id={`api-formulas-${table.id}`} className="font-semibold">
        {t('notebook.scientificApiInspector.formulasAndCalculatedResults')}
      </h3>
      <p className="mt-2">
        {rich('notebook.scientificApiInspector.formulaStorage', {
          code: (text) => <code>{text}</code>,
        })}
      </p>
      <p className="mt-1 text-muted-foreground">
        {rich('notebook.scientificApiInspector.calculatedValues', {
          code: (text) => <code>{text}</code>,
        })}
      </p>
    </section>
  )
}

export function ScientificApiInspector(props: ScientificApiInspectorProps) {
  return (
    <details className="mt-3 rounded-md border bg-muted/20 text-xs">
      <summary className="cursor-pointer px-3 py-2 font-medium">
        {t('notebook.scientificApiInspector.apiInspector')}
      </summary>
      <div className="space-y-5 border-t px-3 py-4">
        <ScientificApiIdentity {...props} />
        <ScientificApiFields table={props.table} />
        <ScientificApiAuthentication table={props.table} />
        <ScientificApiExamples
          table={props.table}
          selectedRowId={props.selectedRowId}
          selectedRowVersion={props.selectedRowVersion}
        />
        <ScientificApiFormulas table={props.table} />
      </div>
    </details>
  )
}
