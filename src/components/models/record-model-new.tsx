import { midSentence } from '#/lib/sentence-case'
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { CreateDialogContent, CreateForm } from '#/components/ui/create-dialog'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Notice } from '#/components/ui/alert'
import { Input, Field } from '#/components/ui/input'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { projectOption } from '#/components/record-picker/entity-options'
import { ModelFieldInput } from '#/components/scientific/model-field-input'
import { isRecordFormulaField } from '#/lib/record-formula'
import {
  usePluginFieldInputs,
  usePluginFieldPlaceholders,
  usePluginFieldTypeErrors,
} from '#/components/extensions/field-type-hooks'
import { evaluateModelRules } from '#/lib/model-rules'
import { notebookDataClient } from '#/lib/notebook-data'
import { runSamenessKey } from '#/lib/extensions/plugin-files'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import {
  getSamenessRule,
  samenessInputs,
  samenessKeys,
  samenessMatches,
} from '#/lib/registry-sameness'
import {
  buildRecordModelCustomFields,
  modelFieldErrorMessage,
  modelFieldInputErrors,
  recordModelNextIdentifier,
  useModelRules,
  useRecordModelFields,
  useRecordModelProjects,
  useRecordModelRecords,
  useWorkspaceRecordModel,
} from './models-data'
import type { RecordModelRecord } from './models-data'
import { useModelTypes, useTypeFields } from './model-subtype-data'
import { setModelType, typeRoot } from '#/lib/model-subtypes'
import { t } from '#/copy'
import {
  createRegistryEntry,
  findDuplicates,
  isDuplicateError,
  messageOf,
  registryKeys,
} from '#/lib/bio-registry'
import { toast } from '#/components/ui/sonner'
import {
  DuplicateNotice,
  SequenceReader,
} from '#/components/registry/registry-form'
import { addRegistryLot } from '#/lib/registry-lots'
import type { ReadSequence } from '#/components/registry/registry-form'

function useNewRecordSchema(modelKey: string) {
  const model = useWorkspaceRecordModel(modelKey)
  const ownFields = useRecordModelFields(modelKey)
  const rulesQuery = useModelRules(modelKey)
  const projectsQuery = useRecordModelProjects()
  const recordsQuery = useRecordModelRecords(modelKey)

  const types = useModelTypes()
  const parentKey = model.data?.parent_key ?? null
  const rootKey = parentKey && types.data ? typeRoot(types.data, modelKey) : ''

  const chainFields = useTypeFields(types.data, rootKey, modelKey, null, {
    enabled: Boolean(parentKey),
  })

  const fieldsQuery = parentKey ? chainFields : ownFields

  const fields = useMemo(
    () =>
      parentKey
        ? (chainFields.data ?? []).flatMap((group) => group.fields)
        : (ownFields.data ?? []),
    [parentKey, chainFields.data, ownFields.data],
  )

  const rootFieldKeys = new Set(
    (chainFields.data ?? [])
      .filter((group) => group.modelKey === rootKey)
      .flatMap((group) => group.fields.map((field) => field.fieldName)),
  )

  const names: Record<string, true> = Object.fromEntries(
    fields.map((field) => [field.fieldName, true as const]),
  )

  const rules = useMemo(() => rulesQuery.data ?? [], [rulesQuery.data])
  const projects = projectsQuery.data ?? []
  const records = recordsQuery.data ?? []
  const isRegistry = Boolean(model.data?.is_registry)

  const sequenceField = isRegistry
    ? (model.data?.registry_sequence_field ?? null)
    : null

  const lotKind = model.data?.registry_lot_kind ?? null

  return {
    isRegistry,
    sequenceField,
    lotKind,
    model,
    parentKey,
    rootKey,
    fieldsQuery,
    fields,
    rootFieldKeys,
    names,
    rules,
    projects,
    records,
    projectsQuery,
  }
}

function chosenProject(
  isRegistry: boolean,
  projectId: string,
  projects: readonly { id: string }[],
): string {
  return isRegistry ? projectId : projectId || projects[0]?.id || ''
}

function projectIsSettled(isRegistry: boolean, project: string): boolean {
  return isRegistry || project !== ''
}

