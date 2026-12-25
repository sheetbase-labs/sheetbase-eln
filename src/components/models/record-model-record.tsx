import { useFieldPluginTypes } from '#/components/extensions/table-hooks'
import { usePersonNames } from './person-names'
import { PluginScreen } from '#/components/extensions/plugin-screen'
import {
  operationAccess,
  usePluginPoints,
} from '#/components/extensions/use-plugin-points'
import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { DescriptionList, Section } from '#/components/ui/layout'
import { SpecVerdictBadge } from '#/components/results/spec-verdict'
import { describeLimits, useRecordQuality } from '#/lib/result-quality'
import { pickerStatus } from '#/components/record-picker/record-picker-data'
import { formatDate, notebookDataClient } from '#/lib/notebook-data'
import { typeForVersion } from '#/lib/model-subtypes'
import { useModelTypes, useTypeFields } from './model-subtype-data'
import { displayModelFieldValue, modelFieldValueText } from '#/lib/model-fields'
import type { ModelFieldDefinition } from '#/lib/model-fields'
import { headerFieldsOf } from '#/lib/model-header-fields'
import {
  laterAddedModelFields,
  recordFieldValue,
  useRecordModelFields,
  useRecordModelRecord,
  useRecordModelTimeline,
  useRecordModelUsedBy,
  useWorkspaceRecordModel,
} from './models-data'
import { RecordModelEditDialog } from './record-model-edit-dialog'
import { recordEntity } from './record-instant'
import { useInstantRow } from '#/lib/instant'
import { rich, t } from '#/copy'
import { hasCapability } from '#/lib/capability'
import { RegistryLineage } from '#/components/registry/registry-lineage'
import { Notice } from '#/components/ui/alert'
import { isRecordFormulaField } from '#/lib/record-formula'
import { useRecordFormulas } from './record-formulas'
import type { RecordFormulaStatus } from './record-formulas'
import { linkifyIdentifiers } from '#/components/ui/linked-ids'
import { SectionHeading } from '#/components/ui/section-heading'

function fieldSections(fields: ModelFieldDefinition[]) {
  const groups = new Map<string, ModelFieldDefinition[]>()

  for (const field of fields) {
    const name = field.section ?? ''
    groups.set(name, [...(groups.get(name) ?? []), field])
  }

  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : 0) - (b === '' ? 1 : 0))
    .map(([name, grouped]) => ({ name, fields: grouped }))
}

function usePinnedFields(
  modelKey: string,
  versionId: string | null | undefined,
) {
  const types = useModelTypes()

  const pinnedType = typeForVersion(types.data ?? [], versionId)

  const subtype = pinnedType && pinnedType.key !== modelKey ? pinnedType : null

  const ownFields = useRecordModelFields(
    versionId && !subtype && !types.isLoading ? modelKey : '',
    notebookDataClient,
    versionId ?? undefined,
  )

  const chainFields = useTypeFields(
    types.data,
    modelKey,
    subtype?.key ?? null,
    versionId ?? null,
    { enabled: Boolean(subtype) },
  )

  const fieldsQuery = subtype
    ? {
        data: chainFields.data?.flatMap((group) => group.fields),
        isError: chainFields.isError,
        isLoading: chainFields.isLoading,
      }
    : {
        data: ownFields.data,
        isError: ownFields.isError,
        isLoading: ownFields.isLoading || types.isLoading,
      }

  return { subtype, fieldsQuery }
}

// Typing from refused saves, by record, until the dialog is closed.
const leftBehind = new Map<string, Record<string, string | boolean>>()

