import { useState } from 'react'

import { Button } from '#/components/ui/button'
import { Field } from '#/components/ui/input'
import { Textarea } from '#/components/inventory/list'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { t } from '#/copy'

/**
 * Asks why a record is moving, for a move the workflow wants explained. The
 * reason is kept with the change in the record's history. Used by the status
 * menu on a record and by the board, so both ask in the same words.
 */
export function MoveReasonDialog({
  statusLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  /** The status the record is moving to; the dialog is open while this is set. */
  statusLabel: string | null
  busy: boolean
  onCancel: () => void
  onConfirm: (reason: string) => void
}) {
  const [reason, setReason] = useState('')

  return (
    <Dialog
      open={statusLabel !== null}
      onOpenChange={(open) => {
        if (!open) {
          setReason('')
          onCancel()
        }
      }}
    >
      <DialogContent className="w-[min(480px,calc(100vw-32px))]">
        <DialogHeader
          title={t('features.recordWorkflows.menu.reasonTitle', {
            status: statusLabel ?? '',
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
          <Button
            onClick={() => {
              setReason('')
              onCancel()
            }}
          >
            {t('common.actions.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={!reason.trim() || busy}
            onClick={() => {
              onConfirm(reason.trim())
              setReason('')
            }}
          >
            {t('features.recordWorkflows.menu.reasonConfirm', {
              status: statusLabel ?? '',
            })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