function useNewRecord(modelKey: string, onCreated: () => void) {
  const navigate = useNavigate()

  const {
    isRegistry,
    sequenceField,
    lotKind,
    model,
    parentKey,
    rootKey,
    fieldsQuery,
    fields,
    rootFieldKeys,
    names,
    rules,
    projects,
    records,
    projectsQuery,
  } = useNewRecordSchema(modelKey)

  const [title, setTitle] = useState('')
  const [projectId, setProjectId] = useState('')
  const [values, setValues] = useState<Record<string, string | boolean>>({})
  const [submitting, setSubmitting] = useState(false)
  const [sequence, setSequence] = useState<ReadSequence | null>(null)
  const [addingLot, setAddingLot] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const [interacted, setInteracted] = useState(false)

  const selectedProject = chosenProject(isRegistry, projectId, projects)

  const shownFields = useMemo(
    () =>
      fields.filter(
        (field) =>
          !isRecordFormulaField(field) &&
          field.fieldName !== sequenceField &&
          !(
            sequenceField &&
            (field.fieldName === 'sequence_length' ||
              field.fieldName === 'shape')
          ),
      ),
    [fields, sequenceField],
  )

  const customFields = useMemo(
    () => buildRecordModelCustomFields(fields, values),
    [fields, values],
  )

  const { duplicates, rule, ruleKey, matches, ruleBusy } =
    useRegistryDuplicates({
      modelKey,
      isRegistry,
      title,
      customFields,
    })

  const pluginErrors = usePluginFieldTypeErrors(modelKey, fields, values)
  const pluginPlaceholders = usePluginFieldPlaceholders(modelKey)
  const pluginInputs = usePluginFieldInputs(modelKey)

  const fieldErrors = useMemo(
    () => ({ ...modelFieldInputErrors(fields, values), ...pluginErrors }),
    [fields, values, pluginErrors],
  )

  const validation = useMemo(
    () => evaluateModelRules(rules, customFields),
    [rules, customFields],
  )

  const titleError = title.trim()
    ? null
    : t('library.models.recordModelNew.nameIsRequired')

  const idPreview = recordModelNextIdentifier(
    model.data?.identifier_prefix ?? '',
    records,
  )

  const canSubmit =
    !submitting &&
    !ruleBusy &&
    !titleError &&
    validation.blocks.length === 0 &&
    Object.keys(fieldErrors).length === 0 &&
    projectIsSettled(isRegistry, selectedProject) &&
    (matches.length === 0 ? true : acknowledged)

  const submit = recordSubmission({
    modelKey,
    model: model.data,
    canSubmit,
    setSubmitting,
    setSubmitError,
    isRegistry,
    selectedProject,
    title,
    customFields,
    acknowledged,
    rule,
    ruleKey,
    parentKey,
    rootKey,
    rootFieldKeys,
    navigate,
    onCreated,
    duplicates,
  })

  async function addAsLot(match: { id: string; identifier: string }) {
    setAddingLot(true)
    setSubmitError(null)

    try {
      const lot = await addRegistryLot<RecordModelRecord>(notebookDataClient, {
        entryId: match.id,
        projectId: selectedProject || undefined,
        title: title.trim(),
        customFields: {},
      })

      toast.success(
        t('registry.chemistry.duplicate.lotAdded', {
          number: match.identifier,
        }),
      )
      onCreated()
      await navigate({
        to: '/records/$recordId',
        params: { recordId: lot.id },
      })
    } catch (caught) {
      setSubmitError(
        messageOf(caught, t('registry.chemistry.duplicate.couldNotAddLot')),
      )
    } finally {
      setAddingLot(false)
    }
  }

  const loading =
    model.isLoading || fieldsQuery.isLoading || projectsQuery.isLoading

  return {
    isRegistry,
    model,
    modelKey,
    submit,
    loading,
    fields,
    title,
    setTitle,
    interacted,
    setInteracted,
    titleError,
    ruleBusy,
    matches,
    acknowledged,
    setAcknowledged,
    lotKind,
    selectedProject,
    addAsLot,
    addingLot,
    sequenceField,
    sequence,
    submitting,
    setSequence,
    setValues,
    names,
    projects,
    setProjectId,
    shownFields,
    pluginPlaceholders,
    pluginInputs,
    values,
    fieldErrors,
    validation,
    submitError,
    canSubmit,
    parentKey,
    idPreview,
  }
}

