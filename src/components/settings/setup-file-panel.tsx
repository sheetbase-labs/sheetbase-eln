import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsBody } from '#/components/settings/settings-page'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CodeBlock } from '#/components/ui/code-block'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { Muted, Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { TableBox } from '#/components/ui/table'
import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import {
  applyLabSetup,
  draftKeys,
  decisionKey,
  exportLabSetup,
  parseSetupText,
  previewFailure,
  previewLabSetup,
  setupFileName,
  submitNote,
  submitSetupDrafts,
} from '#/lib/setup-file'
import type {
  SetupAction,
  SetupChange,
  SetupChoice,
  SetupDecisions,
  SetupPlanItem,
  SetupPreview,
  SetupResult,
  SetupResultItem,
} from '#/lib/setup-file'
import type { JsonObject } from '#/lib/workspace-admin'
import { SectionHeading } from '#/components/ui/section-heading'
import { t } from '#/copy'

const defaultClient = createDataClient()

const ACTION_TONE: Record<SetupAction, Tone> = {
  create: 'progress',
  same: 'ok',
  conflict: 'warn',
  pending: 'review',
  blocked: 'bad',
}

const RESULT_TONE: Record<SetupResultItem['status'], Tone> = {
  created: 'ok',
  updated: 'ok',
  same: 'ok',
  skipped: 'draft',
  pending: 'review',
  blocked: 'bad',
  failed: 'bad',
}

const KIND_WORDS: Record<SetupPlanItem['section'], () => string> = {
  termLists: () => t('settings.setupFile.kinds.termLists'),
  sheetLayouts: () => t('settings.setupFile.kinds.sheetLayouts'),
  recordTypes: () => t('settings.setupFile.kinds.recordTypes'),
  workflows: () => t('settings.setupFile.kinds.workflows'),
  templates: () => t('settings.setupFile.kinds.templates'),
  pipelines: () => t('settings.setupFile.kinds.pipelines'),
}

const PREVIEW_FAILURE_COPY = {
  'not-allowed': 'settings.setupFile.previewNotAllowed',
  busy: 'settings.setupFile.previewBusy',
  failed: 'settings.setupFile.previewFailed',
} as const

const ACTION_WORDS: Record<SetupAction, () => string> = {
  create: () => t('settings.setupFile.actions.create'),
  same: () => t('settings.setupFile.actions.same'),
  conflict: () => t('settings.setupFile.actions.conflict'),
  pending: () => t('settings.setupFile.actions.pending'),
  blocked: () => t('settings.setupFile.actions.blocked'),
}

const CHOICE_WORDS: Record<SetupChoice, () => string> = {
  create: () => t('settings.setupFile.choices.create'),
  add: () => t('settings.setupFile.choices.add'),
  update: () => t('settings.setupFile.choices.update'),
  skip: () => t('settings.setupFile.choices.skip'),
}

const STATUS_WORDS: Record<SetupResultItem['status'], () => string> = {
  created: () => t('settings.setupFile.statuses.created'),
  updated: () => t('settings.setupFile.statuses.updated'),
  same: () => t('settings.setupFile.statuses.same'),
  skipped: () => t('settings.setupFile.statuses.skipped'),
  pending: () => t('settings.setupFile.statuses.pending'),
  blocked: () => t('settings.setupFile.statuses.blocked'),
  failed: () => t('settings.setupFile.statuses.failed'),
}

function changeLine(change: SetupChange): string {
  if (change.effect === 'replace') return t('settings.setupFile.changeReplace')

  if (change.effect === 'newVersion') {
    return t('settings.setupFile.changeNewVersion')
  }

  const path = change.path.replaceAll('.', ' › ')

  if (change.effect === 'add')
    return t('settings.setupFile.changeAdd', { path })

  if (change.effect === 'update') {
    return t('settings.setupFile.changeUpdate', { path })
  }

  return t('settings.setupFile.changeKeep', { path })
}

function choiceLabel(item: SetupPlanItem, choice: SetupChoice): string {
  if (choice === 'update' && item.section === 'workflows') {
    return t('settings.setupFile.updateReplace')
  }

  if (choice === 'update' && item.section !== 'recordTypes') {
    return t('settings.setupFile.updateNewVersion')
  }

  return CHOICE_WORDS[choice]()
}

function defaultDecisions(preview: SetupPreview): SetupDecisions {
  // SAFETY: every value is 'create' or 'skip', both valid SetupChoice values.
  return Object.fromEntries(
    preview.items.map((item) => [
      decisionKey(item),
      item.action === 'create' ? 'create' : 'skip',
    ]),
  ) as SetupDecisions
}

function download(setup: JsonObject, name: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(setup, null, 2)], { type: 'application/json' }),
  )

  const link = document.createElement('a')

  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

