import { useState } from 'react'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Field, Input } from '#/components/ui/input'
import { toast } from '#/components/ui/sonner'
import { describeCalendarError } from '#/lib/calendar'
import { notebookDataClient } from '#/lib/notebook-data'
import { repeatFormError, repeatToForm, updateRepeat } from '#/lib/recurring'
import type { RepeatForm } from '#/lib/recurring'
import { t } from '#/copy'
import { RepeatFields } from './repeat-fields'
import type { RepeatRow } from './recurring-data'

/** Change a repeat's name and pattern; upcoming ones are made again. */
export function RepeatEditDialog({
  row,
  onClose,
  onSaved,
}: {
  row: RepeatRow | null
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader
          title={t('projects.recurring.dialog.editTitle', {
            name: row?.schedule.title ?? '',
          })}
        />
        {row ? (
          <EditForm row={row} onClose={onClose} onSaved={onSaved} />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function EditForm({
  row,
  onClose,
  onSaved,
}: {
  row: RepeatRow
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  const { schedule } = row
  const [title, setTitle] = useState(schedule.title)
  const [form, setForm] = useState<RepeatForm>(() => repeatToForm(schedule))
  const [busy, setBusy] = useState(false)
  const error = repeatFormError(form, schedule.startsOn)
  const nameMissing = title.trim() === ''

  async function save() {
    if (error || nameMissing || busy) return
    setBusy(true)

    try {
      const { cancelled } = await updateRepeat(
        notebookDataClient,
        schedule.id,
        { title: title.trim(), form },
      )

      await onSaved(
        cancelled > 0
          ? t('projects.recurring.dialog.editedCancelled', { count: cancelled })
          : t('projects.recurring.dialog.edited'),
      )
      onClose()
    } catch (failure) {
      toast(describeCalendarError(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DialogBody className="gap-3">
        <Field label={t('projects.recurring.dialog.editName')} required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <RepeatFields
          value={form}
          onChange={setForm}
          firstDay={schedule.startsOn}
          allowNone={false}
        />
        {error ? (
          <p role="alert" className="m-0 text-label text-danger-text">
            {error}
          </p>
        ) : (
          <p className="m-0 text-label text-fg-muted">
            {t('projects.recurring.dialog.editNote')}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        <DialogClose render={<Button variant="quiet" />}>
          {t('common.actions.cancel')}
        </DialogClose>
        <Button
          variant="primary"
          onClick={() => void save()}
          disabled={busy || nameMissing || error !== null}
        >
          {t('projects.recurring.dialog.editSave')}
        </Button>
      </DialogFooter>
    </>
  )
}