function useRegistryDuplicates({
  modelKey,
  isRegistry,
  title,
  customFields,
}: {
  modelKey: string
  isRegistry: boolean
  title: string
  customFields: ReturnType<typeof buildRecordModelCustomFields>
}) {
  const [settled, setSettled] = useState({
    title: '',
    custom: '',
    fields: buildRecordModelCustomFields([], {}),
  })

  const customJson = JSON.stringify(customFields)
  useEffect(() => {
    const timer = window.setTimeout(
      () => setSettled({ title, custom: customJson, fields: customFields }),
      300,
    )

    return () => window.clearTimeout(timer)
  }, [title, customJson, customFields])

  const settledFields = settled.fields

  const duplicates = useQuery({
    queryKey: [
      ...registryKeys.all,
      'duplicates',
      modelKey,
      settled.title.trim().toLowerCase(),
      settled.custom,
    ],
    queryFn: () =>
      findDuplicates(notebookDataClient, {
        kind: modelKey,
        title: settled.title,
        customFields: settledFields,
      }),
    enabled:
      isRegistry && (settled.title.trim() !== '' || settled.custom !== '{}'),
    staleTime: 5_000,
  })

  const nameMatches = isRegistry ? (duplicates.data ?? []) : []

  const { rule, ruleKey, ruleMatches } = useRegistrySameness({
    modelKey,
    isRegistry,
    settled,
    settledFields,
  })

  const matches = [
    ...nameMatches,
    ...(ruleMatches.data ?? []).filter(
      (match) => !nameMatches.some((other) => other.id === match.id),
    ),
  ]

  const ruleBusy =
    Boolean(rule) &&
    (settled.title !== title ||
      settled.custom !== customJson ||
      ruleKey.isFetching)

  return { duplicates, rule, ruleKey, matches, ruleBusy }
}

function useRegistrySameness({
  modelKey,
  isRegistry,
  settled,
  settledFields,
}: {
  modelKey: string
  isRegistry: boolean
  settled: { title: string; custom: string }
  settledFields: ReturnType<typeof buildRecordModelCustomFields>
}) {
  const pluginPoints = useExtensionPoints()

  const ruleName = useQuery({
    queryKey: samenessKeys.rule(modelKey),
    queryFn: () => getSamenessRule(notebookDataClient, modelKey),
    enabled: isRegistry,
    staleTime: 30_000,
  })

  const rule = isRegistry
    ? pluginPoints.data['sameness-keys'].find(
        (item) => item.name === ruleName.data,
      )
    : undefined

  const ruleInputs =
    rule && settled.custom !== ''
      ? samenessInputs(rule.declaration.fields, settled.title, settledFields)
      : null

  const ruleKey = useQuery({
    queryKey: [
      'registry',
      'sameness-key',
      modelKey,
      JSON.stringify(ruleInputs?.values ?? {}),
    ],
    queryFn: () =>
      runSamenessKey({
        extensionKey: rule!.extensionKey,
        keyId: rule!.id,
        values: ruleInputs!.values,
      }),
    enabled: Boolean(rule && ruleInputs && ruleInputs.missing.length === 0),
    staleTime: 60_000,
    retry: false,
  })

  const ruleMatches = useQuery({
    queryKey: samenessKeys.matches([modelKey, ruleKey.data ?? '']),
    queryFn: () =>
      samenessMatches(notebookDataClient, {
        modelKey,
        value: ruleKey.data ?? '',
      }),
    enabled: Boolean(ruleKey.data),
    staleTime: 5_000,
  })

  return { rule, ruleKey, ruleMatches }
}

type Submission = {
  modelKey: string
  model: ReturnType<typeof useWorkspaceRecordModel>['data']
  canSubmit: boolean
  setSubmitting: (value: boolean) => void
  setSubmitError: (value: string | null) => void
  isRegistry: boolean
  selectedProject: string
  title: string
  customFields: ReturnType<typeof buildRecordModelCustomFields>
  acknowledged: boolean
  rule: ReturnType<typeof useRegistryDuplicates>['rule']
  ruleKey: ReturnType<typeof useRegistryDuplicates>['ruleKey']
  parentKey: string | null
  rootKey: string
  rootFieldKeys: Set<string>
  navigate: ReturnType<typeof useNavigate>
  onCreated: () => void
  duplicates: ReturnType<typeof useRegistryDuplicates>['duplicates']
}

