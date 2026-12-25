import { useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Input, Field } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { isUuid } from '#/lib/field-value-validation'
import {
  createModelRule,
  removeModelRule,
  updateModelRule,
} from '#/lib/model-rules'
import type {
  ModelRule,
  UpdateModelRulePatch,
  ModelRuleCondition,
  ModelRuleEffect,
} from '#/lib/model-rules'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  useModelRules,
  useRecordModelFields,
} from '#/components/models/models-data'
import { t } from '#/copy'
import { modelFieldValueText } from '#/lib/model-fields'
import { ChoiceCheckbox } from '#/components/ui/choice'

export const Route = createFileRoute('/models/$modelId/rules')({
  component: ModelRules,
})

const OPS = ['gt', 'gte', 'lt', 'lte', 'eq', 'neq', 'in', 'not_in'] as const

type Op = (typeof OPS)[number]

const OP_LABELS: Record<Op, string> = {
  gt: t('library.models.rules.ops.gt'),
  gte: t('library.models.rules.ops.gte'),
  lt: t('library.models.rules.ops.lt'),
  lte: t('library.models.rules.ops.lte'),
  eq: t('library.models.rules.ops.eq'),
  neq: t('library.models.rules.ops.neq'),
  in: t('library.models.rules.ops.in'),
  not_in: t('library.models.rules.ops.not_in'),
}

function opLabel(raw: string): string {
  const op = OPS.find((entry) => entry === raw)

  return op ? OP_LABELS[op] : raw
}

const EFFECTS: Array<{ value: ModelRuleEffect; label: string }> = [
  { value: 'warn', label: t('library.models.rules.warn') },
  { value: 'block', label: t('library.models.rules.block') },
  {
    value: 'flag_block_submit',
    label: t('library.models.rules.flagAndBlockSubmission'),
  },
]

function parseConditionValue(op: Op, raw: string) {
  if (op === 'in' || op === 'not_in') {
    return raw
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => (Number.isFinite(Number(entry)) ? Number(entry) : entry))
  }

  if (raw.trim() === '') return null

  return Number.isFinite(Number(raw)) ? Number(raw) : raw
}

function editableLeaf(
  condition: ModelRuleCondition,
): { field: string; op: Op; value: string } | null {
  if (!('field' in condition) || !condition.field) return null
  const op = OPS.find((entry) => entry === (condition.op ?? 'eq'))

  if (!op) return null

  const value = Array.isArray(condition.value)
    ? condition.value.map(modelFieldValueText).join(', ')
    : condition.value == null
      ? ''
      : modelFieldValueText(condition.value)

  return { field: condition.field, op, value }
}

function describeCondition(
  condition: ModelRuleCondition,
  labelOf: (fieldName: string) => string,
): string {
  if ('field' in condition && condition.field) {
    const value = Array.isArray(condition.value)
      ? condition.value.map(modelFieldValueText).join(', ')
      : condition.value == null
        ? ''
        : modelFieldValueText(condition.value)

    return `${labelOf(condition.field)} ${opLabel(condition.op ?? 'eq')} ${value}`.trim()
  }

  return 'always'
}

function ModelRules() {
  const { modelId } = Route.useParams()
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''

  if (isUuid(modelId)) {
    return (
      <div className="px-4 py-6 md:px-6">
        <EmptyState
          icon="schema"
          title={t('library.models.rules.rulesApplyToRecordModels')}
          description={t('library.models.rules.thisIsADatasetSchema')}
        />
      </div>
    )
  }

  return <RecordModelRules modelKey={modelId} workspaceId={workspaceId} />
}

