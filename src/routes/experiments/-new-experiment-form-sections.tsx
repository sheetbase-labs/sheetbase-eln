import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { DateField } from '#/components/ui/date-field'
import { Muted } from '#/components/ui/layout'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { personOption } from '#/components/record-picker/entity-options'
import { AddedFieldsFormSection } from '#/components/models/added-fields'
import { cancelTarget } from '#/lib/create-context-search'
import { t } from '#/copy'

import type { NewExperimentFormModel } from './-new-experiment-form-model'
import { copyFromSearch, createErrorMessage } from './-new-experiment-form-data'
import { FormNotes } from './-new-experiment-form-notes'
import { ChoiceCheckbox } from '#/components/ui/choice'

type Form = NewExperimentFormModel

export function ProjectFieldSection({ form }: { form: Form }) {
  return (
    <>
      <Field
        label={t('projects.newExperiment.project')}
        required
        error={form.project.projectError}
        hint={form.project.projectHint}
      >
        <PickerSelect
          noun="project"
          value={form.project.effectiveProjectId}
          onChange={(id) => form.setProjectId(id)}
          disabled={
            form.sources.projects.isLoading ||
            form.accessPending ||
            form.rows.length === 0
          }
          placeholder={form.project.projectPlaceholder}
          options={form.project.projectOptions}
        />
      </Field>
      {form.project.projectReplaced ? (
        <Muted className="md:col-span-2">
          {t('projects.newExperiment.replaced', {
            title: form.project.effectiveProject?.title ?? '',
          })}
        </Muted>
      ) : null}
      {form.sources.series.data ? (
        <Muted className="md:col-span-2">
          {t('projects.newExperiment.joinsSeries', {
            identifier: form.sources.series.data.identifier,
            title: form.sources.series.data.title,
          })}
        </Muted>
      ) : null}
      {form.sources.sample.isError || form.sources.series.isError ? (
        <Muted className="md:col-span-2">
          {t('projects.newExperiment.sourceUnreadable')}
        </Muted>
      ) : null}
      {form.sources.sample.data ? (
        <Muted className="md:col-span-2">
          {t('projects.newExperiment.sampleLinked', {
            identifier: form.sources.sample.data.identifier,
            title: form.sources.sample.data.title,
          })}
        </Muted>
      ) : null}
    </>
  )
}

function noSubscription(): () => void {
  return () => undefined
}

export function TitleFieldSection({ form }: { form: Form }) {
  const input = useRef<HTMLInputElement>(null)

  const live = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  )

  useEffect(() => {
    if (live) input.current?.focus()
  }, [live])

  return (
    <div className="md:col-span-2">
      <Field
        label={t('projects.newExperiment.titleLabel')}
        required
        error={form.titleError}
        hint={t('projects.newExperiment.titleHint')}
      >
        <Input
          ref={input}
          value={form.title}
          onChange={(e) => form.setTitle(e.target.value)}
          disabled={!live}
          aria-invalid={Boolean(form.titleError) || undefined}
        />
      </Field>
    </div>
  )
}

export function DetailsFieldSection({ form }: { form: Form }) {
  return (
    <>
      <Field
        label={t('projects.newExperiment.reviewer')}
        hint={
          form.reviewerId === null && form.effectiveReviewerId
            ? t('projects.newExperiment.reviewerDefault')
            : t('projects.newExperiment.reviewerHint')
        }
      >
        <PickerSelect
          noun="member"
          value={form.effectiveReviewerId}
          onChange={(id) => form.setReviewerId(id)}
          clearLabel="No reviewer yet"
          options={(form.members.data ?? []).map((m) =>
            personOption(m.user_id, m.name, m.role),
          )}
        />
      </Field>
      <Field
        label={t('projects.newExperiment.plannedEnd')}
        hint={t('projects.newExperiment.plannedEndHint')}
      >
        <DateField
          value={form.plannedEnd || undefined}
          onChange={(day) => form.setPlannedEnd(day ?? '')}
          label={t('projects.newExperiment.plannedEnd')}
          placeholder={t('projects.newExperiment.plannedEndPlaceholder')}
        />
      </Field>
      <div className="md:col-span-2">
        <AddedFieldsFormSection
          draft={form.addedFields}
          showErrors={form.touched}
          projectId={form.project.effectiveProjectId || null}
        />
      </div>
    </>
  )
}

export function StartOptionsSection({ form }: { form: Form }) {
  return (
    <>
      <ChoiceCheckbox
        variant="plain"
        checked={form.startNow}
        onCheckedChange={(on) => form.setStartNow(Boolean(on))}
        title={t('projects.newExperiment.startNow')}
      />
      {form.start.needsAcknowledgement ? (
        <Field
          label={t('projects.newExperiment.acknowledgement')}
          error={
            form.touched && !form.acknowledged
              ? t('projects.newExperiment.acknowledgeError')
              : undefined
          }
        >
          <ChoiceCheckbox
            variant="plain"
            checked={form.acknowledged}
            onCheckedChange={(on) => form.setAcknowledged(Boolean(on))}
            title={t('projects.newExperiment.acknowledge')}
          />
        </Field>
      ) : null}
      <Field
        label={t('projects.newExperiment.copyFrom')}
        hint={t('projects.newExperiment.copyHint')}
      >
        <PickerSelect
          noun="experiment"
          value={form.copyFromId}
          onChange={(id, option) => {
            form.setCopyFromId(id)
            form.setCopyFromOption(option)
          }}
          selected={form.copyFromOption}
          clearLabel="Nothing"
          search={copyFromSearch}
        />
      </Field>
    </>
  )
}

export function FormActionsSection({ form }: { form: Form }) {
  return (
    <>
      <div className="flex gap-2 max-md:flex-row-reverse">
        <Button
          type="submit"
          variant="primary"
          className="max-md:flex-1"
          disabled={
            form.create.isPending ||
            form.create.isSuccess ||
            form.accessPending ||
            !form.project.effectiveProjectId
          }
        >
          {form.createButtonLabel}
        </Button>
        <Button
          nativeButton={false}
          className="max-md:flex-1"
          render={<Link to={cancelTarget(form.search, '/experiments')} />}
        >
          {t('common.actions.cancel')}
        </Button>
      </div>
      <FormNotes
        createError={
          form.create.error
            ? createErrorMessage(
                form.create.error,
                form.startFrom === 'template',
              )
            : undefined
        }
        projectsLoading={form.sources.projects.isLoading}
        projectsFailed={form.sources.projects.isError}
        onRetryProjects={() => void form.sources.projects.refetch()}
        accessPending={form.accessPending}
        accessFailed={form.sources.assignments.isError}
        onRetryAccess={() => void form.sources.assignments.refetch()}
        noProjects={
          form.rows.length === 0 &&
          !form.sources.projects.isLoading &&
          !form.sources.projects.isError
        }
        noUsableProject={
          form.accessKnown &&
          form.rows.length > 0 &&
          !form.project.effectiveProjectId
        }
      />
    </>
  )
}
