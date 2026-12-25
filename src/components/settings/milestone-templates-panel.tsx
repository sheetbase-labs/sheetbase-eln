import { SettingsAdd } from '#/components/shell/page-create'
import { useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import {
  fetchProjectSummaries,
  PROJECTS_KEY,
} from '#/components/projects/project-data'
import { SettingsBody } from '#/components/settings/settings-page'
import { useAutoSave } from '#/components/settings/use-autosave'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
  ConfirmDialogTrigger,
} from '#/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { IconButton } from '#/components/ui/icon-button'
import { Field, FieldRow, Input } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Skeleton } from '#/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import type { DataClient } from '#/lib/data-client'
import {
  createMilestoneTemplate,
  deleteMilestoneTemplate,
  fetchMilestoneTemplates,
  milestoneTemplateQueryKeys,
  saveProjectPlanAsMilestoneTemplate,
  templateSpanDays,
  updateMilestoneTemplate,
} from '#/lib/milestone-templates'
import type {
  MilestoneTemplate,
  MilestoneTemplateDraft,
} from '#/lib/milestone-templates'

const BLANK = ''

export function MilestoneTemplatesPanel({
  workspaceId,
  canManage,
  selected,
  onSelect,
  client = notebookDataClient,
}: {
  workspaceId: string
  canManage: boolean
  selected: string | undefined
  onSelect: (id: string | undefined) => void
  client?: DataClient
}) {
  const [creating, setCreating] = useState(false)

  const templates = useQuery({
    queryKey: milestoneTemplateQueryKeys.all(workspaceId),
    queryFn: () => fetchMilestoneTemplates(client, workspaceId),
    enabled: Boolean(workspaceId),
  })

  if (templates.isLoading)
    return (
      <SettingsBody>
        <Skeleton className="h-40 w-full" />
      </SettingsBody>
    )

  if (templates.error || !templates.data)
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.milestoneTemplates')}
          error={templates.error}
          onRetry={() => void templates.refetch()}
          retrying={templates.isFetching}
        />
      </SettingsBody>
    )

  const list = templates.data
  const current = list.find((template) => template.id === selected) ?? null

  const columns: RegistryColumn<MilestoneTemplate>[] = [
    {
      id: 'name',
      header: t('features.projectPlans.settings.columns.name'),
      accessorFn: (template) => template.name,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.name}</span>
      ),
    },
    {
      id: 'phases',
      header: t('features.projectPlans.settings.columns.phases'),
      accessorFn: (template) => template.phases.length,
      cell: ({ row }) => (
        <span className="num">{row.original.phases.length}</span>
      ),
    },
    {
      id: 'milestones',
      header: t('features.projectPlans.settings.columns.milestones'),
      accessorFn: (template) => template.milestones.length,
      cell: ({ row }) => (
        <span className="num">{row.original.milestones.length}</span>
      ),
    },
    {
      id: 'span',
      header: t('features.projectPlans.settings.columns.span'),
      accessorFn: (template) => templateSpanDays(template),
      cell: ({ row }) => (
        <span className="num text-fg-muted">
          {t('features.projectPlans.settings.days', {
            count: templateSpanDays(row.original),
          })}
        </span>
      ),
    },
  ]

  return (
    <SettingsBody>
      <Section
        title={t('features.projectPlans.settings.listTitle')}
        description={t('features.projectPlans.settings.listHint')}
        action={
          canManage ? (
            <SettingsAdd
              label={t('features.projectPlans.settings.new')}
              onAdd={() => setCreating(true)}
            />
          ) : null
        }
        wide
      >
        {list.length ? (
          <TableBox>
            <RegistryGrid
              label={t('features.projectPlans.settings.listTitle')}
              rows={list}
              columns={columns}
              getRowId={(template) => template.id}
              rowSelection={current ? { [current.id]: true } : {}}
              onRowClick={(template) => onSelect(template.id)}
            />
          </TableBox>
        ) : (
          <EmptyState
            icon="calendar"
            title={t('features.projectPlans.settings.emptyTitle')}
            description={t('features.projectPlans.settings.emptyBody')}
          />
        )}
      </Section>
      {current ? (
        <TemplateEditor
          key={current.id}
          template={current}
          workspaceId={workspaceId}
          canManage={canManage}
          client={client}
          onDeleted={() => onSelect(undefined)}
        />
      ) : list.length ? (
        <Muted>{t('features.projectPlans.settings.pick')}</Muted>
      ) : null}
      {creating ? (
        <NewTemplateDialog
          workspaceId={workspaceId}
          client={client}
          onClose={() => setCreating(false)}
          onCreated={(template) => {
            setCreating(false)
            onSelect(template.id)
          }}
        />
      ) : null}
    </SettingsBody>
  )
}

