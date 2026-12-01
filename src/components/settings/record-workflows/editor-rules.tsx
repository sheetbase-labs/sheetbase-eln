/**
 * The two rule sections of a workflow: what a record needs before it is done,
 * and how it is moved.
 */
import { CheckRow } from '#/components/settings/settings-page'
import { Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Field } from '#/components/ui/input'
import { t } from '#/copy'
import { setRequiredField } from '#/lib/record-workflow-draft'
import type { WorkflowDraft } from '#/lib/record-workflow-draft'
import { RECORD_WORKFLOW_FIELDS } from '#/lib/record-workflows'

export function RulesSection({
  draft: shown,
  canManage,
  onToggle,
}: {
  draft: WorkflowDraft
  canManage: boolean
  onToggle: (rule: 'review' | 'signature', on: boolean) => void
}) {
  return (
    <Section
      title={t('features.recordWorkflows.editor.rulesTitle')}
      description={t('features.recordWorkflows.editor.rulesHint')}
    >
      <div className="flex flex-col gap-3">
        <CheckRow
          title={t('features.recordWorkflows.editor.needsReview')}
          body={t('features.recordWorkflows.editor.needsReviewHint')}
          checked={shown.needsReview}
          disabled={!canManage}
          onCheckedChange={(on) => onToggle('review', on)}
        />
        <CheckRow
          title={t('features.recordWorkflows.editor.needsSignature')}
          body={
            shown.needsReview
              ? t('features.recordWorkflows.editor.needsSignatureHint')
              : t('features.recordWorkflows.editor.needsSignatureLocked')
          }
          checked={shown.needsSignature}
          disabled={!canManage || !shown.needsReview}
          onCheckedChange={(on) => onToggle('signature', on)}
        />
      </div>
    </Section>
  )
}

export function MovingSection({
  draft: shown,
  canManage,
  onChange,
}: {
  draft: WorkflowDraft
  canManage: boolean
  onChange: (next: WorkflowDraft) => void
}) {
  return (
    <Section
      title={t('features.recordWorkflows.editor.movingTitle')}
      description={t('features.recordWorkflows.editor.movingHint')}
    >
      <div className="flex flex-col gap-4">
        <CheckRow
          title={t('features.recordWorkflows.editor.reasonWhenBackwards')}
          body={t('features.recordWorkflows.editor.reasonWhenBackwardsHint')}
          checked={shown.reasonWhenBackwards}
          disabled={!canManage}
          onCheckedChange={(on) =>
            onChange({ ...shown, reasonWhenBackwards: on })
          }
        />
        <fieldset className="flex flex-col gap-2">
          <legend className="text-body font-medium">
            {t('features.recordWorkflows.editor.requiredTitle')}
          </legend>
          <span className="text-label text-fg-muted">
            {t('features.recordWorkflows.editor.requiredHint')}
          </span>
          {RECORD_WORKFLOW_FIELDS.map((field) => (
            <CheckRow
              key={field}
              title={t(`features.recordWorkflows.editor.fields.${field}`)}
              checked={shown.requiredFields.includes(field)}
              disabled={!canManage}
              onCheckedChange={(on) =>
                onChange(setRequiredField(shown, field, on))
              }
            />
          ))}
        </fieldset>
        <Field
          label={t('features.recordWorkflows.editor.movedBy')}
          hint={t('features.recordWorkflows.editor.movedByHint')}
        >
          <Select
            value={shown.movedBy}
            disabled={!canManage}
            className="w-64"
            onChange={(event) =>
              onChange({
                ...shown,
                movedBy:
                  event.target.value === 'owner_assignee'
                    ? 'owner_assignee'
                    : 'editors',
              })
            }
          >
            <option value="editors">
              {t('features.recordWorkflows.editor.movedByEditors')}
            </option>
            <option value="owner_assignee">
              {t('features.recordWorkflows.editor.movedByOwner')}
            </option>
          </Select>
        </Field>
      </div>
    </Section>
  )
}
