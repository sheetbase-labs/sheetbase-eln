import type { PickerOption } from '#/components/record-picker/entity-picker'
import {
  projectOption,
  recordSearch,
} from '#/components/record-picker/entity-options'
import { parameterInput } from '#/components/templates/templates-data'
import type {
  askedParameters,
  buildTemplateRows,
} from '#/components/templates/templates-data'
import type { CreatedExperiment } from './-new-experiment-create'
import type { ProjectOption } from './-new-experiment-sources'
import { t } from '#/copy'

export type StartFrom = 'blank' | 'protocol' | 'template'

export const copyFromSearch = recordSearch(['Experiment'])

export function createErrorMessage(
  cause: unknown,

  fromTemplate = false,
): string {
  const message = cause instanceof Error ? cause.message : ''

  if (/project is archived/i.test(message)) {
    return t('projects.newExperiment.errors.archived')
  }

  if (/row-level security|permission_denied|permission denied/i.test(message)) {
    return t('projects.newExperiment.errors.permission')
  }

  if (
    fromTemplate &&
    /invalid .*payload|violates|check constraint/i.test(message)
  ) {
    return t('projects.newExperiment.errors.template')
  }

  return message || t('projects.newExperiment.errors.generic')
}

export function projectArchived(project: ProjectOption): boolean {
  return Boolean(project.archived_at) || project.status === 'archived'
}

export function projectUsable(
  project: ProjectOption,
  writableProjectIds: ReadonlySet<string>,
  accessKnown: boolean,
): boolean {
  if (!accessKnown) return true

  return writableProjectIds.has(project.id) && !projectArchived(project)
}

export function usableProjectId(
  rows: ProjectOption[],
  canCreateIn: (project: ProjectOption) => boolean,
  chosenProject: ProjectOption | undefined,
): string {
  if (chosenProject && canCreateIn(chosenProject)) return chosenProject.id

  // Nothing chosen or handed over: start in the project worked on most recently.
  let latest: ProjectOption | undefined

  for (const project of rows) {
    if (!canCreateIn(project)) continue

    if (!latest || (project.updated_at ?? '') > (latest.updated_at ?? ''))
      latest = project
  }

  return latest?.id ?? ''
}

export function projectPickerPlaceholder(state: {
  loading: boolean
  failed: boolean
  accessPending: boolean
  projectCount: number
}): string | undefined {
  if (state.loading) return t('projects.newExperiment.loadingProjects')

  if (state.failed) return t('projects.newExperiment.listUnavailable')

  if (state.accessPending) return t('projects.newExperiment.checkingAccess')

  if (state.projectCount === 0) return t('projects.newExperiment.noProjects')

  return undefined
}

export function projectPickerHint(
  rows: ProjectOption[],
  accessKnown: boolean,
  canCreateIn: (project: ProjectOption) => boolean,
): string | undefined {
  const refused = rows.some((project) => !canCreateIn(project))

  return accessKnown && refused
    ? t('projects.newExperiment.projectHint')
    : undefined
}

export function projectPickerOptions(
  rows: ProjectOption[],
  canCreateIn: (project: ProjectOption) => boolean,
): PickerOption[] {
  return rows.map((project) =>
    projectOption(
      project,
      canCreateIn(project)
        ? null
        : projectArchived(project)
          ? t('projects.newExperiment.archived')
          : 'Read-only',
    ),
  )
}

export function titleErrorOf(
  touched: boolean,
  title: string,
): string | undefined {
  return touched && title.trim().length < 5
    ? t('projects.newExperiment.titleError')
    : undefined
}

export function projectErrorOf(
  touched: boolean,
  effectiveProjectId: string,
  rows: ProjectOption[],
): string | undefined {
  if (!touched || effectiveProjectId) return undefined

  return rows.length === 0
    ? t('projects.newExperiment.chooseProject')
    : t('projects.newExperiment.chooseEditable')
}

export function createdTitle(result: CreatedExperiment): string {
  return result.started
    ? t('projects.newExperiment.started', {
        identifier: result.record.identifier,
      })
    : t('projects.newExperiment.created', {
        identifier: result.record.identifier,
      })
}

