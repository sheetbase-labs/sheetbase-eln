/**
 * The workflow of one kind (or the workspace default): its statuses grouped by
 * category and its rules. Changes save as they are made, with Undo. A kind that
 * follows the default or the built-in statuses is shown as it is, with a way to
 * give it a workflow of its own.
 */
import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { SettingsBody } from '#/components/settings/settings-page'
import { useAutoSave } from '#/components/settings/use-autosave'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  canRemoveStatus,
  draftProblems,
  removeStatus,
  sameDraft,
  setNeedsReview,
  setNeedsSignature,
  toDraft,
  toPayload,
} from '#/lib/record-workflow-draft'
import type {
  DraftStatus,
  DraftWords,
  WorkflowDraft,
} from '#/lib/record-workflow-draft'
import {
  applyRecordWorkflowPreset,
  fetchWorkflowPreview,
  removeRecordWorkflow,
  saveRecordWorkflow,
  workflowKeys,
} from '#/lib/record-workflows'
import type {
  RecordWorkflow,
  WorkflowPresetName,
  WorkflowWritten,
} from '#/lib/record-workflows'
import {
  LoosenDialog,
  PresetDialog,
  RemoveStatusDialog,
  UseDefaultDialog,
} from './dialogs'
import { MovingSection, RulesSection } from './editor-rules'
import { StartSection, StatusesSection } from './editor-statuses'

const client = notebookDataClient

const WORDS: DraftWords = {
  inReview: t('features.recordWorkflows.editor.words.inReview'),
  approved: t('features.recordWorkflows.editor.words.approved'),
  changesRequested: t('features.recordWorkflows.editor.words.changesRequested'),
  awaitingSignature: t(
    'features.recordWorkflows.editor.words.awaitingSignature',
  ),
  signed: t('features.recordWorkflows.editor.words.signed'),
  newStatus: t('features.recordWorkflows.editor.addedStatusName'),
}

/**
 * The server words its own refusals as full sentences ("Say why review or
 * signatures are being turned off ..."). Anything else is a raw guard message
 * ("project is archived"), which never reaches the person.
 */
const isSentence = (message: string): boolean =>
  /^[A-Z].*[.!?]$/.test(message.trim())

const messageOf = (error: Error | string | null, fallback: string): string =>
  error instanceof Error && isSentence(error.message) ? error.message : fallback

/**
 * Gives the draft's new statuses the keys the server made for them, so the
 * next save keeps them instead of making them again.
 */
function adoptKeys(draft: WorkflowDraft, saved: RecordWorkflow): WorkflowDraft {
  const taken = new Set(draft.statuses.map((s) => s.key))

  const free = saved.statuses.filter((s) => !taken.has(s.key))

  return {
    ...draft,
    statuses: draft.statuses.map((s) => {
      if (s.key) return s

      const match = free.find(
        (f) =>
          f.label.trim().toLowerCase() === s.label.trim().toLowerCase() &&
          f.category === s.category,
      )

      if (!match) return s
      free.splice(free.indexOf(match), 1)

      return { ...s, key: match.key }
    }),
  }
}

/** Whether going from what is stored to `next` takes review or signatures away. */
function loosens(
  saved: WorkflowDraft,
  next: WorkflowDraft,
  regulated: boolean,
): 'signature' | 'review' | null {
  if (saved.needsSignature && !next.needsSignature) return 'signature'

  if (regulated && saved.needsReview && !next.needsReview) return 'review'

  return null
}

type Written = WorkflowWritten & Partial<RecordWorkflow>

/** What the editor holds between saves. */
interface Stored {
  draft: WorkflowDraft
  version: number
}

interface EditorProps {
  /** The record kind; null edits the workspace default. */
  kind: string | null
  kindLabel: string
  /** What the kind follows now; null for a workspace default that is not set. */
  workflow: RecordWorkflow | null
  counts: Record<string, number> | undefined
  canManage: boolean
  canAdmin: boolean
  regulatedLab: boolean
  /** The kind has no workflow of its own and follows the default or the built-in one. */
  inheritsDefault: boolean
  hasDefault: boolean
}