function recordSubmission({
  modelKey,
  model,
  canSubmit,
  setSubmitting,
  setSubmitError,
  isRegistry,
  selectedProject,
  title,
  customFields,
  acknowledged,
  rule,
  ruleKey,
  parentKey,
  rootKey,
  rootFieldKeys,
  navigate,
  onCreated,
  duplicates,
}: Submission) {
  return async function submit() {
    if (!canSubmit || !model) return
    setSubmitting(true)
    setSubmitError(null)

    try {
      const created = isRegistry
        ? await createRegistryEntry<RecordModelRecord>(notebookDataClient, {
            projectId: selectedProject || null,
            kind: modelKey,
            title: title.trim(),
            customFields,
            allowDuplicate: acknowledged,
            samenessValue: rule ? (ruleKey.data ?? undefined) : null,
          })
        : await notebookDataClient.rpc<RecordModelRecord>(
            'create_model_record',
            {
              p_project_id: selectedProject || null,
              p_kind: parentKey ? rootKey : modelKey,
              p_title: title.trim(),
              p_status: 'draft',
              p_tags: [],
              p_properties: {},
              p_custom_fields: parentKey
                ? Object.fromEntries(
                    Object.entries(customFields).filter(([key]) =>
                      rootFieldKeys.has(key),
                    ),
                  )
                : customFields,
            },
          )

      if (parentKey)
        await setModelType(
          notebookDataClient,
          'record',
          created.id,
          modelKey,
          customFields,
        )
      onCreated()
      await navigate({
        to: '/records/$recordId',
        params: { recordId: created.id },
      })
    } catch (caught) {
      if (isDuplicateError(caught)) {
        void duplicates.refetch()
        setSubmitError(t('registry.duplicate.refused'))

        return
      }

      setSubmitError(
        caught instanceof Error
          ? caught.message
          : t('library.models.recordModelNew.couldNotCreateTheRecord'),
      )
    } finally {
      setSubmitting(false)
    }
  }
}

type NewRecord = ReturnType<typeof useNewRecord>

/** The form for a new record of any model, over the list it was opened from. */
export function NewRecordDialog({
  modelKey,
  onOpenChange,
}: {
  /** The model to make one of, or null while the dialog is shut. */
  modelKey: string | null
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={modelKey !== null} onOpenChange={onOpenChange}>
      {modelKey ? (
        <CreateDialogContent>
          <NewRecordForm
            key={modelKey}
            modelKey={modelKey}
            onCreated={() => onOpenChange(false)}
          />
        </CreateDialogContent>
      ) : null}
    </Dialog>
  )
}

function NewRecordForm({
  modelKey,
  onCreated,
}: {
  modelKey: string
  onCreated: () => void
}) {
  const form = useNewRecord(modelKey, onCreated)
  const { model, loading, fields, interacted, matches, acknowledged } = form

  const name = model.data
    ? midSentence(model.data.name)
    : t('library.models.recordModelNew.record')

  if (!model.isLoading && !model.data)
    return (
      <>
        <DialogHeader
          title={t('library.models.recordModelNew.modelNotFound')}
        />
        <DialogBody>
          <p className="m-0 text-body text-fg-muted">
            {t('library.models.recordModelNew.noWorkspaceRecordModelWith', {
              modelKey,
            })}
          </p>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.close')}
          </DialogClose>
        </DialogFooter>
      </>
    )

  return (
    <>
      <DialogHeader
        title={t('library.models.recordModelNew.new', { name })}
        description={
          model.data && !form.parentKey
            ? t('library.models.recordModelNew.idOnSave', {
                idPreview: form.idPreview,
              })
            : undefined
        }
      />
      <CreateForm
        submitLabel={t('library.models.recordModelNew.create', { name })}
        pendingLabel={t('library.models.recordModelNew.creating')}
        pending={form.submitting}
        blocked={loading || form.ruleBusy}
        error={
          form.submitError ??
          (interacted && matches.length > 0 && !acknowledged
            ? t('registry.duplicate.refused')
            : null)
        }
        onSubmit={() => {
          form.setInteracted(true)
          void form.submit()
        }}
      >
        {loading ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <NewRecordFields form={form} />
        )}
        {!loading && fields.length === 0 ? (
          <p className="m-0 text-label text-fg-muted">
            {t('library.models.recordModelNew.thisModelHasNoActive')}
          </p>
        ) : null}
        <NewRecordRules validation={form.validation} showBlocks={interacted} />
      </CreateForm>
    </>
  )
}

