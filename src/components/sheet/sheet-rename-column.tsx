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
import { t } from '#/copy'

/** Names a column of the sheet again: the one thing a new sheet needs first. */
export function SheetRenameColumn({
  label,
  busy = false,
  onOpenChange,
  onRename,
}: {
  label: string
  busy?: boolean
  onOpenChange: (open: boolean) => void
  onRename: (label: string) => void
}) {
  const [value, setValue] = useState(label)
  const name = value.trim()

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('notebook.sheetRenameColumn.title')} />
        <DialogBody>
          <Field label={t('notebook.sheetRenameColumn.label')}>
            <Input
              autoFocus
              value={value}
              disabled={busy}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return

                // The grid listens for Enter too; this one is for the name.
                event.preventDefault()
                event.stopPropagation()

                if (name && !busy) onRename(name)
              }}
            />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={!name || busy}
            onClick={() => onRename(name)}
          >
            {t('common.actions.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
