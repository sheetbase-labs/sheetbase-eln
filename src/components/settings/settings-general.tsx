import { useAutoSave } from '#/components/settings/use-autosave'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { ListLoadError } from '#/components/ui/list-load-error'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Section } from '#/components/ui/layout'
import { CheckRow, SettingsBody, SettingsHeader } from './settings-page'
import { Select } from '#/components/ui/select'
import { ProjectChoicesSettings } from './project-choices-settings'
import { LabLogoSettings } from './lab-logo-settings'
import { WorkingHoursSettings } from './working-hours-settings'
import { SettingsLabSetup, SettingsSampleData } from './settings-sample-data'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { updateProjectChoices } from '#/lib/project-choices'
import { isIanaTimeZone } from '#/lib/pipeline-schedule'
import {
  DATE_FORMATS,
  NUMBER_FORMATS,
  fetchRecordIdCounters,
  fetchWorkspaceGeneral,
  updateWorkspaceGeneral,
  DEFAULT_ID_PREFIXES,
  exampleRecordId,
  updateWorkspaceIdPrefixes,
  updateWorkspaceName,
  updateWorkspacePublicationPolicy,
  updateWorkspaceEditingRules,
  updateWorkspaceOfflineEditing,
  setRegulatedLab,
  setRetentionEnabled,
  setSpecLimitsEnabled,
  workspaceGeneralQueryKey,
  ID_PREFIX_KINDS,
} from '#/lib/workspace-general'
import type { WorkspaceGeneral } from '#/lib/workspace-general'
import { t } from '#/copy'

function knownTimeZones(): string[] {
  const zones = Intl.supportedValuesOf('timeZone')

  return zones.includes('UTC') ? zones : ['UTC', ...zones]
}

const DEFAULTS: WorkspaceGeneral = {
  name: null,
  site: null,
  timezone: 'Europe/London',
  dateFormat: 'd MMM yyyy',
  numberFormat: 'decimal',
  publicationApprovalRequired: false,
  offlineEditingAllowed: true,
  requireChangeReason: false,
  lockOnSign: true,
  regulatedLab: false,
  specLimitsEnabled: false,
  retentionEnabled: false,
  idPrefixes: {},
  projectChoices: { modalities: [], stages: [] },
}

