import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Dot, Status } from '#/components/ui/status'
import { Icon } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Textarea } from '#/components/inventory/list'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient, recordKindLabel } from '#/lib/notebook-data'
import {
  builtInMoveAllowed,
  CATEGORY_TONES,
  fetchRecordWorkflow,
  groupStatuses,
  kindHasWorkflow,
  moveRecord,
  movesBackwards,
  recordWorkflowKeys,
  statusCategory,
} from '#/lib/record-workflows'
import type { RecordWorkflow, WorkflowStatus } from '#/lib/record-workflows'
import { statusTone, statusWord } from '#/lib/status-words'
import { useWorkflowWordsVersion } from '#/lib/use-workflow-words'
import { t } from '#/copy'

const SET_BY_HINT = {
  review: 'features.recordWorkflows.menu.setByReview',
  return: 'features.recordWorkflows.menu.setByReturn',
  approval: 'features.recordWorkflows.menu.setByApproval',
  signature: 'features.recordWorkflows.menu.setBySignature',
} as const

interface MovableRecord {
  id: string
  kind: string
  status: string
  lockedAt?: string | null
  archivedAt?: string | null
}

async function currentMetadataVersion(recordId: string): Promise<number> {
  const rows = await notebookDataClient.list<{ metadata_version: number }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=metadata_version&limit=1`,
  )

  const version = rows.at(0)?.metadata_version

  if (version === undefined) throw new Error('This record is not available.')

  return Number(version)
}

/**
 * A record's status as the lab's workflow words it. People who may edit the
 * record get a menu of every status, grouped by category; the database keeps
 * the rules, so a status a review sets is shown but not offered, and a move
 * back asks why. Everyone else, and a locked or archived record, sees the
 * plain status.
 */
export function WorkflowStatusControl({
  record,
  canWrite,
}: {
  record: MovableRecord
  canWrite: boolean
}) {
  useWorkflowWordsVersion()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<WorkflowStatus | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const hasWorkflow = kindHasWorkflow(record.kind)

  const workflow = useQuery({
    queryKey: recordWorkflowKeys.kind(record.kind),
    queryFn: () => fetchRecordWorkflow(notebookDataClient, record.kind),
    enabled: hasWorkflow,
    staleTime: 60_000,
  })

  const plain = (
    <Status tone={statusTone(record.status, record.kind)}>
      {statusWord(record.status, record.kind)}
    </Status>
  )

  const locked = Boolean(record.lockedAt || record.archivedAt)

  if (!workflow.data || !canWrite || locked) return plain
  const flow = workflow.data
  const currentCategory = statusCategory(record.kind, record.status, flow)

  function needsReason(target: WorkflowStatus): boolean {
    if (currentCategory === null) return false

    // An experiment's own moves have always asked why once it has started.
    if (
      flow.source === 'built_in' &&
      record.kind === 'experiment' &&
      currentCategory !== 'not_started'
    )
      return true

    return (
      flow.reasonWhenBackwards &&
      movesBackwards(currentCategory, target.category)
    )
  }

  async function run(target: WorkflowStatus, why: string | null) {
    setBusy(true)

    try {
      await moveRecord(notebookDataClient, {
        recordId: record.id,
        status: target.key,
        expectedMetadataVersion: await currentMetadataVersion(record.id),
        reason: why,
      })
      toast(t('features.recordWorkflows.menu.moved', { status: target.label }))
      setAsking(null)
      setReason('')
      await queryClient.invalidateQueries()
    } catch (error) {
      toast.error(
        error instanceof Error && error.message
          ? error.message
          : t('features.recordWorkflows.menu.moveFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  function choose(target: WorkflowStatus) {
    if (needsReason(target)) {
      setReason('')
      setAsking(target)
    } else void run(target, null)
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex cursor-pointer items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-inherit hover:text-fg"
          aria-label={t('features.recordWorkflows.menu.label')}
          data-workflow-status-trigger
          disabled={busy}
        >
          {plain}
          <Icon name="chevronDown" size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[240px]">
          <WorkflowMenuBody
            flow={flow}
            kind={record.kind}
            current={record.status}
            allowed={(to) =>
              builtInMoveAllowed(flow, record.kind, record.status, to)
            }
            onChoose={choose}
          />
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
      >
        <DialogContent className="w-[min(480px,calc(100vw-32px))]">
          <DialogHeader
            title={t('features.recordWorkflows.menu.reasonTitle', {
              status: asking?.label ?? '',
            })}
            description={t('features.recordWorkflows.menu.reasonDescription')}
          />
          <DialogBody>
            <Field label={t('features.recordWorkflows.menu.reasonLabel')}>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                aria-label={t('features.recordWorkflows.menu.reasonLabel')}
                maxLength={2000}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => setAsking(null)}>
              {t('common.actions.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!reason.trim() || busy}
              onClick={() => asking && void run(asking, reason.trim())}
            >
              {t('features.recordWorkflows.menu.reasonConfirm', {
                status: asking?.label ?? '',
              })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function WorkflowMenuBody({
  flow,
  kind,
  current,
  allowed,
  onChoose,
}: {
  flow: RecordWorkflow
  kind: string
  current: string
  allowed: (to: string) => boolean
  onChoose: (status: WorkflowStatus) => void
}) {
  const rule = flow.needsSignature
    ? t('features.recordWorkflows.menu.rules.needsSignature')
    : flow.needsReview
      ? t('features.recordWorkflows.menu.rules.needsReview')
      : t('features.recordWorkflows.menu.rules.free')

  return (
    <>
      <div className="px-2 pb-1 pt-1.5">
        <div className="text-label font-medium text-fg">
          {t('features.recordWorkflows.menu.workflow', {
            kind: recordKindLabel(kind),
          })}
        </div>
        <div className="max-w-[260px] text-label text-fg-muted">{rule}</div>
      </div>
      {groupStatuses(flow).map((group) => (
        <DropdownMenuGroup key={group.category}>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>
            {t(`features.recordWorkflows.menu.category.${group.category}`)}
          </DropdownMenuLabel>
          {group.statuses.map((status) => (
            <DropdownMenuItem
              key={status.key}
              disabled={
                status.key === current ||
                status.setBy !== null ||
                !allowed(status.key)
              }
              onClick={() => onChoose(status)}
              hint={
                status.key === current
                  ? t('features.recordWorkflows.menu.current')
                  : status.setBy
                    ? t(SET_BY_HINT[status.setBy])
                    : undefined
              }
            >
              <Dot tone={CATEGORY_TONES[status.category]} />
              {status.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      ))}
      {flow.canManage ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLinkItem
            href={`/settings/lab/record-workflows?kind=${encodeURIComponent(kind)}`}
          >
            {t('features.recordWorkflows.menu.editWorkflow')}
          </DropdownMenuLinkItem>
        </>
      ) : null}
    </>
  )
}
