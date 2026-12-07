import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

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
import { Select } from '#/components/ui/select'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { instrumentTypeLabel } from '#/lib/instrument-type-label'

import {
  instrumentQueryKeys,
  updateInstrumentDetails,
} from './instruments-data'
import type { InstrumentRow } from './instruments-data'

const TYPES = ['qpcr', 'sequencer', 'spectrophotometer', 'other'] as const

/** Change what an instrument is called and how it is described. */
export function EditInstrumentDialog({
  instrument,
  open,
  onOpenChange,
}: {
  instrument: InstrumentRow
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('library.instruments.record.edit.title', {
            name: instrument.name,
          })}
        />
        {open ? (
          <EditInstrumentForm
            instrument={instrument}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function EditInstrumentForm({
  instrument,
  onDone,
}: {
  instrument: InstrumentRow
  onDone: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(() => instrument.name)
  const [type, setType] = useState(() => instrument.instrumentType)
  const [vendor, setVendor] = useState(instrument.vendor ?? '')
  const [model, setModel] = useState(instrument.model ?? '')
  const [serial, setSerial] = useState(instrument.serialNumber ?? '')
  const [place, setPlace] = useState(instrument.location ?? '')
  const [tried, setTried] = useState(false)

  const types = TYPES.some((known) => known === type) ? TYPES : [...TYPES, type]

  const nameError = name.trim()
    ? null
    : t('library.instruments.record.edit.nameRequired')

  const save = useMutation({
    mutationFn: () =>
      updateInstrumentDetails(instrument.id, {
        name,
        instrumentType: type,
        vendor,
        model,
        serialNumber: serial,
        location: place,
      }),
    onSuccess: (row) => {
      void queryClient.invalidateQueries({
        queryKey: instrumentQueryKeys.instrument(instrument.id),
      })
      void queryClient.invalidateQueries({ queryKey: instrumentQueryKeys.list })
      void queryClient.invalidateQueries({
        queryKey: instrumentQueryKeys.history(instrument.id),
      })
      toast.success(
        t('library.instruments.record.edit.saved', { name: row.name }),
      )
      onDone()
    },
    onError: (failure: Error) =>
      toast.error(
        /serial/i.test(failure.message)
          ? t('library.instruments.record.edit.serialTaken')
          : failure.message ||
              t('library.instruments.record.edit.couldNotSave'),
      ),
  })

  function submit() {
    setTried(true)

    if (nameError || save.isPending) return
    save.mutate()
  }

  return (
    <>
      <DialogBody>
        <form
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Field
            label={t('library.instruments.record.edit.name')}
            error={tried ? nameError : null}
            required
            className="md:col-span-2"
          >
            <Input
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label={t('library.instruments.record.edit.type')}>
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              {types.map((value) => (
                <option key={value} value={value}>
                  {instrumentTypeLabel(value)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('library.instruments.record.edit.make')}>
            <Input value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </Field>
          <Field label={t('library.instruments.record.edit.model')}>
            <Input value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Field label={t('library.instruments.record.edit.serial')}>
            <Input value={serial} onChange={(e) => setSerial(e.target.value)} />
          </Field>
          <Field
            label={t('library.instruments.record.edit.place')}
            className="md:col-span-2"
          >
            <Input
              value={place}
              maxLength={200}
              onChange={(e) => setPlace(e.target.value)}
            />
          </Field>
        </form>
      </DialogBody>
      <DialogFooter>
        <DialogClose render={<Button variant="quiet" />}>
          {t('common.actions.cancel')}
        </DialogClose>
        <Button variant="primary" disabled={save.isPending} onClick={submit}>
          {t('common.actions.save')}
        </Button>
      </DialogFooter>
    </>
  )
}
