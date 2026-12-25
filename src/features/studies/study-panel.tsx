import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  EditPropertiesButton,
  RecordProperties,
} from '#/components/record-page/record-side-panel'
import type { RecordProperty } from '#/components/record-page/record-side-panel'
import { RecordDescription } from '#/components/record-description'
import { useWritableProjects } from '#/components/projects/use-writable-projects'
import { ExperimentPicker } from '#/components/record-picker/experiment-picker'
import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { DateField } from '#/components/ui/date-field'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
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

function failure(error: Error, fallback: string): string {
  const message = error.message

  if (/metadata version mismatch/i.test(message))
    return t('studies.panel.stale')

  return message || fallback
}

export function StudyPanel({
  recordId,
  canWrite,
  properties,
}: {
  recordId: string
  canWrite: boolean

  /** The side panel's properties, on a screen with no room for the panel. */
  properties?: React.ReactNode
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
      {properties}
      <RecordDescription
        value={study.data.description}
        editable={editable}
        save={(next) => editStudyDescription(study.data!, next)}
        invalidates={[studyKeys.all, ['records']]}
      />
      <StudyProjects studyId={recordId} editable={editable} />
      <StudyExperiments studyId={recordId} editable={editable} />
      <StudyPlan study={study.data} editable={editable} />
    </div>
  )
}

/** A study's dates with the properties every record has, in the side panel. */
export function StudyProperties({
  recordId,
  canWrite,
  more,
}: {
  recordId: string
  canWrite: boolean
  more: readonly RecordProperty[]
}) {
  const study = useStudy(recordId)
  const [editing, setEditing] = useState(false)
  const editable = canWrite && Boolean(study.data) && !study.data?.archivedAt

  const day = (value: string | null | undefined) =>
    value ? formatDate(value) : null

  return (
    <>
      <RecordProperties
        items={[
          {
            label: t('studies.panel.starts'),
            value: day(study.data?.startsOn),
          },
          { label: t('studies.panel.ends'), value: day(study.data?.endsOn) },
          ...more,
        ]}
        action={
          editable ? (
            <EditPropertiesButton onClick={() => setEditing(true)} />
          ) : null
        }
      />
      {study.data && editing ? (
        <StudyDatesDialog
          study={study.data}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  )
}

function StudyDatesDialog({
  study,
  onClose,
}: {
  study: Study
  onClose: () => void
}) {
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
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('studies.panel.datesTitle')} />
        <DialogBody>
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
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="primary" />}>
            {t('common.actions.done')}
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
    <Section
      title={t('studies.panel.projects')}
      count={rows.length || undefined}
      action={
        editable ? (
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
        ) : null
      }
    >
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
    </Section>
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
    <Section
      title={t('studies.panel.experiments')}
      count={rows.length || undefined}
      action={
        editable ? (
          <ExperimentPicker
            value=""
            onChange={(id) => id && add.mutate(id)}
            placeholder={t('studies.panel.addExperiment')}
            disabled={add.isPending}
          />
        ) : null
      }
    >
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
                className="shrink-0 whitespace-nowrap"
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
    </Section>
  )
}

function StudyPlan({ study, editable }: { study: Study; editable: boolean }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [keeping, setKeeping] = useState(false)

  const snapshots = useQuery({
    queryKey: studyKeys.snapshots(study.id),
    queryFn: () => fetchStudySnapshots(study.id),
  })

  const keep = useMutation({
    mutationFn: () => snapshotStudyPlan(study.id, reason),
    onSuccess: () => {
      setReason('')
      setKeeping(false)
      void queryClient.invalidateQueries({ queryKey: studyKeys.all })
      toast.success(t('studies.panel.snapshotKept'))
    },
    onError: (error) =>
      toast.error(failure(error, t('studies.panel.snapshotFailed'))),
  })

  const rows = snapshots.data ?? []

  return (
    <Section
      title={t('studies.panel.plan')}
      count={t('studies.planVersion', { version: study.planVersion })}
      action={
        editable ? (
          <Button size="sm" onClick={() => setKeeping(true)}>
            {t('studies.panel.keepVersion')}
          </Button>
        ) : null
      }
    >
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
      <Dialog open={keeping} onOpenChange={setKeeping}>
        <DialogContent className="w-[min(420px,calc(100vw-32px))]">
          <DialogHeader title={t('studies.panel.snapshot')} />
          <DialogBody>
            <form
              id="keep-plan-form"
              onSubmit={(event) => {
                event.preventDefault()
                keep.mutate()
              }}
            >
              <Field label={t('studies.panel.snapshotReason')}>
                <Input
                  autoFocus
                  value={reason}
                  placeholder={t('studies.panel.snapshotReasonPlaceholder')}
                  onChange={(event) => setReason(event.target.value)}
                />
              </Field>
            </form>
          </DialogBody>
          <DialogFooter>
            <DialogClose render={<Button />}>
              {t('common.actions.cancel')}
            </DialogClose>
            <Button
              type="submit"
              form="keep-plan-form"
              variant="primary"
              disabled={keep.isPending}
            >
              {t('studies.panel.snapshot')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  )
}
