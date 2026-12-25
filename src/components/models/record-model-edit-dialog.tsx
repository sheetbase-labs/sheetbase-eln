import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { isFileField, useRecordProjectId } from '#/lib/file-field'
import { ModelFieldInput } from '#/components/scientific/model-field-input'
import { updateRecordModelFieldValues } from '#/lib/model-fields'
import type {
  ModelFieldDefinition,
  ModelFieldRecordValues,
} from '#/lib/model-fields'
import {
  changedModelFieldValues,
  describeFieldEditError,
  initialModelFieldValues,
} from '#/lib/model-record-edit'
import { isRecordFormulaField } from '#/lib/record-formula'
import { useInstantSave } from '#/lib/instant'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  modelFieldErrorMessage,
  modelFieldInputErrors,
  recordModelDetailQueryKeys,
} from './models-data'
import {
  recordEntity,
  recordFromWrite,
  recordGuess,
  recordWriteSchema,
} from './record-instant'
import {
  usePluginFieldInputs,
  usePluginFieldTypeErrors,
} from '#/components/extensions/field-type-hooks'
import { t } from '#/copy'

export function RecordModelEditDialog({
  open,
  onOpenChange,
  recordId,
  modelKey,
  fields: allFields,
  stored,
  typed,
  onSaved,
  onFailed,
  client = notebookDataClient,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  recordId: string

  modelKey?: string
  fields: ModelFieldDefinition[]
  stored: ModelFieldRecordValues['customFields'] | null | undefined

  // What the person typed before a refused save, to start from again.
  typed?: Record<string, string | boolean> | null
  onSaved?: () => void

  // The save was refused after the dialog closed: what was typed, so the
  // screen can open the dialog again with it.
  onFailed?: (typed: Record<string, string | boolean>) => void
  client?: typeof notebookDataClient
}) {
  const queryClient = useQueryClient()

  // A calculated field is worked out by the app, so it is not asked for here.
  const fields = useMemo(
    () => allFields.filter((field) => !isRecordFormulaField(field)),
    [allFields],
  )

  const projectId = useRecordProjectId(recordId, fields.some(isFileField))

  const initial = useMemo(
    () => initialModelFieldValues(fields, stored),
    [fields, stored],
  )

  const [values, setValues] = useState<Record<string, string | boolean>>(
    () => typed ?? initial,
  )

  const merged = useMemo(() => ({ ...initial, ...values }), [initial, values])
  const pluginErrors = usePluginFieldTypeErrors(modelKey ?? '', fields, merged)
  const pluginInputs = usePluginFieldInputs(modelKey ?? '')

  const errors = useMemo(
    () => ({ ...modelFieldInputErrors(fields, merged), ...pluginErrors }),
    [fields, merged, pluginErrors],
  )

  const changes = changedModelFieldValues(fields, initial, merged)
  const dirty = Object.keys(changes).length > 0

  // Shows on the record at once and saves behind it. A refusal puts the old
  // values back, says why, and hands the typing to `onFailed`.
  const save = useInstantSave(recordEntity, {
    key: () => recordId,
    apply: (draft, input: SaveInput) =>
      recordGuess.fields(draft, input.changes),
    save: async (input, confirmed) =>
      recordWriteSchema.parse(
        await updateRecordModelFieldValues(
          client,
          recordId,
          confirmed.metadata_version ?? 0,
          input.changes,
        ),
      ),
    row: recordFromWrite,
    describeError: describeFieldEditError,
    invalidates: () => [recordModelDetailQueryKeys.timeline(recordId)],
    refetch: () =>
      queryClient.invalidateQueries({
        queryKey: recordModelDetailQueryKeys.record(recordId),
      }),
    onSaved: () => onSaved?.(),
    onFailed: (_error, input) => onFailed?.(input.typed),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('library.models.recordModelEditDialog.editDetails')}
          description={t(
            'library.models.recordModelEditDialog.changeTheFieldValuesOn',
          )}
        />
        <DialogBody>
          <div className="flex flex-col gap-3">
            {fields.map((field) => (
              <div key={field.id} className="flex flex-col gap-1">
                <ModelFieldInput
                  grow
                  definition={field}
                  projectId={projectId}
                  pluginInput={pluginInputs[field.fieldName]}
                  value={merged[field.fieldName]}
                  onChange={(value) =>
                    setValues((current) => ({
                      ...current,
                      [field.fieldName]: value,
                    }))
                  }
                />
                {errors[field.fieldName] ? (
                  <span role="alert" className="text-micro text-danger-text">
                    {modelFieldErrorMessage(errors[field.fieldName])}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={!dirty || Object.keys(errors).length > 0}
            onClick={() => {
              void save.run({ changes, typed: merged })
              onOpenChange(false)
            }}
          >
            {t('library.models.recordModelEditDialog.saveDetails')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface SaveInput {
  changes: ModelFieldRecordValues['customFields']
  typed: Record<string, string | boolean>
}
