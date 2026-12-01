/**
 * The deliberate steps of Settings → Workflows: starting from a preset,
 * removing a status that has records, turning off review or signatures, and
 * handing a kind back to the workspace default. Edits to names, order and
 * rules save as they are made; these ask first because they move records or
 * lower what a lab requires.
 */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Choice } from '#/components/ui/choice'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { RadioGroup } from '#/components/ui/radio-group'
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
import { Dot } from '#/components/ui/status'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import { moveWord } from '#/lib/status-words'
import {
  CATEGORY_TONES,
  WORKFLOW_PRESET_NAMES,
  fetchWorkflowPreview,
  workflowKeys,
} from '#/lib/record-workflows'
import type {
  StatusCategory,
  WorkflowPresetName,
  WorkflowPreview,
} from '#/lib/record-workflows'
import type { DraftStatus } from '#/lib/record-workflow-draft'

const client = notebookDataClient
const MIN_REASON = 5

const presetName = (preset: string) =>
  // SAFETY: preset names come from the overview, which only holds the preset names the page lists.
  t(`features.recordWorkflows.page.presets.${preset as WorkflowPresetName}`)

const presetBlurb = (preset: WorkflowPresetName) =>
  t(`features.recordWorkflows.preset.${preset}`)

function ReasonField({
  value,
  placeholder,
  onChange,
}: {
  value: string
  placeholder: string
  onChange: (value: string) => void
}) {
  return (
    <Field label={t('features.recordWorkflows.preset.reason')} required>
      <Input
        value={value}
        placeholder={placeholder}
        maxLength={300}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  )
}

