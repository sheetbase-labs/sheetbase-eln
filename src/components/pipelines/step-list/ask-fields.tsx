import { z } from 'zod'

import { t } from '#/copy'
import { useEditorRows } from '#/components/pipelines/use-editor-rows'
import { Button } from '#/components/ui/button'
import { ChoiceCheckbox } from '#/components/ui/choice'
import { IconButton } from '#/components/ui/icon-button'
import { Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { suggestPipelineKey } from '#/lib/pipelines/authoring'
import { MAX_CONFIRM_FIELDS, PARAMETER_TYPES } from '#/lib/pipelines/config'
import type { PipelineConfirmField } from '#/lib/pipelines/config'

const TYPE_LABELS: Record<PipelineConfirmField['type'], string> = {
  text: t('data.stepList.answerText'),
  integer: t('data.stepList.answerInteger'),
  decimal: t('data.stepList.answerNumber'),
  boolean: t('data.stepList.answerBoolean'),
  date: t('data.stepList.answerDate'),
  timestamp: t('data.stepList.answerTimestamp'),
}

function keyFor(label: string, taken: readonly string[]): string {
  const base = suggestPipelineKey(label).slice(0, 40) || 'answer'
  const used = new Set(taken)
  let key = base

  for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`

  return key
}

/** What a person fills in when a run asks them. */
export function AskFields({
  fields,
  onChange,
}: {
  fields: PipelineConfirmField[]
  onChange: (fields: PipelineConfirmField[]) => void
}) {
  const { rows, change } = useEditorRows(fields, onChange)

  const patch = (index: number, next: Partial<PipelineConfirmField>) =>
    change(fields.map((f, i) => (i === index ? { ...f, ...next } : f)))

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 sm:col-span-2">
      <legend className="mb-1.5 p-0 text-label font-medium">
        {t('data.stepList.answersToCollect')}
      </legend>
      {rows.map(({ id, value: field }, index) => {
        const n = index + 1

        return (
          <div key={id} className="flex flex-wrap items-center gap-2">
            <Input
              size="sm"
              className="min-w-[140px] flex-1 max-sm:basis-full"
              aria-label={t('data.stepList.answerLabel', { n })}
              value={field.label}
              onChange={(event) => patch(index, { label: event.target.value })}
              onBlur={() => {
                // A saved key stays, so answers and later steps still match.
                if (field.key.startsWith('answer') && field.label)
                  patch(index, {
                    key: keyFor(
                      field.label,
                      fields.flatMap((f, i) => (i === index ? [] : [f.key])),
                    ),
                  })
              }}
            />
            <Select
              size="sm"
              aria-label={t('data.stepList.answerType', { n })}
              value={field.type}
              onChange={(event) =>
                patch(index, {
                  type: z.enum(PARAMETER_TYPES).parse(event.target.value),
                })
              }
            >
              {PARAMETER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {TYPE_LABELS[type]}
                </option>
              ))}
            </Select>
            <ChoiceCheckbox
              variant="plain"
              title={t('common.states.required')}
              aria-label={t('data.stepList.answerRequired', { n })}
              checked={field.required ?? false}
              onCheckedChange={(on) => patch(index, { required: Boolean(on) })}
            />
            <IconButton
              icon="trash"
              label={t('data.stepList.answerRemove', { n })}
              onClick={() => {
                const rest = fields.filter((_, i) => i !== index)
                change(rest, rest)
              }}
            />
          </div>
        )
      })}
      <div>
        <Button
          size="sm"
          icon="plus"
          disabled={fields.length >= MAX_CONFIRM_FIELDS}
          onClick={() =>
            change([
              ...fields,
              {
                key: keyFor(
                  'answer',
                  fields.map((f) => f.key),
                ),
                label: '',
                type: 'text',
                required: false,
              },
            ])
          }
        >
          {t('data.stepList.answerAdd')}
        </Button>
      </div>
    </fieldset>
  )
}
