import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RecordDescription } from '#/components/record-description'
import { useWritableProjects } from '#/components/projects/use-writable-projects'
import { ExperimentPicker } from '#/components/record-picker/experiment-picker'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { DateField } from '#/components/ui/date-field'
import { Field, Input } from '#/components/ui/input'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { statusTone, statusWord } from '#/lib/status-words'

import {
  editStudy,
  editStudyDescription,
  fetchStudyExperiments,
  fetchStudyProjects,
  fetchStudySnapshots,
  linkStudyExperiment,
  linkStudyProject,
  snapshotStudyPlan,
  studyKeys,
  useStudy,
} from './study-data'
import type { Study, StudyEdit } from './study-data'
import { SectionHeading } from '#/components/ui/section-heading'

function failure(error: Error, fallback: string): string {
  const message = error.message

  if (/metadata version mismatch/i.test(message))
    return t('studies.panel.stale')

  return message || fallback
}

export function StudyPanel({
  recordId,
  canWrite,
}: {
  recordId: string
  canWrite: boolean
}) {
  const study = useStudy(recordId)

  if (study.isError) {
    return (
      <div className="px-4 py-5 md:px-6">
        <Notice tone="bad" title={t('studies.panel.loadError')} />
      </div>
    )
  }

  if (!study.data) return null

  const editable = canWrite && !study.data.archivedAt

  return (
    <div className="flex flex-col gap-8 px-4 py-5 md:px-6">
      <StudyBasics study={study.data} editable={editable} />
      <StudyProjects studyId={recordId} editable={editable} />
      <StudyExperiments studyId={recordId} editable={editable} />
      <StudyPlan study={study.data} editable={editable} />
    </div>
  )
}

function StudyBasics({ study, editable }: { study: Study; editable: boolean }) {
  const queryClient = useQueryClient()

  // A date shows at once and saves behind; if the server refuses, the old
  // date comes back with the reason.
  const save = useMutation({
    mutationFn: (edit: StudyEdit) => editStudy(study, edit),
    onMutate: async (edit) => {
      const key = studyKeys.one(study.id)
      await queryClient.cancelQueries({ queryKey: key })
      const before = queryClient.getQueryData<Study>(key)

      queryClient.setQueryData<Study>(key, (row) =>
        row
          ? {
              ...row,
              startsOn:
                edit.startsOn === undefined ? row.startsOn : edit.startsOn,
              endsOn: edit.endsOn === undefined ? row.endsOn : edit.endsOn,
            }
          : row,
      )

      return { before }
    },
    onError: (error, _edit, context) => {
      if (context?.before)
        queryClient.setQueryData(studyKeys.one(study.id), context.before)

      toast.error(failure(error, t('studies.panel.saveFailed')))
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      void queryClient.invalidateQueries({ queryKey: ['records'] })
    },
  })

  return (
    <section className="flex flex-col gap-3">
      <RecordDescription
        value={study.description}
        editable={editable}
        save={(next) => editStudyDescription(study, next)}
        invalidates={[studyKeys.all, ['records']]}
      />
      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        <Field label={t('studies.panel.starts')}>
          <DateField
            value={study.startsOn ?? undefined}
            onChange={(day) => save.mutate({ startsOn: day ?? null })}
            label={t('studies.panel.starts')}
            max={study.endsOn ?? undefined}
          />
        </Field>
        <Field label={t('studies.panel.ends')}>
          <DateField
            value={study.endsOn ?? undefined}
            onChange={(day) => save.mutate({ endsOn: day ?? null })}
            label={t('studies.panel.ends')}
            min={study.startsOn ?? undefined}
          />
        </Field>
      </div>
    </section>
  )
}