function useWorkflowEditor({
  kind,
  kindLabel,
  workflow,
  counts,
  canManage,
  regulatedLab,
  inheritsDefault,
}: EditorProps) {
  const queryClient = useQueryClient()

  const [presetOpen, setPresetOpen] = useState(false)
  const [defaultOpen, setDefaultOpen] = useState(false)
  const [removing, setRemoving] = useState<DraftStatus | null>(null)

  const [loosening, setLoosening] = useState<{
    next: WorkflowDraft
    what: 'signature' | 'review'
  } | null>(null)

  const [focusUid, setFocusUid] = useState<string | null>(null)

  const own =
    workflow !== null && workflow.source !== 'built_in' && !inheritsDefault

  const [stored, setStored] = useState<Stored | null>(
    own ? { draft: toDraft(workflow), version: workflow.version } : null,
  )

  const [draft, setDraft] = useState<WorkflowDraft | null>(
    stored?.draft ?? null,
  )

  const shown = useMemo(
    () => draft ?? (workflow ? toDraft(workflow) : null),
    [draft, workflow],
  )

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: workflowKeys.overview })
    void queryClient.invalidateQueries({ queryKey: ['record-workflows'] })
  }

  /** Takes the server's answer as the new stored state. */
  const adopt = (written: Written, sent: WorkflowDraft) => {
    const next = written.statuses
      ? // SAFETY: a response with statuses is a whole workflow.
        toDraft(written as RecordWorkflow)
      : sent

    setStored({ draft: next, version: written.version ?? 0 })
    setDraft((current) =>
      current && written.statuses
        ? // SAFETY: a response with statuses is a whole workflow.
          adoptKeys(current, written as RecordWorkflow)
        : current,
    )
    refresh()
  }

  const problems = draft ? draftProblems(draft) : []

  const autosave = useAutoSave<WorkflowDraft>({
    draft: draft ?? shown ?? emptyDraft,
    saved: stored?.draft,
    equal: sameDraft,
    valid: problems.length === 0 && canManage && Boolean(draft),
    save: async (next) => {
      const written = await saveRecordWorkflow(client, kind, toPayload(next), {
        expectedVersion: stored?.version ?? 0,
      })

      adopt(written, next)
    },
    restore: (value) => setDraft(value),
  })

  const change = (next: WorkflowDraft) => {
    if (!draft || !stored || !canManage) return

    setDraft(next)
  }

  const toggleRule = (rule: 'review' | 'signature', on: boolean) => {
    if (!draft || !stored) return

    const next =
      rule === 'review'
        ? setNeedsReview(draft, on, WORDS)
        : setNeedsSignature(draft, on, WORDS)

    const lowers = loosens(stored.draft, next, regulatedLab)

    if (lowers) setLoosening({ next, what: lowers })
    else change(next)
  }

  const [busy, setBusy] = useState(false)

  /** Runs a deliberate step; the dialog stays open and says why when it fails. */
  const run = async (job: () => Promise<void>) => {
    setBusy(true)

    try {
      await job()
    } catch (error) {
      toast.error(
        messageOf(
          error instanceof Error ? error : null,
          t('features.recordWorkflows.errors.couldNotSave'),
        ),
      )
    } finally {
      setBusy(false)
    }
  }

  const confirmLoosen = (reason: string) => {
    if (!loosening) return
    const { next } = loosening

    void run(async () => {
      const written = await saveRecordWorkflow(client, kind, toPayload(next), {
        expectedVersion: stored?.version ?? 0,
        reason,
      })

      setDraft(next)
      adopt(written, next)
      setLoosening(null)
      toast(t('features.recordWorkflows.loosen.done'))
    })
  }

  const confirmRemove = (target: string) => {
    if (!removing || !draft || !stored) return
    const next = removeStatus(draft, removing.uid)
    const gone = removing

    void run(async () => {
      const written = await saveRecordWorkflow(client, kind, toPayload(next), {
        expectedVersion: stored.version,
        remap: gone.key ? { [gone.key]: target } : null,
      })

      setDraft(next)
      adopt(written, next)
      setRemoving(null)
      toast(t('features.recordWorkflows.remove.removed', { name: gone.label }))
    })
  }

  const applyPreset = (preset: WorkflowPresetName, reason: string | null) => {
    void run(async () => {
      const written = await applyRecordWorkflowPreset(client, kind, preset, {
        reason,
      })

      setPresetOpen(false)

      const fresh: Written = written

      if (fresh.statuses) {
        // SAFETY: a response with statuses is a whole workflow.
        const next = toDraft(fresh as RecordWorkflow)

        setStored({ draft: next, version: written.version ?? 0 })
        setDraft(next)
      }

      refresh()
      toast(
        kind
          ? t('features.recordWorkflows.preset.applied', {
              kind: kindLabel,
              preset: t(`features.recordWorkflows.page.presets.${preset}`),
            })
          : t('features.recordWorkflows.preset.appliedDefault', {
              preset: t(`features.recordWorkflows.page.presets.${preset}`),
            }),
      )
    })
  }

  const useDefault = (reason: string | null) => {
    if (!kind) return

    void run(async () => {
      await removeRecordWorkflow(client, kind, { reason })

      setDefaultOpen(false)
      setStored(null)
      setDraft(null)
      refresh()
      toast(t('features.recordWorkflows.useDefault.done', { kind: kindLabel }))
    })
  }

  const askRemove = async (status: DraftStatus) => {
    if (!draft || !canRemoveStatus(draft, status.uid)) return
    const count = status.key ? (counts?.[status.key] ?? 0) : 0

    if (count > 0) setRemoving(status)
    else change(removeStatus(draft, status.uid))
  }

  const shownOwn = own && draft !== null && stored !== null

  const countsKnown = counts ?? {}

  return {
    presetOpen,
    setPresetOpen,
    defaultOpen,
    setDefaultOpen,
    removing,
    setRemoving,
    loosening,
    setLoosening,
    focusUid,
    setFocusUid,
    own,
    shown,
    draft,
    stored,
    problems,
    autosave,
    change,
    toggleRule,
    busy,
    confirmLoosen,
    confirmRemove,
    applyPreset,
    useDefault,
    askRemove,
    shownOwn,
    countsKnown,
  }
}