function useRuleAuthoring({
  modelKey,
  workspaceId,
}: {
  modelKey: string
  workspaceId: string
}) {
  const fieldsQuery = useRecordModelFields(modelKey)
  const rules = useModelRules(modelKey)
  const fieldOptions = fieldsQuery.data ?? []

  const [name, setName] = useState('')
  const [fieldKeys, setFieldKeys] = useState<string[]>([])
  const [conditionField, setConditionField] = useState('')
  const [op, setOp] = useState<Op>('gt')
  const [value, setValue] = useState('')
  const [effect, setEffect] = useState<ModelRuleEffect>('warn')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const [editing, setEditing] = useState<ModelRule | null>(null)

  const [pendingRemove, setPendingRemove] = useState<{
    id: string
    name: string
  } | null>(null)

  const rows = rules.data ?? []
  const conditionFieldName = conditionField || fieldOptions[0]?.fieldName || ''

  const canSubmit =
    Boolean(workspaceId) &&
    name.trim().length > 0 &&
    fieldKeys.length > 0 &&
    message.trim().length > 0 &&
    conditionFieldName.length > 0 &&
    !busy

  function startEdit(rule: ModelRule) {
    const leaf = editableLeaf(rule.condition)

    setEditing(rule)
    setName(rule.name)
    setFieldKeys(rule.fieldKeys)
    setEffect(rule.effect)
    setMessage(rule.message)
    setError(null)

    if (leaf) {
      setConditionField(leaf.field)
      setOp(leaf.op)
      setValue(leaf.value)
    }
  }

  function resetForm() {
    setEditing(null)
    setName('')
    setFieldKeys([])
    setValue('')
    setMessage('')
    setEffect('warn')
  }

  const editingLeaf = editing ? editableLeaf(editing.condition) : null
  // A rule built from several conditions keeps its condition as it is.
  const conditionLocked = Boolean(editing) && !editingLeaf

  async function submit(event: React.FormEvent) {
    event.preventDefault()

    if (!canSubmit) return
    setBusy(true)
    setError(null)

    try {
      const condition = {
        field: conditionFieldName,
        op,
        value: parseConditionValue(op, value),
      }

      if (editing) {
        const patch: UpdateModelRulePatch = {
          name: name.trim(),
          fieldKeys,
          effect,
          message: message.trim(),
        }

        // A rule built from several conditions keeps its condition as it is.
        if (!conditionLocked) patch.condition = condition

        await updateModelRule(notebookDataClient, editing.id, patch)
      } else {
        await createModelRule(notebookDataClient, {
          workspaceId,
          modelKey,
          name: name.trim(),
          fieldKeys,
          condition,
          effect,
          message: message.trim(),
        })
      }

      resetForm()

      await rules.refetch()
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : t('library.models.rules.couldNotSaveRule'),
      )
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string) {
    setBusy(true)
    setRemoveError(null)

    try {
      await removeModelRule(notebookDataClient, id)
      await rules.refetch()
    } catch (caught) {
      setRemoveError(
        caught instanceof Error
          ? caught.message
          : t('library.models.rules.couldNotRemoveTheRule'),
      )
    } finally {
      setBusy(false)
    }
  }

  return {
    fieldOptions,
    rows,
    name,
    setName,
    fieldKeys,
    setFieldKeys,
    conditionFieldName,
    setConditionField,
    op,
    setOp,
    value,
    setValue,
    effect,
    setEffect,
    message,
    setMessage,
    busy,
    error,
    removeError,
    pendingRemove,
    setPendingRemove,
    canSubmit,
    submit,
    remove,
    editing,
    startEdit,
    resetForm,
    conditionLocked,
  }
}

type RuleAuthoring = ReturnType<typeof useRuleAuthoring>

function RecordModelRules(props: { modelKey: string; workspaceId: string }) {
  const authoring = useRuleAuthoring(props)

  const {
    fieldOptions,
    rows,
    busy,
    removeError,
    pendingRemove,
    setPendingRemove,
    remove,
    startEdit,
  } = authoring

  const labelOf = (fieldName: string) =>
    fieldOptions.find((field) => field.fieldName === fieldName)?.label ??
    fieldName

  const columns: RegistryColumn<(typeof rows)[number]>[] = [
    {
      id: 'name',
      header: t('library.models.rules.name'),
      cell: ({ row }) => (
        <span className="font-medium">{row.original.name}</span>
      ),
    },
    {
      id: 'appliesTo',
      header: t('library.models.rules.appliesTo'),
      cell: ({ row }) => row.original.fieldKeys.map(labelOf).join(', '),
      meta: { cellClassName: 'text-fg-muted' },
    },
    {
      id: 'when',
      header: t('library.models.rules.when'),
      cell: ({ row }) => describeCondition(row.original.condition, labelOf),
      meta: { cellClassName: 'text-fg-muted' },
    },
    {
      id: 'effect',
      header: t('library.models.rules.effect'),
      cell: ({ row }) =>
        EFFECTS.find((entry) => entry.value === row.original.effect)?.label ??
        row.original.effect,
    },
    {
      id: 'message',
      header: t('library.models.rules.message'),
      cell: ({ row }) => row.original.message,
      meta: { cellClassName: 'text-fg-muted' },
    },
    {
      id: 'actions',
      header: () => (
        <span className="sr-only">{t('library.models.rules.actions')}</span>
      ),
      cell: ({ row }) => (
        <span className="inline-flex gap-1">
          <Button
            variant="quiet"
            size="sm"
            disabled={busy}
            onClick={() => startEdit(row.original)}
          >
            {t('common.actions.edit')}
          </Button>
          <Button
            variant="quiet"
            size="sm"
            disabled={busy}
            onClick={() =>
              setPendingRemove({
                id: row.original.id,
                name: row.original.name,
              })
            }
          >
            {t('common.actions.remove')}
          </Button>
        </span>
      ),
    },
  ]

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-5 overflow-auto px-4 py-4 md:px-6">
      {removeError ? (
        <p role="alert" className="m-0 text-label text-danger-text">
          {removeError}
        </p>
      ) : null}
      {rows.length ? (
        <Section title={t('library.models.rules.rules')} count={rows.length}>
          <TableBox>
            <RegistryGrid
              label={t('library.models.rules.modelRules')}
              rows={rows}
              columns={columns}
              getRowId={(rule) => rule.id}
              selectable={false}
            />
          </TableBox>
        </Section>
      ) : null}

      <RuleForm authoring={authoring} />

      <ConfirmDialog
        open={Boolean(pendingRemove)}
        onOpenChange={(open) => {
          if (!open) setPendingRemove(null)
        }}
      >
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('library.models.rules.removeTheRule', {
                name: pendingRemove?.name ?? '',
              })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('library.models.rules.theModelStopsEnforcingThis')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction
              variant="danger-fill"
              disabled={busy}
              onClick={() => {
                if (!pendingRemove) return
                void remove(pendingRemove.id)
                setPendingRemove(null)
              }}
            >
              {t('library.models.rules.removeRule')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </div>
  )
}

