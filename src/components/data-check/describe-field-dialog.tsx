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
import { Field } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import type { DataCheckFinding } from '#/lib/data-check'
import { t } from '#/copy'

export function DescribeFieldDialog({
  finding,
  busy,
  onClose,
  onSave,
}: {
  finding: DataCheckFinding
  busy: boolean
  onClose: () => void
  onSave: (value: string) => void
}) {
  const [text, setText] = useState(finding.suggestion ?? '')

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent>
        <DialogHeader
          title={t('settings.dataCheck.describeTitle', {
            field: finding.field_label,
          })}
          description={t('settings.dataCheck.describeBody', {
            field: finding.field_label,
          })}
        />
        <DialogBody>
          <form
            id="describe-field-form"
            onSubmit={(event) => {
              event.preventDefault()

              if (text.trim()) onSave(text.trim())
            }}
          >
            <Field label={t('settings.dataCheck.describeLabel')}>
              <Textarea
                autoFocus
                rows={3}
                maxLength={400}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            </Field>
          </form>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('settings.dataCheck.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            type="submit"
            form="describe-field-form"
            disabled={busy || !text.trim()}
          >
            {t('settings.dataCheck.describeSave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
