import { t } from '#/copy'
import { useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'

import type { ModelFieldDefinition } from '#/lib/model-fields'
import { definitionOfModelField } from '#/lib/model-fields'
import { fieldDisplayUnit } from '#/lib/field-value-validation'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { uploadProjectFile } from '#/lib/file-attach'
import { FILE_MODEL_KEY } from '#/lib/file-field'
import { Checkbox } from '#/components/ui/checkbox'
import { DateField } from '#/components/ui/date-field'
import { DateTimeField, TimeField } from '#/components/ui/time-field'
import { Textarea } from '#/components/ui/textarea'
import { Input, Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import {
  fieldEditorPresentation,
  selectableFieldOptions,
} from '#/lib/field-presentation'
import type { DataClient } from '#/lib/data-client'
import { createDataClient } from '#/lib/data-client'
import {
  RecordReferenceCellError,
  formatRecordReferenceLabel,
  parsePersistedRecordReference,
  resolveRecordReferenceState,
  selectRecordReference,
} from '#/lib/record-reference-cell'
import type { RecordReferenceSnapshot } from '#/lib/record-reference-cell'
import { PluginFieldInput } from '#/components/extensions/plugin-field-input'
import type { PluginFieldInputSource } from '#/components/extensions/plugin-field-input'
import {
  EntityPickerDialog,
  PickerSelect,
} from '#/components/record-picker/entity-picker'
import { usePeopleOptions } from '#/components/models/person-names'
import type {
  PickerOption,
  PickerSearchResult,
} from '#/components/record-picker/entity-picker'
import {
  modelRecordSearch,
  personOption,
} from '#/components/record-picker/entity-options'
import { pickerStatus } from '#/components/record-picker/record-picker-data'
import type { SheetRecordSearchHit } from '#/lib/sheet-record-search'
import { isReferenceTargetAllowed } from '#/lib/model-relationships'
import type { ModelRelationshipRule } from '#/lib/model-relationships'

interface ModelFieldInputProps {
  definition: ModelFieldDefinition
  value: string | boolean
  onChange: (value: string | boolean) => void
  showLabel?: boolean

  /** A text answer may run to a paragraph: the box gets taller as it does. */
  grow?: boolean

  pluginInput?: PluginFieldInputSource

  placeholder?: string

  searchReferenceRecords?: (query: string) => Promise<SheetRecordSearchHit[]>

  resolveReferenceSnapshot?: (
    recordId: string,
  ) => Promise<RecordReferenceSnapshot | null>

  sourceModelKey?: string

  relationshipRules?: ModelRelationshipRule[]

  projectId?: string | null
}

/** The input for one field of a model, with what is wrong with it underneath. */
export function ModelFieldInput({
  error,
  ...props
}: ModelFieldInputProps & { error?: string }) {
  if (!error) return <ModelFieldControl {...props} />

  return (
    <div
      data-invalid=""
      className="flex flex-col gap-1 [&_:is(input,textarea)]:border-danger"
    >
      <ModelFieldControl {...props} />
      <span role="alert" className="text-label text-danger-text">
        {error}
      </span>
    </div>
  )
}

function ModelFieldControl({
  definition,
  value,
  onChange,
  showLabel = true,
  searchReferenceRecords,
  resolveReferenceSnapshot,
  sourceModelKey,
  relationshipRules,
  placeholder,
  pluginInput,
  projectId,
  grow,
}: ModelFieldInputProps) {
  if (pluginInput)
    return (
      <PluginFieldInput
        source={pluginInput}
        definition={definition}
        value={value}
        onChange={onChange}
      />
    )
  const field = definitionOfModelField(definition)

  const presentation = fieldEditorPresentation(field.logicalType, {
    relationshipTarget: field.relationship?.target.kind,
  })

  if (presentation.kind === 'checkbox')
    return (
      <CheckboxField
        definition={definition}
        value={value}
        onChange={onChange}
        showLabel={showLabel}
      />
    )

  if (presentation.kind === 'category-select')
    return (
      <CategorySelectField
        definition={definition}
        field={field}
        value={value}
        onChange={onChange}
        showLabel={showLabel}
      />
    )

  if (presentation.kind === 'person-picker')
    return (
      <PersonField
        definition={definition}
        value={value}
        onChange={onChange}
        showLabel={showLabel}
      />
    )

  if (presentation.kind === 'record-picker') {
    const targetModelKey =
      field.relationship?.target.kind === 'model'
        ? field.relationship.target.modelKey
        : (z
            .string()
            .safeParse(definition.validation.targetModelKey)
            .data?.trim() ?? '')

    return (
      <ModelReferencePicker
        label={definition.label}
        description={definition.description}
        nullable={definition.nullable}
        value={String(value)}
        onChange={onChange}
        showLabel={showLabel}
        targetModelKey={targetModelKey}
        searchReferenceRecords={searchReferenceRecords}
        resolveReferenceSnapshot={resolveReferenceSnapshot}
        sourceModelKey={sourceModelKey ?? definition.modelKey}
        relationshipRules={relationshipRules}
        projectId={projectId ?? null}
      />
    )
  }

  const box = textBox(
    presentation,
    fieldDisplayUnit(field, definition.unit?.symbol),
  )

  return (
    <TextField
      definition={definition}
      presentation={box.presentation}
      value={value}
      onChange={onChange}
      showLabel={showLabel}
      placeholder={placeholder ?? box.placeholder}
      grow={grow && field.logicalType === 'text'}
    />
  )
}

function textBox(
  presentation: ReturnType<typeof fieldEditorPresentation>,
  unit: string | null,
): TextBox {
  if (presentation.kind === 'number' && unit)
    return {
      presentation: { inputType: 'text' },
      placeholder: t('library.models.builtInModelFields.unitPlaceholder', {
        unit,
      }),
    }

  if (presentation.kind === 'duration')
    return {
      presentation,
      placeholder: t('library.models.builtInModelFields.durationPlaceholder'),
    }

  if (presentation.kind === 'well')
    return {
      presentation,
      placeholder: t('library.models.builtInModelFields.wellPlaceholder'),
    }

  return { presentation }
}

interface TextBox {
  presentation: { inputType: TextInputType; step?: '1' | 'any' }
  placeholder?: string
}

type TextInputType =
  'number' | 'date' | 'datetime-local' | 'time' | 'text' | null

function CheckboxField({
  definition,
  value,
  onChange,
  showLabel,
}: {
  definition: ModelFieldDefinition
  value: string | boolean
  onChange: (value: string | boolean) => void
  showLabel: boolean
}) {
  return (
    <div
      className={`flex items-center gap-2 text-caption ${showLabel ? '' : 'justify-end'}`}
    >
      <Checkbox
        checked={value === true}
        onCheckedChange={(checked) => onChange(checked === true)}
        aria-label={definition.label}
      />
      {showLabel ? definition.label : null}
    </div>
  )
}

function CategorySelectField({
  definition,
  field,
  value,
  onChange,
  showLabel,
}: {
  definition: ModelFieldDefinition
  field: ReturnType<typeof definitionOfModelField>
  value: string | boolean
  onChange: (value: string | boolean) => void
  showLabel: boolean
}) {
  return (
    <Field
      label={showLabel ? definition.label : null}
      required={showLabel && !definition.nullable}
      className={showLabel ? undefined : 'gap-0'}
    >
      <Select
        value={String(value)}
        onChange={(event) => onChange(event.target.value)}
        aria-label={definition.label}
      >
        {definition.nullable ? (
          <option value="">{t('notebook.modelFieldInput.notSet')}</option>
        ) : value === '' ? (
          <option value="" disabled>
            {t('notebook.modelFieldInput.choose')}
          </option>
        ) : null}
        {selectableFieldOptions(field, value).map((option) => (
          <option key={option.id} value={option.key}>
            {option.label}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function PersonField({
  definition,
  value,
  onChange,
  showLabel,
}: {
  definition: ModelFieldDefinition
  value: string | boolean
  onChange: (value: string | boolean) => void
  showLabel: boolean
}) {
  const people = usePeopleOptions(true)

  return (
    <Field
      label={showLabel ? definition.label : null}
      required={showLabel && !definition.nullable}
      className={showLabel ? undefined : 'gap-0'}
    >
      <PickerSelect
        noun="person"
        aria-label={definition.label}
        placeholder={t('library.models.builtInModelFields.personPlaceholder')}
        value={String(value)}
        onChange={(id) => onChange(id)}
        clearLabel={
          definition.nullable ? t('notebook.modelFieldInput.notSet') : undefined
        }
        options={people.map((person) => personOption(person.id, person.label))}
      />
    </Field>
  )
}

function TextField({
  definition,
  presentation,
  value,
  onChange,
  showLabel,
  placeholder,
  grow,
}: {
  definition: ModelFieldDefinition
  presentation: {
    inputType: TextInputType
    step?: '1' | 'any'
  }
  value: string | boolean
  onChange: (value: string | boolean) => void
  showLabel: boolean
  placeholder?: string
  grow?: boolean
}) {
  return (
    <Field
      label={showLabel ? definition.label : null}
      required={showLabel && !definition.nullable}
      className={showLabel ? undefined : 'gap-0'}
    >
      <TextFieldBox
        label={definition.label}
        inputType={presentation.inputType ?? 'text'}
        step={presentation.step}
        value={String(value)}
        onChange={onChange}
        placeholder={placeholder}
        required={!definition.nullable}
        grow={grow}
      />
      {showLabel && definition.description ? (
        <span className="block text-micro">{definition.description}</span>
      ) : null}
    </Field>
  )
}

function TextFieldBox({
  label,
  inputType,
  step,
  value,
  onChange,
  placeholder,
  required,
  grow,
}: {
  label: string
  inputType: Exclude<TextInputType, null>
  step?: '1' | 'any'
  value: string
  onChange: (value: string) => void
  placeholder?: string
  required: boolean
  grow?: boolean
}) {
  if (inputType === 'date')
    return (
      <DateField
        value={value || undefined}
        label={label}
        placeholder={t('common.actions.pickDate')}
        onChange={(day) => onChange(day ?? '')}
      />
    )

  if (inputType === 'time')
    return <TimeField value={value} label={label} onChange={onChange} />

  if (inputType === 'datetime-local')
    return <DateTimeField value={value} label={label} onChange={onChange} />

  if (grow)
    return (
      <Textarea
        grow
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        placeholder={placeholder}
        required={required}
      />
    )

  return (
    <Input
      type={inputType}
      step={step}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      placeholder={placeholder}
      required={required}
    />
  )
}

async function defaultResolveSnapshot(
  client: DataClient,
  recordId: string,
): Promise<RecordReferenceSnapshot | null> {
  const rows = await client.list<{
    id: string
    kind: string
    identifier: string
    title: string
    archived_at: string | null
    deleted_at: string | null
  }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=id,kind,identifier,title,archived_at,deleted_at`,
  )

  const row = rows.at(0)

  if (!row || row.id !== recordId) return null

  let modelKey = row.kind

  try {
    const kinds = await client.list<{ key: string }>(
      'model_kinds',
      `?record_kind=eq.${encodeURIComponent(row.kind)}&select=key`,
    )

    const key = kinds.at(0)?.key

    if (key) modelKey = key
  } catch {
    // RLS or an unmapped kind: keep the honest fallback below.
  }

  return {
    recordId: row.id,
    modelKey,
    kind: row.kind,
    identifier: row.identifier,
    title: row.title,
    archived: row.archived_at !== null,
    deleted: row.deleted_at !== null,
  }
}

type ReferencePickerState =
  | { kind: 'invalid'; message: string }
  | { kind: 'empty' }
  | { kind: 'resolving' }
  | ReturnType<typeof resolveRecordReferenceState>

function ModelReferencePicker({
  label,
  description,
  nullable,
  value,
  onChange,
  showLabel,
  targetModelKey,
  searchReferenceRecords,
  resolveReferenceSnapshot,
  sourceModelKey,
  relationshipRules,
  projectId,
}: {
  label: string
  description: string | null
  nullable: boolean
  value: string
  onChange: (value: string | boolean) => void
  showLabel: boolean
  projectId: string | null
  targetModelKey: string
  searchReferenceRecords?: (query: string) => Promise<SheetRecordSearchHit[]>
  resolveReferenceSnapshot?: (
    recordId: string,
  ) => Promise<RecordReferenceSnapshot | null>
  sourceModelKey?: string
  relationshipRules?: ModelRelationshipRule[]
}) {
  const [client] = useState(() => createDataClient())
  const [pickerOpen, setPickerOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const [snapshot, setSnapshot] = useState<
    RecordReferenceSnapshot | null | undefined
  >(undefined)

  const [identityError, setIdentityError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setSnapshot(undefined)
    let persisted: string | null = null

    try {
      persisted = parsePersistedRecordReference(value, { nullable })
      setIdentityError(null)
    } catch (caught) {
      setIdentityError(
        caught instanceof RecordReferenceCellError
          ? caught.message
          : t('notebook.modelFieldInput.recordReferenceMustBe'),
      )

      return
    }

    if (persisted === null) return

    const resolve =
      resolveReferenceSnapshot ??
      ((id: string) => defaultResolveSnapshot(client, id))

    resolve(persisted)
      .then((resolved) => {
        if (!cancelled) setSnapshot(resolved)
      })
      .catch(() => {
        if (!cancelled) setSnapshot(null)
      })

    return () => {
      cancelled = true
    }
  }, [value, nullable, client, resolveReferenceSnapshot])

  const search = useMemo(
    () =>
      searchReferenceRecords
        ? async (next: string): Promise<PickerSearchResult> => {
            const hits = await searchReferenceRecords(next)

            return {
              options: hits.map((h) => ({
                id: h.id,
                identifier: h.identifier,
                label: h.title,
                status: h.status ? pickerStatus(h.status) : undefined,
                disabled: h.archived,
                disabledReason: h.archived
                  ? t('notebook.modelFieldInput.archived')
                  : undefined,
              })),
              total: hits.length,
            }
          }
        : modelRecordSearch(targetModelKey),
    [searchReferenceRecords, targetModelKey],
  )

  if (!targetModelKey) {
    return (
      <div className="text-caption text-fg-muted">
        {showLabel ? label : null}
        <span className="mt-1 block text-micro text-danger-text">
          {t('notebook.modelFieldInput.referenceTargetIsNot')}
        </span>
      </div>
    )
  }

  const targetAllowed =
    !relationshipRules ||
    !sourceModelKey ||
    isReferenceTargetAllowed(relationshipRules, sourceModelKey, targetModelKey)

  if (!targetAllowed) {
    return (
      <div className="text-caption text-fg-muted">
        {showLabel ? label : null}
        <span className="mt-1 block text-micro text-danger-text">
          {t('notebook.modelFieldInput.sourcemodelkeyDoesNotAccept', {
            sourceModelKey,
            targetModelKey,
          })}
        </span>
      </div>
    )
  }

  const state: ReferencePickerState =
    identityError !== null
      ? { kind: 'invalid' as const, message: identityError }
      : value === ''
        ? { kind: 'empty' as const }
        : snapshot === undefined
          ? { kind: 'resolving' as const }
          : resolveRecordReferenceState({
              persistedId: value,
              snapshot,
              targetModelKey,
            })

  function handleSelect(id: string, option: PickerOption | null) {
    try {
      const persisted = selectRecordReference({
        contract: {
          format: 'sb-record-ref-v1',
          targetModelKey,
          nullable,
          cardinality: 'one',
          readOnly: false,
          writeTarget: { kind: 'model' },
        },

        record: {
          recordId: id,
          modelKey: targetModelKey,
          archived: option?.disabled ?? false,
          deleted: false,
        },
      })

      onChange(persisted)
    } catch (caught) {
      setIdentityError(
        caught instanceof RecordReferenceCellError
          ? caught.message
          : t('notebook.modelFieldInput.recordCannotBeSelected'),
      )
    }
  }

  async function handleUpload(file: File) {
    if (!projectId) return
    setUploading(true)
    setUploadError(null)

    try {
      const uploaded = await uploadProjectFile({ projectId, file })
      onChange(uploaded.fileRecordId)
    } catch (caught) {
      setUploadError(
        caught instanceof Error && caught.message
          ? caught.message
          : t('notebook.modelFieldInput.uploadFailed'),
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <ReferenceRow
      upload={
        targetModelKey === FILE_MODEL_KEY && projectId
          ? { busy: uploading, error: uploadError, onFile: handleUpload }
          : null
      }
      label={label}
      description={description}
      nullable={nullable}
      value={value}
      showLabel={showLabel}
      targetModelKey={targetModelKey}
      state={state}
      search={search}
      pickerOpen={pickerOpen}
      onPickerOpenChange={setPickerOpen}
      onClear={() => {
        onChange('')
        setPickerOpen(false)
      }}
      onSelect={handleSelect}
    />
  )
}

function ReferenceRow({
  label,
  description,
  nullable,
  value,
  showLabel,
  targetModelKey,
  state,
  search,
  pickerOpen,
  onPickerOpenChange,
  onClear,
  onSelect,
  upload,
}: {
  label: string
  description: string | null
  nullable: boolean
  value: string
  showLabel: boolean
  targetModelKey: string

  upload: {
    busy: boolean
    error: string | null
    onFile: (file: File) => void
  } | null
  state: ReferencePickerState
  search: (next: string) => Promise<PickerSearchResult>
  pickerOpen: boolean
  onPickerOpenChange: (open: boolean) => void
  onClear: () => void
  onSelect: (id: string, option: PickerOption | null) => void
}) {
  return (
    <div className="text-label text-fg-muted">
      {showLabel ? (
        <span className="font-medium text-fg">
          {label}
          {!nullable ? ' *' : ''}
        </span>
      ) : null}
      <div className={`${showLabel ? 'mt-1' : ''} space-y-1`}>
        <ReferenceStateLine
          state={state}
          nullable={nullable}
          targetModelKey={targetModelKey}
        />
        <div className="flex flex-wrap gap-1">
          {upload ? (
            <UploadFileButton upload={upload} replace={value !== ''} />
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onPickerOpenChange(true)}
          >
            {targetModelKey === FILE_MODEL_KEY
              ? t('notebook.modelFieldInput.chooseExistingFile')
              : value === ''
                ? t('notebook.modelFieldInput.selectRecord')
                : t('notebook.modelFieldInput.changeRecord')}
          </Button>
          {value !== '' && nullable ? (
            <Button size="sm" variant="quiet" onClick={onClear}>
              {t('common.actions.clear')}
            </Button>
          ) : null}
        </div>
        <EntityPickerDialog
          open={pickerOpen}
          onOpenChange={onPickerOpenChange}
          title={t('notebook.modelFieldInput.title', {
            label: label.toLowerCase(),
          })}
          noun="record"
          search={search}
          value={value}
          onPick={(id, option) => {
            if (id) onSelect(id, option)
          }}
        />
        {upload?.error ? (
          <span role="alert" className="block text-micro text-danger-text">
            {upload.error}
          </span>
        ) : null}
        <span className="block text-micro">
          {t('notebook.modelFieldInput.searchByIdOr')}
        </span>
        {showLabel && description ? (
          <span className="block text-micro">{description}</span>
        ) : null}
      </div>
    </div>
  )
}

export function UploadFileButton({
  upload,
  replace,
}: {
  upload: { busy: boolean; onFile: (file: File) => void }
  replace: boolean
}) {
  const input = useRef<HTMLInputElement>(null)

  return (
    <>
      <input
        ref={input}
        type="file"
        className="hidden"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''

          if (file) upload.onFile(file)
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={upload.busy}
        onClick={() => input.current?.click()}
      >
        <Icon name="upload" size={14} />{' '}
        {upload.busy
          ? t('notebook.modelFieldInput.uploading')
          : replace
            ? t('notebook.modelFieldInput.uploadAnotherFile')
            : t('notebook.modelFieldInput.uploadFile')}
      </Button>
    </>
  )
}

function ReferenceStateLine({
  state,
  nullable,
  targetModelKey,
}: {
  state: ReferencePickerState
  nullable: boolean
  targetModelKey: string
}) {
  switch (state.kind) {
    case 'empty':
      return (
        <span className="block text-micro">
          {targetModelKey === FILE_MODEL_KEY
            ? t('notebook.modelFieldInput.noFileYet')
            : nullable
              ? t('notebook.modelFieldInput.noRecordLinked')
              : t('notebook.modelFieldInput.recordReferenceIsRequired')}
        </span>
      )
    case 'invalid':
      return (
        <span role="alert" className="block text-micro text-danger-text">
          {state.message}
        </span>
      )
    case 'resolving':
      return (
        <span className="block text-micro">
          {t('notebook.modelFieldInput.resolvingRecord')}
        </span>
      )
    case 'present':
      return state.snapshot ? (
        <span className="block truncate text-micro font-medium text-fg">
          {formatRecordReferenceLabel(state.snapshot)}
        </span>
      ) : null
    case 'archived':
      return (
        <span className="block text-micro">
          {t('notebook.modelFieldInput.recordreferencelabelArchivedTheLink', {
            recordReferenceLabel: formatRecordReferenceLabel(state.snapshot),
          })}
        </span>
      )
    case 'invalid-model':
      return (
        <span role="alert" className="block text-micro text-danger-text">
          {t('notebook.modelFieldInput.wrongModel', {
            modelKey: state.snapshot.modelKey,
            targetModelKey,
          })}
        </span>
      )
    case 'missing':
      return (
        <span role="alert" className="block text-micro text-danger-text">
          {t('notebook.modelFieldInput.missingRecord')}
        </span>
      )
  }
}
