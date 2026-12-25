import { SettingsAdd } from '#/components/shell/page-create'
import { useState } from 'react'
import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SampleLabelCard } from '#/components/samples/sample-label-card'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { SettingsDetail } from '#/components/settings/settings-detail'
import { CheckRow, SettingsBody } from '#/components/settings/settings-page'
import { EmptyState } from '#/components/ui/empty-state'
import { Field, Input } from '#/components/ui/input'
import { Muted, Section, SectionLayout } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import { toast } from '#/components/ui/sonner'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { fetchModelKinds } from '#/lib/model-fields'
import {
  EMPTY_LABEL_INPUT,
  LABEL_RECORD_KINDS,
  LABEL_SIZE_PRESETS,
  fetchLabelTemplates,
  inputFromTemplate,
  labelTemplateKeys,
  saveLabelTemplate,
  setLabelTemplateArchived,
  validateLabelInput,
} from '#/lib/label-templates'
import type { LabelTemplateInput } from '#/lib/label-templates'
import { BARCODE_TYPE_LABELS } from '#/lib/labels'
import type { LabelTemplate } from '#/lib/labels'
import { useExtensionPoints } from '#/lib/extensions/use-extension-points'
import { t } from '#/copy'

const defaultClient = createDataClient()

function errorMessage(error: Error): string {
  return error instanceof Error
    ? error.message
    : t('settings.labelTemplatesPanel.databaseRefused')
}

const PREVIEW_RECORD = {
  identifier: 'SMP-2026-0142',
  title: t('settings.labelTemplatesPanel.harvestLotHl'),
  sampleType: t('settings.labelTemplatesPanel.cellHarvest'),
  customFields: { batch: 'HL-0934' },
  createdAt: new Date().toISOString(),
  properties: { holdCondition: '-80 °C', holdUntil: '2027-04-30' },
}