function NewTemplateDialog({
  workspaceId,
  client,
  onClose,
  onCreated,
}: {
  workspaceId: string
  client: DataClient
  onClose: () => void
  onCreated: (template: MilestoneTemplate) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [from, setFrom] = useState(BLANK)

  const projects = useQuery({
    queryKey: [...PROJECTS_KEY, 'summary'],
    queryFn: () => fetchProjectSummaries(undefined),
  })

  const create = useMutation({
    mutationFn: () =>
      from === BLANK
        ? createMilestoneTemplate(client, workspaceId, {
            name,
            description: '',
            phases: [],
            milestones: [
              {
                title: t('features.projectPlans.settings.firstMilestone'),
                offsetDays: 0,
                phase: null,
                clientVisible: false,
                conditions: [],
              },
            ],
          })
        : saveProjectPlanAsMilestoneTemplate(client, {
            projectId: from,
            name,
          }),
    onSuccess: (template) => {
      void queryClient.invalidateQueries({
        queryKey: milestoneTemplateQueryKeys.all(workspaceId),
      })
      toast(
        t('features.projectPlans.settings.created', { name: template.name }),
      )
      onCreated(template)
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('features.projectPlans.settings.saveError'),
      ),
  })

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('features.projectPlans.settings.new')}
          description={t('features.projectPlans.settings.newHint')}
        />
        <DialogBody>
          <Field label={t('features.projectPlans.settings.name')} required>
            <Input
              autoFocus
              value={name}
              maxLength={120}
              placeholder={t('features.projectPlans.settings.namePlaceholder')}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={t('features.projectPlans.settings.startFrom')}>
            <PickerSelect
              noun="project"
              aria-label={t('features.projectPlans.settings.startFrom')}
              value={from}
              clearLabel={t('features.projectPlans.settings.blank')}
              onChange={(id) => setFrom(id)}
              options={[
                { id: BLANK, label: t('features.projectPlans.settings.blank') },
                ...(projects.data ?? []).map((project) => ({
                  id: project.id,
                  label: project.title,
                  detail: t('features.projectPlans.settings.projectPlan'),
                })),
              ]}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={create.isPending || !name.trim()}
            onClick={() => create.mutate()}
          >
            {t('features.projectPlans.settings.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

let nextKey = 0

const newKey = () => {
  nextKey += 1

  return `row-${nextKey}`
}

interface EditorPhase {
  key: string
  name: string
}

interface EditorMilestone {
  key: string
  title: string
  day: string
  phase: string
  clientVisible: boolean
  conditions: string
  description?: string
}

interface EditorDraft {
  name: string
  description: string
  phases: EditorPhase[]
  milestones: EditorMilestone[]
}

function toEditor(template: MilestoneTemplate): EditorDraft {
  return {
    name: template.name,
    description: template.description ?? '',
    phases: template.phases.map((phase) => ({
      key: newKey(),
      name: phase.name,
    })),
    milestones: template.milestones.map((milestone) => ({
      key: newKey(),
      title: milestone.title,
      day: String(milestone.offsetDays),
      phase: milestone.phase ?? '',
      clientVisible: milestone.clientVisible,
      conditions: milestone.conditions.join('; '),
      description: milestone.description,
    })),
  }
}

function fromEditor(
  draft: EditorDraft,
  template: MilestoneTemplate,
): MilestoneTemplateDraft {
  const colours = new Map(
    template.phases.map((phase) => [phase.name, phase.color]),
  )

  return {
    name: draft.name,
    description: draft.description,
    phases: draft.phases.map((phase) => ({
      name: phase.name,
      color: colours.get(phase.name),
    })),
    milestones: draft.milestones.map((milestone) => ({
      title: milestone.title,
      offsetDays: Number(milestone.day),
      phase: milestone.phase || null,
      clientVisible: milestone.clientVisible,
      description: milestone.description,
      conditions: milestone.conditions.split(';'),
    })),
  }
}

const withoutKeys = (draft: EditorDraft) => ({
  ...draft,
  phases: draft.phases.map((phase) => phase.name),
  milestones: draft.milestones.map(({ key: _key, ...milestone }) => milestone),
})

const sameDraft = (a: EditorDraft, b: EditorDraft) =>
  JSON.stringify(withoutKeys(a)) === JSON.stringify(withoutKeys(b))

const validDay = (day: string) =>
  /^\d+$/.test(day.trim()) && Number(day) <= 3650

function draftProblem(draft: EditorDraft): string | null {
  if (!draft.name.trim())
    return t('features.projectPlans.settings.problems.name')
  const phases = draft.phases.map((phase) => phase.name.trim().toLowerCase())

  if (phases.some((phase) => !phase))
    return t('features.projectPlans.settings.problems.phaseName')

  if (new Set(phases).size !== phases.length)
    return t('features.projectPlans.settings.problems.phaseTwice')

  if (draft.milestones.length === 0)
    return t('features.projectPlans.settings.problems.noMilestones')

  if (draft.milestones.some((milestone) => !milestone.title.trim()))
    return t('features.projectPlans.settings.problems.title')

  if (draft.milestones.some((milestone) => !validDay(milestone.day)))
    return t('features.projectPlans.settings.problems.day')

  return null
}

function TemplateEditor({
  template,
  workspaceId,
  canManage,
  client,
  onDeleted,
}: {
  template: MilestoneTemplate
  workspaceId: string
  canManage: boolean
  client: DataClient
  onDeleted: () => void
}) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(() => toEditor(template))
  const version = useRef(template.version)

  const problem = draftProblem(draft)

  const refresh = () =>
    queryClient.invalidateQueries({
      queryKey: milestoneTemplateQueryKeys.all(workspaceId),
    })

  const { pending } = useAutoSave({
    draft,
    saved: toEditor(template),
    equal: sameDraft,
    valid: canManage && !problem,
    save: async (next) => {
      const saved = await updateMilestoneTemplate(client, {
        id: template.id,
        version: Math.max(version.current, template.version),
        draft: fromEditor(next, template),
      })

      version.current = saved.version
      await refresh()
    },
    restore: setDraft,
  })

  const remove = useMutation({
    mutationFn: () => deleteMilestoneTemplate(client, template.id),
    onSuccess: () => {
      void refresh()
      toast(
        t('features.projectPlans.settings.deleted', { name: template.name }),
      )
      onDeleted()
    },
    onError: (error) =>
      toast.error(
        error instanceof Error
          ? error.message
          : t('features.projectPlans.settings.saveError'),
      ),
  })

  const set = (patch: Partial<EditorDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))

  return (
    <fieldset
      disabled={!canManage}
      aria-label={t('features.projectPlans.settings.editorLabel', {
        name: template.name,
      })}
      className="m-0 flex min-w-0 flex-col gap-0 border-0 p-0"
    >
      <Section
        title={template.name}
        description={
          canManage
            ? pending
              ? t('common.states.saving')
              : t('features.projectPlans.settings.savesAsYouGo')
            : t('features.projectPlans.settings.readOnly')
        }
      >
        <FieldRow>
          <Field
            label={t('features.projectPlans.settings.name')}
            className="w-72 max-md:basis-full"
          >
            <Input
              value={draft.name}
              maxLength={120}
              onChange={(e) => set({ name: e.target.value })}
            />
          </Field>
          <Field
            label={t('features.projectPlans.settings.about')}
            className="min-w-0 flex-1 max-md:basis-full"
          >
            <Input
              value={draft.description}
              maxLength={2000}
              placeholder={t('features.projectPlans.settings.aboutPlaceholder')}
              onChange={(e) => set({ description: e.target.value })}
            />
          </Field>
        </FieldRow>
        {problem && canManage ? (
          <span role="alert" className="text-label text-danger-text">
            {problem}
          </span>
        ) : null}
      </Section>

      <TemplatePhases draft={draft} setDraft={setDraft} canManage={canManage} />
      <TemplateMilestones
        draft={draft}
        setDraft={setDraft}
        canManage={canManage}
      />
      {canManage ? (
        <TemplateDelete
          name={template.name}
          deleting={remove.isPending}
          onDelete={() => remove.mutate()}
        />
      ) : null}
    </fieldset>
  )
}

function TemplatePhases({
  draft,
  setDraft,
  canManage,
}: {
  draft: EditorDraft
  setDraft: Dispatch<SetStateAction<EditorDraft>>
  canManage: boolean
}) {
  const [newPhase, setNewPhase] = useState('')

  const set = (patch: Partial<EditorDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))

  const renamePhase = (index: number, name: string) =>
    setDraft((current) => {
      const before = current.phases[index]?.name

      return {
        ...current,
        phases: current.phases.map((phase, at) =>
          at === index ? { ...phase, name } : phase,
        ),
        milestones: current.milestones.map((milestone) =>
          milestone.phase === before
            ? { ...milestone, phase: name }
            : milestone,
        ),
      }
    })

  const movePhase = (index: number, direction: -1 | 1) =>
    setDraft((current) => {
      const phases = current.phases.slice()
      const moved = phases.splice(index, 1)

      phases.splice(index + direction, 0, ...moved)

      return { ...current, phases }
    })

  const removePhase = (index: number) =>
    setDraft((current) => {
      const gone = current.phases[index]?.name

      return {
        ...current,
        phases: current.phases.filter((_, at) => at !== index),
        milestones: current.milestones.map((milestone) =>
          milestone.phase === gone ? { ...milestone, phase: '' } : milestone,
        ),
      }
    })

  const phaseTaken = draft.phases.some(
    (phase) =>
      phase.name.trim().toLowerCase() === newPhase.trim().toLowerCase(),
  )

  const addPhase = () => {
    if (!newPhase.trim() || phaseTaken) return
    set({
      phases: [...draft.phases, { key: newKey(), name: newPhase.trim() }],
    })
    setNewPhase('')
  }

  return (
    <Section
      title={t('features.projectPlans.settings.phasesTitle')}
      description={t('features.projectPlans.settings.phasesHint')}
    >
      {draft.phases.length ? (
        <ol
          aria-label={t('features.projectPlans.settings.phasesTitle')}
          className="m-0 flex list-none flex-col gap-1.5 p-0"
        >
          {draft.phases.map((phase, index) => (
            <li key={phase.key} className="flex items-center gap-1.5">
              <Input
                aria-label={t('features.projectPlans.settings.phaseName', {
                  index: index + 1,
                })}
                className="min-w-0 flex-1"
                value={phase.name}
                maxLength={200}
                onChange={(e) => renamePhase(index, e.target.value)}
              />
              <IconButton
                icon="arrowUp"
                label={t('features.projectPlans.settings.moveUp', {
                  name: phase.name,
                })}
                disabled={index === 0}
                onClick={() => movePhase(index, -1)}
              />
              <IconButton
                icon="arrowDown"
                label={t('features.projectPlans.settings.moveDown', {
                  name: phase.name,
                })}
                disabled={index === draft.phases.length - 1}
                onClick={() => movePhase(index, 1)}
              />
              <IconButton
                icon="trash"
                label={t('features.projectPlans.settings.removePhase', {
                  name: phase.name,
                })}
                onClick={() => removePhase(index)}
              />
            </li>
          ))}
        </ol>
      ) : (
        <Muted>{t('features.projectPlans.settings.noPhases')}</Muted>
      )}
      {canManage ? (
        <FieldRow>
          <Field
            label={t('features.projectPlans.settings.newPhase')}
            className="w-72 max-md:basis-full"
            error={
              newPhase.trim() && phaseTaken
                ? t('features.projectPlans.settings.problems.phaseTwice')
                : undefined
            }
          >
            <Input
              value={newPhase}
              maxLength={200}
              placeholder={t(
                'features.projectPlans.settings.newPhasePlaceholder',
              )}
              onChange={(e) => setNewPhase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  addPhase()
                }
              }}
            />
          </Field>
          <Button
            icon="plus"
            disabled={!newPhase.trim() || phaseTaken}
            onClick={addPhase}
          >
            {t('features.projectPlans.settings.addPhase')}
          </Button>
        </FieldRow>
      ) : null}
    </Section>
  )
}