function sameIdPrefixes(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  const aSet = Object.entries(a).filter(([, value]) => value !== '')
  const bSet = Object.entries(b).filter(([, value]) => value !== '')

  return (
    aSet.length === bSet.length &&
    aSet.every(([key, value]) => b[key] === value)
  )
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

function sameProjectChoices(
  a: WorkspaceGeneral['projectChoices'],
  b: WorkspaceGeneral['projectChoices'],
): boolean {
  return sameList(a.modalities, b.modalities) && sameList(a.stages, b.stages)
}

function sameGeneral(a: WorkspaceGeneral, b: WorkspaceGeneral): boolean {
  return (
    a.name === b.name &&
    a.site === b.site &&
    a.timezone === b.timezone &&
    a.dateFormat === b.dateFormat &&
    a.numberFormat === b.numberFormat &&
    a.publicationApprovalRequired === b.publicationApprovalRequired &&
    a.offlineEditingAllowed === b.offlineEditingAllowed &&
    a.requireChangeReason === b.requireChangeReason &&
    a.lockOnSign === b.lockOnSign &&
    a.regulatedLab === b.regulatedLab &&
    a.specLimitsEnabled === b.specLimitsEnabled &&
    a.retentionEnabled === b.retentionEnabled &&
    sameIdPrefixes(a.idPrefixes, b.idPrefixes) &&
    sameProjectChoices(a.projectChoices, b.projectChoices)
  )
}

function validateGeneralDraft(form: WorkspaceGeneral) {
  return {
    timezoneError: isIanaTimeZone(form.timezone.trim())
      ? null
      : t('settings.general.invalidTimeZone'),
    nameError: form.name?.trim()
      ? null
      : t('settings.general.enterWorkspaceName'),
  }
}

async function saveGeneral(
  workspaceId: string,
  form: WorkspaceGeneral,
  saved: WorkspaceGeneral | undefined,
) {
  await updateWorkspaceName(workspaceId, form.name?.trim() ?? '')
  await updateWorkspaceGeneral(workspaceId, form)
  await updateWorkspaceIdPrefixes(workspaceId, form.idPrefixes)

  if (!saved || !sameProjectChoices(form.projectChoices, saved.projectChoices))
    await updateProjectChoices(workspaceId, form.projectChoices)

  await updateWorkspacePublicationPolicy(
    workspaceId,
    form.publicationApprovalRequired,
  )
  await updateWorkspaceOfflineEditing(workspaceId, form.offlineEditingAllowed)
  await updateWorkspaceEditingRules(workspaceId, {
    requireChangeReason: form.requireChangeReason,
    lockOnSign: form.lockOnSign,
  })

  if (form.regulatedLab !== saved?.regulatedLab)
    await setRegulatedLab(workspaceId, form.regulatedLab)

  if (form.specLimitsEnabled !== saved?.specLimitsEnabled)
    await setSpecLimitsEnabled(workspaceId, form.specLimitsEnabled)

  if (form.retentionEnabled !== saved?.retentionEnabled)
    await setRetentionEnabled(workspaceId, form.retentionEnabled)
}

const ID_KIND_LABELS: Record<(typeof ID_PREFIX_KINDS)[number], string> = {
  experiment: t('settings.general.idKindExperiment'),
  sample: t('settings.general.idKindSample'),
  dataset: t('settings.general.idKindDataset'),
  protocol_template: t('settings.general.idKindProtocol'),
  material: t('settings.general.idKindMaterial'),
  report: t('settings.general.idKindReport'),
  file: t('settings.general.idKindFile'),
  notebook_template: t('settings.general.notebookTemplate'),
}

export function SettingsGeneral({
  workspaceId,
  workspaceName,
}: {
  workspaceId: string
  workspaceName?: string
}) {
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
    enabled: Boolean(workspaceId),
  })

  const counters = useQuery({
    queryKey: ['record-id-counters', workspaceId],
    queryFn: () => fetchRecordIdCounters(workspaceId),
    enabled: Boolean(workspaceId),
  })

  const saved = useMemo<WorkspaceGeneral | undefined>(
    () =>
      query.isSuccess
        ? (query.data ?? { ...DEFAULTS, name: workspaceName ?? null })
        : undefined,
    [query.isSuccess, query.data, workspaceName],
  )

  const [form, setForm] = useState<WorkspaceGeneral>(DEFAULTS)

  useEffect(() => {
    if (saved) setForm(saved)
  }, [saved])

  const { nameError, timezoneError } = validateGeneralDraft(form)

  const save = useMutation({
    mutationFn: (next: WorkspaceGeneral) =>
      saveGeneral(workspaceId, next, saved),

    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: workspaceGeneralQueryKey }),
  })

  const controlsDisabled = query.isLoading

  useAutoSave({
    draft: form,
    saved,
    equal: sameGeneral,
    valid: timezoneError === null && nameError === null,
    save: (next) => save.mutateAsync(next),
    restore: setForm,
    message: t('settings.general.settingsSavedToast'),
  })

  if (query.isError)
    return (
      <>
        <SettingsHeader title={t('settings.general.general')} />
        <SettingsBody>
          <ListLoadError
            list={t('common.lists.settings')}
            error={query.error}
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </SettingsBody>
      </>
    )

  return (
    <>
      <SettingsHeader title={t('settings.general.general')}>
        {workspaceName ?? t('settings.general.workspace')}
      </SettingsHeader>
      <SettingsBody>
        <Section title={t('settings.general.workspace')}>
          {save.isError ? (
            <Notice tone="bad">
              {save.error instanceof Error
                ? save.error.message
                : t('settings.general.couldSaveSettings2')}
            </Notice>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('settings.general.name')}
              required
              error={nameError}
            >
              <Input
                aria-label={t('settings.general.workspaceNameAria')}
                value={form.name ?? ''}
                aria-invalid={nameError !== null}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value || null,
                  }))
                }
              />
            </Field>
            <Field label={t('settings.general.site')}>
              <Input
                aria-label={t('settings.general.site')}
                value={form.site ?? ''}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    site: event.target.value || null,
                  }))
                }
              />
            </Field>
            <Field label={t('settings.general.timeZone')} error={timezoneError}>
              <Input
                aria-label={t('settings.general.timeZone')}
                value={form.timezone}
                aria-invalid={timezoneError !== null}
                list="workspace-time-zones"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    timezone: event.target.value,
                  }))
                }
              />
              <datalist id="workspace-time-zones">
                {knownTimeZones().map((zoneName) => (
                  <option key={zoneName} value={zoneName} />
                ))}
              </datalist>
            </Field>
            <Field label={t('settings.general.dateFormat')}>
              <Select
                aria-label={t('settings.general.dateFormat')}
                value={form.dateFormat}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    dateFormat: event.target.value,
                  }))
                }
              >
                {DATE_FORMATS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('settings.general.numberFormat')}>
              <Select
                aria-label={t('settings.general.numberFormat')}
                value={form.numberFormat}
                onChange={(event) => {
                  const option = NUMBER_FORMATS.find(
                    (candidate) => candidate.value === event.target.value,
                  )

                  if (!option) return
                  setForm((current) => ({
                    ...current,
                    numberFormat: option.value,
                  }))
                }}
              >
                {NUMBER_FORMATS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </Section>
        <RecordIdPrefixes
          prefixes={form.idPrefixes}
          counters={counters.data}
          onChange={(kind, prefix) =>
            setForm((current) => ({
              ...current,
              idPrefixes: { ...current.idPrefixes, [kind]: prefix },
            }))
          }
        />

        <ProjectChoicesSettings
          choices={form.projectChoices}
          disabled={controlsDisabled}
          onChange={(projectChoices) =>
            setForm((current) => ({ ...current, projectChoices }))
          }
        />
        <WorkspacePolicies
          form={form}
          setForm={setForm}
          disabled={controlsDisabled}
        />
        <LabLogoSettings />
        <WorkingHoursSettings workspaceId={workspaceId} />
        <SettingsLabSetup />
        <SettingsSampleData workspaceId={workspaceId} />
      </SettingsBody>
    </>
  )
}