export function LabelTemplatesPanel({
  workspaceId,
  canManage,
  client = defaultClient,
}: {
  workspaceId: string
  canManage: boolean
  client?: DataClient
}) {
  const queryClient = useQueryClient()
  const pluginPoints = useExtensionPoints()

  const templates = useQuery({
    queryKey: labelTemplateKeys.all(workspaceId),
    queryFn: () => fetchLabelTemplates(client),
    enabled: Boolean(workspaceId),
  })

  const [editing, setEditing] = useState<string | null>(null)

  const refresh = () => {
    void queryClient.invalidateQueries({
      queryKey: labelTemplateKeys.all(workspaceId),
    })
    void queryClient.invalidateQueries({ queryKey: ['label-templates'] })
  }

  if (templates.isError) {
    return (
      <SettingsBody>
        <ListLoadError
          list={t('common.lists.labelTemplates')}
          error={templates.error}
          onRetry={() => void templates.refetch()}
          retrying={templates.isFetching}
        />
      </SettingsBody>
    )
  }

  if (!templates.data) {
    return (
      <SettingsBody>
        <LoadingBlock
          label={t('settings.labelTemplatesPanel.loadingLabelTemplates')}
        />
      </SettingsBody>
    )
  }

  const list = templates.data

  const pluginCodeTitles = new Map(
    pluginPoints.data['barcode-formats'].map((item) => [
      item.name,
      `${item.declaration.title} (${item.extensionName})`,
    ]),
  )

  const barcodeLabel = (type: string) =>
    type === 'qr' || type === 'code128'
      ? BARCODE_TYPE_LABELS[type]
      : (pluginCodeTitles.get(type) ?? type.split('.').at(-1) ?? type)

  const columns: RegistryColumn<LabelTemplate>[] = [
    {
      id: 'template',
      header: t('settings.labelTemplatesPanel.template'),
      accessorFn: (template) => template.name,
      cell: ({ row }) => (
        <>
          <span className="font-medium text-fg">{row.original.name}</span>
          {row.original.isDefault ? (
            <span className="ml-2 text-label text-fg-muted">
              {t('settings.labelTemplatesPanel.default')}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: 'size',
      header: t('settings.labelTemplatesPanel.size'),
      accessorFn: (template) => template.widthMm * template.heightMm,
      cell: ({ row }) => (
        <span className="num">
          {row.original.widthMm} × {row.original.heightMm} mm
        </span>
      ),
    },
    {
      id: 'code',
      header: t('settings.labelTemplatesPanel.code'),
      accessorFn: (template) => barcodeLabel(template.barcodeType),
    },
    {
      id: 'status',
      header: t('settings.labelTemplatesPanel.status'),
      accessorFn: (template) => (template.archivedAt ? 'Archived' : 'Use'),
      cell: ({ row }) => (
        <Status tone={row.original.archivedAt ? 'draft' : 'ok'}>
          {row.original.archivedAt
            ? 'Archived'
            : t('settings.labelTemplatesPanel.use')}
        </Status>
      ),
    },
  ]

  const current =
    editing && editing !== 'new'
      ? (list.find((tpl) => tpl.id === editing) ?? null)
      : null

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <SettingsBody className="min-w-0 flex-1">
        {canManage ? (
          <SettingsAdd
            label={t('settings.labelTemplatesPanel.newTemplate')}
            onAdd={() => setEditing('new')}
          />
        ) : null}
        {list.length === 0 ? (
          <EmptyState
            icon="template"
            title={t('settings.labelTemplatesPanel.labelTemplatesYet')}
            description={t(
              'settings.labelTemplatesPanel.untilAddOneDescription',
            )}
          />
        ) : (
          <TableBox>
            <RegistryGrid
              label={t('settings.labelTemplatesPanel.labelTemplates')}
              rows={list}
              columns={columns}
              getRowId={(template) => template.id}
              rowSelection={editing ? { [editing]: true } : {}}
              onRowClick={(template) => setEditing(template.id)}
            />
          </TableBox>
        )}
      </SettingsBody>
      <SettingsDetail
        label={t('settings.labelTemplatesPanel.templateDetailsAria')}
        onClose={() => setEditing(null)}
      >
        {editing && (editing === 'new' || current) ? (
          <TemplateForm
            key={editing}
            template={current}
            workspaceId={workspaceId}
            canManage={canManage}
            client={client}
            onSaved={(saved) => {
              refresh()
              setEditing(saved.id)
            }}
            onArchived={refresh}
            onCancel={() => setEditing(null)}
          />
        ) : null}
      </SettingsDetail>
    </div>
  )
}

function TemplateForm({
  template,
  workspaceId,
  canManage,
  client,
  onSaved,
  onArchived,
  onCancel,
}: {
  template: LabelTemplate | null
  workspaceId: string
  canManage: boolean
  client: DataClient
  onSaved: (saved: LabelTemplate) => void
  onArchived: () => void
  onCancel: () => void
}) {
  const [input, setInput] = useState<LabelTemplateInput>(() =>
    template ? inputFromTemplate(template) : EMPTY_LABEL_INPUT,
  )

  const set = (patch: Partial<LabelTemplateInput>) =>
    setInput({ ...input, ...patch })

  const points = useExtensionPoints()

  const pluginLayouts = points.data['label-formats'].filter((item) =>
    item.declaration.kinds.includes(input.recordKind),
  )

  const pluginCodes = points.data['barcode-formats']
  const pluginCode = pluginCodes.find((item) => item.name === input.barcodeType)

  const modelKinds = useQuery({
    queryKey: ['label-templates', 'record-kinds'],
    queryFn: () => fetchModelKinds(client),
    staleTime: 60_000,
  })

  const kindOptions = labelKindOptions(modelKinds.data ?? [], input.recordKind)

  const preset = LABEL_SIZE_PRESETS.find(
    (p) =>
      p.widthMm === Number(input.widthMm) &&
      p.heightMm === Number(input.heightMm),
  )

  return (
    <div className="flex flex-col gap-4">
      <SectionLayout mode="stack">
        <Section
          title={
            template?.name ?? t('settings.labelTemplatesPanel.newTemplate')
          }
          className="gap-4"
        >
          <TemplatePreview input={input} />
        </Section>
      </SectionLayout>
      <fieldset
        disabled={!canManage}
        className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
      >
        <Field label={t('settings.labelTemplatesPanel.name')}>
          <Input
            value={input.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </Field>
        <Field label={t('settings.labelTemplatesPanel.label')}>
          <Select
            value={input.recordKind}
            onChange={(e) => set({ recordKind: e.target.value })}
          >
            {kindOptions.map((kind) => (
              <option key={kind.key} value={kind.key}>
                {kind.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('settings.labelTemplatesPanel.size')}>
          <Select
            value={preset ? preset.label : 'custom'}
            onChange={(e) => {
              const next = LABEL_SIZE_PRESETS.find(
                (p) => p.label === e.target.value,
              )

              if (next)
                set({
                  widthMm: String(next.widthMm),
                  heightMm: String(next.heightMm),
                })
            }}
          >
            {LABEL_SIZE_PRESETS.map((p) => (
              <option key={p.label} value={p.label}>
                {p.label}
              </option>
            ))}
            {preset ? null : (
              <option value="custom">
                {t('settings.labelTemplatesPanel.customSize')}
              </option>
            )}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('settings.labelTemplatesPanel.widthMm')}>
            <Input
              inputMode="numeric"
              value={input.widthMm}
              onChange={(e) => set({ widthMm: e.target.value })}
            />
          </Field>
          <Field label={t('settings.labelTemplatesPanel.heightMm')}>
            <Input
              inputMode="numeric"
              value={input.heightMm}
              onChange={(e) => set({ heightMm: e.target.value })}
            />
          </Field>
        </div>
        <Field
          label={t('settings.labelTemplatesPanel.code')}
          hint={
            pluginCode
              ? t('plugins.labels.codeHint', {
                  plugin: pluginCode.extensionName,
                })
              : input.barcodeType === 'qr'
                ? t('settings.labelTemplatesPanel.scanningOpensSample')
                : t('settings.labelTemplatesPanel.carriesSampleId')
          }
        >
          <Select
            value={input.barcodeType}
            onChange={(e) => set({ barcodeType: e.target.value })}
          >
            {Object.entries(BARCODE_TYPE_LABELS).map(([type, label]) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
            {pluginCodes.map((item) => (
              <option key={item.name} value={item.name}>
                {t('plugins.labels.codePlugin', {
                  title: item.declaration.title,
                  plugin: item.extensionName,
                })}
              </option>
            ))}
          </Select>
        </Field>
        {pluginLayouts.length > 0 || input.layout !== 'standard' ? (
          <Field
            label={t('plugins.labels.layout')}
            hint={t('plugins.labels.layoutHint')}
          >
            <Select
              value={input.layout}
              onChange={(e) => set({ layout: e.target.value })}
            >
              <option value="standard">
                {t('plugins.labels.layoutStandard')}
              </option>
              {pluginLayouts.map((item) => (
                <option key={item.name} value={item.name}>
                  {t('plugins.labels.layoutPlugin', {
                    title: item.declaration.title,
                    plugin: item.extensionName,
                  })}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        {input.layout === 'standard' ? (
          <div className="flex flex-col gap-2">
            <span className="text-label font-medium">
              {t('settings.labelTemplatesPanel.alsoPrint')}
            </span>
            <CheckRow
              title={t('settings.labelTemplatesPanel.sampleType')}
              checked={input.showSampleType}
              onCheckedChange={(v) => set({ showSampleType: v })}
            />
            <CheckRow
              title={t('settings.labelTemplatesPanel.lot')}
              checked={input.showLot}
              onCheckedChange={(v) => set({ showLot: v })}
            />
            <CheckRow
              title={t('settings.labelTemplatesPanel.storageCondition')}
              checked={input.showCondition}
              onCheckedChange={(v) => set({ showCondition: v })}
            />
            <CheckRow
              title={t('settings.labelTemplatesPanel.useDate')}
              checked={input.showUseBy}
              onCheckedChange={(v) => set({ showUseBy: v })}
            />
          </div>
        ) : null}
        <CheckRow
          title={t('settings.labelTemplatesPanel.useDefaultSamples')}
          body={t('settings.labelTemplatesPanel.peopleStillPick')}
          checked={input.isDefault}
          onCheckedChange={(v) => set({ isDefault: v })}
        />
      </fieldset>
      <TemplateActions
        template={template}
        input={input}
        workspaceId={workspaceId}
        canManage={canManage}
        client={client}
        onSaved={onSaved}
        onArchived={onArchived}
        onCancel={onCancel}
      />
    </div>
  )
}

function labelKindOptions(
  kinds: Awaited<ReturnType<typeof fetchModelKinds>>,
  recordKind: string,
) {
  const options: { key: string; label: string }[] = [...LABEL_RECORD_KINDS]

  for (const kind of kinds) {
    if (
      kind.identityTable === 'api.records' &&
      !options.some((option) => option.key === kind.key)
    )
      options.push({ key: kind.key, label: kind.label })
  }

  if (!options.some((option) => option.key === recordKind))
    options.push({ key: recordKind, label: recordKind })

  return options
}

function TemplatePreview({ input }: { input: LabelTemplateInput }) {
  const width = Number(input.widthMm)
  const height = Number(input.heightMm)
  const previewable = !validateLabelInput({ ...input, name: 'x' })

  return (
    <div className="flex min-h-24 items-center justify-center overflow-auto rounded-md bg-surface-muted p-4">
      {previewable ? (
        <div style={{ zoom: Math.min(1, 288 / (width * 3.7795)) }}>
          <SampleLabelCard
            record={PREVIEW_RECORD}
            host="app.example.org"
            fit="mm"
            template={{
              widthMm: width,
              heightMm: height,
              barcodeType: input.barcodeType,
              layout: input.layout,
              showLot: input.showLot,
              showSampleType: input.showSampleType,
              showCondition: input.showCondition,
              showUseBy: input.showUseBy,
            }}
          />
        </div>
      ) : (
        <Muted>{t('settings.labelTemplatesPanel.enterSizeSee')}</Muted>
      )}
    </div>
  )
}

function TemplateActions({
  template,
  input,
  workspaceId,
  canManage,
  client,
  onSaved,
  onArchived,
  onCancel,
}: {
  template: LabelTemplate | null
  input: LabelTemplateInput
  workspaceId: string
  canManage: boolean
  client: DataClient
  onSaved: (saved: LabelTemplate) => void
  onArchived: () => void
  onCancel: () => void
}) {
  const problem = validateLabelInput(input)

  const dirty = template
    ? JSON.stringify(input) !== JSON.stringify(inputFromTemplate(template))
    : true

  const save = useMutation({
    mutationFn: () =>
      saveLabelTemplate(client, workspaceId, template?.id ?? null, input),
    onSuccess: (saved) => {
      toast(
        template
          ? t('settings.labelTemplatesPanel.templateSaved')
          : t('settings.labelTemplatesPanel.templateAdded'),
      )
      onSaved(saved)
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  if (!canManage) return null

  return (
    <div className="flex flex-col items-start gap-2">
      {dirty && problem && input.name.trim() ? (
        <span className="text-label text-danger-text">{problem}</span>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!dirty || Boolean(problem) || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending
            ? t('common.states.saving')
            : template
              ? t('common.actions.saveChanges')
              : t('settings.labelTemplatesPanel.addTemplate')}
        </Button>
        {template ? (
          <TemplateArchiveButton
            workspaceId={workspaceId}
            template={template}
            client={client}
            onArchived={onArchived}
          />
        ) : (
          <Button onClick={onCancel}>{t('common.actions.cancel')}</Button>
        )}
      </div>
      {template && !template.archivedAt ? (
        <span className="text-label text-fg-muted">
          {t('settings.labelTemplatesPanel.archivedTemplatesStop')}
        </span>
      ) : null}
    </div>
  )
}

function TemplateArchiveButton({
  template,
  workspaceId,
  client,
  onArchived,
}: {
  template: LabelTemplate
  workspaceId: string
  client: DataClient
  onArchived: () => void
}) {
  const archive = useInstantSetting<LabelTemplate[], boolean>({
    queryKey: labelTemplateKeys.all(workspaceId),
    apply: (all, archived) =>
      all.map((row) =>
        row.id === template.id
          ? { ...row, archivedAt: archived ? new Date().toISOString() : null }
          : row,
      ),
    save: (archived) => setLabelTemplateArchived(client, template.id, archived),
    onSaved: (_, archived) => {
      toast(
        archived
          ? t('settings.labelTemplatesPanel.templateArchived')
          : t('settings.labelTemplatesPanel.templateRestored'),
      )
      onArchived()
    },
    describeError: errorMessage,
  })

  return (
    <Button
      variant={template.archivedAt ? 'secondary' : 'danger'}
      icon={template.archivedAt ? undefined : 'archive'}
      onClick={() => archive.run(!template.archivedAt)}
    >
      {template.archivedAt ? 'Restore' : 'Archive'}
    </Button>
  )
}
