import { useState } from 'react'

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
import { formatDate } from '#/lib/format-date'
import type { StudyTask } from '#/lib/planner'
import { t } from '#/copy'
import { ChoiceCheckbox } from '#/components/ui/choice'

export function MoveDateDialog({
  task,
  clientLabel,
  onClose,
  onSubmit,
  busy,
  typed,
}: {
  task: StudyTask
  /** What the client is called; leave out where the task is never shared with one. */
  clientLabel?: string
  onClose: () => void
  onSubmit: (input: {
    dueAt: string
    reason: string
    notifyClient: boolean
  }) => void
  busy: boolean
  /** What was typed when the server refused the move; the dialog reopens with it. */
  typed?: { dueAt: string; reason: string; notifyClient: boolean } | null
}) {
  const [dueAt, setDueAt] = useState(
    () => typed?.dueAt ?? task.dueAt?.slice(0, 10) ?? '',
  )

  const [reason, setReason] = useState(typed?.reason ?? '')

  const [notifyClient, setNotifyClient] = useState(
    typed?.notifyClient ?? task.clientVisible,
  )

  return (
    <Dialog open onOpenChange={(o) => (o ? undefined : onClose())}>
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.projectMilestones.moveDate.title')}
          description={t('projects.projectMilestones.moveDate.description')}
        />
        <DialogBody>
          <Field label={t('projects.projectMilestones.moveDate.current')}>
            <Input value={formatDate(task.dueAt)} disabled />
          </Field>
          <Field
            label={t('projects.projectMilestones.moveDate.newDate')}
            required
          >
            <DateField
              value={dueAt || undefined}
              onChange={(day) => setDueAt(day ?? '')}
              label={t('projects.projectMilestones.moveDate.newDate')}
              placeholder={t('common.actions.pickDate')}
            />
          </Field>
          <Field
            label={t('projects.projectMilestones.moveDate.reason')}
            required
            hint={
              task.clientVisible
                ? t('projects.projectMilestones.moveDate.reasonHint', {
                    client: clientLabel ?? '',
                  })
                : undefined
            }
          >
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t('projects.projectMilestones.moveDate.placeholder')}
            />
          </Field>
          {task.clientVisible ? (
            <ChoiceCheckbox
              variant="plain"
              title={t('projects.projectMilestones.moveDate.tell', {
                client: clientLabel ?? '',
              })}
              checked={notifyClient}
              onCheckedChange={(checked) => setNotifyClient(checked)}
            />
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !dueAt || reason.trim().length < 3}
            onClick={() =>
              onSubmit({ dueAt, reason: reason.trim(), notifyClient })
            }
          >
            {t('projects.projectMilestones.moveDate.action')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