function RecordIdPrefixes({
  prefixes,
  counters,
  onChange,
}: {
  prefixes: WorkspaceGeneral['idPrefixes']
  counters: Awaited<ReturnType<typeof fetchRecordIdCounters>> | undefined
  onChange: (kind: (typeof ID_PREFIX_KINDS)[number], prefix: string) => void
}) {
  const onChangeRef = useRef(onChange)

  useEffect(() => {
    onChangeRef.current = onChange
  })

  const lines = ID_PREFIX_KINDS.map((kind) => {
    const prefix = prefixes[kind] ?? ''

    return {
      id: kind,
      kind,
      prefix,
      example: exampleRecordId(kind, prefix),
      next: counters ? exampleRecordId(kind, prefix, counters[kind] ?? 1) : '—',
    }
  })

  const columns = useMemo<RegistryColumn<(typeof lines)[number]>[]>(
    () => [
      {
        id: 'record',
        header: t('settings.general.record'),
        cell: ({ row }) => ID_KIND_LABELS[row.original.kind],
      },
      {
        id: 'prefix',
        header: t('settings.general.prefix'),
        cell: ({ row }) => {
          const kind = row.original.kind

          return (
            <Input
              aria-label={t('settings.general.prefixAria', { kind })}
              value={row.original.prefix}
              placeholder={DEFAULT_ID_PREFIXES[kind]}
              className="h-[26px] w-28"
              onChange={(event) =>
                onChangeRef.current(kind, event.target.value.toUpperCase())
              }
            />
          )
        },
      },
      {
        id: 'example',
        header: t('settings.general.example'),
        cell: ({ row }) => (
          <span className="mono text-fg-muted">{row.original.example}</span>
        ),
      },
      {
        id: 'nextId',
        header: t('settings.general.nextId'),
        cell: ({ row }) => (
          <span className="mono text-fg-muted">{row.original.next}</span>
        ),
      },
    ],
    [],
  )

  return (
    <Section
      title={t('settings.general.recordIds')}
      description={t('settings.general.prefixEachRecord')}
    >
      <TableBox>
        <RegistryGrid
          label={t('settings.general.recordIds')}
          rows={lines}
          columns={columns}
          getRowId={(line) => line.id}
          selectable={false}
          sortable={false}
        />
      </TableBox>
    </Section>
  )
}

function WorkspacePolicies({
  form,
  setForm,
  disabled,
}: {
  form: WorkspaceGeneral
  setForm: Dispatch<SetStateAction<WorkspaceGeneral>>
  disabled: boolean
}) {
  return (
    <>
      <Section title={t('settings.general.publicationApproval')}>
        <CheckRow
          title={t('settings.general.requireApprovalBefore')}
          body={t('settings.general.whenEnabledCurrent2')}
          checked={form.publicationApprovalRequired}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({
              ...current,
              publicationApprovalRequired: checked,
            }))
          }
        />
      </Section>

      <Section title={t('settings.general.regulatedLab')}>
        <CheckRow
          title={t('settings.general.regulatedLabTitle')}
          body={t('settings.general.regulatedLabHint')}
          checked={form.regulatedLab}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({ ...current, regulatedLab: checked }))
          }
        />
      </Section>

      <Section title={t('quality.general.title')}>
        <CheckRow
          title={t('quality.general.limitsTitle')}
          body={t('quality.general.limitsHint')}
          checked={form.specLimitsEnabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({
              ...current,
              specLimitsEnabled: checked,
            }))
          }
        />
        <CheckRow
          title={t('quality.general.retentionTitle')}
          body={t('quality.general.retentionHint')}
          checked={form.retentionEnabled}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({
              ...current,
              retentionEnabled: checked,
            }))
          }
        />
      </Section>

      <Section title={t('settings.general.editingRules')}>
        <CheckRow
          title={t('settings.general.everySignedRecord')}
          body={t('settings.general.everySignedRecordHint')}
          checked={form.lockOnSign}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({ ...current, lockOnSign: checked }))
          }
        />
        <CheckRow
          title={t('settings.general.changeSavedValue')}
          body={t('settings.general.changeSavedValueHint')}
          checked={form.requireChangeReason}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({
              ...current,
              requireChangeReason: checked,
            }))
          }
        />
        <CheckRow
          title={t('settings.general.allowOfflineEditing')}
          body={t('settings.general.whenNotebookLoses2')}
          checked={form.offlineEditingAllowed}
          disabled={disabled}
          onCheckedChange={(checked) =>
            setForm((current) => ({
              ...current,
              offlineEditingAllowed: checked,
            }))
          }
        />
      </Section>
    </>
  )
}