export function SetupFilePanel({
  labName,
  client = defaultClient,
}: {
  labName?: string
  client?: DataClient
}) {
  return (
    <SettingsBody>
      <ExportSection labName={labName} client={client} />
      <ImportSection client={client} />
    </SettingsBody>
  )
}

function ExportSection({
  labName,
  client,
}: {
  labName?: string
  client: DataClient
}) {
  const run = useMutation({
    mutationFn: () => exportLabSetup(client),
    onSuccess: (setup) => {
      download(setup, setupFileName(labName))
      toast(t('settings.setupFile.exported'))
    },
    onError: () => toast(t('settings.setupFile.exportFailed')),
  })

  return (
    <Section
      title={t('settings.setupFile.exportTitle')}
      description={t('settings.setupFile.exportDescription')}
    >
      <div>
        <Button
          icon="download"
          disabled={run.isPending}
          onClick={() => run.mutate()}
        >
          {run.isPending
            ? t('settings.setupFile.exporting')
            : t('settings.setupFile.exportButton')}
        </Button>
      </div>
    </Section>
  )
}

type Loaded = { setup: JsonObject; preview: SetupPreview }

function ImportSection({ client }: { client: DataClient }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [decisions, setDecisions] = useState<SetupDecisions>({})
  const [result, setResult] = useState<SetupResult | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const [reading, setReading] = useState(false)

  // Reading only previews: nothing is saved, so there is no mutation to track.
  const readFile = async (file: File) => {
    setProblem(null)
    setResult(null)
    setReading(true)

    try {
      const parsed = parseSetupText(await file.text())

      if (!parsed.ok) throw new Error(parsed.message)

      const preview = await previewLabSetup(client, parsed.setup)

      if (!preview.ok) {
        setLoaded(null)
        setProblem(preview.problem ?? t('settings.setupFile.notSetupFile'))

        return
      }

      setLoaded({ setup: parsed.setup, preview })
      setDecisions(defaultDecisions(preview))
    } catch (error) {
      setLoaded(null)

      setProblem(
        error instanceof Error &&
          (error.message === 'This is not a Sheetbase setup file.' ||
            error.message === 'This file is not valid JSON.')
          ? t('settings.setupFile.notSetupFile')
          : t(
              PREVIEW_FAILURE_COPY[
                error instanceof Error ? previewFailure(error) : 'failed'
              ],
            ),
      )
    } finally {
      setReading(false)
    }
  }

  const apply = useMutation({
    mutationFn: (current: Loaded) =>
      applyLabSetup(client, current.setup, decisions),
    onSuccess: (done) => {
      setResult(done)
      setLoaded(null)
      void queryClient.invalidateQueries()
      toast(t('settings.setupFile.imported'))
    },
    onError: () => toast(t('settings.setupFile.importFailed')),
  })

  return (
    <Section
      title={t('settings.setupFile.importTitle')}
      description={t('settings.setupFile.importDescription')}
    >
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('settings.setupFile.fileInputLabel')}
        onChange={(event) => {
          const file = event.target.files?.[0]

          event.target.value = ''

          if (file) void readFile(file)
        }}
      />
      <div>
        <Button
          icon="upload"
          disabled={reading || apply.isPending}
          onClick={() => input.current?.click()}
        >
          {loaded || result
            ? t('settings.setupFile.chooseAnother')
            : t('settings.setupFile.chooseFile')}
        </Button>
      </div>
      {reading ? <Muted>{t('settings.setupFile.reading')}</Muted> : null}
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {loaded ? (
        <PreviewTable
          preview={loaded.preview}
          decisions={decisions}
          onDecide={(key, choice) =>
            setDecisions((current) => ({ ...current, [key]: choice }))
          }
          applying={apply.isPending}
          onApply={() => apply.mutate(loaded)}
        />
      ) : null}
      {result ? <ResultTable result={result} client={client} /> : null}
    </Section>
  )
}