function NewRecordFields({ form }: { form: NewRecord }) {
  const {
    isRegistry,
    title,
    setTitle,
    interacted,
    titleError,
    matches,
    acknowledged,
    setAcknowledged,
    lotKind,
    selectedProject,
    addAsLot,
    addingLot,
    sequenceField,
    sequence,
    submitting,
    setSequence,
    setValues,
    names,
    projects,
    setProjectId,
    shownFields,
    pluginPlaceholders,
    pluginInputs,
    values,
    fieldErrors,
  } = form

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      <Field
        label={t('library.models.recordModelNew.name')}
        required
        error={interacted ? titleError : null}
        className="md:col-span-2"
      >
        <Input
          autoFocus
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </Field>

      {matches.length > 0 ? (
        <div className="md:col-span-2">
          <DuplicateNotice
            matches={matches}
            acknowledged={acknowledged}
            onAcknowledge={setAcknowledged}
            onAddLot={lotKind ? (match) => void addAsLot(match) : undefined}
            addingLot={addingLot}
          />
        </div>
      ) : null}

      {sequenceField ? (
        <SequenceReader
          value={sequence}
          disabled={submitting}
          onChange={(next) => {
            setSequence(next)
            setAcknowledged(false)
            setValues((current) => {
              const out = { ...current }

              if (next) out[sequenceField] = next.fingerprint
              else delete out[sequenceField]

              if (next && 'sequence_length' in names)
                out.sequence_length = String(next.length)

              if (next && 'shape' in names) out.shape = next.shape

              return out
            })

            if (next && !title.trim()) setTitle(next.name)
          }}
        />
      ) : null}

      {isRegistry ? (
        projects.length > 0 ? (
          <Field
            label={t('library.models.recordModelNew.project')}
            className="md:col-span-2"
          >
            <PickerSelect
              noun="project"
              value={selectedProject}
              onChange={(id) => setProjectId(id)}
              aria-label={t('library.models.recordModelNew.project')}
              clearLabel={t('library.models.recordModelNew.noProject')}
              options={projects.map((project) => projectOption(project))}
            />
          </Field>
        ) : null
      ) : projects.length > 1 ? (
        <Field
          label={t('library.models.recordModelNew.project')}
          required
          className="md:col-span-2"
        >
          <PickerSelect
            noun="project"
            value={selectedProject}
            onChange={(id) => setProjectId(id)}
            aria-label={t('library.models.recordModelNew.project')}
            options={projects.map((project) => projectOption(project))}
          />
        </Field>
      ) : projects.length === 1 ? null : (
        <div className="md:col-span-2">
          <Notice
            tone="warn"
            title={t('library.models.recordModelNew.aProjectIsRequired')}
            action={
              <Button
                size="sm"
                nativeButton={false}
                render={<Link to="/projects" />}
              >
                {t('library.models.recordModelNew.projects')}
              </Button>
            }
          >
            {t('library.models.recordModelNew.everyRecordIsFiledUnder')}
          </Notice>
        </div>
      )}

      {shownFields.map((field) => (
        <div
          key={field.id}
          className={field.logicalType === 'text' ? 'md:col-span-2' : undefined}
        >
          <ModelFieldInput
            grow
            definition={field}
            projectId={selectedProject || null}
            placeholder={pluginPlaceholders[field.fieldName]}
            pluginInput={pluginInputs[field.fieldName]}
            error={
              interacted && fieldErrors[field.fieldName]
                ? modelFieldErrorMessage(fieldErrors[field.fieldName])
                : undefined
            }
            value={
              values[field.fieldName] ??
              (field.logicalType === 'boolean' ? false : '')
            }
            onChange={(value) =>
              setValues((current) => ({
                ...current,
                [field.fieldName]: value,
              }))
            }
          />
        </div>
      ))}
    </div>
  )
}

function NewRecordRules({
  validation,
  showBlocks,
}: {
  validation: NewRecord['validation']
  showBlocks: boolean
}) {
  const shown = [
    ...(showBlocks ? validation.blocks : []),
    ...validation.warnings,
  ]

  return shown.length ? (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-label">
      {shown.map((match) => (
        <li
          key={match.ruleId}
          className={
            match.effect === 'block' ? 'text-danger-text' : 'text-fg-muted'
          }
        >
          {match.effect === 'block'
            ? t('library.models.recordModelNew.blocked')
            : t('library.models.recordModelNew.rule')}
          {match.message}
        </li>
      ))}
    </ul>
  ) : null
}
