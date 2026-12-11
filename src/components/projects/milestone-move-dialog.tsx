import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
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

export function MoveDateDialog({
  task,
  clientLabel,
  onClose,
  onSubmit,
  busy,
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
}) {
  const [dueAt, setDueAt] = useState(() => task.dueAt?.slice(0, 10) ?? '')
  const [reason, setReason] = useState('')
  const [notifyClient, setNotifyClient] = useState(task.clientVisible)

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
            <label className="flex items-center gap-2 text-body">
              <Checkbox
                checked={notifyClient}
                onCheckedChange={(checked) => setNotifyClient(checked)}
              />
              {t('projects.projectMilestones.moveDate.tell', {
                client: clientLabel ?? '',
              })}
            </label>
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