function useRecordPage({
  modelKey,
  recordId,
  role,
}: {
  modelKey: string
  recordId: string
  role?: string | null
}) {
  const model = useWorkspaceRecordModel(modelKey)
  const recordQuery = useRecordModelRecord(recordId)

  const { subtype, fieldsQuery } = usePinnedFields(
    modelKey,
    recordQuery.data?.model_version_id,
  )

  const usedByQuery = useRecordModelUsedBy(recordId)
  const quality = useRecordQuality(model.data?.workspace_id, modelKey, recordId)
  const timelineQuery = useRecordModelTimeline(recordId)
  const pluginPoints = usePluginPoints()
  const fieldTypeLinks = useFieldPluginTypes(modelKey)

  const [editing, setEditing] = useState(false)

  // Typing from a refused save, to open the dialog with again. Kept past the
  // page closing, so a refusal that lands after the person moved on is still
  // there when they come back.
  const [typed, setTyped] = useState(() => leftBehind.get(recordId) ?? null)
  const fields = fieldsQuery.data ?? []
  const record = useInstantRow(recordEntity, recordQuery.data)
  const usedBy = usedByQuery.data ?? []
  const timeline = timelineQuery.data ?? []

  const laterFields = record ? laterAddedModelFields(fields, record) : []
  const results = quality.results
  const resultByField = new Map(results.map((r) => [r.fieldName, r] as const))
  const limitsByField = quality.limitsByField

  const labelOf = (fieldName: string) =>
    fields.find((f) => f.fieldName === fieldName)?.label ?? fieldName

  const failing = results.filter((r) => r.verdict === 'fail')
  const alerting = results.filter((r) => r.verdict === 'alert')
  const status = record ? pickerStatus(record.status) : null
  const isRegistry = Boolean(model.data?.is_registry)

  const shownByPanel = new Set(
    (fieldTypeLinks.data ?? [])
      .filter((link) =>
        pluginPoints.panels.some(
          (panel) =>
            panel.extensionKey === link.plugin_key &&
            (!panel.declaration.models ||
              panel.declaration.models.includes(modelKey)),
        ),
      )
      .map((link) => link.field_name),
  )

  const canWrite = hasCapability(role, 'record.create')

  const formulas = useRecordFormulas(
    recordId,
    fields,
    Boolean(record?.model_version_id) && !record?.archived_at,
  )

  return {
    formulas,
    modelKey,
    model,
    recordQuery,
    fieldsQuery,
    fields,
    record,
    subtype,
    quality,
    usedBy,
    timeline,
    timelineQuery,
    pluginPoints,
    editing,
    setEditing,
    typed,
    setTyped,
    laterFields,
    resultByField,
    limitsByField,
    labelOf,
    failing,
    alerting,
    status,
    isRegistry,
    shownByPanel,
    canWrite,
  }
}

type RecordPage = ReturnType<typeof useRecordPage>

export function RecordModelDetails({
  moreDetails,
  beside,
  ...props
}: {
  modelKey: string
  recordId: string
  role?: string | null

  /** Rows after the model's own fields. */
  moreDetails?: [React.ReactNode, React.ReactNode][]

  /** A section next to Details, under it on a narrow page. */
  beside?: React.ReactNode
}) {
  const page = useRecordPage(props)

  return <RecordBody page={page} moreDetails={moreDetails} beside={beside} />
}

function RecordBody({
  page,
  moreDetails,
  beside,
}: {
  page: RecordPage
  moreDetails?: [React.ReactNode, React.ReactNode][]
  beside?: React.ReactNode
}) {
  const {
    modelKey,
    record,
    quality,
    failing,
    alerting,
    labelOf,
    laterFields,
    editing,
    setEditing,
    typed,
    setTyped,
    fields,
  } = page

  return (
    <div className="flex min-w-0 flex-col gap-5 px-4 py-4 md:px-6">
      {quality.onHold ? (
        <Notice icon={false} role="status">
          {t('quality.retention.recordBanner')}
        </Notice>
      ) : null}
      {failing.length ? (
        <Notice tone="bad" icon={false} role="status">
          {t('quality.limits.outOfSpecBanner', {
            fields: failing.map((r) => labelOf(r.fieldName)).join(', '),
          })}
        </Notice>
      ) : alerting.length ? (
        <Notice icon={false} role="status">
          {t('quality.limits.alertBanner', {
            fields: alerting.map((r) => labelOf(r.fieldName)).join(', '),
          })}
        </Notice>
      ) : null}
      {laterFields.length ? (
        <Notice icon={false}>
          {rich('library.models.recordModelRecord.addedToThisModelLater', {
            fields: laterFields.map((field) => field.label).join(', '),
            span: (text) => <span className="font-medium">{text}</span>,
          })}
        </Notice>
      ) : null}

      {beside ? (
        <div className="@container">
          <div className="grid items-start gap-x-10 gap-y-6 @2xl:grid-cols-2">
            <RecordDetails page={page} moreDetails={moreDetails} />
            {beside}
          </div>
        </div>
      ) : (
        <RecordDetails page={page} moreDetails={moreDetails} />
      )}

      {record && (editing || typed) ? (
        <RecordModelEditDialog
          open
          onOpenChange={(open) => {
            setEditing(open)

            if (!open) {
              setTyped(null)
              leftBehind.delete(record.id)
            }
          }}
          recordId={record.id}
          modelKey={modelKey}
          fields={fields.filter((field) => field.lifecycle === 'active')}
          stored={record.custom_fields}
          typed={typed}
          onSaved={() => void page.formulas.refresh()}
          onFailed={(values) => {
            leftBehind.set(record.id, values)
            setTyped(values)
          }}
        />
      ) : null}

      <RecordPanels page={page} />
    </div>
  )
}