function StudyProjects({
  studyId,
  editable,
}: {
  studyId: string
  editable: boolean
}) {
  const queryClient = useQueryClient()

  const linked = useQuery({
    queryKey: studyKeys.projects(studyId),
    queryFn: () => fetchStudyProjects(studyId),
  })

  const choices = useWritableProjects(editable)

  const add = useMutation({
    mutationFn: (projectId: string) => linkStudyProject(studyId, projectId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      toast.success(t('studies.panel.linked'))
    },
    onError: (error) =>
      toast.error(failure(error, t('studies.panel.linkFailed'))),
  })

  const rows = linked.data ?? []
  const taken = new Set(rows.map((row) => row.projectId))

  return (
    <section className="flex flex-col gap-2">
      <SectionHeading>{t('studies.panel.projects')}</SectionHeading>
      {rows.length === 0 ? (
        <p className="text-body text-fg-muted">
          {t('studies.panel.noProjects')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((row) => (
            <li
              key={row.projectId}
              className="flex items-center gap-3 py-2 text-body"
            >
              <ObjectLink kind="project" id={row.projectId} mono={false}>
                {row.title}
              </ObjectLink>
              <span className="text-fg-muted">
                {row.relationship === 'home'
                  ? t('studies.panel.home')
                  : t('studies.panel.participating')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <div className="w-64">
          <SearchableSelect
            noun="project"
            value=""
            onValueChange={(id) => id && add.mutate(id)}
            disabled={add.isPending}
            aria-label={t('studies.panel.addProject')}
            placeholder={t('studies.panel.addProject')}
          >
            {choices.usable
              .filter((project) => !taken.has(project.id))
              .map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
          </SearchableSelect>
        </div>
      ) : null}
    </section>
  )
}

function StudyExperiments({
  studyId,
  editable,
}: {
  studyId: string
  editable: boolean
}) {
  const queryClient = useQueryClient()

  const linked = useQuery({
    queryKey: studyKeys.experiments(studyId),
    queryFn: () => fetchStudyExperiments(studyId),
  })

  const add = useMutation({
    mutationFn: (experimentId: string) =>
      linkStudyExperiment(studyId, experimentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      toast.success(t('studies.panel.linked'))
    },
    onError: (error) =>
      toast.error(failure(error, t('studies.panel.linkFailed'))),
  })

  const rows = linked.data ?? []

  return (
    <section className="flex flex-col gap-2">
      <SectionHeading>{t('studies.panel.experiments')}</SectionHeading>
      {rows.length === 0 ? (
        <p className="text-body text-fg-muted">
          {t('studies.panel.noExperiments')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((row) => (
            <li
              key={row.experimentId}
              className="flex items-center gap-3 py-2 text-body"
            >
              <ObjectLink
                kind="experiment"
                id={row.experimentId}
                identifier={row.identifier}
              />
              <span className="truncate">{row.title}</span>
              {row.status ? (
                <Status
                  tone={statusTone(row.status, 'experiment')}
                  className="ml-auto text-fg-muted"
                >
                  {statusWord(row.status, 'experiment')}
                </Status>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editable ? (
        <div className="w-64">
          <ExperimentPicker
            value=""
            onChange={(id) => id && add.mutate(id)}
            placeholder={t('studies.panel.addExperiment')}
            disabled={add.isPending}
          />
        </div>
      ) : null}
    </section>
  )
}

function StudyPlan({ study, editable }: { study: Study; editable: boolean }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')

  const snapshots = useQuery({
    queryKey: studyKeys.snapshots(study.id),
    queryFn: () => fetchStudySnapshots(study.id),
  })

  const keep = useMutation({
    mutationFn: () => snapshotStudyPlan(study.id, reason),
    onSuccess: () => {
      setReason('')
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      toast.success(t('studies.panel.snapshotKept'))
    },
    onError: (error) =>
      toast.error(failure(error, t('studies.panel.snapshotFailed'))),
  })

  const rows = snapshots.data ?? []

  return (
    <section className="flex flex-col gap-2">
      <SectionHeading>{t('studies.panel.plan')}</SectionHeading>
      <p className="text-body text-fg-muted">
        {t('studies.panel.planVersion', { version: study.planVersion })}
      </p>
      {editable ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            keep.mutate()
          }}
        >
          <Field label={t('studies.panel.snapshotReason')} className="flex-1">
            <Input
              value={reason}
              placeholder={t('studies.panel.snapshotReasonPlaceholder')}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={keep.isPending}>
            {t('studies.panel.snapshot')}
          </Button>
        </form>
      ) : null}
      {rows.length === 0 ? (
        <p className="text-body text-fg-muted">
          {t('studies.panel.noSnapshots')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 py-2 text-body">
              <span className="font-medium">
                {t('studies.panel.snapshotRow', { version: row.planVersion })}
              </span>
              <span className="truncate text-fg-muted">
                {row.reason ?? t('studies.panel.noReason')}
              </span>
              <span className="ml-auto text-fg-muted">
                {formatDate(row.createdAt, { time: true })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