/** What choosing a preset would do to the records now in the kind. */
function PresetPreview({
  loading,
  failed,
  data,
  total,
}: {
  loading: boolean
  failed: boolean
  data: WorkflowPreview | undefined
  total: number
}) {
  return (
    <>
      {loading ? <Skeleton className="h-24 w-full" /> : null}
      {failed ? (
        <Notice tone="bad">
          {t('features.recordWorkflows.preset.previewError')}
        </Notice>
      ) : null}
      {data ? (
        <div className="flex flex-col gap-2">
          <span className="text-body font-medium">
            {t('features.recordWorkflows.preset.flowTitle', { count: total })}
          </span>
          {data.moves.length === 0 ? (
            <span className="text-label text-fg-muted">
              {t('features.recordWorkflows.preset.flowNothing')}
            </span>
          ) : (
            <TableBox>
              <Table
                caption={t('features.recordWorkflows.preset.flowTitle', {
                  count: total,
                })}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      {t('features.recordWorkflows.preset.from')}
                    </TableHead>
                    <TableHead>
                      {t('features.recordWorkflows.preset.to')}
                    </TableHead>
                    <TableHead align="right">
                      {t('features.recordWorkflows.preset.count')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.moves.map((move) => (
                    <TableRow key={move.from}>
                      <TableCell>
                        {moveWord(move.fromLabel, move.from)}
                      </TableCell>
                      <TableCell>{moveWord(move.toLabel, move.to)}</TableCell>
                      <TableCell align="right" className="num">
                        {move.count}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableBox>
          )}
          {data.counts.some((c) => c.category === 'done') ? (
            <span className="text-label text-fg-muted">
              {t('features.recordWorkflows.preset.signedStay')}
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

/** Start a kind (or the workspace default) from Simple, Reviewed or Regulated. */
export function PresetDialog({
  kind,
  kindLabel,
  current,
  canAdmin,
  pending,
  onApply,
  onClose,
}: {
  kind: string | null
  kindLabel: string
  /** The preset the kind follows now, to mark it. */
  current: string | null
  canAdmin: boolean
  pending: boolean
  onApply: (preset: WorkflowPresetName, reason: string | null) => void
  onClose: () => void
}) {
  const [preset, setPreset] = useState<WorkflowPresetName>(
    current === 'simple' || current === 'regulated' ? current : 'reviewed',
  )

  const [reason, setReason] = useState('')

  const preview = useQuery({
    queryKey: workflowKeys.preview(kind, preset),
    queryFn: () => fetchWorkflowPreview(client, kind, preset),
  })

  const data = preview.data
  const needsReason = data?.needsReason ?? false
  const total = data?.counts.reduce((sum, c) => sum + c.count, 0) ?? 0

  const blocked =
    needsReason && (!canAdmin || reason.trim().length < MIN_REASON)

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="w-[min(640px,calc(100vw-32px))]">
        <DialogHeader
          title={
            kind
              ? t('features.recordWorkflows.preset.title', { kind: kindLabel })
              : t('features.recordWorkflows.preset.titleDefault')
          }
          description={t('features.recordWorkflows.preset.description')}
        />
        <DialogBody>
          <RadioGroup
            value={preset}
            aria-label={t('features.recordWorkflows.preset.title', {
              kind: kindLabel,
            })}
            onValueChange={(value) => {
              const next = WORKFLOW_PRESET_NAMES.find((p) => p === value)

              if (next) setPreset(next)
            }}
          >
            {WORKFLOW_PRESET_NAMES.map((name) => (
              <Choice
                key={name}
                value={name}
                title={
                  <span className="flex items-baseline gap-2">
                    {presetName(name)}
                    {name === current ? (
                      <span className="text-label font-normal text-fg-muted">
                        {t('features.recordWorkflows.preset.current')}
                      </span>
                    ) : null}
                  </span>
                }
              >
                {presetBlurb(name)}
              </Choice>
            ))}
          </RadioGroup>

          <PresetPreview
            loading={preview.isLoading}
            failed={Boolean(preview.error)}
            data={data}
            total={total}
          />

          {needsReason ? (
            <>
              <Notice tone="warn">
                {canAdmin
                  ? t('features.recordWorkflows.preset.guard')
                  : t('features.recordWorkflows.preset.guardAdminOnly')}
              </Notice>
              {canAdmin ? (
                <ReasonField
                  value={reason}
                  placeholder={t(
                    'features.recordWorkflows.preset.reasonPlaceholder',
                  )}
                  onChange={setReason}
                />
              ) : null}
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('features.recordWorkflows.preset.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={pending || preview.isLoading || !data || blocked}
            onClick={() => onApply(preset, needsReason ? reason.trim() : null)}
          >
            {preset === current
              ? t('features.recordWorkflows.preset.keep', {
                  preset: presetName(preset),
                })
              : t('features.recordWorkflows.preset.apply', {
                  preset: presetName(preset),
                })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Remove a status that records sit in: say where they go. */
export function RemoveStatusDialog({
  status,
  count,
  others,
  pending,
  onConfirm,
  onClose,
}: {
  status: DraftStatus
  count: number
  others: DraftStatus[]
  pending: boolean
  onConfirm: (targetKey: string) => void
  onClose: () => void
}) {
  const suggested =
    others.find((s) => s.category === status.category) ?? others.at(0)

  const [target, setTarget] = useState(suggested?.key ?? '')

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('features.recordWorkflows.remove.title', {
            name: status.label,
          })}
          description={t('features.recordWorkflows.remove.description', {
            count,
            name: status.label,
          })}
        />
        <DialogBody>
          <Field label={t('features.recordWorkflows.remove.moveTo')}>
            <Select
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            >
              {others
                .filter((s) => s.key)
                .map((s) => (
                  <option key={s.uid} value={s.key ?? ''}>
                    {s.label}
                  </option>
                ))}
            </Select>
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('features.recordWorkflows.remove.cancel')}
          </DialogClose>
          <Button
            variant="danger-fill"
            disabled={pending || !target}
            onClick={() => onConfirm(target)}
          >
            {t('features.recordWorkflows.remove.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Turn off review or signatures: an admin, with a reason for the audit log. */
export function LoosenDialog({
  what,
  canAdmin,
  pending,
  onConfirm,
  onClose,
}: {
  what: 'signature' | 'review'
  canAdmin: boolean
  pending: boolean
  onConfirm: (reason: string) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={
            what === 'signature'
              ? t('features.recordWorkflows.loosen.titleSignature')
              : t('features.recordWorkflows.loosen.titleReview')
          }
          description={t('features.recordWorkflows.loosen.description')}
        />
        <DialogBody>
          {canAdmin ? (
            <ReasonField
              value={reason}
              placeholder={t(
                'features.recordWorkflows.loosen.reasonPlaceholder',
              )}
              onChange={setReason}
            />
          ) : (
            <Notice tone="warn">
              {t('features.recordWorkflows.loosen.notAdmin')}
            </Notice>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('features.recordWorkflows.loosen.cancel')}
          </DialogClose>
          <Button
            variant="danger-fill"
            disabled={pending || !canAdmin || reason.trim().length < MIN_REASON}
            onClick={() => onConfirm(reason.trim())}
          >
            {t('features.recordWorkflows.loosen.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Hand a kind back to the workspace default. */
export function UseDefaultDialog({
  kind,
  kindLabel,
  followsDefault,
  canAdmin,
  pending,
  onConfirm,
  onClose,
}: {
  kind: string | null
  kindLabel: string
  followsDefault: boolean
  canAdmin: boolean
  pending: boolean
  onConfirm: (reason: string | null) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')

  // The preview with no preset says what handing the kind back would do.
  const preview = useQuery({
    queryKey: workflowKeys.preview(kind, null),
    queryFn: () => fetchWorkflowPreview(client, kind, null),
  })

  const data = preview.data
  const needsReason = data?.needsReason ?? false
  const total = data?.counts.reduce((sum, c) => sum + c.count, 0) ?? 0

  const blocked =
    needsReason && (!canAdmin || reason.trim().length < MIN_REASON)

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('features.recordWorkflows.useDefault.title', {
            kind: kindLabel,
          })}
          description={t('features.recordWorkflows.useDefault.description', {
            kind: kindLabel,
            follows: followsDefault
              ? t('features.recordWorkflows.editor.follows.workspace')
              : t('features.recordWorkflows.editor.follows.built_in'),
          })}
        />
        <DialogBody>
          <PresetPreview
            loading={preview.isLoading}
            failed={Boolean(preview.error)}
            data={data}
            total={total}
          />

          {needsReason ? (
            <>
              <Notice tone="warn">
                {canAdmin
                  ? t('features.recordWorkflows.useDefault.guard')
                  : t('features.recordWorkflows.preset.guardAdminOnly')}
              </Notice>
              {canAdmin ? (
                <ReasonField
                  value={reason}
                  placeholder={t(
                    'features.recordWorkflows.preset.reasonPlaceholder',
                  )}
                  onChange={setReason}
                />
              ) : null}
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('features.recordWorkflows.useDefault.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={pending || preview.isLoading || !data || blocked}
            onClick={() => onConfirm(needsReason ? reason.trim() : null)}
          >
            {t('features.recordWorkflows.useDefault.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A status name with its ring, for a move's two ends. */
export function StatusName({
  label,
  category,
}: {
  label: string
  category: StatusCategory
}) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Dot tone={CATEGORY_TONES[category]} />
      {label}
    </span>
  )
}