function RecordDetails({
  page,
  moreDetails,
}: {
  page: RecordPage
  moreDetails?: [React.ReactNode, React.ReactNode][]
}) {
  const { record, fieldsQuery, canWrite, setEditing } = page

  const canEdit =
    canWrite &&
    Boolean(record?.model_version_id) &&
    !fieldsQuery.isError &&
    !fieldsQuery.isLoading

  return (
    <Section
      title={t('library.models.recordModelRecord.details')}
      action={
        canEdit ? (
          <Button size="sm" onClick={() => setEditing(true)}>
            {t('library.models.recordModelRecord.editDetails')}
          </Button>
        ) : null
      }
    >
      {record && !record.model_version_id ? (
        <p role="status" className="text-label text-fg-muted">
          {t('library.models.recordModelRecord.thisLegacyRecordHasNo')}
        </p>
      ) : null}
      {fieldsQuery.isError ? (
        <p role="alert">
          {t('library.models.recordModelRecord.theRecordsModelVersionIs')}
        </p>
      ) : record && !fieldsQuery.isLoading ? (
        <RecordDetailValues
          page={page}
          record={record}
          moreDetails={moreDetails}
        />
      ) : (
        <p className="text-label text-fg-muted">
          {t('library.models.recordModelRecord.loadingFields')}
        </p>
      )}
    </Section>
  )
}

function RecordDetailValues({
  page,
  record,
  moreDetails,
}: {
  page: RecordPage
  record: NonNullable<RecordPage['record']>
  moreDetails?: [React.ReactNode, React.ReactNode][]
}) {
  const {
    subtype,
    fields,
    shownByPanel,
    resultByField,
    limitsByField,
    formulas,
  } = page

  const people = usePersonNames(
    fields.some((field) => field.logicalType === 'person'),
  )

  const inHeader = new Set(
    headerFieldsWithValues(fields, record).map((f) => f.fieldName),
  )

  const meta: [React.ReactNode, React.ReactNode][] = [
    ...(subtype
      ? [
          [t('library.models.recordModelRecord.type'), subtype.name] satisfies [
            React.ReactNode,
            React.ReactNode,
          ],
        ]
      : []),
    ...(!record.model_version_id
      ? Object.entries(record.custom_fields ?? {}).map<
          [React.ReactNode, React.ReactNode]
        >(([key, value]) => [
          key,
          value == null ? '—' : modelFieldValueText(value),
        ])
      : []),
  ]

  const groups = fieldSections(
    fields.filter(
      (f) => !shownByPanel.has(f.fieldName) && !inHeader.has(f.fieldName),
    ),
  )

  // The model's loose fields and the extra rows read as one list.
  const joined = groups.some((group) => group.name === '')

  const fieldRow = (
    field: ModelFieldDefinition,
  ): [React.ReactNode, React.ReactNode] => {
    const shown = recordFieldText(field, record, people)
    const result = resultByField.get(field.fieldName)
    const limits = limitsByField.get(field.fieldName)

    if (isRecordFormulaField(field))
      return [
        field.label,
        <CalculatedValue
          key={field.id}
          shown={shown}
          calculation={formulas.byField[field.fieldName]}
        />,
      ]

    if (!result) return [field.label, linkifyIdentifiers(shown)]

    return [
      field.label,
      <span
        key={field.id}
        className="flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        <span>{shown}</span>
        <SpecVerdictBadge
          verdict={result.verdict}
          title={
            limits
              ? t('quality.limits.limitsTip', { range: describeLimits(limits) })
              : undefined
          }
        />
      </span>,
    ]
  }

  return (
    <div className="@container">
      <div className="grid items-start gap-x-10 gap-y-5 @2xl:grid-cols-2">
        {meta.length ? <DescriptionList items={meta} /> : null}
        {groups.map((group) => (
          <div key={group.name} className="min-w-0">
            {group.name ? (
              <SectionHeading as="h3" level="small" className="mb-1.5">
                {group.name}
              </SectionHeading>
            ) : null}
            <DescriptionList
              items={[
                ...group.fields.map(fieldRow),
                ...(group.name === '' ? (moreDetails ?? []) : []),
              ]}
            />
          </div>
        ))}
        {moreDetails && !joined ? (
          <DescriptionList items={moreDetails} />
        ) : null}
      </div>
    </div>
  )
}

