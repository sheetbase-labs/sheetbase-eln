import { useState } from 'react'

import { PositionPicker } from '#/components/samples/position-picker'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { t } from '#/copy'
import { describePlace } from '#/lib/storage-positions'
import type { PlaceChoice } from '#/lib/storage-positions'
import { Card } from '#/components/ui/card'

export function PlaceField({
  value,
  onChange,
  title,
  canManageStorage,
  textLocations,
}: {
  value: PlaceChoice | null
  onChange: (choice: PlaceChoice | null) => void

  title: string
  canManageStorage?: boolean
  textLocations?: readonly string[]
}) {
  const [open, setOpen] = useState(false)
  const label = describePlace(value)

  return (
    <div className="flex items-center gap-2">
      <Card
        tone="muted"
        padding="none"
        className="min-h-[30px] flex-1 truncate px-2 py-[5px] text-body"
        title={label || undefined}
      >
        {label || (
          <span className="text-fg-faint">
            {t('library.samples.placeField.none')}
          </span>
        )}
      </Card>
      <Button size="sm" onClick={() => setOpen(true)}>
        {label
          ? t('library.samples.placeField.change')
          : t('library.samples.placeField.choose')}
      </Button>
      {label ? (
        <Button size="sm" variant="quiet" onClick={() => onChange(null)}>
          {t('library.samples.placeField.clear')}
        </Button>
      ) : null}
      {open ? (
        <PlaceDialog
          title={title}
          initial={value}
          canManageStorage={canManageStorage}
          textLocations={textLocations}
          onClose={() => setOpen(false)}
          onDone={(choice) => {
            onChange(choice)
            setOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}

function PlaceDialog({
  title,
  initial,
  canManageStorage,
  textLocations,
  onClose,
  onDone,
}: {
  title: string
  initial: PlaceChoice | null
  canManageStorage?: boolean
  textLocations?: readonly string[]
  onClose: () => void
  onDone: (choice: PlaceChoice) => void
}) {
  const [choice, setChoice] = useState<PlaceChoice | null>(initial)
  const ready = Boolean(describePlace(choice))

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(640px,calc(100vw-32px))]">
        <DialogHeader title={title} />
        <DialogBody>
          <PositionPicker
            value={choice}
            onChange={setChoice}
            canManageStorage={canManageStorage}
            textLocations={textLocations}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={!ready}
            onClick={() => choice && onDone(choice)}
          >
            {t('library.samples.placeField.use')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