export function WorkflowEditor(props: EditorProps) {
  const { kind, kindLabel, workflow, counts, canManage, canAdmin, hasDefault } =
    props

  const {
    presetOpen,
    setPresetOpen,
    defaultOpen,
    setDefaultOpen,
    removing,
    setRemoving,
    loosening,
    setLoosening,
    focusUid,
    setFocusUid,
    own,
    shown,
    draft,
    problems,
    autosave,
    change,
    toggleRule,
    busy,
    confirmLoosen,
    confirmRemove,
    applyPreset,
    useDefault,
    askRemove,
    shownOwn,
    countsKnown,
  } = useWorkflowEditor(props)

  return (
    <SettingsBody className="gap-8 px-0 py-0 md:px-0">
      {!canManage ? (
        <Notice tone="info">
          {t('features.recordWorkflows.page.viewOnly')}
        </Notice>
      ) : null}

      {shownOwn && shown ? (
        <>
          <StatusesSection
            draft={shown}
            counts={counts}
            kind={kind}
            canManage={canManage}
            focusUid={focusUid}
            problems={problems}
            newStatusName={WORDS.newStatus}
            onChange={change}
            onRemove={(status) => void askRemove(status)}
            onFocus={setFocusUid}
            onChangePreset={() => setPresetOpen(true)}
            onUseDefault={() => setDefaultOpen(true)}
          />

          <RulesSection
            draft={shown}
            canManage={canManage}
            onToggle={toggleRule}
          />

          <MovingSection
            draft={shown}
            canManage={canManage}
            onChange={change}
          />
        </>
      ) : (
        <>
          <StartSection
            draft={shown}
            counts={counts}
            kind={kind}
            kindLabel={kindLabel}
            hasDefault={hasDefault}
            canManage={canManage}
            onStart={() => setPresetOpen(true)}
          />
        </>
      )}

      <EditorDialogs
        kind={kind}
        kindLabel={kindLabel}
        presetFrom={workflow && own ? workflow.preset : null}
        canAdmin={canAdmin}
        hasDefault={hasDefault}
        busy={busy}
        open={{ preset: presetOpen, useDefault: defaultOpen }}
        removing={removing && draft ? { status: removing, draft } : null}
        counts={countsKnown}
        loosening={loosening?.what ?? null}
        onApplyPreset={applyPreset}
        onUseDefault={useDefault}
        onConfirmRemove={confirmRemove}
        onConfirmLoosen={confirmLoosen}
        onClosePreset={() => setPresetOpen(false)}
        onCloseUseDefault={() => setDefaultOpen(false)}
        onCloseRemove={() => setRemoving(null)}
        onCloseLoosen={() => setLoosening(null)}
      />
      {autosave.pending ? (
        <span className="sr-only">{t('common.states.saving')}</span>
      ) : null}
    </SettingsBody>
  )
}