function CodeToRead({ code }: { code: NonNullable<SetupPlanItem['code']> }) {
  return (
    <Collapsible>
      <CollapsibleTrigger>
        {t('settings.setupFile.readCode')}
      </CollapsibleTrigger>
      <CollapsiblePanel className="mt-2 flex flex-col gap-2">
        {code.map((block) => (
          <CodeBlock
            key={block.step}
            code={block.source}
            language={block.language}
            label={`${block.step}`}
            maxHeight="lg"
          />
        ))}
      </CollapsiblePanel>
    </Collapsible>
  )
}

function whatHappens(item: SetupPlanItem): string {
  if (item.note) return item.note

  if (item.action === 'conflict') {
    return item.changes
      .slice(0, 3)
      .map(changeLine)
      .concat(item.changes.length > 3 ? [`+${item.changes.length - 3}`] : [])
      .join('; ')
  }

  return ACTION_WORDS[item.action]()
}

export function PreviewTable({
  preview,
  decisions,
  onDecide,
  applying,
  onApply,
  applyLabel = t('settings.setupFile.importButton'),
  applyingLabel = t('settings.setupFile.importing'),
}: {
  preview: SetupPreview
  decisions: SetupDecisions
  onDecide: (key: string, choice: SetupChoice) => void
  applying: boolean
  onApply: () => void
  applyLabel?: string
  applyingLabel?: string
}) {
  const { counts, items } = preview
  const taken = items.filter((item) => decisions[decisionKey(item)] !== 'skip')
  const actionable = items.filter((item) => item.action !== 'same')

  const columns: RegistryColumn<SetupPlanItem>[] = [
    {
      id: 'label',
      header: t('settings.setupFile.colItem'),
      accessorFn: (item) => item.label,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.label}</span>
      ),
    },
    {
      id: 'kind',
      header: t('settings.setupFile.colKind'),
      accessorFn: (item) => KIND_WORDS[item.section](),
    },
    {
      id: 'state',
      header: t('settings.setupFile.colWhat'),
      accessorFn: (item) => item.action,
      meta: { cellClassName: 'min-w-[200px] max-w-[360px] whitespace-normal' },
      cell: ({ row }) => (
        <span className="flex flex-col gap-0.5">
          <Status tone={ACTION_TONE[row.original.action]}>
            {ACTION_WORDS[row.original.action]()}
          </Status>
          {row.original.action === 'same' ||
          (row.original.action === 'create' && !row.original.note) ? null : (
            <span className="text-label text-fg-muted">
              {whatHappens(row.original)}
            </span>
          )}
          {row.original.code?.length ? (
            <CodeToRead code={row.original.code} />
          ) : null}
        </span>
      ),
    },
    {
      id: 'choice',
      header: t('settings.setupFile.colChoice'),
      accessorFn: (item) => decisions[decisionKey(item)] ?? 'skip',
      cell: ({ row }) => {
        const item = row.original

        if (item.choices.length < 2) return null

        return (
          <Select
            size="sm"
            aria-label={`${item.label}: ${t('settings.setupFile.colChoice')}`}
            value={decisions[decisionKey(item)] ?? 'skip'}
            onChange={(event) =>
              // SAFETY: the options rendered below are exactly the SetupChoice values.
              onDecide(decisionKey(item), event.target.value as SetupChoice)
            }
          >
            {item.choices.map((choice) => (
              <option key={choice} value={choice}>
                {choiceLabel(item, choice)}
              </option>
            ))}
          </Select>
        )
      },
    },
  ]

  if (actionable.length === 0) {
    return <Notice>{t('settings.setupFile.nothingToImport')}</Notice>
  }

  return (
    <div className="flex flex-col gap-3">
      <Muted>
        {[
          t('settings.setupFile.summaryCreate', { count: counts.create }),
          t('settings.setupFile.summarySame', { count: counts.same }),
          t('settings.setupFile.summaryLeft', {
            count: counts.conflict + counts.pending + counts.blocked,
          }),
        ].join(' · ')}
      </Muted>
      <TableBox>
        <RegistryGrid
          label={t('settings.setupFile.gridLabel')}
          rows={actionable}
          columns={columns}
          getRowId={(item) => decisionKey(item)}
          selectable={false}
          fit={false}
          phoneRows="all"
        />
      </TableBox>
      <div>
        <Button
          variant="primary"
          disabled={applying || taken.length === 0}
          onClick={onApply}
        >
          {applying ? applyingLabel : applyLabel}
        </Button>
      </div>
    </div>
  )
}