function TemplateMilestones({
  draft,
  setDraft,
  canManage,
}: {
  draft: EditorDraft
  setDraft: Dispatch<SetStateAction<EditorDraft>>
  canManage: boolean
}) {
  const set = (patch: Partial<EditorDraft>) =>
    setDraft((current) => ({ ...current, ...patch }))

  const setMilestone = (index: number, patch: Partial<EditorMilestone>) =>
    setDraft((current) => ({
      ...current,
      milestones: current.milestones.map((milestone, at) =>
        at === index ? { ...milestone, ...patch } : milestone,
      ),
    }))

  const lastDay = draft.milestones.reduce(
    (max, milestone) =>
      validDay(milestone.day) ? Math.max(max, Number(milestone.day)) : max,
    0,
  )

  return (
    <Section
      title={t('features.projectPlans.settings.milestonesTitle')}
      count={draft.milestones.length}
      description={t('features.projectPlans.settings.milestonesHint', {
        days: lastDay,
      })}
      wide
    >
      <TableBox>
        <Table
          caption={t('features.projectPlans.settings.milestonesTitle')}
          className="min-w-[780px]"
        >
          <TableHeader>
            <TableRow>
              <TableHead>
                {t('features.projectPlans.settings.columns.milestone')}
              </TableHead>
              <TableHead className="w-24">
                {t('features.projectPlans.settings.columns.day')}
              </TableHead>
              <TableHead className="w-44">
                {t('features.projectPlans.settings.columns.phase')}
              </TableHead>
              <TableHead className="w-28">
                {t('features.projectPlans.settings.columns.client')}
              </TableHead>
              <TableHead>
                {t('features.projectPlans.settings.columns.conditions')}
              </TableHead>
              <TableHead className="w-12">
                <span className="sr-only">
                  {t('features.projectPlans.settings.columns.remove')}
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {draft.milestones.map((milestone, index) => {
              const label = milestone.title || String(index + 1)

              return (
                <TableRow key={milestone.key}>
                  <TableCell className="py-1">
                    <Input
                      aria-label={t(
                        'features.projectPlans.settings.milestoneTitle',
                        { index: index + 1 },
                      )}
                      value={milestone.title}
                      maxLength={200}
                      onChange={(e) =>
                        setMilestone(index, { title: e.target.value })
                      }
                    />
                  </TableCell>
                  <TableCell className="py-1">
                    <Input
                      aria-label={t(
                        'features.projectPlans.settings.milestoneDay',
                        { title: label },
                      )}
                      aria-invalid={validDay(milestone.day) ? undefined : true}
                      inputMode="numeric"
                      className="num"
                      value={milestone.day}
                      onChange={(e) =>
                        setMilestone(index, { day: e.target.value })
                      }
                    />
                  </TableCell>
                  <TableCell className="py-1">
                    <Select
                      aria-label={t(
                        'features.projectPlans.settings.milestonePhase',
                        { title: label },
                      )}
                      value={milestone.phase}
                      onChange={(e) =>
                        setMilestone(index, { phase: e.target.value })
                      }
                    >
                      <option value="">
                        {t('features.projectPlans.settings.noPhase')}
                      </option>
                      {draft.phases
                        .filter((phase) => phase.name.trim())
                        .map((phase) => (
                          <option key={phase.key} value={phase.name}>
                            {phase.name}
                          </option>
                        ))}
                    </Select>
                  </TableCell>
                  <TableCell className="py-1">
                    <span className="flex items-center gap-1.5">
                      <Checkbox
                        aria-label={t(
                          'features.projectPlans.settings.milestoneClient',
                          { title: label },
                        )}
                        checked={milestone.clientVisible}
                        onCheckedChange={(checked) =>
                          setMilestone(index, { clientVisible: checked })
                        }
                      />
                      <span className="text-label text-fg-muted">
                        {milestone.clientVisible
                          ? t('features.projectPlans.settings.shown')
                          : t('features.projectPlans.settings.internal')}
                      </span>
                    </span>
                  </TableCell>
                  <TableCell className="py-1">
                    <Input
                      aria-label={t(
                        'features.projectPlans.settings.milestoneConditions',
                        {
                          title: label,
                        },
                      )}
                      value={milestone.conditions}
                      placeholder={t(
                        'features.projectPlans.settings.conditionsPlaceholder',
                      )}
                      onChange={(e) =>
                        setMilestone(index, { conditions: e.target.value })
                      }
                    />
                  </TableCell>
                  <TableCell className="py-1">
                    <IconButton
                      icon="trash"
                      label={t(
                        'features.projectPlans.settings.removeMilestone',
                        { title: label },
                      )}
                      disabled={draft.milestones.length === 1}
                      onClick={() =>
                        set({
                          milestones: draft.milestones.filter(
                            (_, at) => at !== index,
                          ),
                        })
                      }
                    />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableBox>
      {canManage ? (
        <div>
          <Button
            icon="plus"
            onClick={() =>
              set({
                milestones: [
                  ...draft.milestones,
                  {
                    key: newKey(),
                    title: '',
                    day: String(lastDay + 7),
                    phase: draft.phases.at(-1)?.name ?? '',
                    clientVisible: false,
                    conditions: '',
                  },
                ],
              })
            }
          >
            {t('features.projectPlans.settings.addMilestone')}
          </Button>
        </div>
      ) : null}
    </Section>
  )
}

function TemplateDelete({
  name,
  deleting,
  onDelete,
}: {
  name: string
  deleting: boolean
  onDelete: () => void
}) {
  return (
    <Section
      title={t('features.projectPlans.settings.deleteTitle')}
      description={t('features.projectPlans.settings.deleteHint')}
    >
      <ConfirmDialog>
        <ConfirmDialogTrigger>
          <Button variant="danger" icon="trash">
            {t('features.projectPlans.settings.delete')}
          </Button>
        </ConfirmDialogTrigger>
        <ConfirmDialogContent>
          <ConfirmDialogHeader>
            <ConfirmDialogTitle>
              {t('features.projectPlans.settings.deleteConfirm', {
                name,
              })}
            </ConfirmDialogTitle>
            <ConfirmDialogDescription>
              {t('features.projectPlans.settings.deleteHint')}
            </ConfirmDialogDescription>
          </ConfirmDialogHeader>
          <ConfirmDialogFooter>
            <ConfirmDialogCancel>
              {t('common.actions.cancel')}
            </ConfirmDialogCancel>
            <ConfirmDialogAction disabled={deleting} onClick={onDelete}>
              {t('features.projectPlans.settings.delete')}
            </ConfirmDialogAction>
          </ConfirmDialogFooter>
        </ConfirmDialogContent>
      </ConfirmDialog>
    </Section>
  )
}
