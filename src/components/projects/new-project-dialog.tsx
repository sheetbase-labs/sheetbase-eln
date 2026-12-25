import { CreateDialog } from '#/components/ui/create-dialog'
import { useState } from 'react'

import { Textarea } from '#/components/ui/textarea'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { Select } from '#/components/ui/select'
import {
  AddedFieldsFormSection,
  useAddedFieldDraft,
} from '#/components/models/added-fields'
import { t } from '#/copy'

import { useProjectChoices } from '#/lib/project-choices'
import type { NewProjectInput } from './projects-page-model'

const NEW_CLIENT = '__new_client__'

export function NewProjectDialog({
  open,
  onOpenChange,
  onCreate,
  creating,
  error,
  clientOptions,
  memberOptions,
  meId,
  canCreateClient,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (input: NewProjectInput) => void
  creating: boolean
  error: string | null
  clientOptions: { id: string; label: string }[]
  memberOptions: { id: string; label: string }[]
  meId?: string
  canCreateClient: boolean
}) {
  const { modalities, stages } = useProjectChoices()
  const [title, setTitle] = useState('')
  const addedFields = useAddedFieldDraft('project')
  const [tried, setTried] = useState(false)
  const [clientId, setClientId] = useState('')
  const [newClientName, setNewClientName] = useState('')
  const addingClient = clientId === NEW_CLIENT
  const [stage, setStage] = useState('')
  const [modality, setModality] = useState('')

  const [leadChoice, setLeadChoice] = useState<string | null>(null)

  const leadDefault =
    meId && memberOptions.some((member) => member.id === meId) ? meId : ''

  const lead = leadChoice ?? leadDefault
  const setLead = setLeadChoice
  const [reviewer, setReviewer] = useState('')
  const [agreement, setAgreement] = useState('')
  const [startedOn, setStartedOn] = useState('')
  const [description, setDescription] = useState('')

  return (
    <CreateDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('projects.projectsPage.newProject')}
      submitLabel={t('projects.projectsPage.form.create')}
      pendingLabel={t('projects.projectsPage.form.creating')}
      pending={creating}
      error={error}
      onSubmit={() => {
        setTried(true)

        if (!title.trim()) return

        if (addingClient && !newClientName.trim()) return

        if (!addedFields.valid) return
        onCreate({
          title: title.trim(),
          clientId: addingClient ? null : clientId || null,
          newClientName: addingClient ? newClientName.trim() : null,
          stage: stage || null,
          modality: modality || null,
          leadUserId: lead || null,
          defaultReviewerUserId: reviewer || null,
          agreementReference: agreement || null,
          startedOn: startedOn || null,
          description: description.trim() || null,
          customFields: addedFields.payload(),
          typeKey: addedFields.typeKey,
        })
      }}
    >
      <Field
        label={t('projects.projectsPage.form.name')}
        required
        error={
          tried && !title.trim()
            ? t('projects.projectsPage.form.nameRequired')
            : undefined
        }
      >
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          autoFocus
          placeholder={t('projects.projectsPage.form.namePlaceholder')}
        />
      </Field>
      <Field label={t('projects.projectsPage.form.description')}>
        <Textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={3}
          maxLength={20000}
          placeholder={t('projects.projectsPage.form.descriptionPlaceholder')}
          className="resize-y"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('projects.projectsPage.columns.client')}>
          <PickerSelect
            noun="client"
            value={clientId}
            onChange={(id) => setClientId(id)}
            clearLabel="Internal"
            options={clientOptions.map((c) => ({
              id: c.id,
              label: c.label,
            }))}
            footerOption={
              canCreateClient
                ? {
                    id: NEW_CLIENT,
                    label: t('projects.projectsPage.form.newClient'),
                  }
                : undefined
            }
          />
        </Field>
        {addingClient ? (
          <Field
            label={t('projects.projectsPage.form.newClientName')}
            required
            error={
              tried && !newClientName.trim()
                ? t('projects.projectsPage.form.newClientRequired')
                : undefined
            }
            className="col-span-2"
          >
            <Input
              value={newClientName}
              onChange={(e) => setNewClientName(e.target.value)}
              placeholder={t('projects.projectsPage.form.newClientPlaceholder')}
            />
          </Field>
        ) : null}
        <Field label={t('projects.projectsPage.columns.modality')}>
          <Select
            value={modality}
            onChange={(e) => setModality(e.target.value)}
          >
            <option value="">—</option>
            {modalities.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('projects.projectsPage.columns.stage')}>
          <Select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">—</option>
            {stages.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('projects.projectsPage.columns.lead')}>
          <PickerSelect
            noun="member"
            value={lead}
            onChange={(id) => setLead(id)}
            clearLabel="Not assigned"
            options={memberOptions.map((member) =>
              personOption(member.id, member.label),
            )}
          />
        </Field>
      </div>
      <Field
        label={t('projects.projectsPage.form.defaultReviewer')}
        hint={t('projects.projectsPage.form.defaultReviewerHint')}
      >
        <PickerSelect
          noun="member"
          value={reviewer}
          onChange={(id) => setReviewer(id)}
          clearLabel="Not assigned"
          options={memberOptions.map((member) =>
            personOption(member.id, member.label),
          )}
        />
      </Field>
      <Collapsible>
        <CollapsibleTrigger>
          {t('projects.projectsPage.form.agreementAndStart')}
        </CollapsibleTrigger>
        <CollapsiblePanel className="mt-3 grid grid-cols-2 gap-3">
          <Field label={t('projects.projectsPage.form.agreement')}>
            <Input
              value={agreement}
              onChange={(e) => setAgreement(e.target.value)}
            />
          </Field>
          <Field label={t('projects.projectsPage.form.startDate')}>
            <DateField
              value={startedOn || undefined}
              onChange={(day) => setStartedOn(day ?? '')}
              label={t('projects.projectsPage.form.startDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
        </CollapsiblePanel>
      </Collapsible>
      <AddedFieldsFormSection draft={addedFields} showErrors={tried} />
    </CreateDialog>
  )
}