function SendDrafts({ client, count }: { client: DataClient; count: number }) {
  const queryClient = useQueryClient()
  const [note, setNote] = useState<string | null>(null)

  const send = useMutation({
    mutationFn: () => submitSetupDrafts(client),
    onSuccess: (sent) => {
      setNote(submitNote(sent))
      void queryClient.invalidateQueries()
    },
    onError: () => toast(t('settings.setupFile.sendDraftsFailed')),
  })

  return (
    <div className="flex flex-col gap-2">
      <Muted>{t('settings.setupFile.sendDraftsHint', { count })}</Muted>
      <div>
        <Button
          variant="primary"
          disabled={send.isPending || note !== null}
          onClick={() => send.mutate()}
        >
          {send.isPending
            ? t('settings.setupFile.sendingDrafts')
            : t('settings.setupFile.sendDrafts')}
        </Button>
      </div>
      {note ? <Muted>{note}</Muted> : null}
    </div>
  )
}

export function ResultTable({
  result,
  client,
}: {
  result: SetupResult
  client: DataClient
}) {
  const columns: RegistryColumn<SetupResultItem>[] = [
    {
      id: 'label',
      header: t('settings.setupFile.colItem'),
      accessorFn: (item) => item.label,
      cell: ({ row }) => (
        <span className="font-medium text-fg">{row.original.label}</span>
      ),
    },
    {
      id: 'kind',
      header: t('settings.setupFile.colKind'),
      accessorFn: (item) => KIND_WORDS[item.section](),
    },
    {
      id: 'status',
      header: t('settings.setupFile.colWhat'),
      accessorFn: (item) => item.status,
      cell: ({ row }) => (
        <span className="flex flex-col gap-0.5">
          <Status tone={RESULT_TONE[row.original.status]}>
            {STATUS_WORDS[row.original.status]()}
          </Status>
          {row.original.message ? (
            <span className="text-label text-fg-muted">
              {row.original.message}
            </span>
          ) : null}
        </span>
      ),
    },
  ]

  const shown = result.items.filter((item) => item.status !== 'same')
  const drafts = draftKeys(result).length

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading as="h3" level="small">
        {t('settings.setupFile.resultTitle')}
      </SectionHeading>
      <TableBox>
        <RegistryGrid
          label={t('settings.setupFile.resultTitle')}
          rows={shown}
          columns={columns}
          getRowId={(item) => `${item.section}/${item.key}`}
          selectable={false}
          fit={false}
          phoneRows="all"
        />
      </TableBox>
      {drafts > 0 ? <SendDrafts client={client} count={drafts} /> : null}
    </div>
  )
}