function CalculatedValue({
  shown,
  calculation,
}: {
  shown: string
  calculation: RecordFormulaStatus | undefined
}) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <span>{shown}</span>
      <span
        className={
          calculation?.status === 'error'
            ? 'text-label text-danger-text'
            : 'text-label text-fg-muted'
        }
      >
        {calculation?.message ??
          t('library.models.recordModelRecord.calculated')}
      </span>
    </span>
  )
}

function recordFieldText(
  field: ModelFieldDefinition,
  record: Pick<
    NonNullable<RecordPage['record']>,
    'custom_fields' | 'properties'
  >,
  people: ReadonlyMap<string, string> | undefined,
): string {
  const raw = recordFieldValue(record, field.fieldName)

  return field.logicalType === 'date'
    ? formatDate(raw == null ? null : modelFieldValueText(raw))
    : displayModelFieldValue(field, raw, people)
}

function headerFieldsWithValues(
  fields: ModelFieldDefinition[],
  record: Pick<
    NonNullable<RecordPage['record']>,
    'custom_fields' | 'properties'
  >,
): ModelFieldDefinition[] {
  return headerFieldsOf(fields).filter((field) => {
    const raw = recordFieldValue(record, field.fieldName)

    return raw != null && raw !== '' && !(Array.isArray(raw) && !raw.length)
  })
}

export function useRecordHeaderFacts(
  modelKey: string,
  recordId: string,
): { label: string; value: string }[] {
  const recordQuery = useRecordModelRecord(recordId)
  const record = useInstantRow(recordEntity, recordQuery.data)

  const { fieldsQuery } = usePinnedFields(modelKey, record?.model_version_id)

  const shown = record
    ? headerFieldsWithValues(fieldsQuery.data ?? [], record)
    : []

  const people = usePersonNames(
    shown.some((field) => field.logicalType === 'person'),
  )

  if (!record) return []

  return shown.map((field) => ({
    label: field.label,
    value: recordFieldText(field, record, people),
  }))
}

function RecordPanels({ page }: { page: RecordPage }) {
  const { record, pluginPoints, modelKey, isRegistry, canWrite } = page

  return (
    <>
      {record
        ? pluginPoints.panels
            .filter(
              (panel) =>
                !panel.declaration.models ||
                panel.declaration.models.includes(modelKey),
            )
            .map((panel) => (
              <PluginScreen
                key={`${panel.extensionKey}-${panel.id}`}
                extensionKey={panel.extensionKey}
                pluginName={panel.extensionName}
                point="panels"
                itemId={panel.id}
                title={panel.declaration.title}
                source={panel.declaration.ui ? 'ui' : 'screen'}
                context={{ recordId: record.id, kind: modelKey }}
                operations={operationAccess(pluginPoints, panel.extensionKey)}
                scopes={pluginPoints.installed.get(panel.extensionKey)?.scopes}
              />
            ))
        : null}

      {isRegistry && record ? (
        <RegistryLineage
          entryId={record.id}
          identifier={record.identifier}
          canWrite={canWrite && !record.archived_at}
        />
      ) : null}
    </>
  )
}