export function createdDescription(result: CreatedExperiment): string {
  if (result.protocolPinError) {
    return t('projects.newExperiment.pinFailed', {
      reason: result.protocolPinError,
    })
  }

  if (result.protocolInNotebook) return t('projects.newExperiment.pinned')

  if (result.started) return t('projects.newExperiment.opensOnNotebook')

  return t('projects.newExperiment.startLater')
}

export function breadcrumbTrail(effectiveProject: ProjectOption | undefined) {
  if (!effectiveProject) {
    return [
      {
        label: t('projects.newExperiment.experiments'),
        link: { to: '/experiments' as const },
      },
      { label: t('projects.newExperiment.new') },
    ]
  }

  return [
    {
      label: t('projects.newExperiment.projects'),
      link: { to: '/projects' as const },
    },
    {
      label: effectiveProject.title,
      link: {
        to: '/projects/$projectId' as const,
        params: { projectId: effectiveProject.id },
      },
    },
    { label: t('projects.newExperiment.title') },
  ]
}

export function protocolOptionsOf(
  versions: Array<{ id: string; protocol_record_id: string; version: number }>,
  protocols: Array<{ id: string; identifier: string; title: string }>,
): PickerOption[] {
  return versions.map((version) => {
    const record = protocols.find(
      (candidate) => candidate.id === version.protocol_record_id,
    )

    return {
      id: version.id,
      identifier: record?.identifier,
      label: `${record?.title ?? t('projects.newExperiment.protocol')} · v${version.version}`,
      status: {
        tone: 'ok' as const,
        label: t('projects.newExperiment.label'),
      },
    }
  })
}

export function protocolHintOf(
  effectiveProtocolVersionId: string,
  startNow: boolean,
): string {
  return effectiveProtocolVersionId && !startNow
    ? t('projects.newExperiment.protocolDraftHint')
    : t('projects.newExperiment.protocolPinnedHint')
}

export function templatePlaceholderOf(
  loading: boolean,
  templateCount: number,
): string {
  if (loading) return t('projects.newExperiment.loadingTemplates')

  if (templateCount === 0) return t('projects.newExperiment.noTemplates')

  return t('projects.newExperiment.pickTemplate')
}

export type TemplateRow = ReturnType<typeof buildTemplateRows>[number]

export function templateOptionsOf(templates: TemplateRow[]): PickerOption[] {
  return templates.map((row) => ({
    id: row.id,
    label: row.name,
    detail: t('projects.newExperiment.detail', {
      version: row.published?.version ?? '',
    }),
  }))
}

export interface AskedParameterRow {
  id: string
  label: string
  value: string
  error: string | undefined
}

export function askedParameterRowsOf(
  parameters: ReturnType<typeof askedParameters>,
  values: Record<string, string>,
  touched: boolean,
): AskedParameterRow[] {
  return parameters.map((parameter) => {
    const value = values[parameter.id] ?? ''
    const missing = parameterInput(parameter, value) === null

    return {
      id: parameter.id,
      label: parameter.label,
      value,
      error:
        touched && missing ? t('projects.newExperiment.needsValue') : undefined,
    }
  })
}

export function submissionAllowed({
  accessPending,
  title,
  effectiveProjectId,
  needsAcknowledgement,
  acknowledged,
  addedFieldsValid,
  startFrom,
  templateVersionId,
  missingParameterCount,
}: {
  accessPending: boolean
  title: string
  effectiveProjectId: string
  needsAcknowledgement: boolean
  acknowledged: boolean
  addedFieldsValid: boolean
  startFrom: StartFrom
  templateVersionId: string | null
  missingParameterCount: number
}): boolean {
  if (accessPending || title.trim().length < 5 || !effectiveProjectId)
    return false

  if (needsAcknowledgement && !acknowledged) return false

  if (!addedFieldsValid) return false

  if (
    startFrom === 'template' &&
    (!templateVersionId || missingParameterCount > 0)
  )
    return false

  return true
}

export function createButtonLabelOf(
  creating: boolean,
  startNow: boolean,
): string {
  if (creating) return t('projects.newExperiment.creating')

  return startNow
    ? t('projects.newExperiment.createStart')
    : t('projects.newExperiment.createDraft')
}