function EditorDialogs({
  kind,
  kindLabel,
  presetFrom,
  canAdmin,
  hasDefault,
  busy,
  open,
  removing,
  counts,
  loosening,
  onApplyPreset,
  onUseDefault,
  onConfirmRemove,
  onConfirmLoosen,
  onClosePreset,
  onCloseUseDefault,
  onCloseRemove,
  onCloseLoosen,
}: {
  kind: string | null
  kindLabel: string
  presetFrom: string | null
  canAdmin: boolean
  hasDefault: boolean
  busy: boolean
  open: { preset: boolean; useDefault: boolean }
  removing: { status: DraftStatus; draft: WorkflowDraft } | null
  counts: Record<string, number>
  loosening: 'signature' | 'review' | null
  onApplyPreset: (preset: WorkflowPresetName, reason: string | null) => void
  onUseDefault: (reason: string | null) => void
  onConfirmRemove: (target: string) => void
  onConfirmLoosen: (reason: string) => void
  onClosePreset: () => void
  onCloseUseDefault: () => void
  onCloseRemove: () => void
  onCloseLoosen: () => void
}) {
  return (
    <>
      {open.preset ? (
        <PresetDialog
          kind={kind}
          kindLabel={kindLabel}
          current={presetFrom}
          canAdmin={canAdmin}
          pending={busy}
          onApply={onApplyPreset}
          onClose={onClosePreset}
        />
      ) : null}

      {open.useDefault ? (
        <UseDefaultDialog
          kind={kind}
          kindLabel={kindLabel}
          canAdmin={canAdmin}
          followsDefault={hasDefault}
          pending={busy}
          onConfirm={onUseDefault}
          onClose={onCloseUseDefault}
        />
      ) : null}

      {removing ? (
        <RemoveStatusDialog
          status={removing.status}
          count={removing.status.key ? (counts[removing.status.key] ?? 0) : 0}
          others={removing.draft.statuses.filter(
            (s) => s.uid !== removing.status.uid,
          )}
          pending={busy}
          onConfirm={onConfirmRemove}
          onClose={onCloseRemove}
        />
      ) : null}

      {loosening ? (
        <LoosenDialog
          what={loosening}
          canAdmin={canAdmin}
          pending={busy}
          onConfirm={onConfirmLoosen}
          onClose={onCloseLoosen}
        />
      ) : null}
    </>
  )
}

const emptyDraft: WorkflowDraft = {
  statuses: [],
  needsReview: false,
  needsSignature: false,
  reasonWhenBackwards: true,
  requiredFields: [],
  movedBy: 'editors',
}

/** Preview counts for a kind, as a lookup by status key. */
export function useStatusCounts(kind: string | null, enabled: boolean) {
  const preview = useQuery({
    queryKey: workflowKeys.preview(kind, null),
    queryFn: () => fetchWorkflowPreview(client, kind, null),
    enabled,
  })

  return useMemo(
    () =>
      preview.data
        ? Object.fromEntries(preview.data.counts.map((c) => [c.key, c.count]))
        : undefined,
    [preview.data],
  )
}