function RuleForm({ authoring }: { authoring: RuleAuthoring }) {
  const {
    fieldOptions,
    name,
    setName,
    fieldKeys,
    setFieldKeys,
    conditionFieldName,
    setConditionField,
    op,
    setOp,
    value,
    setValue,
    effect,
    setEffect,
    message,
    setMessage,
    busy,
    error,
    canSubmit,
    submit,
    editing,
    resetForm,
    conditionLocked,
  } = authoring

  const selectedFields = new Set(fieldKeys)

  return (
    <Section
      title={
        editing
          ? t('library.models.rules.editRule', { name: editing.name })
          : t('library.models.rules.addARule')
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label={t('library.models.rules.name2')}>
            <Input
              className="h-8 text-caption"
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-label={t('library.models.rules.ruleName')}
            />
          </Field>
          <Field label={t('library.models.rules.effect')}>
            <Select
              className="h-8 text-caption"
              value={effect}
              onChange={(event) => {
                const next = EFFECTS.find(
                  (entry) => entry.value === event.target.value,
                )

                if (next) setEffect(next.value)
              }}
              aria-label={t('library.models.rules.ruleEffect')}
            >
              {EFFECTS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('library.models.rules.field')}>
            <Select
              className="h-8 text-caption"
              disabled={conditionLocked}
              value={conditionFieldName}
              onChange={(event) => setConditionField(event.target.value)}
              aria-label={t('library.models.rules.ruleField')}
            >
              {fieldOptions.map((field) => (
                <option key={field.fieldName} value={field.fieldName}>
                  {field.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('library.models.rules.condition')}>
            <div className="grid grid-cols-2 gap-2">
              <Select
                className="h-8 text-caption"
                disabled={conditionLocked}
                value={op}
                onChange={(event) => {
                  const next = OPS.find((entry) => entry === event.target.value)

                  if (next) setOp(next)
                }}
                aria-label={t('library.models.rules.ruleOperator')}
              >
                {OPS.map((entry) => (
                  <option key={entry} value={entry}>
                    {OP_LABELS[entry]}
                  </option>
                ))}
              </Select>
              <Input
                className="h-8 text-caption"
                disabled={conditionLocked}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                aria-label={t('library.models.rules.ruleValue')}
                placeholder={t('library.models.rules.valuePlaceholder')}
              />
            </div>
          </Field>
        </div>

        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1 text-caption text-fg-muted">
            {t('library.models.rules.appliesTo2')}
          </legend>
          <div className="flex flex-wrap gap-3">
            {fieldOptions.map((field) => (
              <ChoiceCheckbox
                variant="plain"
                key={field.fieldName}
                checked={selectedFields.has(field.fieldName)}
                onCheckedChange={(checked) =>
                  setFieldKeys((current) =>
                    checked === true
                      ? [...current, field.fieldName]
                      : current.filter((key) => key !== field.fieldName),
                  )
                }
                title={field.label}
              />
            ))}
          </div>
        </fieldset>

        <Field label={t('library.models.rules.message2')}>
          <Input
            className="h-8 text-caption"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            aria-label={t('library.models.rules.ruleMessage')}
          />
        </Field>

        {error ? (
          <p role="alert" className="m-0 text-label text-danger-text">
            {error}
          </p>
        ) : null}

        {conditionLocked ? (
          <Muted>{t('library.models.rules.conditionKept')}</Muted>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={!canSubmit}>
            {busy
              ? t('common.states.saving')
              : editing
                ? t('library.models.rules.saveRule')
                : t('library.models.rules.addRule')}
          </Button>
          {editing ? (
            <Button type="button" onClick={resetForm}>
              {t('common.actions.cancel')}
            </Button>
          ) : null}
        </div>
      </form>
    </Section>
  )
}
